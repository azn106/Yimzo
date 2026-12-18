import { describe, expect, it, vi } from 'vitest';
import type { SongDto } from '@yimsta/contracts';
import { InMemoryYimstaStore } from '@yimsta/db';
import {
  CatalogueDiscoveryService,
  InMemoryCatalogRepository,
  InMemoryPipelineRepository,
  CatalogService,
  PipelineService,
  extractVersionSignature,
  findBestCanonicalSongMatch,
  resolveCatalogueItemState,
  scoreCanonicalSongMatch,
} from '@yimsta/domain';

function makeSongDto(overrides: Partial<SongDto> = {}): SongDto {
  return {
    id: 1,
    libraryId: 1,
    artistId: 1,
    artist: 'Semisonic',
    artists: [{ id: 1, name: 'Semisonic' }],
    albumId: 1,
    album: 'Feeling Strangely Fine',
    title: 'Closing Time',
    duration: 274,
    variant: 'original',
    hasOriginal: true,
    hasInstrumental: true,
    hasVocal: true,
    separationStatus: 'completed',
    separationError: null,
    separationAttempts: 1,
    separationRequestedAt: null,
    separationCompletedAt: null,
    hasLrc: true,
    hasElrc: false,
    lrcOffsetMs: 0,
    elrcOffsetMs: 0,
    artworkUrl: '/api/songs/1/artwork',
    artistArtworkUrl: null,
    albumArtworkUrl: '/api/albums/1/artwork',
    year: 1998,
    trackNumber: 1,
    discNumber: 1,
    genre: 'Alternative Rock',
    isrc: 'USMC19841234',
    albumArtist: 'Semisonic',
    activeAssetVersion: 1,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Canonical music matching, version separation, and state model', () => {
  it('matches exact ISRC with confidence 100 and matches title + artist + duration', () => {
    const local = makeSongDto();

    const byIsrc = scoreCanonicalSongMatch(
      {
        title: 'Closing Time',
        artist: 'Semisonic',
        duration: 274,
        isrc: 'usmc-1984-1234',
      },
      local,
    );
    expect(byIsrc.matched).toBe(true);
    expect(byIsrc.confidence).toBe(100);

    const byMetadata = scoreCanonicalSongMatch(
      {
        title: 'Closing Time',
        artist: 'Semisonic',
        duration: 272,
      },
      makeSongDto({ isrc: null }),
    );
    expect(byMetadata.matched).toBe(true);
    expect(byMetadata.confidence).toBeGreaterThanOrEqual(85);
  });

  it('keeps distinct versions separate instead of collapsing remasters, live, remix, acoustic, or karaoke', () => {
    const studio = makeSongDto({ id: 10, title: 'Africa', artist: 'Toto', isrc: 'USSM18200123', duration: 295 });
    const remaster2018 = makeSongDto({ id: 11, title: 'Africa (2018 Remaster)', artist: 'Toto', isrc: null, duration: 295 });

    expect(extractVersionSignature('Africa (2018 Remaster)')).toMatchObject({
      category: 'remaster',
      remasterYear: 2018,
    });
    expect(extractVersionSignature('Africa (Live at Budokan)')).toMatchObject({ category: 'live' });
    expect(extractVersionSignature('Africa (Club Remix)')).toMatchObject({ category: 'remix' });
    expect(extractVersionSignature('Africa (Acoustic)')).toMatchObject({ category: 'acoustic' });
    expect(extractVersionSignature('Africa (Karaoke Version)')).toMatchObject({ category: 'karaoke' });

    expect(scoreCanonicalSongMatch({ title: 'Africa (2018 Remaster)', artist: 'Toto', duration: 295 }, studio).matched).toBe(false);
    expect(scoreCanonicalSongMatch({ title: 'Africa (2011 Remaster)', artist: 'Toto', duration: 295 }, remaster2018).matched).toBe(false);
    expect(scoreCanonicalSongMatch({ title: 'Africa (Live)', artist: 'Toto', duration: 295 }, studio).matched).toBe(false);
    expect(scoreCanonicalSongMatch({ title: 'Africa (Remix)', artist: 'Toto', duration: 295 }, studio).matched).toBe(false);
    expect(scoreCanonicalSongMatch({ title: 'Africa (Acoustic)', artist: 'Toto', duration: 295 }, studio).matched).toBe(false);
    expect(scoreCanonicalSongMatch({ title: 'Africa (Karaoke)', artist: 'Toto', duration: 295 }, studio).matched).toBe(false);
  });

  it('groups original, instrumental, and vocal stems under one canonical song across all lifecycle states', () => {
    expect(resolveCatalogueItemState({})).toBe('catalogue_only');
    expect(resolveCatalogueItemState({ libraryEntry: { id: 1 } })).toBe('added_to_library');
    expect(resolveCatalogueItemState({ downloadTrack: { status: 'queued' } })).toBe('download_queued');
    expect(resolveCatalogueItemState({ downloadTrack: { status: 'downloading' } })).toBe('downloading');
    expect(resolveCatalogueItemState({ downloadTrack: { status: 'processing' } })).toBe('processing');
    expect(resolveCatalogueItemState({ downloadTrack: { status: 'failed' } })).toBe('download_failed');
    expect(resolveCatalogueItemState({
      localSong: { hasOriginal: true, hasInstrumental: false, hasVocal: false, separationStatus: 'pending' },
    })).toBe('available_locally');
    expect(resolveCatalogueItemState({
      localSong: { hasOriginal: true, hasInstrumental: true, hasVocal: true, separationStatus: 'completed' },
    })).toBe('ready_for_playback');

    const songs = [
      makeSongDto({ id: 101, title: 'Blinding Lights', artist: 'The Weeknd' }),
      makeSongDto({ id: 102, title: 'Blinding Lights (Live)', artist: 'The Weeknd', hasOriginal: true, hasInstrumental: true, hasVocal: true }),
    ];
    const overridden = findBestCanonicalSongMatch(
      { title: 'Blinding Lights', artist: 'The Weeknd' },
      songs,
      102,
    );
    expect(overridden?.songId).toBe(102);
    expect(overridden?.reason).toMatch(/Manual user match/i);
  });
});

