import { createHash } from 'node:crypto';

export interface NativeMigration {
  id: string;
  sql: string;
}

export const YIMZO_MIGRATIONS: readonly NativeMigration[] = [
  {
    id: '0001_native_identity_and_discover',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id uuid PRIMARY KEY,
        username text NOT NULL,
        username_normalized text NOT NULL UNIQUE,
        password_hash text NOT NULL,
        role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash text NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS sessions_user_active_idx
        ON sessions (user_id, expires_at) WHERE revoked_at IS NULL;

      CREATE TABLE IF NOT EXISTS discover_listens (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider text NOT NULL,
        track_id text NOT NULL,
        artist_key text NOT NULL,
        listened_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, provider, track_id, listened_at)
      );
      CREATE INDEX IF NOT EXISTS discover_listens_user_time_idx
        ON discover_listens (user_id, listened_at DESC);

      CREATE TABLE IF NOT EXISTS discover_blocked_artists (
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        artist_key text NOT NULL,
        artist_name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, artist_key)
      );

      CREATE TABLE IF NOT EXISTS discover_deezer_artist_cache (
        artist_key text PRIMARY KEY,
        payload jsonb NOT NULL,
        fetched_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL
      );

      CREATE TABLE IF NOT EXISTS discover_spotify_collection_cache (
        artist_key text PRIMARY KEY,
        payload jsonb NOT NULL,
        fetched_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL
      );
    `,
  },
];

export function migrationChecksum(sql: string): string {
  return createHash('sha256').update(sql, 'utf8').digest('hex');
}
