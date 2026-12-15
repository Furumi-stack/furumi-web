use super::*;

#[derive(Serialize)]
struct Home {
    recent: Vec<TrackItem>,
    suggestions: Vec<TrackItem>,
    personalized: bool,
}

#[derive(sqlx::FromRow)]
struct Pick {
    id: i64,
    recent: bool,
    personalized: bool,
}

async fn picks(pool: &sqlx::PgPool, user_id: i64) -> Result<Vec<Pick>, sqlx::Error> {
    sqlx::query_as(include_str!("home.sql"))
        .bind(user_id)
        .fetch_all(pool)
        .await
}

async fn load(pool: &sqlx::PgPool, user_id: i64) -> cot::Result<Home> {
    let rows = picks(pool, user_id)
        .await
        .map_err(|e| cot::Error::internal(e.to_string()))?;
    let ids = rows.iter().map(|row| row.id).collect::<Vec<_>>();
    let (recent, suggestions) = load_track_items_by_ids(pool, &ids)
        .await?
        .into_iter()
        .partition(|track| rows.iter().any(|row| row.recent && row.id == track.id));
    Ok(Home {
        recent,
        suggestions,
        personalized: rows.iter().any(|row| row.personalized),
    })
}

pub(super) fn route(
    pool: Arc<tokio::sync::OnceCell<sqlx::PgPool>>,
    config: Arc<AppConfig>,
) -> Route {
    Route::with_handler_and_name(
        "/home",
        get(
            move |auth_ctx: auth::AuthContext, session: Session, db: Database| {
                let pool = pool.clone();
                let config = config.clone();
                async move {
                    let Some(user) = auth::get_request_user(&auth_ctx, &session, &db).await else {
                        return Ok(json_error(StatusCode::UNAUTHORIZED, "not authenticated"));
                    };
                    let pool = pool
                        .get_or_try_init(|| async {
                            sqlx::postgres::PgPoolOptions::new()
                                .max_connections(5)
                                .connect(&config.database_url)
                                .await
                        })
                        .await
                        .map_err(|e| cot::Error::internal(e.to_string()))?;
                    Json(load(pool, user.id).await?).into_response()
                }
            },
        ),
        "player_home",
    )
}

#[cfg(test)]
#[tokio::test]
#[ignore = "requires disposable PostgreSQL via FURU_STATISTICS_TEST_DATABASE_URL"]
async fn home_picks_are_personal_visible_and_distinct() -> anyhow::Result<()> {
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(1)
        .connect(&std::env::var("FURU_STATISTICS_TEST_DATABASE_URL")?)
        .await?;
    sqlx::raw_sql(include_str!("../../tests/home_fixture.sql"))
        .execute(&pool)
        .await?;

    let rows = picks(&pool, 1).await?;
    let recent: Vec<_> = rows
        .iter()
        .filter(|row| row.recent)
        .map(|row| row.id)
        .collect();
    assert_eq!(recent, [1, 6]);
    let suggested: Vec<_> = rows
        .iter()
        .filter(|row| row.personalized)
        .map(|row| row.id)
        .collect();
    assert_eq!(suggested, [5, 4, 3, 2]);
    assert_eq!(rows.len(), 7);

    let new_user = picks(&pool, 3).await?;
    assert!(new_user.iter().all(|row| !row.personalized && !row.recent));
    assert_eq!(
        new_user.iter().map(|row| row.id).collect::<Vec<_>>(),
        [8, 7, 6, 5, 4]
    );
    sqlx::query("UPDATE furumusic__track SET is_hidden = true")
        .execute(&pool)
        .await?;
    assert!(picks(&pool, 1).await?.is_empty());
    Ok(())
}
