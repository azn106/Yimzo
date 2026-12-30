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

  it('returns the first perfect canonical match without scanning past an equal-confidence match', () => {
    const first = makeSongDto({ id: 201 });
    const second = makeSongDto({ id: 202 });

    const match = findBestCanonicalSongMatch(
      {
        title: 'Closing Time',
        artist: 'Semisonic',
        duration: 274,
        isrc: 'USMC19841234',
      },
      [first, second],
    );

    expect(match?.songId).toBe(first.id);
    expect(match?.confidence).toBe(100);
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
  function createHarness(fetcher: (url: string) => Promise<any>, youtubeMusicFetcher?: typeof fetch) {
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
      { fetcher, youtubeMusicFetcher, cacheTtlMs: 60_000 },
    );

    return { store, catalogRepo, pipelineRepo, catalogService, pipelineService, discovery };
  }

  it('implements Deezer Finder artist, album, discography, and track-count contracts', async () => {
    const calls: string[] = [];
    const providerFetcher = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith('/artist/42')) return {
        id: 42, name: 'Example Artist', nb_fan: 1234, nb_album: 2,
        picture_big: 'https://img.example/artist.jpg', link: 'https://www.deezer.com/artist/42',
      };
      if (url.includes('/artist/42/albums')) return { data: [
        { id: 71, title: 'First Album', nb_tracks: 10, artist: { name: 'Example Artist' }, cover_big: 'https://img.example/album.jpg' },
      ] };
      if (url.includes('/artist/42/related')) return { data: [
        { id: 43, name: 'Related Artist', nb_fan: 50, picture_big: 'https://img.example/related.jpg' },
      ] };
      if (url.includes('/search/track')) return { data: [
        { id: 81, title: 'Example Song', artist: { id: 42, name: 'Example Artist' }, album: { title: 'First Album', cover_big: 'https://img.example/album.jpg' }, duration: 180 },
        { id: 82, title: 'Other Artist Song', artist: { id: 99, name: 'Other Artist' }, album: { title: 'Other Album' }, duration: 180 },
      ] };
      if (url.endsWith('/album/71')) return {
        id: 71, title: 'First Album', nb_tracks: 1, fans: 99, upc: '123',
        artist: { id: 42, name: 'Example Artist' }, cover_big: 'https://img.example/album.jpg',
        tracks: { data: [{ id: 81, title: 'Example Song', artist: { id: 42, name: 'Example Artist' }, duration: 180 }] },
      };
      if (url.endsWith('/album/71') || url.endsWith('/album/72')) return { id: 71, nb_tracks: 1 };
      throw new Error('Unexpected Deezer request: ' + url);
    });
    const fx = createHarness(providerFetcher);
    const artist = await fx.discovery.finderArtist('42', 'en');
    expect(artist).toMatchObject({ title: 'Example Artist', fans: 1234, album_count: 2 });
    expect(artist.related_artists).toHaveLength(1);
    expect(artist.albums).toHaveLength(1);

    const songs = await fx.discovery.finderArtistSongs('42', 'Example Artist');
    expect(songs.songs.map((row) => row.externalId)).toEqual(['81']);
    expect(songs.albums).toEqual([]);
    expect(songs.artists).toEqual([]);

    const albums = await fx.discovery.finderArtistAlbums('42');
    expect(albums).toMatchObject([{ title: 'First Album', track_count: 10 }]);
    const album = await fx.discovery.finderAlbum('71');
    expect(album).toMatchObject({ title: 'First Album', upc: '123' });
    expect(album.tracks).toHaveLength(1);
    expect(await fx.discovery.finderAlbumTrackCounts(['71', 'not-an-id'])).toEqual({ '71': 1 });
    expect(calls.some((url) => url.includes('/artist/42/related'))).toBe(true);
  });

  it('builds Downtify buy links with an exact iTunes match and honest store-search fallbacks', async () => {
    const providerFetcher = vi.fn(async (url: string) => {
      if (url.startsWith('https://itunes.apple.com/search?')) {
        return { results: [{
          wrapperType: 'track',
          kind: 'song',
          artistName: 'Example Artist',
          trackName: 'Example Song',
          trackViewUrl: 'https://music.apple.com/us/album/example-song/123?i=456',
          trackPrice: 1.29,
          currency: 'USD',
        }] };
      }
      throw new Error('Unexpected provider request: ' + url);
    });
    const fx = createHarness(providerFetcher);
    const result = await fx.discovery.findFinderBuyLinks('Example Artist', 'Example Song', '', 'us');
    expect(result).toMatchObject({
      kind: 'track',
      query: 'Example Artist Example Song',
    });
    expect(result.links).toEqual([
      expect.objectContaining({
        store: 'itunes',
        match: true,
        url: 'https://music.apple.com/us/album/example-song/123?i=456',
        price: 1.29,
        currency: 'USD',
      }),
      expect.objectContaining({ store: 'bandcamp', match: false }),
      expect.objectContaining({ store: 'qobuz', match: false }),
    ]);
  });

  it('does not treat partial artist or title matches as a purchased-item match', async () => {
    const providerFetcher = vi.fn(async (url: string) => {
      if (url.startsWith('https://itunes.apple.com/search?')) {
        return { results: [{
          wrapperType: 'track',
          kind: 'song',
          artistName: 'Example Artist featuring Someone Else',
          trackName: 'Example Song (Live)',
          trackViewUrl: 'https://music.apple.com/us/album/example-song-live/123?i=456',
          trackPrice: 1.29,
          currency: 'USD',
        }] };
      }
      throw new Error('Unexpected provider request: ' + url);
    });
    const fx = createHarness(providerFetcher);
    const result = await fx.discovery.findFinderBuyLinks('Example Artist', 'Example Song', '', 'US');
    expect(result.links[0]).toMatchObject({
      store: 'itunes',
      match: false,
      price: null,
      currency: '',
      url: 'https://music.apple.com/us/search?term=Example+Artist+Example+Song',
    });
  });

  it('resolves Deezer track, album, playlist, and artist URLs into Downtify detail payloads', async () => {
    const providerFetcher = vi.fn(async (url: string) => {
      if (url.endsWith('/track/111')) return {
        id: 111, title: 'Harbor Lights', artist: { id: 42, name: 'Kenji Aoki' },
        album: { title: 'Glass Harbor', cover_big: 'https://img.example/cover.jpg' },
        duration: 210, link: 'https://www.deezer.com/track/111',
      };
      if (url.endsWith('/album/222')) return {
        id: 222, title: 'Glass Harbor', artist: { id: 42, name: 'Kenji Aoki' },
        cover_big: 'https://img.example/cover.jpg',
        tracks: { data: [{ id: 111, title: 'Harbor Lights', artist: { id: 42, name: 'Kenji Aoki' }, duration: 210 }] },
      };
      if (url.endsWith('/playlist/333')) return {
        id: 333, title: 'Weekend Coastline', picture_big: 'https://img.example/playlist.jpg',
        tracks: { data: [{ id: 111, title: 'Harbor Lights', artist: { id: 42, name: 'Kenji Aoki' }, duration: 210 }] },
      };
      if (url.endsWith('/artist/444')) return {
        id: 444, name: 'Kenji Aoki', nb_fan: 100, nb_album: 1,
        picture_big: 'https://img.example/artist.jpg',
      };
      if (url.includes('/artist/444/albums')) return { data: [
        { id: 222, title: 'Glass Harbor', artist: { name: 'Kenji Aoki' }, cover_big: 'https://img.example/cover.jpg' },
      ] };
      if (url.includes('/artist/444/related')) return { data: [] };
      throw new Error('Unexpected URL ' + url);
    });
    const fx = createHarness(providerFetcher);
    const track = await fx.discovery.resolveFinderUrl('https://www.deezer.com/track/111') as any;
    expect(track).toMatchObject({ kind: 'track', name: 'Harbor Lights' });
    expect(track.tracks).toHaveLength(1);

    const album = await fx.discovery.resolveFinderUrl('https://www.deezer.com/album/222') as any;
    expect(album).toMatchObject({ kind: 'album', name: 'Glass Harbor' });
    expect(album.tracks).toHaveLength(1);

    const playlist = await fx.discovery.resolveFinderUrl('https://www.deezer.com/playlist/333') as any;
    expect(playlist).toMatchObject({ kind: 'playlist', name: 'Weekend Coastline', cover_url: 'https://img.example/playlist.jpg' });

    const artist = await fx.discovery.resolveFinderUrl('https://www.deezer.com/artist/444') as any;
    expect(artist).toMatchObject({ kind: 'artist', name: 'Kenji Aoki' });
    expect(artist.albums).toHaveLength(1);

    await expect(fx.discovery.resolveFinderUrl('https://example.com/not-music')).rejects.toThrow('Invalid URL');
  });

  it('runs a video-only YouTube Music search without requesting songs, albums, artists, or Deezer playlists', async () => {
    const providerFetcher = vi.fn(async () => {
      throw new Error('No Deezer provider request is expected for video-only search');
    });
    const searchBodies: Array<Record<string, unknown>> = [];
    const youtubeMusicFetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://music.youtube.com') {
        return {
          ok: true,
          text: async () => 'ytcfg.set({"VISITOR_DATA":"visitor"});',
        } as Response;
      }
      if (url.includes('/youtubei/v1/search')) {
        searchBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return {
          ok: true,
          json: async () => ({
            contents: {
              tabbedSearchResultsRenderer: {
                tabs: [{
                  tabRenderer: {
                    content: {
                      sectionListRenderer: {
                        contents: [{
                          musicShelfRenderer: {
                            contents: [{
                              musicResponsiveListItemRenderer: {
                                flexColumns: [
                                  { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Wonderwall' }] } } },
                                  { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Oasis', navigationEndpoint: { browseEndpoint: { browseId: 'UCmMUZbaYdNH0bEd1PAlAqsA' } } }] } } },
                                ],
                                overlay: {
                                  musicItemThumbnailOverlayRenderer: {
                                    content: {
                                      musicPlayButtonRenderer: {
                                        playNavigationEndpoint: {
                                          watchEndpoint: {
                                            videoId: 'bx1Bh8ZvH84',
                                            watchEndpointMusicSupportedConfigs: {
                                              watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_OMV' },
                                            },
                                          },
                                        },
                                      },
                                    },
                                  },
                                },
                                thumbnail: {
                                  musicThumbnailRenderer: {
                                    thumbnail: { thumbnails: [{ url: 'https://img.example/wonderwall.jpg' }] },
                                  },
                                },
                              },
                            }],
                          },
                        }],
                      },
                    },
                  },
                }],
              },
            },
          }),
        } as Response;
      }
      throw new Error('Unexpected YouTube Music request: ' + url);
    });

    const fx = createHarness(providerFetcher, youtubeMusicFetcher);
    const user = await storeUser(fx);
    const result = await fx.discovery.searchCatalogue(user.id, 'Wonderwall', 'video');

    expect(result.catalogueVideos).toMatchObject([{
      id: 'youtube:video:bx1Bh8ZvH84',
      title: 'Wonderwall',
      artist: 'Oasis',
      official: true,
    }]);
    expect(result.catalogueSongs).toEqual([]);
    expect(result.catalogueAlbums).toEqual([]);
    expect(result.catalogueArtists).toEqual([]);
    expect(providerFetcher).not.toHaveBeenCalled();
    expect(searchBodies).toHaveLength(1);
    expect(searchBodies[0].query).toBe('Wonderwall');
    expect(searchBodies[0].params).toBe('EgWKAQIQAWoMEA4QChADEAQQCRAF');
  });

  it('loads YouTube Music artist and album pages and links matching local entities', async () => {
    const channelId = 'UCmMUZbaYdNH0bEd1PAlAqsA';
    const albumId = 'MPREb_ok_computer';
    const songRow = {
      musicResponsiveListItemRenderer: {
        flexColumns: [
          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Airbag' }] } } },
          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
            { text: 'Radiohead', navigationEndpoint: { browseEndpoint: { browseId: channelId } } },
            { text: ' • ' },
            { text: 'OK Computer', navigationEndpoint: { browseEndpoint: { browseId: albumId } } },
          ] } } },
        ],
        fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { simpleText: '4:44' } } }],
        index: { runs: [{ text: '1' }] },
        overlay: { musicItemThumbnailOverlayRenderer: { content: {
          musicPlayButtonRenderer: { playNavigationEndpoint: { watchEndpoint: { videoId: 'airbag-video' } } },
        } } },
      },
    };
    const albumBrowse = {
      contents: { twoColumnBrowseResultsRenderer: { secondaryContents: { sectionListRenderer: { contents: [
        { musicResponsiveHeaderRenderer: {
          title: { runs: [{ text: 'OK Computer' }] },
          subtitle: { runs: [
            { text: 'Album' }, { text: ' • ' },
            { text: 'Radiohead', navigationEndpoint: { browseEndpoint: { browseId: channelId } } },
            { text: ' • ' }, { text: '1997' },
          ] },
          secondSubtitle: { runs: [{ text: '12 songs' }, { text: ' • ' }, { text: '53 minutes' }] },
          thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://img.example/ok-computer.jpg' }] } } },
        } },
        { musicShelfRenderer: { contents: [songRow] } },
      ] } } } },
    };
    const artistBrowse = {
      header: { musicImmersiveHeaderRenderer: {
        title: { runs: [{ text: 'Radiohead' }] },
        subscriptionButton: { subscribeButtonRenderer: {
          channelId,
          subscriberCountText: { runs: [{ text: '3.86M subscribers' }] },
        } },
        thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://img.example/radiohead.jpg' }] } } },
      } },
      contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
        { musicShelfRenderer: { contents: [songRow] } },
        { musicCarouselShelfRenderer: {
          header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{
            text: 'Albums', navigationEndpoint: { browseEndpoint: { browseId: channelId, params: 'artist-albums' } },
          }] } } },
          contents: [{ musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'OK Computer', navigationEndpoint: { browseEndpoint: { browseId: albumId } } }] },
            subtitle: { runs: [{ text: 'Album' }, { text: ' • ' }, { text: '1997' }] },
            thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://img.example/ok-computer.jpg' }] } } },
          } }],
        } },
        { musicCarouselShelfRenderer: {
          header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Singles & EPs' }] } } },
          contents: [{ musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'My Iron Lung', navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_my_iron_lung' } } }] },
            subtitle: { runs: [{ text: 'Single' }, { text: ' • ' }, { text: '1995' }] },
            thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://img.example/my-iron-lung.jpg' }] } } },
          } }],
        } },
        { musicDescriptionShelfRenderer: { description: { runs: [{ text: 'An English rock band.' }] } } },
      ] } } } }] } },
    };
    const artistAlbumsBrowse = {
      contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{
        gridRenderer: { items: [
          { musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'OK Computer', navigationEndpoint: { browseEndpoint: { browseId: albumId } } }] },
            subtitle: { runs: [{ text: 'Album' }, { text: ' • ' }, { text: '1997' }] },
            thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://img.example/ok-computer.jpg' }] } } },
          } },
          { musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'Kid A', navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_kid_a' } } }] },
            subtitle: { runs: [{ text: 'Album' }, { text: ' • ' }, { text: '2000' }] },
            thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://img.example/kid-a.jpg' }] } } },
          } },
        ], continuations: [],
      } }] } } }] } },
    };
    const providerFetcher = vi.fn(async () => { throw new Error('No Deezer request expected'); });
    const youtubeMusicFetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://music.youtube.com') {
        return new Response('ytcfg.set({"VISITOR_DATA":"visitor"});', { status: 200 });
      }
      const body = JSON.parse(String(init?.body)) as { browseId?: string; params?: string };
      const payload = body.params === 'artist-albums'
        ? artistAlbumsBrowse
        : body.browseId === albumId ? albumBrowse : artistBrowse;
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const fx = createHarness(providerFetcher, youtubeMusicFetcher);
    const user = await storeUser(fx);
    const localArtist = await fx.catalogRepo.getOrCreateArtist('Radiohead');
    const localAlbum = await fx.catalogRepo.getOrCreateAlbum({ artistId: localArtist.id, title: 'OK Computer' });

    const album = await fx.discovery.getExternalAlbumDetail(user.id, 'youtube', albumId);
    expect(album?.entity).toMatchObject({
      title: 'OK Computer',
      provider: 'youtube',
      externalId: albumId,
      localAlbumId: localAlbum.id,
      releaseYear: 1997,
      trackCount: 12,
    });
    expect(album?.tracks).toMatchObject([{
      title: 'Airbag',
      externalId: 'airbag-video',
      album: 'OK Computer',
      duration: 284,
      trackNumber: 1,
    }]);

    const artist = await fx.discovery.getExternalArtistDetail(user.id, 'youtube', channelId);
    expect(artist?.entity).toMatchObject({
      title: 'Radiohead',
      provider: 'youtube',
      externalId: channelId,
      localArtistId: localArtist.id,
    });
    expect(artist?.bio).toBe('An English rock band.');
    expect(artist?.fans).toBe(3_860_000);
    expect(artist?.albums).toMatchObject([
      { title: 'OK Computer', externalId: albumId },
      { title: 'Kid A', externalId: 'MPREb_kid_a' },
      { title: 'My Iron Lung', externalId: 'MPREb_my_iron_lung', releaseType: 'Single' },
    ]);
    expect(youtubeMusicFetcher).toHaveBeenCalled();
    expect(providerFetcher).not.toHaveBeenCalled();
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
        sourceApp: 'yimzo',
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
      sourceApp: 'yimzo',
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
