CREATE TEMP TABLE furumusic__listen_event (
    user_id bigint, listen_id text, content_id text, local_track_id bigint,
    qualified boolean, started_at_ms bigint
);
CREATE TEMP TABLE furumusic__track_ref (content_id text, local_track_id bigint);
CREATE TEMP TABLE furumusic__track (id bigint, release_id bigint, is_hidden boolean);
CREATE TEMP TABLE furumusic__release (id bigint, is_hidden boolean);
CREATE TEMP TABLE furumusic__track_artist (track_id bigint, artist_id bigint);
CREATE TEMP TABLE furumusic__user_liked_track (user_id bigint, track_id bigint, created_at text);
CREATE TEMP TABLE furumusic__user_followed_artist (user_id bigint, artist_id bigint);
INSERT INTO furumusic__release SELECT i, i = 9 FROM generate_series(1,10) i;
INSERT INTO furumusic__track SELECT i, i, i = 10 FROM generate_series(1,10) i;
INSERT INTO furumusic__track_artist VALUES (1,1),(2,1),(3,2),(4,2),(5,3),(6,4),(7,5),(8,6),(9,1),(10,1);
INSERT INTO furumusic__listen_event VALUES
    (1,'a','one',1,true,10), (1,'b','six',NULL,true,20), (1,'c','one',1,true,30),
    (1,'d','seven',7,false,40), (1,'e','nine',9,true,50), (1,'f','ten',10,true,60),
    (2,'g','eight',8,true,70);
INSERT INTO furumusic__track_ref VALUES ('six',6);
INSERT INTO furumusic__user_liked_track VALUES (1,3,'2026-01-01');
INSERT INTO furumusic__user_followed_artist VALUES (1,3);
