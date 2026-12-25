-- 0025_download_track_source_provider.sql
-- Persist the provider identity paired with generic download source URLs.
ALTER TABLE download_track_jobs
  ADD COLUMN IF NOT EXISTS source_provider TEXT;
