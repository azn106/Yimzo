-- 0020_preserve_imported_playlist_occurrences.sql
-- A source playlist may contain the same song more than once. Preserve each
-- occurrence by its source position rather than enforcing song uniqueness.

ALTER TABLE playlist_songs
  ADD COLUMN IF NOT EXISTS source_position INTEGER;

ALTER TABLE playlist_songs DROP CONSTRAINT IF EXISTS playlist_songs_uidx;

CREATE INDEX IF NOT EXISTS playlist_songs_playlist_song_idx
  ON playlist_songs (playlist_id, song_id);

CREATE UNIQUE INDEX IF NOT EXISTS playlist_songs_source_position_uidx
  ON playlist_songs (playlist_id, source_position)
  WHERE source_position IS NOT NULL;

ALTER TABLE playlist_songs
  DROP CONSTRAINT IF EXISTS chk_playlist_songs_source_position;

ALTER TABLE playlist_songs
  ADD CONSTRAINT chk_playlist_songs_source_position
  CHECK (source_position IS NULL OR source_position >= 0);
