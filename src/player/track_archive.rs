use super::*;
use std::io::{self, Write};
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(untagged)]
enum Entry {
    Local(i64),
    Cached { cache: String, title: String },
}

#[derive(Deserialize)]
pub(super) struct Request {
    tracks: Vec<Entry>,
    share_token: Option<String>,
}

// Backpressure the ZIP writer when the browser is slower than the filesystem.
struct DownloadWriter(tokio::sync::mpsc::Sender<cot::Result<Bytes>>);
impl Write for DownloadWriter {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.0
            .blocking_send(Ok(Bytes::copy_from_slice(data)))
            .map_err(|_| io::ErrorKind::BrokenPipe)?;
        Ok(data.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn write_archive(writer: impl Write, files: Vec<(PathBuf, String)>) -> anyhow::Result<()> {
    let mut zip = zip::ZipWriter::new_stream(io::BufWriter::with_capacity(64 * 1024, writer));
    for (index, (path, name)) in files.into_iter().enumerate() {
        let safe: String = name
            .chars()
            .map(|c| {
                if c.is_control() || r#"/\:*?"<>|"#.contains(c) {
                    '_'
                } else {
                    c
                }
            })
            .collect();
        let mut file = std::fs::File::open(path)?;
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored)
            .large_file(file.metadata()?.len() >= u32::MAX as u64);
        zip.start_file(format!("{:03} - {}", index + 1, safe), options)?;
        io::copy(&mut file, &mut zip)?;
    }
    zip.finish()?.flush()?;
    Ok(())
}

pub(super) async fn download(
    auth: auth::AuthContext,
    session: Session,
    db: Database,
    pool: &sqlx::PgPool,
    config: &AppConfig,
    input: Request,
) -> cot::Result<cot::response::Response> {
    let guest = auth::get_request_user(&auth, &session, &db).await.is_none();
    if guest
        && !input
            .share_token
            .as_deref()
            .is_some_and(crate::is_share_token)
    {
        return Ok(json_error(StatusCode::UNAUTHORIZED, "not authenticated"));
    }
    if input.tracks.is_empty() {
        return Ok(json_error(StatusCode::BAD_REQUEST, "empty selection"));
    }
    let ids: Vec<_> = input
        .tracks
        .iter()
        .filter_map(|t| match t {
            Entry::Local(id) => Some(*id),
            _ => None,
        })
        .collect();
    let rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT t.id, m.file_path, m.original_filename::text
         FROM furumusic__track t JOIN furumusic__release r ON r.id=t.release_id
         JOIN furumusic__media_file m ON m.id=t.audio_file_id WHERE t.id=ANY($1)
         AND NOT t.is_hidden AND NOT r.is_hidden AND ($2::text IS NULL OR EXISTS
         (SELECT 1 FROM furumusic__share_link s WHERE s.token=$2
          AND s.track_ids_json::jsonb @> jsonb_build_array(t.id)))",
    )
    .bind(&ids)
    .bind(if guest {
        input.share_token.as_deref()
    } else {
        None
    })
    .fetch_all(pool)
    .await
    .map_err(|e| cot::Error::internal(e.to_string()))?;
    let local: HashMap<_, _> = rows
        .into_iter()
        .map(|(id, path, name)| {
            (
                id,
                (
                    crate::media_paths::resolve_media_file_path(&config.agent_storage_dir, &path),
                    name,
                ),
            )
        })
        .collect();
    let mut files = Vec::new();
    for entry in input.tracks {
        let file = match entry {
            Entry::Local(id)
                if id < 0
                    && input
                        .share_token
                        .as_deref()
                        .is_some_and(crate::is_share_token) =>
            {
                sharing::cached_member(pool, input.share_token.as_deref().unwrap_or_default(), id)
                    .await?
                    .and_then(|track| track.archive_file(config))
            }
            Entry::Local(id) => local.get(&id).cloned(),
            Entry::Cached { cache, title } if !guest => crate::federation::handle()
                .prepared_cache_file(&cache)
                .map(|(path, _)| {
                    let ext = path.extension().and_then(|v| v.to_str()).unwrap_or("audio");
                    let name = format!("{title}.{ext}");
                    (path, name)
                }),
            _ => None,
        };
        let Some(file) = file else {
            return Ok(json_error(
                StatusCode::NOT_FOUND,
                "selected track unavailable",
            ));
        };
        files.push(file);
    }
    let (sender, mut receiver) = tokio::sync::mpsc::channel(4);
    tokio::task::spawn_blocking(move || {
        if let Err(error) = write_archive(DownloadWriter(sender.clone()), files) {
            let _ = sender.blocking_send(Err(cot::Error::internal(error.to_string())));
        }
    });
    let body = Body::streaming(
        async_stream::stream! {while let Some(chunk) = receiver.recv().await {yield chunk;}},
    );
    Ok(cot::http::Response::builder()
        .header(CONTENT_TYPE, "application/zip")
        .header(
            "Content-Disposition",
            "attachment; filename=furumi-tracks.zip",
        )
        .header("Cache-Control", "private, no-store")
        .body(body)
        .expect("valid archive response"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read};

    #[test]
    fn streamed_archive_preserves_order_duplicates_and_safe_names() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        let source = std::fs::read(&path).unwrap();
        let mut bytes = vec![];
        write_archive(
            &mut bytes,
            vec![(path.clone(), "a/b.mp3".into()), (path, "a/b.mp3".into())],
        )
        .unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        for index in 0..2 {
            let mut item = archive.by_index(index).unwrap();
            assert_eq!(item.name(), format!("{:03} - a_b.mp3", index + 1));
            let mut audio = vec![];
            item.read_to_end(&mut audio).unwrap();
            assert_eq!(audio, source);
        }
    }
}
