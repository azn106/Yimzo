import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { YIMZO_DATABASE_POOL } from './database.tokens.js';
import { YIMZO_MIGRATIONS } from './migrations.js';

interface DatabaseHandle {
  pool: Pool;
  schema: string;
}

const TABLES = new Set([
  'users', 'sessions', 'discover_listens', 'discover_blocked_artists',
  'discover_deezer_artist_cache', 'discover_spotify_collection_cache', 'discover_deezer_collection_cache', 'discover_spotify_album_matches',
  'auth_config', 'auth_oidc_identities', 'discover_artist_listens', 'discover_play_ids', 'library_tracks', 'schema_migrations',
]);

@Injectable()
export class YimzoDatabase implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;
  readonly schema: string;

  constructor(@Inject(YIMZO_DATABASE_POOL) handle: DatabaseHandle) {
    this.pool = handle.pool;
    this.schema = handle.schema;
  }

  table(name: string): string {
    if (!TABLES.has(name)) throw new Error(`Unknown Yimzo database table: ${name}`);
    return `"${this.schema}"."${name}"`;
  }

  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>> {
    return this.pool.query<Row>(text, values as never);
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO "${this.schema}"`);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleInit(): Promise<void> {
    const latest = YIMZO_MIGRATIONS.at(-1);
    if (!latest) throw new Error('Yimzo has no database migrations.');
    const result = await this.pool.query<{ id: string }>(
      `SELECT id FROM "${this.schema}"."schema_migrations" WHERE id = $1`,
      [latest.id],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Yimzo database schema is not ready; run the dedicated Yimzo migration command first (missing ${latest.id}).`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
