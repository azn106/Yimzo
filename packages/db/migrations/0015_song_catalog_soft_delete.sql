-- 0015_song_catalog_soft_delete.sql
-- Hide a song from the active catalogue without deleting its audio or artwork files.
ALTER TABLE songs
  ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS songs_visible_library_idx
  ON songs (library_id, id)
  WHERE is_hidden = FALSE;
