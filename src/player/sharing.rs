//! Public capabilities grant access only to a stored snapshot's visible tracks.
use super::*;

#[derive(Deserialize)]
pub(super) struct MediaPath {
    token: String,
    action: String,
    track_id: i64,
}

impl CachedTrack {
    fn path(&self, config: &AppConfig) -> Option<std::path::PathBuf> {
        if self.cache.len() != 64
            || !self.cache.bytes().all(|b| b.is_ascii_hexdigit())
            || config.agent_storage_dir.trim().is_empty()
        {
            return None;
        }
        Some(
            crate::media_paths::resolve_config_path_buf(&config.agent_storage_dir)
                .join("shared-audio")
                .join(&self.cache),
        )
    }

    pub(super) async fn pin(&mut self, config: &AppConfig) -> anyhow::Result<()> {
        let (source, mime) = crate::federation::handle()
            .prepared_cache_file(&self.cache)
            .ok_or_else(|| anyhow::anyhow!("selected audio is no longer available"))?;
        self.mime = match mime.as_str() {
            "audio/mpeg" | "audio/flac" | "audio/x-flac" | "audio/wav" | "audio/x-wav"
            | "audio/mp4" | "audio/ogg" | "audio/aac" | "audio/opus" => mime,
            _ => "application/octet-stream".into(),
        };
        let path = self
            .path(config)
            .ok_or_else(|| anyhow::anyhow!("invalid shared audio path"))?;
        tokio::task::spawn_blocking(move || -> std::io::Result<()> {
            let dir = path.parent().expect("shared audio directory");
            std::fs::create_dir_all(dir)?;
            if path.is_file() {
                return Ok(());
            }
            match std::fs::hard_link(&source, &path) {
                Ok(()) => return Ok(()),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return Ok(()),
                Err(_) => {}
            }
            let mut temp = tempfile::NamedTempFile::new_in(dir)?;
            std::io::copy(&mut std::fs::File::open(source)?, temp.as_file_mut())?;
            match temp.persist_noclobber(path) {
                Ok(_) => Ok(()),
                Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
                Err(e) => Err(e.error),
            }
        })
        .await??;
        Ok(())
    }

    fn item(&self, token: &str, id: i64) -> TrackItem {
        TrackItem {
            id,
            title: self.title.clone(),
            duration_seconds: self.duration,
            artists: self
                .artists
                .iter()
                .map(|name| ArtistRef {
                    id: 0,
                    name: name.clone(),
                })
                .collect(),
            content_id: Some(format!("b3:{}", self.cache)),
            stream_url: format!("/api/player/shares/{token}/stream/{id}"),
            ..Default::default()
        }
    }

    pub(super) fn archive_file(&self, config: &AppConfig) -> Option<(std::path::PathBuf, String)> {
        let ext = match self.mime.as_str() {
            "audio/mpeg" => "mp3",
            "audio/mp4" => "m4a",
            "audio/flac" | "audio/x-flac" => "flac",
            "audio/wav" | "audio/x-wav" => "wav",
            "audio/ogg" => "ogg",
            "audio/aac" => "aac",
            "audio/opus" => "opus",
            _ => "audio",
        };
        Some((self.path(config)?, format!("{}.{ext}", self.title)))
    }
}

pub(super) async fn cached_member(
    pool: &sqlx::PgPool,
    token: &str,
    id: i64,
) -> cot::Result<Option<CachedTrack>> {
    let Some(index) = id
        .checked_neg()
        .and_then(|n| n.checked_sub(1))
        .and_then(|n| i32::try_from(n).ok())
        .filter(|n| *n >= 0)
    else {
        return Ok(None);
    };
    let member:Option<String>=sqlx::query_scalar("SELECT (track_ids_json::jsonb -> $2::integer)::text FROM furumusic__share_link WHERE token=$1")
        .bind(token).bind(index).fetch_optional(pool).await.map_err(|e|cot::Error::internal(e.to_string()))?.flatten();
    Ok(member.and_then(|s| serde_json::from_str(&s).ok()))
}

async fn load_share(pool: &sqlx::PgPool, token: &str) -> cot::Result<Option<ShareDetail>> {
    if !crate::is_share_token(token) {
        return Ok(None);
    }
    let row: Option<(String, String)> =
        sqlx::query_as("SELECT title, track_ids_json FROM furumusic__share_link WHERE token = $1")
            .bind(token)
            .fetch_optional(pool)
            .await
            .map_err(|e| cot::Error::internal(e.to_string()))?;
    let Some((title, json)) = row else {
        return Ok(None);
    };
    let entries: Vec<TrackReference> =
        serde_json::from_str(&json).map_err(|e| cot::Error::internal(e.to_string()))?;
    let ids: Vec<i64> = entries
        .iter()
        .filter_map(|entry| match entry {
            TrackReference::Local(id) => Some(*id),
            _ => None,
        })
        .collect();
    let local: HashMap<_, _> = load_track_items_by_ids(pool, &ids)
        .await?
        .into_iter()
        .map(|track| (track.id, track))
        .collect();
    let tracks = entries
        .into_iter()
        .enumerate()
        .filter_map(|(index, entry)| match entry {
            TrackReference::Local(id) => local.get(&id).cloned(),
            TrackReference::Cached(track) => Some(track.item(token, -(index as i64) - 1)),
        })
        .collect();
    Ok(Some(ShareDetail {
        token: token.to_owned(),
        title,
        tracks,
    }))
}

