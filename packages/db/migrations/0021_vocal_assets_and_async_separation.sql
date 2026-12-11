-- Phase A: Full original/instrumental/vocal asset support and non-blocking async Demucs tracking

ALTER TABLE media_assets
  DROP CONSTRAINT IF EXISTS chk_media_assets_variant;

ALTER TABLE media_assets
  ADD CONSTRAINT chk_media_assets_variant
  CHECK (variant IN ('original', 'instrumental', 'vocal'));

ALTER TABLE media_activation_journals
  DROP CONSTRAINT IF EXISTS chk_media_activation_journals_variant;

ALTER TABLE media_activation_journals
  ADD CONSTRAINT chk_media_activation_journals_variant
  CHECK (variant IN ('original', 'instrumental', 'vocal'));

ALTER TABLE songs
  ADD COLUMN IF NOT EXISTS vocal_audio_path TEXT,
  ADD COLUMN IF NOT EXISTS separation_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS separation_job_id TEXT,
  ADD COLUMN IF NOT EXISTS separation_error TEXT,
  ADD COLUMN IF NOT EXISTS separation_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS separation_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS separation_completed_at TIMESTAMPTZ;

ALTER TABLE songs
  DROP CONSTRAINT IF EXISTS chk_songs_separation_status;

ALTER TABLE songs
  ADD CONSTRAINT chk_songs_separation_status
  CHECK (separation_status IN ('none', 'pending', 'queued', 'processing', 'ready', 'failed', 'skipped'));

ALTER TABLE songs
  DROP CONSTRAINT IF EXISTS chk_songs_separation_attempts;

ALTER TABLE songs
  ADD CONSTRAINT chk_songs_separation_attempts
  CHECK (separation_attempts >= 0);

CREATE INDEX IF NOT EXISTS idx_songs_separation_status
  ON songs (separation_status)
  WHERE is_hidden = FALSE AND separation_status IN ('pending', 'queued', 'processing', 'failed');

-- Non-destructive backfill for songs that already have a valid instrumental stem or active asset
UPDATE songs s
SET separation_status = 'ready',
    separation_completed_at = COALESCE(separation_completed_at, updated_at)
WHERE s.separation_status = 'none'
  AND (
    (s.instrumental_audio_path IS NOT NULL AND BTRIM(s.instrumental_audio_path) <> '')
    OR EXISTS (
      SELECT 1
      FROM media_assets ma
      WHERE ma.song_id = s.id
        AND ma.variant = 'instrumental'
        AND ma.state = 'active'
    )
  );
