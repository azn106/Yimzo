-- Prefix indexes for low-latency catalogue suggestions (minimum query length: 2).
-- PostgreSQL remains authoritative; these indexes are additive and contain no copied search data.
CREATE INDEX IF NOT EXISTS idx_songs_title_prefix
  ON songs (LOWER(title) text_pattern_ops, id)
  WHERE is_hidden = FALSE AND (main_audio_path IS NOT NULL OR instrumental_audio_path IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_artists_name_prefix
  ON artists (LOWER(name) text_pattern_ops, id);

CREATE INDEX IF NOT EXISTS idx_albums_title_prefix
  ON albums (LOWER(title) text_pattern_ops, id);
