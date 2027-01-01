import { describe, expect, it } from 'vitest';
import { YimzoDatabase } from './yimzo-database.service.js';

describe('YimzoDatabase table boundary', () => {
  it('qualifies only allowlisted Yimzo-owned tables', () => {
    const db = new YimzoDatabase({
      pool: { end: async () => undefined, query: async () => ({ rows: [] }) } as never,
      schema: 'yimzo_native',
    });
    expect(db.table('users')).toBe('"yimzo_native"."users"');
    expect(() => db.table('songs')).toThrow('Unknown Yimzo database table');
    expect(() => db.table('auth_config; DROP SCHEMA public')).toThrow('Unknown Yimzo database table');
  });
});