pub(super) async fn detail_handler(
    auth_ctx: auth::AuthContext,
    session: Session,
    db: Database,
    pool: &sqlx::PgPool,
    path: Path<PathStringId>,
) -> cot::Result<cot::response::Response> {
    let Some(mut share) = load_share(pool, &path.0.id).await? else {
        return Ok(json_error(StatusCode::NOT_FOUND, "shared music not found"));
    };
    let guest = auth::get_request_user(&auth_ctx, &session, &db)
        .await
        .is_none();
    for track in &mut share.tracks {
        track.uploader_name.clear();
        if guest {
            track.stream_url = format!("/api/player/shares/{}/stream/{}", share.token, track.id);
            if track.cover_url.is_some() {
                track.cover_url = Some(format!(
                    "/api/player/shares/{}/cover/{}",
                    share.token, track.id
                ));
            }
        }
    }
    let mut response = Json(share).into_response()?;
    response
        .headers_mut()
        .insert("Cache-Control", "private, no-store".parse().unwrap());
    Ok(response)
}

pub(super) async fn media_handler(
    pool: &sqlx::PgPool,
    config: &AppConfig,
    request: &cot::http::Request<Body>,
    path: Path<MediaPath>,
) -> cot::Result<cot::response::Response> {
    let p = path.0;
    if !crate::is_share_token(&p.token) {
        return Ok(json_error(StatusCode::NOT_FOUND, "shared music not found"));
    }
    if p.track_id < 0 {
        let Some(track) = cached_member(pool, &p.token, p.track_id).await? else {
            return Ok(json_error(StatusCode::NOT_FOUND, "shared track not found"));
        };
        let Some((path, name)) = track.archive_file(config) else {
            return Ok(json_error(StatusCode::NOT_FOUND, "audio missing"));
        };
        if p.action == "lyrics" {
            return Json(serde_json::json!({"versions":[]})).into_response();
        }
        if !matches!(p.action.as_str(), "stream" | "download") {
            return Ok(json_error(StatusCode::NOT_FOUND, "not found"));
        }
        return stream_audio_file(
            request,
            &path,
            p.track_id,
            &name,
            &track.mime,
            None,
            p.action == "download",
        )
        .await;
    }
    // Media range requests need only a membership check, not the metadata and
    // artist lists of every track in a potentially large shared queue.
    let allowed: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM furumusic__share_link s
         JOIN furumusic__track t ON t.id = $2
         JOIN furumusic__release r ON r.id = t.release_id
         WHERE s.token = $1 AND s.track_ids_json::jsonb @> jsonb_build_array($2::bigint)
           AND t.is_hidden = false AND r.is_hidden = false)",
    )
    .bind(&p.token)
    .bind(p.track_id)
    .fetch_one(pool)
    .await
    .map_err(|e| cot::Error::internal(e.to_string()))?;
    if !allowed {
        return Ok(json_error(StatusCode::NOT_FOUND, "shared track not found"));
    }
    match p.action.as_str() {
        "lyrics" => {
            let value = crate::lyrics::for_track(pool, p.track_id, true)
                .await
                .map_err(|e| cot::Error::internal(e.to_string()))?;
            Json(value).into_response()
        }
        "stream" | "download" => {
            audio_response(pool, config, request, p.track_id, p.action == "download").await
        }
        "cover" => {
            let cover: Option<i64> = sqlx::query_scalar(
                "SELECT COALESCE(t.cover_file_id, r.cover_file_id) FROM furumusic__track t JOIN furumusic__release r ON r.id = t.release_id WHERE t.id = $1")
                .bind(p.track_id).fetch_one(pool).await.map_err(|e| cot::Error::internal(e.to_string()))?;
            match cover {
                Some(id) => cover_file_response(pool, config, id, Some("card")).await,
                None => Ok(json_error(StatusCode::NOT_FOUND, "cover not found")),
            }
        }
        _ => Ok(json_error(StatusCode::NOT_FOUND, "not found")),
    }
}

pub(super) async fn download_handler(
    auth_ctx: auth::AuthContext,
    session: Session,
    db: Database,
    pool: &sqlx::PgPool,
    config: &AppConfig,
    request: &cot::http::Request<Body>,
    path: Path<PathTrackId>,
) -> cot::Result<cot::response::Response> {
    if auth::get_request_user(&auth_ctx, &session, &db)
        .await
        .is_none()
    {
        return Ok(json_error(StatusCode::UNAUTHORIZED, "not authenticated"));
    }
    audio_response(pool, config, request, path.0.track_id, true).await
}
