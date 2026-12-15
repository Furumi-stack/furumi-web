-- Run with psql against a disposable database.
\set ON_ERROR_STOP on
CREATE SCHEMA listening_totals_test;
SET search_path = listening_totals_test;
CREATE TABLE furumusic__user (id bigint PRIMARY KEY);
INSERT INTO furumusic__user VALUES (1), (2), (3);
CREATE TABLE furumusic__listen_event (
    user_id bigint, listen_id text, qualified boolean, ended_reason text,
    listened_ms bigint, started_at_ms bigint, PRIMARY KEY (user_id, listen_id)
);
INSERT INTO furumusic__listen_event VALUES
    (1, 'a', true, '"finished"', 10000, 50),
    (1, 'b', true, '"skipped"', 6000, 60),
    (1, 'c', false, '"stopped"', 5500, 70),
    (2, 'a', false, '"stopped"', 5000, 80),
    (4, 'a', true, '"finished"', 9000, 90);

\ir ../src/music/listening_totals.sql

DO $$
BEGIN
    ASSERT (SELECT count(*) = 2 FROM furumusic__listening_totals);
    ASSERT (SELECT (plays, completed_plays, listened_ms, qualified_ms, last_play_ms)
        = (2, 1, 21500, 16000, 60) FROM furumusic__listening_totals WHERE user_id = 1);
    ASSERT (SELECT plays = 0 AND qualified_ms = 0 AND last_play_ms IS NULL
        FROM furumusic__listening_totals WHERE user_id = 2);
END $$;

DELETE FROM furumusic__listen_event WHERE user_id = 1;
VACUUM FULL furumusic__listen_event;
BEGIN;
INSERT INTO furumusic__listen_event VALUES (1, 'd', true, '"finished"', 4000, 10);
ROLLBACK;
INSERT INTO furumusic__listen_event VALUES
    (1, 'a', true, '"finished"', 10000, 50),
    (1, 'd', true, '"finished"', 4000, 10),
    (1, 'd', true, '"finished"', 4000, 10),
    (1, 'e', false, '"stopped"', 5000, 100),
    (3, 'a', true, '"skipped"', 10000, 70)
ON CONFLICT (user_id, listen_id) DO NOTHING;
DO $$
BEGIN
    ASSERT (SELECT count(*) = 2 FROM furumusic__listen_event WHERE user_id = 1);
    ASSERT (SELECT (plays, completed_plays, listened_ms, qualified_ms, last_play_ms)
        = (3, 2, 30500, 20000, 60) FROM furumusic__listening_totals WHERE user_id = 1);
    ASSERT (SELECT plays = 1 AND completed_plays = 0 AND last_play_ms = 70
        FROM furumusic__listening_totals WHERE user_id = 3);
    DELETE FROM furumusic__user WHERE id = 1;
    ASSERT NOT EXISTS (SELECT FROM furumusic__listening_totals WHERE user_id = 1);
    ASSERT NOT EXISTS (SELECT FROM furumusic__counted_listen WHERE user_id = 1);
END $$;
RESET search_path;
DROP SCHEMA listening_totals_test CASCADE;
