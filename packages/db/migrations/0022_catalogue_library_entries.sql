-- 0022_catalogue_library_entries.sql
-- Additive persistence for unified library entries linking external catalogue items,
-- canonical local songs, manual match overrides, and download job state without
-- creating a second audio or track table.

CREATE TABLE IF NOT EXISTS library_entries (
  id SERIAL PRIMARY KEY,
  public_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
  manual_override_song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
  download_job_id TEXT REFERENCES download_jobs(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  album TEXT,
  artwork_url TEXT,
  duration INTEGER NOT NULL DEFAULT 0,
  isrc TEXT,
  version_tag TEXT,
  release_year INTEGER,
  match_confidence INTEGER,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_library_entries_type CHECK (entry_type IN ('song', 'album', 'artist', 'playlist')),
  CONSTRAINT chk_library_entries_duration CHECK (duration >= 0),
  CONSTRAINT chk_library_entries_confidence CHECK (match_confidence IS NULL OR (match_confidence >= 0 AND match_confidence <= 100))
);

CREATE UNIQUE INDEX IF NOT EXISTS library_entries_user_type_provider_ext_uidx
  ON library_entries (user_id, entry_type, provider, external_id);

CREATE INDEX IF NOT EXISTS library_entries_user_updated_idx
  ON library_entries (user_id, updated_at);

CREATE INDEX IF NOT EXISTS library_entries_song_idx
  ON library_entries (song_id);
