-- Trigram indexes accelerate substring catalogue search (ILIKE '%term%').
-- Prefix suggestions continue to use the dedicated B-tree indexes from migration 0017.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE INDEX IF NOT EXISTS idx_songs_title_trgm
  ON songs USING GIN (title public.gin_trgm_ops)
  WHERE is_hidden = FALSE
    AND (main_audio_path IS NOT NULL OR instrumental_audio_path IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_artists_name_trgm
  ON artists USING GIN (name public.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_albums_title_trgm
  ON albums USING GIN (title public.gin_trgm_ops);
