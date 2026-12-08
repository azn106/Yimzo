-- 0019_imported_playlist_identity.sql
-- Allow each account to have one imported playlist per external provider identity.
-- Existing manually-created playlists remain unaffected.

ALTER TABLE playlists
  ADD COLUMN IF NOT EXISTS source_type TEXT,
  ADD COLUMN IF NOT EXISTS source_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS playlists_source_identity_uidx
  ON playlists (user_id, source_type, source_id)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL;
