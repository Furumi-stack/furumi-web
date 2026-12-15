DO $migration$
BEGIN
    -- Keep inserts out of the gap between the snapshot and trigger installation.
    LOCK TABLE furumusic__listen_event IN SHARE ROW EXCLUSIVE MODE;

    CREATE TABLE furumusic__listening_totals (
        user_id bigint PRIMARY KEY REFERENCES furumusic__user(id) ON DELETE CASCADE,
        plays bigint NOT NULL,
        completed_plays bigint NOT NULL,
        listened_ms bigint NOT NULL,
        qualified_ms bigint NOT NULL,
        last_play_ms bigint
    );

    -- A device can resend an event after its detailed history has been pruned.
    CREATE TABLE furumusic__counted_listen (
        user_id bigint REFERENCES furumusic__user(id) ON DELETE CASCADE,
        listen_id text,
        PRIMARY KEY (user_id, listen_id)
    );

    INSERT INTO furumusic__counted_listen (user_id, listen_id)
    SELECT le.user_id, le.listen_id
    FROM furumusic__listen_event le JOIN furumusic__user u ON u.id = le.user_id;

    INSERT INTO furumusic__listening_totals
        (user_id, plays, completed_plays, listened_ms, qualified_ms, last_play_ms)
    SELECT le.user_id, count(*) FILTER (WHERE qualified),
           count(*) FILTER (WHERE qualified AND ended_reason = '"finished"'),
           sum(listened_ms), coalesce(sum(listened_ms) FILTER (WHERE qualified), 0),
           max(started_at_ms) FILTER (WHERE qualified)
    FROM furumusic__listen_event le JOIN furumusic__user u ON u.id = le.user_id
    GROUP BY le.user_id;

    CREATE FUNCTION furumusic_count_listen() RETURNS trigger LANGUAGE plpgsql AS $body$
    BEGIN
        -- Serialize overlapping sync batches before either can claim an event ID.
        PERFORM id FROM furumusic__user WHERE id = NEW.user_id FOR NO KEY UPDATE;

        INSERT INTO furumusic__counted_listen (user_id, listen_id)
        VALUES (NEW.user_id, NEW.listen_id)
        ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN
            RETURN NULL;
        END IF;

        INSERT INTO furumusic__listening_totals AS totals
            (user_id, plays, completed_plays, listened_ms, qualified_ms, last_play_ms)
        VALUES (NEW.user_id, NEW.qualified::int,
                (NEW.qualified AND NEW.ended_reason = '"finished"')::int,
                NEW.listened_ms, CASE WHEN NEW.qualified THEN NEW.listened_ms ELSE 0 END,
                CASE WHEN NEW.qualified THEN NEW.started_at_ms END)
        ON CONFLICT (user_id) DO UPDATE SET
            plays = totals.plays + excluded.plays,
            completed_plays = totals.completed_plays + excluded.completed_plays,
            listened_ms = totals.listened_ms + excluded.listened_ms,
            qualified_ms = totals.qualified_ms + excluded.qualified_ms,
            last_play_ms = greatest(totals.last_play_ms, excluded.last_play_ms);
        RETURN NEW;
    END;
    $body$;

    CREATE TRIGGER count_listen BEFORE INSERT ON furumusic__listen_event
        FOR EACH ROW EXECUTE FUNCTION furumusic_count_listen();
END;
$migration$;
