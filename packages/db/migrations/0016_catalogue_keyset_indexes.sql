-- Indexes supporting server-side catalogue ordering and keyset pagination.
-- These are additive and do not alter existing media or catalogue rows.
CREATE INDEX IF NOT EXISTS idx_songs_title_id_keyset
  ON songs (LOWER(title), id)
  WHERE is_hidden = FALSE AND (main_audio_path IS NOT NULL OR instrumental_audio_path IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_songs_created_id_keyset
  ON songs (created_at DESC, id DESC)
  WHERE is_hidden = FALSE AND (main_audio_path IS NOT NULL OR instrumental_audio_path IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_songs_duration_id_keyset
  ON songs (duration, id)
  WHERE is_hidden = FALSE AND (main_audio_path IS NOT NULL OR instrumental_audio_path IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_artists_name_keyset
  ON artists (LOWER(name), id);

CREATE INDEX IF NOT EXISTS idx_albums_title_keyset
  ON albums (LOWER(title), id);

CREATE INDEX IF NOT EXISTS idx_song_artists_song_artist
  ON song_artists (song_id, artist_id);
