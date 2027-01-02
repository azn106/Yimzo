import { describe, expect, it, vi } from 'vitest';
import { LibraryService } from './library.service.js';
import { YimzoDatabase } from '../database/yimzo-database.service.js';

describe('LibraryService', () => {
  it('returns persisted catalogue counts and recently added albums', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ track_count: '18', album_count: '4', artist_count: '3', size: '987654' }] })
      .mockResolvedValueOnce({ rows: [{ artist: 'Artist', title: 'Album', year: '2024', added: new Date('2026-12-30T00:00:00Z'), track_count: '5', cover_url: 'https://cdn.test/cover.jpg' }] });
    const service = new LibraryService({ query } as unknown as YimzoDatabase);
    await expect(service.summary()).resolves.toEqual({
      track_count: 18, album_count: 4, artist_count: 3, size: 987654,
      recent_albums: [{ artist: 'Artist', title: 'Album', year: '2024', added: 1798588800, track_count: 5, cover_url: 'https://cdn.test/cover.jpg' }],
    });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('returns real zero counts and an empty recent list for an empty native catalogue', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ track_count: '0', album_count: '0', artist_count: '0', size: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(new LibraryService({ query } as unknown as YimzoDatabase).summary()).resolves.toEqual({
      track_count: 0, album_count: 0, artist_count: 0, size: 0, recent_albums: [],
    });
  });
});