describe('CatalogueDiscoveryService provider integration, caching, match overrides, and duplicate prevention', () => {
  function createHarness(
    fetcher: (url: string) => Promise<any>,
    cacheOptions: {
      cacheTtlMs?: number;
      providerResponseCacheTtlMs?: number;
      providerResponseStaleTtlMs?: number;
      providerCache?: { get(key: string): Promise<string | null>; set(key: string, value: string, ttlSeconds: number): Promise<void> };
    } = {},
  ) {
    const store = new InMemoryYimstaStore();
    const catalogRepo = new InMemoryCatalogRepository(store);
    const pipelineRepo = new InMemoryPipelineRepository(store);
    const catalogService = new CatalogService(catalogRepo, '/tmp/yimly-test-artwork');
    const pipelineService = new PipelineService(pipelineRepo, {
      downloader: { primaryClient: 'tv_samsung', fallbackClient: 'web', usePoToken: false, maxRetries: 3, proxyUrl: null },
      lyricProviders: { providers: ['lrclib'], leadInMs: 0 },
    });

    const discovery = new CatalogueDiscoveryService(
      catalogRepo,
      catalogService,
      pipelineRepo,
      pipelineService,
      { fetcher, cacheTtlMs: cacheOptions.cacheTtlMs ?? 60_000, ...cacheOptions },
    );

    return { store, catalogRepo, pipelineRepo, catalogService, pipelineService, discovery };
  }

  it('shares successful provider responses across service instances through the shared cache', async () => {
    const shared = new Map<string, string>();
    let sharedTtlSeconds = 0;
    const providerCache = {
      get: async (key: string) => shared.get(key) ?? null,
      set: async (key: string, value: string, ttlSeconds: number) => {
        shared.set(key, value);
        sharedTtlSeconds = ttlSeconds;
      },
    };
    const firstFetcher = vi.fn(async () => ({
      data: [{
        id: 8801,
        title: 'Shared Cache Release',
        release_date: '2026-12-01',
        nb_tracks: 9,
        artist: { id: 880, name: 'Shared Cache Artist' },
        cover_big: 'https://cdn.example/shared-cache.jpg',
      }],
    }));
    const fx = createHarness(firstFetcher, { providerCache });
    const user = await storeUser(fx);
    const first = await fx.discovery.getLatestAlbums(user.id);
    expect(first.albums[0]?.title).toBe('Shared Cache Release');
    expect(firstFetcher).toHaveBeenCalledTimes(1);
    expect(shared.size).toBe(1);
    expect(sharedTtlSeconds).toBe(24 * 60 * 60 + 2 * 60);

    const secondFetcher = vi.fn(async () => { throw new Error('Deezer temporarily unavailable'); });
    const secondDiscovery = new CatalogueDiscoveryService(
      fx.catalogRepo,
      fx.catalogService,
      fx.pipelineRepo,
      fx.pipelineService,
      { fetcher: secondFetcher, providerCache },
    );
    const second = await secondDiscovery.getLatestAlbums(user.id);
    expect(second.albums[0]?.title).toBe('Shared Cache Release');
    expect(secondFetcher).not.toHaveBeenCalled();
  });

  it('continues discovery when the shared provider cache is unavailable', async () => {
    const providerCache = {
      get: async () => { throw new Error('Redis unavailable'); },
      set: async () => { throw new Error('Redis unavailable'); },
    };
    const fetcher = vi.fn(async () => ({
      data: [{
        id: 8802,
        title: 'Redis Offline Release',
        artist: { id: 881, name: 'Fallback Artist' },
        cover_big: 'https://cdn.example/fallback.jpg',
      }],
    }));
    const fx = createHarness(fetcher, { providerCache });
    const user = await storeUser(fx);

    await expect(fx.discovery.getLatestAlbums(user.id)).resolves.toMatchObject({
      albums: [expect.objectContaining({ title: 'Redis Offline Release' })],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent requests for the same external provider URLs', async () => {
    const fetcher = vi.fn(async (url: string) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (url.includes('/chart/0/tracks')) {
        return { data: [{ id: 5101, title: 'Concurrent Track', duration: 210, artist: { id: 51, name: 'Concurrent Artist' }, album: { id: 52, title: 'Concurrent Album' } }] };
      }
      return { data: [] };
    });
    const fx = createHarness(fetcher);
    const user = await storeUser(fx);

    const [first, second] = await Promise.all([
      fx.discovery.getDiscoveryHome(user.id),
      fx.discovery.getDiscoveryHome(user.id),
    ]);
