-- Bound the listening sample even for accounts with years of synced history.
WITH plays AS (
    SELECT content_id, local_track_id, started_at_ms
    FROM furumusic__listen_event
    WHERE user_id = $1 AND qualified
    ORDER BY started_at_ms DESC, listen_id
    LIMIT 128
), available AS NOT MATERIALIZED (
    SELECT t.id, t.release_id
    FROM furumusic__track t
    JOIN furumusic__release r ON r.id = t.release_id
    WHERE NOT t.is_hidden AND NOT r.is_hidden
), played AS (
    SELECT t.id, max(p.started_at_ms) AS last_play
    FROM plays p
    LEFT JOIN furumusic__track_ref ref ON ref.content_id = p.content_id
    JOIN available t ON t.id = coalesce(ref.local_track_id, p.local_track_id)
    GROUP BY t.id
), recent AS (
    SELECT * FROM played ORDER BY last_play DESC, id LIMIT 4
), liked AS (
    SELECT track_id FROM furumusic__user_liked_track
    WHERE user_id = $1 ORDER BY created_at DESC, track_id LIMIT 64
), seeds AS (
    SELECT ta.artist_id, p.last_play FROM played p
    JOIN furumusic__track_artist ta ON ta.track_id = p.id
    UNION ALL
    SELECT ta.artist_id, NULL FROM liked l
    JOIN furumusic__track_artist ta ON ta.track_id = l.track_id
    UNION ALL
    SELECT artist_id, NULL FROM furumusic__user_followed_artist WHERE user_id = $1
), favorites AS (
    SELECT artist_id, count(*) AS score, max(last_play) AS latest
    FROM seeds GROUP BY artist_id
    ORDER BY score DESC, latest DESC NULLS LAST, artist_id LIMIT 16
), candidates AS (
    SELECT pick.id, pick.release_id, f.score
    FROM favorites f CROSS JOIN LATERAL (
        SELECT t.id, t.release_id FROM furumusic__track_artist ta
        JOIN available t ON t.id = ta.track_id
        WHERE ta.artist_id = f.artist_id
          AND NOT EXISTS (SELECT FROM played p WHERE p.id = t.id)
        ORDER BY t.id DESC LIMIT 10
    ) pick
    UNION ALL
    (SELECT t.id, t.release_id, 0 FROM available t
     ORDER BY t.id DESC LIMIT 80)
), ranked AS (
    SELECT id, max(score) AS score,
           row_number() OVER (PARTITION BY release_id ORDER BY max(score) DESC, id DESC) AS album_rank
    FROM candidates c
    WHERE NOT EXISTS (SELECT FROM played p WHERE p.id = c.id)
    GROUP BY id, release_id
), suggestions AS (
    SELECT id, score, row_number() OVER (
        ORDER BY (score > 0) DESC, album_rank, score DESC, id DESC
    ) AS position
    FROM ranked ORDER BY position LIMIT 5
), sections AS (
    SELECT id, true AS recent, false AS personalized, last_play AS ordering FROM recent
    UNION ALL
    SELECT id, false, score > 0, -position FROM suggestions
)
SELECT id, recent, personalized FROM sections
ORDER BY recent DESC, ordering DESC, id
