import { describe, expect, it, vi } from 'vitest';
import { DiscoverRecommendationsService } from './discover-recommendations.service.js';

function response(data: unknown): Response {
  return { ok: true, status: 200, json: async () => ({ data }) } as Response;
}

describe('DiscoverRecommendationsService', () => {
  it('ranks related artists by weighted library taste and excludes library and blocked artists', async () => {
    const db = {
      table: (name: string) => `"yimzo_native"."${name}"`,
      query: vi.fn(async (sql: string) => {
        if (sql.includes('discover_artist_listens')) return { rows: [{ name: 'Seed Artist', plays: 10, last_played: new Date() }] };
        if (sql.includes('discover_blocked_artists')) return { rows: [{ artist_key: 'blocked artist' }] };
        if (sql.includes('discover_deezer_artist_cache')) return { rows: [] };
        return { rows: [] };
      }),
    };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response([{ id: 1, name: 'Seed Artist' }]))
      .mockResolvedValueOnce(response([
        { id: 2, name: 'Suggested Artist', nb_fan: 100, picture_xl: 'https://img.test/2.jpg' },
        { id: 3, name: 'Blocked Artist', nb_fan: 999 },
        { id: 4, name: 'Seed Artist', nb_fan: 999 },
      ]));
    const service = new DiscoverRecommendationsService(db as never, fetcher);
    const result = await service.recommend('user-1', [{ name: 'Seed Artist', tracks: 4, liked: 2 }]);
    expect(result.seeds).toEqual(['Seed Artist']);
    expect(result.artists).toEqual([expect.objectContaining({
      name: 'Suggested Artist', deezer_id: '2', fans: 100,
      picture_url: 'https://img.test/2.jpg', because: ['Seed Artist'],
    })]);
    expect(result.partial).toBe(false);
  });

  it('returns an empty non-partial answer when the library has no usable seeds', async () => {
    const db = { table: (name: string) => name, query: vi.fn().mockResolvedValue({ rows: [] }) };
    const result = await new DiscoverRecommendationsService(db as never, vi.fn()).recommend('user-1', []);
    expect(result).toEqual({ artists: [], seeds: [], partial: false });
  });

  it('resolves only an exact Deezer artist name and chooses the most popular namesake', async () => {
    const db = { table: (name: string) => name, query: vi.fn(async () => ({ rows: [] })) };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response([
        { id: 10, name: 'Seed Artist', nb_fan: 12 },
        { id: 11, name: 'Seed Artist', nb_fan: 900 },
        { id: 12, name: 'Seed Artist Tribute', nb_fan: 5000 },
      ]))
      .mockResolvedValueOnce(response([{ id: 20, name: 'Suggested Artist', nb_fan: 50 }]));
    const result = await new DiscoverRecommendationsService(db as never, fetcher)
      .recommend('user-1', [{ name: 'Seed Artist', tracks: 1 }]);
    expect(String(fetcher.mock.calls[1]?.[0])).toContain('/artist/11/related');
    expect(result.artists).toEqual([expect.objectContaining({ name: 'Suggested Artist' })]);
    expect(result.partial).toBe(false);
  });

  it('marks recommendations partial when Deezer refuses an artist lookup', async () => {
    const db = { table: (name: string) => name, query: vi.fn(async () => ({ rows: [] })) };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true, status: 200, json: async () => ({ error: { code: 4, message: 'Quota limit exceeded' } }),
    } as Response);
    const result = await new DiscoverRecommendationsService(db as never, fetcher)
      .recommend('user-1', [{ name: 'Seed Artist', tracks: 1 }]);
    expect(result.artists).toEqual([]);
    expect(result.partial).toBe(true);
  });
});
