-- 0023_blocked_artists_and_listen_events.sql
-- Additive dedicated relational tables for per-user discovery blocked artists
-- and track listening history events, replacing legacy settings JSON blobs.

CREATE TABLE IF NOT EXISTS blocked_artists (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  artist_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  blocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_blocked_artists_name_nonempty CHECK (BTRIM(artist_name) <> ''),
  CONSTRAINT chk_blocked_artists_norm_nonempty CHECK (BTRIM(normalized_name) <> '')
);

CREATE UNIQUE INDEX IF NOT EXISTS blocked_artists_user_norm_uidx
  ON blocked_artists (user_id, normalized_name);

CREATE INDEX IF NOT EXISTS blocked_artists_user_blocked_idx
  ON blocked_artists (user_id, blocked_at DESC);

CREATE TABLE IF NOT EXISTS listen_events (
  id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT,
  genre TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  played_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT listen_events_pkey PRIMARY KEY (user_id, id),
  CONSTRAINT chk_listen_events_id_nonempty CHECK (BTRIM(id) <> ''),
  CONSTRAINT chk_listen_events_title_nonempty CHECK (BTRIM(title) <> ''),
  CONSTRAINT chk_listen_events_artist_nonempty CHECK (BTRIM(artist) <> ''),
  CONSTRAINT chk_listen_events_duration CHECK (duration_seconds >= 0)
);

CREATE INDEX IF NOT EXISTS listen_events_user_played_idx
  ON listen_events (user_id, played_at DESC);

CREATE INDEX IF NOT EXISTS listen_events_song_idx
  ON listen_events (song_id);

-- Idempotent backfill from legacy settings JSON blobs (discover:blocked:<userId>, stats:listens:<userId>)
DO $$
DECLARE
  rec RECORD;
  elem JSONB;
  v_val JSONB;
  v_user_id INTEGER;
  v_artist TEXT;
  v_norm TEXT;
  v_blocked_at TIMESTAMPTZ;
  v_id TEXT;
  v_title TEXT;
  v_album TEXT;
  v_genre TEXT;
  v_song_id INTEGER;
  v_cand_song_id INTEGER;
  v_duration INTEGER;
  v_played_at TIMESTAMPTZ;
BEGIN
  FOR rec IN
    SELECT key, value FROM settings WHERE key LIKE 'discover:blocked:%'
  LOOP
    v_user_id := NULLIF(substring(rec.key from '^discover:blocked:([0-9]+)$'), '')::INTEGER;
    IF v_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = v_user_id) THEN
      DELETE FROM settings WHERE key = rec.key;
      CONTINUE;
    END IF;

    v_val := rec.value;
    IF jsonb_typeof(v_val) = 'string' THEN
      BEGIN
        v_val := (v_val #>> '{}')::JSONB;
      EXCEPTION WHEN OTHERS THEN
        v_val := '[]'::JSONB;
      END;
    END IF;

    IF jsonb_typeof(v_val) = 'array' THEN
      FOR elem IN SELECT value FROM jsonb_array_elements(v_val) LOOP
        IF jsonb_typeof(elem) = 'string' THEN
          v_artist := BTRIM(elem #>> '{}');
          v_norm := LOWER(BTRIM(REGEXP_REPLACE(v_artist, '\s+', ' ', 'g')));
          v_blocked_at := NOW();
        ELSIF jsonb_typeof(elem) = 'object' THEN
          v_artist := BTRIM(COALESCE(elem->>'artist', ''));
          v_norm := LOWER(BTRIM(REGEXP_REPLACE(COALESCE(NULLIF(elem->>'normalized', ''), v_artist), '\s+', ' ', 'g')));
          BEGIN
            v_blocked_at := COALESCE((elem->>'blockedAt')::TIMESTAMPTZ, NOW());
          EXCEPTION WHEN OTHERS THEN
            v_blocked_at := NOW();
          END;
        ELSE
          v_artist := '';
          v_norm := '';
        END IF;

        IF v_artist <> '' AND v_norm <> '' THEN
          INSERT INTO blocked_artists (user_id, artist_name, normalized_name, blocked_at)
          VALUES (v_user_id, v_artist, v_norm, v_blocked_at)
          ON CONFLICT (user_id, normalized_name) DO NOTHING;
        END IF;
      END LOOP;
    END IF;

    DELETE FROM settings WHERE key = rec.key;
  END LOOP;

  FOR rec IN
    SELECT key, value FROM settings WHERE key LIKE 'stats:listens:%'
  LOOP
    v_user_id := NULLIF(substring(rec.key from '^stats:listens:([0-9]+)$'), '')::INTEGER;
    IF v_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = v_user_id) THEN
      DELETE FROM settings WHERE key = rec.key;
      CONTINUE;
    END IF;

    v_val := rec.value;
    IF jsonb_typeof(v_val) = 'string' THEN
      BEGIN
        v_val := (v_val #>> '{}')::JSONB;
      EXCEPTION WHEN OTHERS THEN
        v_val := '[]'::JSONB;
      END;
    END IF;

    IF jsonb_typeof(v_val) = 'array' THEN
      FOR elem IN SELECT value FROM jsonb_array_elements(v_val) LOOP
        IF jsonb_typeof(elem) <> 'object' THEN
          CONTINUE;
        END IF;

        v_id := COALESCE(NULLIF(BTRIM(elem->>'id'), ''), gen_random_uuid()::TEXT);
        v_title := BTRIM(COALESCE(elem->>'title', ''));
        v_artist := BTRIM(COALESCE(elem->>'artist', ''));
        v_album := NULLIF(BTRIM(COALESCE(elem->>'album', '')), '');
        v_genre := NULLIF(BTRIM(COALESCE(elem->>'genre', '')), '');

        v_song_id := NULL;
        IF COALESCE(elem->>'songId', '') ~ '^[0-9]+$' THEN
          v_cand_song_id := (elem->>'songId')::INTEGER;
          IF EXISTS (SELECT 1 FROM songs WHERE id = v_cand_song_id) THEN
            v_song_id := v_cand_song_id;
          END IF;
        END IF;

        v_duration := 0;
        IF COALESCE(elem->>'durationSeconds', '') ~ '^-?[0-9]+$' THEN
          v_duration := GREATEST(0, (elem->>'durationSeconds')::INTEGER);
        END IF;

        BEGIN
          v_played_at := COALESCE((elem->>'playedAt')::TIMESTAMPTZ, NOW());
        EXCEPTION WHEN OTHERS THEN
          v_played_at := NOW();
        END;

        IF v_id <> '' AND v_title <> '' AND v_artist <> '' THEN
          INSERT INTO listen_events (
            id, user_id, song_id, title, artist, album, genre, duration_seconds, played_at
          )
          VALUES (
            v_id, v_user_id, v_song_id, v_title, v_artist, v_album, v_genre, v_duration, v_played_at
          )
          ON CONFLICT (user_id, id) DO NOTHING;
        END IF;
      END LOOP;
    END IF;

    DELETE FROM settings WHERE key = rec.key;
  END LOOP;
END $$;
