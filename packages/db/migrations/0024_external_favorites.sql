-- 0024_external_favorites.sql
-- Dedicated per-user favourites for external catalogue songs. Does not require downloading audio.

CREATE TABLE IF NOT EXISTS external_favorites (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  album TEXT,
  artwork_url TEXT,
  duration INTEGER NOT NULL DEFAULT 0,
  external_url TEXT,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_external_favorites_provider_nonempty CHECK (BTRIM(provider) <> ''),
  CONSTRAINT chk_external_favorites_external_id_nonempty CHECK (BTRIM(external_id) <> ''),
  CONSTRAINT chk_external_favorites_title_nonempty CHECK (BTRIM(title) <> ''),
  CONSTRAINT chk_external_favorites_duration CHECK (duration >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS external_favorites_user_provider_external_uidx
  ON external_favorites (user_id, provider, external_id);
CREATE INDEX IF NOT EXISTS external_favorites_user_created_idx
  ON external_favorites (user_id, created_at DESC);
