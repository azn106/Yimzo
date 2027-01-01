import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { YimzoDatabase } from '../database/yimzo-database.service.js';

interface ListenInput {
  artist?: unknown; track_id?: unknown; played_at?: unknown; play_id?: unknown;
  title?: unknown; album?: unknown; duration?: unknown; genre?: unknown; file?: unknown;
}

function cleanText(value: unknown, max = 512): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function artistKey(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/\.+$/g, '').replace(/\s+/g, ' ').toLowerCase();
}

function listenTime(value: unknown): Date {
  if (typeof value !== 'string' || !value.trim()) return new Date();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() > Date.now()) return new Date();
  return parsed;
}

@Injectable()
export class DiscoverStateService {
  constructor(private readonly db: YimzoDatabase) {}

  async blocked(userId: string): Promise<Array<{ name: string; blocked_at: string }>> {
    const result = await this.db.query<{ name: string; blocked_at: Date }>(
      `SELECT artist_name AS name, created_at AS blocked_at FROM ${this.db.table('discover_blocked_artists')} WHERE user_id = $1 ORDER BY created_at DESC, artist_name COLLATE "C"`,
      [userId],
    );
    return result.rows.map(row => ({ name: row.name, blocked_at: row.blocked_at.toISOString() }));
  }

  async block(userId: string, rawName: unknown): Promise<{ name: string; blocked_at: string }> {
    const name = cleanText(rawName, 256);
    const key = artistKey(name);
    if (!key) throw new BadRequestException('name is required');
    const result = await this.db.query<{ name: string; blocked_at: Date }>(
      `INSERT INTO ${this.db.table('discover_blocked_artists')} (user_id, artist_key, artist_name) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, artist_key) DO UPDATE SET artist_name = EXCLUDED.artist_name
       RETURNING artist_name AS name, created_at AS blocked_at`,
      [userId, key, name],
    );
    const row = result.rows[0]!;
    return { name: row.name, blocked_at: row.blocked_at.toISOString() };
  }

  async unblock(userId: string, rawName: unknown): Promise<{ name: string; removed: boolean }> {
    const name = cleanText(rawName, 256);
    const key = artistKey(name);
    if (!key) throw new BadRequestException('name is required');
    const result = await this.db.query(
      `DELETE FROM ${this.db.table('discover_blocked_artists')} WHERE user_id = $1 AND artist_key = $2`,
      [userId, key],
    );
    return { name, removed: (result.rowCount ?? 0) > 0 };
  }

  async recordListen(userId: string, input: ListenInput): Promise<Record<string, unknown>> {
    const artist = cleanText(input.artist, 256);
    const key = artistKey(artist);
    if (!key) throw new BadRequestException('artist is required');
    const playedAt = listenTime(input.played_at);
    const playId = cleanText(input.play_id, 64);
    const trackId = cleanText(input.track_id, 256);
    const provider = trackId.startsWith('deezer-') ? 'deezer' : 'external';
    const title = cleanText(input.title, 512);
    const album = cleanText(input.album, 512);
    const genre = cleanText(input.genre, 256);
    const file = cleanText(input.file, 2048);
    const duration = Number.isFinite(Number(input.duration)) && input.duration !== '' && input.duration != null
      ? Math.max(0, Math.trunc(Number(input.duration))) : null;

    return this.db.transaction(async client => {
      if (playId) {
        const inserted = await client.query(
          `INSERT INTO ${this.db.table('discover_play_ids')} (user_id, play_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING play_id`,
          [userId, playId],
        );
        if (!inserted.rowCount) {
          const existing = await client.query(
            `SELECT name, plays, last_played FROM ${this.db.table('discover_artist_listens')} WHERE user_id = $1 AND artist_key = $2`,
            [userId, key],
          );
          return existing.rows[0] ?? { name: artist, plays: 0, last_played: playedAt.toISOString() };
        }
      }

      await client.query(
        `INSERT INTO ${this.db.table('discover_listens')}
         (id, user_id, provider, track_id, artist_key, listened_at, play_id, title, album, duration_seconds, genre, library_file)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [randomUUID(), userId, provider, trackId || 'unknown', key, playedAt, playId || null, title, album, duration, genre, file],
      );
      const result = await client.query<{ name: string; plays: number; last_played: Date }>(
        `INSERT INTO ${this.db.table('discover_artist_listens')} (user_id, artist_key, name, plays, last_played)
         VALUES ($1, $2, $3, 1, $4)
         ON CONFLICT (user_id, artist_key) DO UPDATE SET
           name = EXCLUDED.name,
           plays = discover_artist_listens.plays + 1,
           last_played = GREATEST(discover_artist_listens.last_played, EXCLUDED.last_played)
         RETURNING name, plays, last_played`,
        [userId, key, artist, playedAt],
      );
      const row = result.rows[0]!;
      return { name: row.name, plays: row.plays, last_played: row.last_played.toISOString() };
    });
  }

  async clearListens(userId: string): Promise<{ cleared: number }> {
    return this.db.transaction(async client => {
      const count = await client.query(
        `SELECT count(*)::int AS count FROM ${this.db.table('discover_artist_listens')} WHERE user_id = $1`,
        [userId],
      );
      await client.query(`DELETE FROM ${this.db.table('discover_listens')} WHERE user_id = $1`, [userId]);
      await client.query(`DELETE FROM ${this.db.table('discover_play_ids')} WHERE user_id = $1`, [userId]);
      await client.query(`DELETE FROM ${this.db.table('discover_artist_listens')} WHERE user_id = $1`, [userId]);
      return { cleared: Number(count.rows[0]?.count ?? 0) };
    });
  }
}
