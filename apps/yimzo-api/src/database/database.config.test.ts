import { describe, expect, it } from 'vitest';
import { readYimzoDatabaseConfig } from './database.config.js';
import { migrationChecksum, YIMZO_MIGRATIONS } from './migrations.js';

describe('Yimzo database boundary', () => {
  it('requires an explicitly configured native database URL', () => {
    expect(() => readYimzoDatabaseConfig({ DATABASE_URL: 'postgres://legacy/db' } as NodeJS.ProcessEnv))
      .toThrow('YIMZO_DATABASE_URL is required');
  });

  it('rejects non-PostgreSQL URLs', () => {
    expect(() => readYimzoDatabaseConfig({ YIMZO_DATABASE_URL: 'https://example.test' } as NodeJS.ProcessEnv))
      .toThrow('must use postgres://');
  });

  it('defaults to the Yimzo-owned schema', () => {
    expect(readYimzoDatabaseConfig({ YIMZO_DATABASE_URL: 'postgres://user:pass@localhost/yimzo' } as NodeJS.ProcessEnv).schema)
      .toBe('yimzo_native');
  });

  it('uses stable SHA-256 checksums for immutable migrations', () => {
    const sql = YIMZO_MIGRATIONS[0]!.sql;
    expect(migrationChecksum(sql)).toBe(migrationChecksum(sql));
    expect(migrationChecksum(sql)).toHaveLength(64);
  });
});
