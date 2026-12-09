import { beforeEach, describe, expect, it } from 'vitest';
import {
  DefaultExternalResolver,
  resetSpotifyResolverCaches,
} from '@yimsta/domain';

const playlistUrl = 'https://www.youtube.com/playlist?list=PL1234567890123456';
const spotifyTrackId = '4iZ4pt7kvcaH6Yo8UoZ4s2';

function responseJson(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('YouTube playlist canonical metadata enrichment', () => {
  beforeEach(() => resetSpotifyResolverCaches());

  it('uses Spotify song metadata while retaining the playlist video as the audio source', async () => {
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);

      if (url.includes('youtubei/v1/browse')) {
        return responseJson({
          header: {
            playlistHeaderRenderer: {
              title: { simpleText: 'My YouTube Playlist' },
              thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/playlist/0.jpg' }] },
            },
          },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [{
                        itemSectionRenderer: {
                          contents: [{
                            playlistVideoRenderer: {
                              videoId: 'abcdefghijk',
                              playlistSetVideoId: 'occurrence-1',
                              title: { runs: [{ text: 'SZA - Snooze' }] },
                              shortBylineText: { runs: [{ text: 'SZA - Topic' }] },
                              lengthSeconds: '202',
                              thumbnail: {
                                thumbnails: [{ url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' }],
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
        });
      }

      if (url.includes('open.spotify.com/api/token')) {
        return responseJson({
          accessToken: 'test-spotify-token',
          accessTokenExpirationTimestampMs: Date.now() + 60 * 60 * 1000,
        });
      }

      if (url.includes('api.spotify.com/v1/search')) {
        expect(url).toContain('track%3A');
        return responseJson({
          tracks: {
            items: [{
              id: spotifyTrackId,
              name: 'Snooze',
              artists: [{ name: 'SZA' }],
              album: {
                name: 'SOS',
                artists: [{ name: 'SZA' }],
                images: [{
                  url: 'https://i.scdn.co/image/spotify-snooze-cover',
                  width: 640,
                  height: 640,
                }],
                release_date: '2022-12-09',
                total_tracks: 23,
              },
              track_number: 3,
              disc_number: 1,
              external_ids: { isrc: 'USRC12204001' },
              external_urls: { spotify: `https://open.spotify.com/track/${spotifyTrackId}` },
              duration_ms: 202000,
            }],
          },
        });
      }

      if (url.includes('itunes.apple.com/search')) {
        return responseJson({ results: [] });
      }

      return new Response('Not found', { status: 404 });
    };

    const resolver = new DefaultExternalResolver(fetchFn);
    const page = await resolver.resolveCollection(playlistUrl, 10, 0);

    expect(page.tracks).toHaveLength(1);
    expect(page.title).toBe('My YouTube Playlist');
    expect(page.sourceType).toBe('youtube');
    expect(page.tracks[0]).toMatchObject({
      title: 'Snooze',
      artist: 'SZA',
      artists: ['SZA'],
      album: 'SOS',
      duration: 202,
      source: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      spotifyUrl: `https://open.spotify.com/track/${spotifyTrackId}`,
      spotifyId: spotifyTrackId,
      provenance: 'spotify',
      artworkUrl: 'https://i.scdn.co/image/spotify-snooze-cover',
      releaseYear: 2022,
    });
    expect(page.artworkUrl).toBe('https://i.ytimg.com/vi/playlist/0.jpg');
    expect(calls.some((url) => url.includes('api.spotify.com/v1/search'))).toBe(true);
  });

  it('enriches only the requested page of a large YouTube playlist', async () => {
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('youtubei/v1/browse')) {
        return responseJson({
          header: { playlistHeaderRenderer: { title: { simpleText: 'Large Playlist' } } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [{
                        itemSectionRenderer: {
                          contents: [
                            {
                              playlistVideoRenderer: {
                                videoId: 'video000001',
                                title: { runs: [{ text: 'Artist One - Song One' }] },
                                shortBylineText: { runs: [{ text: 'Artist One - Topic' }] },
                                lengthSeconds: '180',
                              },
                            },
                            {
                              playlistVideoRenderer: {
                                videoId: 'video000002',
                                title: { runs: [{ text: 'Artist Two - Song Two' }] },
                                shortBylineText: { runs: [{ text: 'Artist Two - Topic' }] },
                                lengthSeconds: '190',
                              },
                            },
                          ],
                        },
                      }],
                    },
                  },
                },
              }],
            },
          },
        });
      }
      if (url.includes('open.spotify.com/api/token')) {
        return responseJson({
          accessToken: 'test-spotify-token',
          accessTokenExpirationTimestampMs: Date.now() + 60 * 60 * 1000,
        });
      }
      if (url.includes('api.spotify.com/v1/search')) {
        return responseJson({ tracks: { items: [] } });
      }
      if (url.includes('itunes.apple.com/search')) {
        return responseJson({ results: [] });
      }
      return new Response('Not found', { status: 404 });
    };

    const resolver = new DefaultExternalResolver(fetchFn);
    const firstPage = await resolver.resolveCollection(playlistUrl, 1, 0);
    expect(firstPage.tracks.map((track) => track.title)).toEqual(['Song One']);
    expect(firstPage.totalTracks).toBe(2);
    expect(firstPage.hasMore).toBe(true);
    expect(calls.filter((url) => url.includes('api.spotify.com/v1/search'))).toHaveLength(1);

    const secondPage = await resolver.resolveCollection(playlistUrl, 1, 1);
    expect(secondPage.tracks.map((track) => track.title)).toEqual(['Song Two']);
    expect(secondPage.hasMore).toBe(false);
    expect(calls.filter((url) => url.includes('api.spotify.com/v1/search'))).toHaveLength(2);
    expect(calls.filter((url) => url.includes('youtubei/v1/browse'))).toHaveLength(1);
  });

  it('rejects a Spotify live-version candidate when the YouTube source is the studio track', async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtubei/v1/browse')) {
        return responseJson({
          header: { playlistHeaderRenderer: { title: { simpleText: 'Playlist' } } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [{
                        itemSectionRenderer: {
                          contents: [{
                            playlistVideoRenderer: {
                              videoId: 'abcdefghijk',
                              title: { runs: [{ text: 'SZA - Snooze' }] },
                              shortBylineText: { runs: [{ text: 'SZA - Topic' }] },
                              lengthSeconds: '202',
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
        });
      }
      if (url.includes('open.spotify.com/api/token')) {
        return responseJson({
          accessToken: 'test-spotify-token',
          accessTokenExpirationTimestampMs: Date.now() + 60 * 60 * 1000,
        });
      }
      if (url.includes('api.spotify.com/v1/search')) {
        return responseJson({
          tracks: {
            items: [{
              id: 'live-version-id',
              name: 'Snooze - Live',
              artists: [{ name: 'SZA' }],
              album: {
                name: 'Live Album',
                artists: [{ name: 'SZA' }],
                images: [{ url: 'https://i.scdn.co/image/live-cover', width: 640, height: 640 }],
                release_date: '2024-01-01',
                total_tracks: 10,
              },
              track_number: 1,
              disc_number: 1,
              duration_ms: 202000,
            }],
          },
        });
      }
      if (url.includes('itunes.apple.com/search')) return responseJson({ results: [] });
      return new Response('Not found', { status: 404 });
    };

    const resolver = new DefaultExternalResolver(fetchFn);
    const page = await resolver.resolveCollection(playlistUrl, 10, 0);
    expect(page.tracks[0]).toMatchObject({
      title: 'Snooze',
      artist: 'SZA',
      source: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    });
    expect(page.tracks[0].provenance).toBeUndefined();
    expect(page.tracks[0].spotifyId).toBeUndefined();
  });

  it('keeps the YouTube metadata when Spotify canonical lookup is unavailable', async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtubei/v1/browse')) {
        return responseJson({
          header: { playlistHeaderRenderer: { title: { simpleText: 'Playlist' } } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [{
                        itemSectionRenderer: {
                          contents: [{
                            playlistVideoRenderer: {
                              videoId: 'abcdefghijk',
                              title: { runs: [{ text: 'Local Artist - Local Song' }] },
                              shortBylineText: { runs: [{ text: 'Local Artist - Topic' }] },
                              lengthSeconds: '180',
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
        });
      }
      if (url.includes('open.spotify.com/api/token')) {
        return new Response('unavailable', { status: 503 });
      }
      return new Response('Not found', { status: 404 });
    };

    const resolver = new DefaultExternalResolver(fetchFn);
    const page = await resolver.resolveCollection(playlistUrl, 10, 0);
    expect(page.tracks[0]).toMatchObject({
      title: 'Local Song',
      artist: 'Local Artist',
      source: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    });
    expect(page.tracks[0].provenance).toBeUndefined();
  });

  it('uses a strict iTunes fallback when Spotify is unavailable', async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtubei/v1/browse')) {
        return responseJson({
          header: { playlistHeaderRenderer: { title: { simpleText: 'Playlist' } } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [{
                        itemSectionRenderer: {
                          contents: [{
                            playlistVideoRenderer: {
                              videoId: 'abcdefghijk',
                              title: { runs: [{ text: 'Local Artist - Local Song' }] },
                              shortBylineText: { runs: [{ text: 'Local Artist - Topic' }] },
                              lengthSeconds: '180',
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
        });
      }
      if (url.includes('open.spotify.com/api/token')) {
        return new Response('unavailable', { status: 503 });
      }
      if (url.includes('itunes.apple.com/search')) {
        return responseJson({
          results: [{
            trackName: 'Local Song',
            artistName: 'Local Artist',
            collectionName: 'Local Album',
            collectionArtistName: 'Local Artist',
            trackTimeMillis: 180000,
            releaseDate: '2024-03-01T00:00:00Z',
            artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/local/100x100bb.jpg',
          }],
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const resolver = new DefaultExternalResolver(fetchFn);
    const page = await resolver.resolveCollection(playlistUrl, 10, 0);
    expect(page.tracks[0]).toMatchObject({
      title: 'Local Song',
      artist: 'Local Artist',
      album: 'Local Album',
      duration: 180,
      provenance: 'itunes',
      source: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/local/600x600bb.jpg',
      releaseYear: 2024,
    });
  });

});
