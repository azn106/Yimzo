import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { YIMZO_DATABASE_POOL } from './database.tokens.js';

interface DatabaseHandle {
  pool: Pool;
  schema: string;
}

const TABLES = new Set([
  'users', 'sessions', 'discover_listens', 'discover_blocked_artists',
  'discover_deezer_artist_cache', 'discover_spotify_collection_cache',
  'auth_config', 'auth_oidc_identities', 'schema_migrations',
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

  async ping(): Promise<boolean> {
    await this.pool.query('SELECT 1');
    return true;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
