import { Pool, type PoolClient } from 'pg';
import { readYimzoMigrationDatabaseConfig } from './database.config.js';
import { migrationChecksum, YIMZO_MIGRATIONS } from './migrations.js';

const ADVISORY_LOCK_ID = 812_447_031;

export async function runYimzoMigrations(
  pool: Pool,
  schema: string,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    for (const migration of YIMZO_MIGRATIONS) {
      await applyMigration(client, migration.id, migration.sql);
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]);
    } finally {
      client.release();
    }
  }
}

async function applyMigration(
  client: PoolClient,
  id: string,
  sql: string,
): Promise<void> {
  const checksum = migrationChecksum(sql);
  await client.query('BEGIN');
  try {
    const existing = await client.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE id = $1',
      [id],
    );
    if (existing.rowCount) {
      if (existing.rows[0]?.checksum !== checksum) {
        throw new Error(`Migration checksum mismatch for ${id}; refusing to continue.`);
      }
      await client.query('COMMIT');
      return;
    }

    await client.query(sql);
    await client.query(
      'INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)',
      [id, checksum],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export async function migrateFromEnvironment(): Promise<void> {
  const config = readYimzoMigrationDatabaseConfig();
  const pool = new Pool({ connectionString: config.connectionString });
  try {
    await runYimzoMigrations(pool, config.schema);
  } finally {
    await pool.end();
  }
}
