import { describe, expect, it, vi } from 'vitest';
import { DiscoverDeezerCollectionsService } from './discover-deezer-collections.service.js';
function response(data: unknown): Response { return { ok: true, status: 200, json: async () => ({ data }) } as Response; }
describe('DiscoverDeezerCollectionsService', () => {
  it('builds Deezer album and editorial playlist shelves and excludes owned albums', async () => {
    const db = { table: (name: string) => `"yimzo_native"."${name}"`,
      query: vi.fn(async (sql: string) => sql.includes('discover_deezer_collection_cache') ? { rows: [] }
        : sql.includes('SELECT payload') ? { rows: [{ payload: { deezer_id: '2', related: [] } }] } : { rows: [] }) };
    const recommendations = { recommend: vi.fn().mockResolvedValue({ seeds: [],
      artists: [{ name: 'Similar Artist', deezer_id: '2', because: ['Library Artist'] }], partial: false }) };
    const fetcher = vi.fn<typeof fetch>(async input => {
      if (String(input).includes('/albums?')) return response([
        { id: 10, title: 'Owned Release', record_type: 'album', fans: 100, release_date: '2020-01-01', cover_xl: 'https://img.test/a.jpg' },
        { id: 11, title: 'New Release', record_type: 'album', fans: 80, release_date: '2021-01-01', cover_xl: 'https://img.test/b.jpg' },
      ]);
      return response([
        { id: 20, title: '100% Similar Artist', link: 'https://deezer.test/playlist/20',
          user: { name: 'Deezer Artist Editor' }, picture_xl: 'https://img.test/p.jpg' },
      ]);
    });
    const service = new DiscoverDeezerCollectionsService(db as never, recommendations as never, fetcher);
    const result = await service.collections('user-1', [{ name: 'Library Artist' }],
      [{ artist: 'Similar Artist', title: 'Owned Release' }], []);
    expect(result.albums).toEqual([expect.objectContaining({ name: 'New Release', source: 'deezer', reason: 'similar' })]);
    expect(result.playlists).toEqual([expect.objectContaining({ name: '100% Similar Artist', reason: 'essentials', deezer_playlist_id: '20' })]);
    expect(result.more_albums).toEqual([]);
    expect(result.partial).toBe(false);
  });
  it('follows the complete Deezer discography pagination without an arbitrary page cap', async () => {
    const db = { table: (name: string) => name,
      query: vi.fn(async (sql: string) => sql.includes('discover_deezer_collection_cache') ? { rows: [] }
        : sql.includes('SELECT payload') ? { rows: [{ payload: { deezer_id: '2' } }] } : { rows: [] }) };
    const recommendations = { recommend: vi.fn().mockResolvedValue({ seeds: ['Seed Artist'],
      artists: [], partial: false }) };
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input));
      const offset = Number(url.searchParams.get('index') ?? 0);
      const page = Math.floor(offset / 100);
      const next = page < 30 ? `https://api.deezer.com/artist/2/albums?limit=100&index=${offset + 100}` : undefined;
      return { ok: true, status: 200, json: async () => ({ data: [{ id: 1000 + page, title: `Release ${page}`, record_type: 'album' }], ...(next ? { next } : {}) }) } as Response;
    });
    const service = new DiscoverDeezerCollectionsService(db as never, recommendations as never, fetcher);
    const result = await service.collections('u', [{ name: 'Seed Artist' }], [], []);
    expect(fetcher).toHaveBeenCalledTimes(31);
    expect(result.more_albums).toHaveLength(2);
    expect(result.partial).toBe(false);
  });
  it('keeps Deezer requests within the 40-per-5-second provider budget', async () => {
    vi.useFakeTimers();
    try {
      const db = { table: (name: string) => name, query: vi.fn(async () => ({ rows: [] })) };
      const recommendations = { recommend: vi.fn().mockResolvedValue({ seeds: [], artists: [], partial: false }) };
      const fetcher = vi.fn<typeof fetch>(async () => response([]));
      const service = new DiscoverDeezerCollectionsService(db as never, recommendations as never, fetcher);
      const requests = Array.from({ length: 41 }, (_, index) =>
        (service as unknown as { read(url: string): Promise<unknown> }).read(`https://api.deezer.com/test/${index}`));
      await Promise.resolve();
      expect(fetcher).toHaveBeenCalledTimes(40);
      await vi.advanceTimersByTimeAsync(5_000);
      await Promise.all(requests);
      expect(fetcher).toHaveBeenCalledTimes(41);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects similarly named playlists from non-editorial owners', async () => {
    const db = { table: (name: string) => name,
      query: vi.fn(async (sql: string) => sql.includes('discover_deezer_collection_cache') ? { rows: [] }
        : sql.includes('SELECT payload') ? { rows: [{ payload: {} }] } : { rows: [] }) };
    const recommendations = { recommend: vi.fn().mockResolvedValue({ seeds: [],
      artists: [{ name: 'Similar Artist', deezer_id: '2', because: [] }], partial: false }) };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response([
      { id: 1, title: '100% Similar Artist', user: { name: 'Fan' } },
    ]));
    const result = await new DiscoverDeezerCollectionsService(db as never, recommendations as never, fetcher)
      .collections('u', [], [], []);
    expect(result.playlists).toEqual([]);
    expect(result.partial).toBe(false);
  });
});
