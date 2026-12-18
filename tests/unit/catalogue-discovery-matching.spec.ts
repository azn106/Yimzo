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
    expect(sharedTtlSeconds).toBe(26 * 60 * 60);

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

    expect(first.trendingTracks[0]?.title).toBe('Concurrent Track');
    expect(second.trendingTracks[0]?.title).toBe('Concurrent Track');
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('serves a previously successful provider response when the provider later fails', async () => {
    let failProvider = false;
    const fetcher = vi.fn(async (url: string) => {
      if (failProvider) throw new Error('provider timeout');
      if (url.includes('/chart/0/tracks')) {
        return { data: [{ id: 5201, title: 'Stale Track', duration: 220, artist: { id: 61, name: 'Stale Artist' }, album: { id: 62, title: 'Stale Album' } }] };
      }
      return { data: [] };
    });
    const fx = createHarness(fetcher, {
      cacheTtlMs: 1,
      providerResponseCacheTtlMs: 1,
      providerResponseStaleTtlMs: 10_000,
    });
    const user = await storeUser(fx);

    const first = await fx.discovery.getDiscoveryHome(user.id);
    expect(first.trendingTracks[0]?.title).toBe('Stale Track');

    await new Promise((resolve) => setTimeout(resolve, 5));
    failProvider = true;
    const second = await fx.discovery.getDiscoveryHome(user.id);

    expect(second.trendingTracks[0]?.title).toBe('Stale Track');
  });

  it('caches discovery home responses and strips insecure artwork URLs', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('api.deezer.com/chart')) {
        return {
          data: [
            {
              id: 5001,
              title: 'Get Lucky',
              duration: 248,
              isrc: 'USQX91300108',
              artist: { id: 27, name: 'Daft Punk' },
              album: {
                id: 302,
                title: 'Random Access Memories',
                cover_big: 'http://cdn-images.dzcdn.net/images/cover/abc/500x500.jpg',
              },
            },
          ],
        };
      }
      return { data: [] };
    });

    const fx = createHarness(fetcher);
    const user = await storeUser(fx);

    const first = await fx.discovery.getDiscoveryHome(user.id);
    expect(first.trendingTracks.length).toBeGreaterThan(0);
    expect(first.trendingTracks[0].title).toBe('Get Lucky');
    expect(first.trendingTracks[0].artworkUrl).toBe('https://cdn-images.dzcdn.net/images/cover/abc/500x500.jpg');

    const second = await fx.discovery.getDiscoveryHome(user.id);
    expect(second.trendingTracks.length).toBeGreaterThan(0);
    expect(fetcher).toHaveBeenCalledTimes(4); // 4 chart endpoints requested in parallel
  });

  it('recommends external artists from the signed-in user recent 50 listens, ranks shared seeds, and excludes listened or blocked artists', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/search/artist?')) {
        const name = new URL(url).searchParams.get('q') ?? '';
        return { data: [{ id: name === 'Alpha' ? 101 : 102, name }] };
      }
      if (url.includes('/artist/101/related')) {
        return { data: [
          { id: 201, name: 'Shared Discovery Artist', nb_fan: 9000 },
          { id: 202, name: 'Blocked Discovery Artist', nb_fan: 5000 },
          { id: 101, name: 'Alpha', nb_fan: 10000 },
        ] };
      }
      if (url.includes('/artist/102/related')) {
        return { data: [
          { id: 201, name: 'Shared Discovery Artist', nb_fan: 9000 },
          { id: 203, name: 'Beta Adjacent Artist', nb_fan: 4000 },
        ] };
      }
      return { data: [] };
    });
    const fx = createHarness(fetcher);
    const user = await storeUser(fx);
    const now = Date.now();
    const listens = [
      { artist: 'Alpha', title: 'Alpha Track One', ageDays: 0 },
      { artist: 'Alpha', title: 'Alpha Track Two', ageDays: 1 },
      { artist: 'Beta', title: 'Beta Track', ageDays: 2 },
    ];
    for (const [index, listen] of listens.entries()) {
      await fx.catalogRepo.recordListenEvent!({
        id: 'recommendation-play-' + index,
        userId: user.id,
        songId: null,
        title: listen.title,
        artist: listen.artist,
        album: null,
        genre: null,
        durationSeconds: 45,
        playedAt: new Date(now - listen.ageDays * 86_400_000),
      });
    }

    const result = await fx.discovery.getRecommendedArtists(user.id, {
      blockedArtists: new Set(['blocked discovery artist']),
      limit: 12,
    });
    expect(result.basedOn).toBe(3);
    expect(result.artists.map((artist) => artist.title)).toEqual([
      'Shared Discovery Artist',
      'Beta Adjacent Artist',
    ]);
    expect(result.artists.every((artist) => artist.provider === 'deezer' && artist.type === 'artist')).toBe(true);

    const callsAfterFirst = fetcher.mock.calls.length;
    const second = await fx.discovery.getRecommendedArtists(user.id, {
      blockedArtists: new Set(['blocked discovery artist']),
      limit: 12,
    });
    expect(second.artists.map((artist) => artist.externalId)).toEqual(
      result.artists.map((artist) => artist.externalId),
    );
    expect(fetcher).toHaveBeenCalledTimes(callsAfterFirst);
  });

  it('loads latest albums from the external releases catalogue and caches provider data', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/editorial/0/releases')) {
        return {
          data: [{
            id: 8801,
            title: 'New Release',
            release_date: '2026-12-01',
            nb_tracks: 10,
            artist: { id: 880, name: 'New Artist', picture_big: 'https://cdn.example/new-artist.jpg' },
            cover_big: 'https://cdn.example/new-release.jpg',
            link: 'https://www.deezer.com/album/8801',
          }],
        };
      }
      return { data: [] };
    });
    const fx = createHarness(fetcher);
    const user = await storeUser(fx);

    const first = await fx.discovery.getLatestAlbums(user.id);
    expect(first.albums).toHaveLength(1);
    expect(first.albums[0]).toMatchObject({
      provider: 'deezer',
      type: 'album',
      externalId: '8801',
      title: 'New Release',
      artist: 'New Artist',
    });

    const second = await fx.discovery.getLatestAlbums(user.id);
    expect(second.albums[0].externalId).toBe('8801');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('skips/reuses already-local tracks and queues only missing tracks in downloadMissingCollectionTracks', async () => {
    const fetcher = vi.fn(async () => ({}));
    const fx = createHarness(fetcher);
    const user = await storeUser(fx);
    const lib = await fx.catalogRepo.createLibrary('Music', '/tmp/music');
    const artist = await fx.catalogRepo.getOrCreateArtist('Queen');
    const album = await fx.catalogRepo.getOrCreateAlbum({ artistId: artist.id, title: 'Jazz' });

    const fs = await import('node:fs');
    fs.mkdirSync('/tmp/music/Queen', { recursive: true });
    const existingAudio = '/tmp/music/Queen/DontStopMeNow.mp3';
    fs.writeFileSync(existingAudio, Buffer.from('mp3'));

    const existingSong = await fx.catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: album.id,
      title: "Don't Stop Me Now",
      normalizedTitle: "don't stop me now",
      audioPath: existingAudio,
      duration: 209,
      fileSize: 3,
      format: 'mp3',
      isrc: 'GBUM71029604',
    });

    const result = await fx.discovery.downloadMissingCollectionTracks({
      userId: user.id,
      defaultLibraryId: lib.id,
      input: {
        collectionType: 'album',
        provider: 'deezer',
        externalId: 'album-jazz',
        title: 'Jazz',
        artist: 'Queen',
        createLocalPlaylist: false,
        saveCollectionToLibrary: true,
        tracks: [
          {
            provider: 'deezer',
            externalId: 'track-1',
            title: "Don't Stop Me Now",
            artist: 'Queen',
            duration: 209,
            isrc: 'GBUM71029604',
          },
          {
            provider: 'deezer',
            externalId: 'track-2',
            title: 'Bicycle Race',
            artist: 'Queen',
            duration: 181,
          },
        ],
      },
    });

    expect(result.reusedLocalSongIds).toEqual([existingSong.id]);
    expect(result.queuedCount).toBe(1);
    expect(result.tracks.find((t) => t.title === "Don't Stop Me Now")?.action).toBe('reused_local');
    expect(result.tracks.find((t) => t.title === 'Bicycle Race')?.action).toBe('queued');
    expect(result.jobId).toBeTruthy();

    const saved = await fx.catalogRepo.upsertLibraryEntry({
      userId: user.id,
      entryType: 'song',
      provider: 'deezer',
      externalId: 'ext-override',
      title: 'Manual Relink Track',
      artist: 'Queen',
      duration: 200,
    });
    const updated = await fx.catalogRepo.setLibraryEntryMatchOverride(user.id, saved.id, existingSong.id, 100);
    expect(updated?.manualOverrideSongId).toBe(existingSong.id);

    const entriesWithState = await fx.discovery.listLibraryEntriesWithState(user.id);
    const linked = entriesWithState.find((entry) => entry.id === saved.id);
    expect(linked?.localSong?.id).toBe(existingSong.id);
    expect(linked?.matchConfidence).toBe(100);
    expect(['available_locally', 'ready_for_playback']).toContain(linked?.state);

    fs.rmSync('/tmp/music/Queen', { recursive: true, force: true });
  });

  it('persists external favourites independently per user and upserts by provider identity', async () => {
    const fx = createHarness(vi.fn(async () => ({})));
    const firstUser = await storeUser(fx);
    const { InMemoryUserRepository } = await import('@yimsta/domain');
    const secondUser = await new InMemoryUserRepository(fx.store).createUser({
      username: 'another-discovery-tester',
      passwordHash: 'hash',
      role: 'user',
    });

    const favourite = {
      provider: 'deezer',
      externalId: 'external-track-42',
      title: 'External Track',
      artist: 'External Artist',
      album: 'External Album',
      artworkUrl: 'https://cdn.example/cover.jpg',
      duration: 214,
      externalUrl: 'https://www.deezer.com/track/42',
      metadataJson: null,
    };
    await fx.catalogRepo.upsertExternalFavorite({ userId: firstUser.id, ...favourite });
    await fx.catalogRepo.upsertExternalFavorite({
      userId: firstUser.id,
      ...favourite,
      title: 'External Track (Updated)',
    });

    const firstRows = await fx.catalogRepo.listExternalFavorites(firstUser.id);
    expect(firstRows).toHaveLength(1);
    expect(firstRows[0].title).toBe('External Track (Updated)');
    expect(await fx.catalogRepo.listExternalFavorites(secondUser.id)).toEqual([]);

    expect(await fx.catalogRepo.removeExternalFavorite(firstUser.id, 'deezer', 'external-track-42')).toBe(true);
    expect(await fx.catalogRepo.listExternalFavorites(firstUser.id)).toEqual([]);
    expect(await fx.catalogRepo.removeExternalFavorite(firstUser.id, 'deezer', 'external-track-42')).toBe(false);
  });


  it('persists the selected playlist target on external tracks queued for download', async () => {
    const fx = createHarness(vi.fn(async () => ({})));
    const user = await storeUser(fx);
    const library = await fx.catalogRepo.createLibrary('Music', '/tmp/music-playlist-target');
    const playlist = await fx.catalogRepo.createPlaylist(user.id, 'Road Trip');

    const result = await fx.discovery.downloadMissingCollectionTracks({
      userId: user.id,
      defaultLibraryId: library.id,
      input: {
        collectionType: 'song',
        provider: 'deezer',
        externalId: 'external-road-track',
        title: 'Road Track',
        artist: 'Road Artist',
        saveCollectionToLibrary: true,
        createLocalPlaylist: false,
        targetPlaylistId: playlist.id,
        tracks: [{
          provider: 'deezer',
          externalId: 'external-road-track',
          title: 'Road Track',
          artist: 'Road Artist',
          duration: 190,
        }],
      },
    });

    expect(result.queuedCount).toBe(1);
    expect(result.jobId).toBeTruthy();
    const job = await fx.pipelineRepo.findDownloadJob(result.jobId!);
    expect(job?.tracks).toHaveLength(1);
    expect(job?.tracks[0].metadata).toMatchObject({
      targetPlaylistId: playlist.id,
      externalProvider: 'deezer',
      externalId: 'external-road-track',
    });
  });

});

async function storeUser(fx: { store: InMemoryYimstaStore }) {
  const { InMemoryUserRepository } = await import('@yimsta/domain');
  const userRepo = new InMemoryUserRepository(fx.store);
  return userRepo.createUser({
    username: 'discovery-tester',
    passwordHash: 'hash',
    role: 'admin',
  });
}
