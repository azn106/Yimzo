import { describe, expect, it, vi } from 'vitest';
import { DiscoverSpotifyCollectionsService } from './discover-spotify-collections.service.js';

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body, text: async () => '' } as Response;
}
function spotifyItem(kind: string, data: Record<string, unknown>) {
  return { item: { __typename: kind, data } };
}
function spotifySearch(query: string): unknown {
  const isSeed = query === 'Seed Artist';
  const albums = isSeed
    ? [
        { id: 'seed-single', name: 'Seed Single', type: 'SINGLE', artists: ['Seed Artist'] },
        { id: 'seed-album', name: 'Seed Album', type: 'ALBUM', artists: ['Seed Artist'] },
      ]
    : [
        { id: 'similar-deluxe', name: 'New Record (Deluxe Edition)', type: 'ALBUM', artists: ['Similar Artist'] },
        { id: 'similar-ep', name: 'Other Release', type: 'EP', artists: ['Similar Artist'] },
      ];
  const playlists = isSeed
    ? [{ id: 'radio-seed', name: 'Seed Artist Radio', owner: 'Spotify' }]
    : [{ id: 'this-is-similar', name: 'This Is Similar Artist', owner: 'Spotify' }];
  const items = [
    ...albums.map(a => spotifyItem('AlbumResponseWrapper', {
      uri: 'spotify:album:' + a.id, name: a.name, type: a.type,
      artists: { items: a.artists.map(name => ({ profile: { name } })) },
      date: { year: '2024' }, coverArt: { sources: [{ url: 'https://img.test/' + a.id, width: 640 }] },
    })),
    ...playlists.map(p => spotifyItem('PlaylistResponseWrapper', {
      uri: 'spotify:playlist:' + p.id, name: p.name, ownerV2: { data: { name: p.owner } },
      images: { items: [{ sources: [{ url: 'https://img.test/' + p.id, width: 640 }] }] },
    })),
    ...(!isSeed ? [spotifyItem('ArtistResponseWrapper', {
      uri: 'spotify:artist:artist-similar', profile: { name: 'Similar Artist' }, visuals: { avatarImage: { sources: [] } },
    })] : []),
  ];
  return { data: { searchV2: { topResultsV2: { itemsV2: items } } } };
}
function setup(options: { deezer?: unknown; cachedMatch?: Record<string, unknown> } = {}) {
  const calls: string[] = [];
  const db = {
    table: (name: string) => '"yimzo_native".' + name,
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push(sql);
      if (sql.includes('SELECT payload, fetched_at')) return { rows: [] };
      if (sql.includes('SELECT deezer_album_id')) return { rows: options.cachedMatch ? [options.cachedMatch] : [] };
      return { rows: [] };
    }),
  };
  const recommendations = { recommend: vi.fn().mockResolvedValue({
    seeds: ['Seed Artist'], artists: [{ name: 'Similar Artist', because: ['Seed Artist'] }], partial: false,
  }) };
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.includes('/embed/artist/')) {
      return { ok: true, status: 200, text: async () => '<script id="__NEXT_DATA__">{"props":{"pageProps":{"state":{"settings":{"session":{"accessToken":"token","accessTokenExpirationTimestampMs":9999999999999}}}}}}</script>' } as Response;
    }
    if (url.includes('api-partner.spotify.com')) {
      const params = new URL(url).searchParams;
      const vars = JSON.parse(params.get('variables') ?? '{}') as { query: string };
      return jsonResponse(spotifySearch(vars.query));
    }
    if (url.includes('api.deezer.com')) return jsonResponse(options.deezer ?? { data: [
      { id: 901, title: 'New Record', artist: { id: 77, name: 'Similar Artist' }, cover_xl: 'https://img.test/deezer' },
    ] });
    throw new Error('Unexpected URL ' + url);
  });
  return { service: new DiscoverSpotifyCollectionsService(db as never, recommendations as never, fetcher),
    db, fetcher, calls };
}

describe('DiscoverSpotifyCollectionsService', () => {
  it('selects seed albums and Radio, suggested albums and This Is, then maps exact Deezer matches', async () => {
    const { service } = setup();
    const result = await service.spotifyCollections('user-1', [{ name: 'Seed Artist' }], [], [], []);
    expect(result.albums).toEqual([expect.objectContaining({
      name: 'New Record (Deluxe Edition)', source: 'deezer', deezer_album_id: '901',
    })]);
    expect(result.more_albums).toHaveLength(2);
    expect(result.more_albums[0]).toEqual(expect.objectContaining({ name: 'Seed Album', source: 'spotify' }));
    expect(result.more_albums[1]).toEqual(expect.objectContaining({ name: 'Seed Single', source: 'spotify' }));
    expect(result.playlists).toEqual([expect.objectContaining({
      name: 'This Is Similar Artist', reason: 'this_is', source: 'spotify',
    })]);
    expect(result.partial).toBe(false);
  });

  it('rejects a near title match and keeps the album on Spotify', async () => {
    const { service } = setup({ deezer: { data: [
      { id: 902, title: 'New Record Live', artist: { id: 77, name: 'Similar Artist' } },
    ] } });
    const result = await service.spotifyCollections('user-1', [{ name: 'Seed Artist' }], [], [], []);
    expect(result.albums[0]).toEqual(expect.objectContaining({ source: 'spotify', name: 'New Record (Deluxe Edition)' }));
    expect(result.partial).toBe(false);
  });

  it('uses a fresh cached Deezer match without making a Deezer request', async () => {
    const { service, fetcher } = setup({ cachedMatch: {
      deezer_album_id: '903', deezer_artist_id: '77', cover_url: 'https://img.test/cached', fetched_at: new Date(),
    } });
    const result = await service.spotifyCollections('user-1', [{ name: 'Seed Artist' }], [], [], []);
    expect(result.albums[0]).toEqual(expect.objectContaining({ source: 'deezer', deezer_album_id: '903' }));
    expect(fetcher.mock.calls.some(call => String(call[0]).includes('api.deezer.com'))).toBe(false);
  });

  it('retains a stale successful match when Deezer is unavailable', async () => {
    const { service, fetcher } = setup({ cachedMatch: {
      deezer_album_id: '904', deezer_artist_id: '78', cover_url: 'https://img.test/stale',
      fetched_at: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
    } });
    fetcher.mockImplementation(async input => {
      if (String(input).includes('api.deezer.com')) return { ok: false, status: 503 } as Response;
      const url = String(input);
      if (url.includes('/embed/artist/')) return { ok: true, status: 200, text: async () => '<script id="__NEXT_DATA__">{"props":{"pageProps":{"state":{"settings":{"session":{"accessToken":"token","accessTokenExpirationTimestampMs":9999999999999}}}}}}</script>' } as Response;
      const vars = JSON.parse(new URL(url).searchParams.get('variables') ?? '{}') as { query: string };
      return jsonResponse(spotifySearch(vars.query));
    });
    const result = await service.spotifyCollections('user-1', [{ name: 'Seed Artist' }], [], [], []);
    expect(result.albums[0]).toEqual(expect.objectContaining({ source: 'deezer', deezer_album_id: '904' }));
    expect(result.partial).toBe(true);
  });
});
