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

  {
    id: '0002_native_auth_and_play_history',
    sql: `
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS default_password boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
        ADD COLUMN IF NOT EXISTS last_login_ip text NOT NULL DEFAULT '';

      ALTER TABLE sessions
        ADD COLUMN IF NOT EXISTS client_name text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS client_ip inet;

      ALTER TABLE discover_listens
        ADD COLUMN IF NOT EXISTS play_id text,
        ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS album text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS duration_seconds integer,
        ADD COLUMN IF NOT EXISTS genre text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS library_file text NOT NULL DEFAULT '';

      CREATE UNIQUE INDEX IF NOT EXISTS discover_listens_user_play_id_idx
        ON discover_listens (user_id, play_id) WHERE play_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS auth_config (
        key text PRIMARY KEY,
        value jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS auth_oidc_identities (
        issuer text NOT NULL,
        subject text NOT NULL,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (issuer, subject),
        UNIQUE (user_id, issuer)
      );
    `,
  },


  {
    id: '0003_discover_user_state',
    sql: `
      CREATE TABLE IF NOT EXISTS discover_artist_listens (
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        artist_key text NOT NULL,
        name text NOT NULL,
        plays integer NOT NULL DEFAULT 0 CHECK (plays >= 0),
        last_played timestamptz NOT NULL,
        PRIMARY KEY (user_id, artist_key)
      );
      CREATE INDEX IF NOT EXISTS discover_artist_listens_user_recent_idx
        ON discover_artist_listens (user_id, last_played DESC);

      CREATE TABLE IF NOT EXISTS discover_play_ids (
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        play_id text NOT NULL,
        recorded_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, play_id)
      );
    `,
  },
  {
    id: '0004_discover_listen_event_duplicates',
    sql: `
      ALTER TABLE discover_listens
        DROP CONSTRAINT IF EXISTS discover_listens_user_id_provider_track_id_listened_at_key;
      CREATE INDEX IF NOT EXISTS discover_listens_user_time_idx
        ON discover_listens (user_id, listened_at DESC);
    `,
  },
  {
    id: '0005_discover_deezer_collection_cache',
    sql: `
      CREATE TABLE IF NOT EXISTS discover_deezer_collection_cache (
        artist_key text NOT NULL,
        part text NOT NULL CHECK (part IN ('albums', 'playlist')),
        payload jsonb NOT NULL,
        fetched_at timestamptz NOT NULL,
        PRIMARY KEY (artist_key, part)
      );
      CREATE INDEX IF NOT EXISTS discover_deezer_collection_cache_fetched_idx
        ON discover_deezer_collection_cache (fetched_at);
    `,
  },
  {
    id: '0006_discover_spotify_album_matches',
    sql: `
      CREATE TABLE IF NOT EXISTS discover_spotify_album_matches (
        spotify_id text PRIMARY KEY,
        deezer_album_id text,
        deezer_artist_id text,
        cover_url text,
        fetched_at timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS discover_spotify_album_matches_fetched_idx
        ON discover_spotify_album_matches (fetched_at);
    `,
  },
  {
    id: '0007_native_library_catalogue',
    sql: `
      CREATE TABLE IF NOT EXISTS library_tracks (
        id uuid PRIMARY KEY,
        file_path text NOT NULL UNIQUE,
        title text NOT NULL,
        artist text NOT NULL DEFAULT '',
        album text NOT NULL DEFAULT '',
        year text NOT NULL DEFAULT '',
        duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
        file_size_bytes bigint NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
        cover_url text NOT NULL DEFAULT '',
        added_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS library_tracks_artist_album_idx
        ON library_tracks (lower(btrim(artist)), lower(btrim(album)));
      CREATE INDEX IF NOT EXISTS library_tracks_added_idx
        ON library_tracks (added_at DESC);
    `,
  },

];

export function migrationChecksum(sql: string): string {
  return createHash('sha256').update(sql, 'utf8').digest('hex');
}
