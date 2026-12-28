import { describe, expect, it, vi } from 'vitest';
import { YouTubeMusicClient, getYouTubeMusicSearchParams } from '../../packages/domain/src/youtube-music-client';

describe('getYouTubeMusicSearchParams (Downtify ytmusicapi 1.12.4 parity)', () => {
  it('uses the unfiltered WEB_REMIX search when spelling correction is enabled', () => {
    expect(getYouTubeMusicSearchParams()).toBeUndefined();
  });

  it.each([
    ['songs', 'EgWKAQIIAWoMEA4QChADEAQQCRAF'],
    ['videos', 'EgWKAQIQAWoMEA4QChADEAQQCRAF'],
    ['albums', 'EgWKAQIYAWoMEA4QChADEAQQCRAF'],
    ['artists', 'EgWKAQIgAWoMEA4QChADEAQQCRAF'],
    ['profiles', 'EgWKAQJYAWoMEA4QChADEAQQCRAF'],
    ['podcasts', 'EgWKAQJQAWoMEA4QChADEAQQCRAF'],
    ['episodes', 'EgWKAQJIAWoMEA4QChADEAQQCRAF'],
  ] as const)('builds Downtify %s filter parameters', (filter, expected) => {
    expect(getYouTubeMusicSearchParams(filter)).toBe(expected);
  });

  it('uses the dedicated playlist search parameter format', () => {
    expect(getYouTubeMusicSearchParams('playlists')).toBe(
      'Eg-KAQwIABAAGAAgACgBMABqChAEEAMQCRAFEAo%3D',
    );
  });

  it('distinguishes featured and community playlists', () => {
    expect(getYouTubeMusicSearchParams('featured_playlists')).toBe(
      'EgeKAQQoADgBagwQDhAKEAMQBBAJEAU%3D',
    );
    expect(getYouTubeMusicSearchParams('community_playlists')).toBe(
      'EgeKAQQoAEABagwQDhAKEAMQBBAJEAU%3D',
    );
  });

  it('uses exact spelling-preserving parameters', () => {
    expect(getYouTubeMusicSearchParams('songs', true)).toBe(
      'EgWKAQIIAUICCAFqDBAOEAoQAxAEEAkQBQ%3D%3D',
    );
    expect(getYouTubeMusicSearchParams(undefined, true)).toBe(
      'EhGKAQ4IARABGAEgASgAOAFAAUICCAE%3D',
    );
  });
  it('uses Downtify WEB_REMIX context, visitor ID, and the alt=json endpoint', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === 'https://music.youtube.com') {
        return new Response('ytcfg.set({"VISITOR_DATA":"visitor-token"});', { status: 200 });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const client = new YouTubeMusicClient({
      fetcher,
      clientVersionDate: () => '20261228',
    });

    await client.search('Wonderwall', { filter: 'songs' });

    expect(fetcher).toHaveBeenCalledTimes(2);
    const [requestUrl, requestInit] = fetcher.mock.calls[1];
    expect(String(requestUrl)).toBe('https://music.youtube.com/youtubei/v1/search?alt=json');
    expect(requestInit?.method).toBe('POST');
    expect(requestInit?.headers).toMatchObject({ 'x-goog-visitor-id': 'visitor-token' });
    expect(JSON.parse(String(requestInit?.body))).toMatchObject({
      query: 'Wonderwall',
      params: 'EgWKAQIIAWoMEA4QChADEAQQCRAF',
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20261228.01.00',
        },
        user: {},
      },
    });
  });

  it('follows artist album-grid continuations and respects the requested limit', async () => {
    const initial = {
      contents: { singleColumnBrowseResultsRenderer: { tabs: [{
        tabRenderer: { content: { sectionListRenderer: { contents: [{
          gridRenderer: {
            items: [{ musicTwoRowItemRenderer: { title: { runs: [{ text: 'OK Computer' }] } } }],
            continuations: [{ nextContinuationData: { continuation: 'artist-albums-page-two' } }],
          },
        }] } } },
      }] } },
    };
    const nextPage = {
      continuationContents: {
        gridContinuation: {
          items: [
            { musicTwoRowItemRenderer: { title: { runs: [{ text: 'Kid A' }] } } },
            { musicTwoRowItemRenderer: { title: { runs: [{ text: 'Amnesiac' }] } } },
          ],
          continuations: [],
        },
      },
    };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === 'https://music.youtube.com') {
        return new Response('ytcfg.set({"VISITOR_DATA":"visitor-token"});', { status: 200 });
      }
      if (url.includes('ctoken=')) {
        return new Response(JSON.stringify(nextPage), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify(initial), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const client = new YouTubeMusicClient({ fetcher });

    const response = await client.browseWithContinuations('UCartist', { params: 'albums', limit: 2 });
    const grid = (response as any).contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content
      .sectionListRenderer.contents[0].gridRenderer;

    expect(grid.items).toHaveLength(2);
    expect(grid.items[1].musicTwoRowItemRenderer.title.runs[0].text).toBe('Kid A');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('caps continuation results at the requested Downtify limit', async () => {
    const row = (title: string) => ({
      musicResponsiveListItemRenderer: {
        flexColumns: [{
          musicResponsiveListItemFlexColumnRenderer: {
            text: { runs: [{ text: title }] },
          },
        }],
      },
    });
    const initial = {
      contents: {
        tabbedSearchResultsRenderer: {
          tabs: [{
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [{
                    musicShelfRenderer: {
                      contents: [row('one'), row('two')],
                      continuations: [{ nextContinuationData: { continuation: 'page-two' } }],
                    },
                  }],
                },
              },
            },
          }],
        },
      },
    };
    const nextPage = {
      continuationContents: {
        musicShelfContinuation: {
          contents: [row('three'), row('four'), row('five')],
          continuations: [],
        },
      },
    };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === 'https://music.youtube.com') {
        return new Response('ytcfg.set({"VISITOR_DATA":"visitor-token"});', { status: 200 });
      }
      if (url.includes('ctoken=')) {
        return new Response(JSON.stringify(nextPage), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify(initial), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const client = new YouTubeMusicClient({ fetcher });

    const response = await client.search('Radiohead', { filter: 'songs', limit: 3 });
    const shelf = (response as any).contents.tabbedSearchResultsRenderer.tabs[0].tabRenderer.content
      .sectionListRenderer.contents[0].musicShelfRenderer;

    expect(shelf.contents).toHaveLength(3);
    expect(shelf.contents.map((item: any) => item.musicResponsiveListItemRenderer.flexColumns[0]
      .musicResponsiveListItemFlexColumnRenderer.text.runs[0].text)).toEqual(['one', 'two', 'three']);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });


  it('requests a YouTube Music radio playlist using Downtify next endpoint parameters', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === 'https://music.youtube.com') return new Response('ytcfg.set({"VISITOR_DATA":"visitor-token"});', { status: 200 });
      return new Response(JSON.stringify({ tracks: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const client = new YouTubeMusicClient({ fetcher });
    await client.getWatchPlaylist('seed-video', { limit: 21, radio: true });
    const [url, init] = fetcher.mock.calls[1];
    expect(String(url)).toBe('https://music.youtube.com/youtubei/v1/next?alt=json');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      videoId: 'seed-video', playlistId: 'RDAMVMseed-video', params: 'wAEB',
      enablePersistentPlaylistPanel: true, isAudioOnly: true,
      tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
    });
  });


  it('follows watch-playlist continuation pages and normalizes playlist-panel tracks', async () => {
    const track = (videoId: string, title: string) => ({
      playlistPanelVideoRenderer: {
        videoId,
        title: { runs: [{ text: title }] },
        longBylineText: { runs: [
          { text: 'Radiohead', navigationEndpoint: { browseEndpoint: { browseId: 'UCartist' } } },
          { text: ' • ' },
          { text: 'OK Computer', navigationEndpoint: { browseEndpoint: { browseId: 'MPREalbum' } } },
        ] },
        lengthText: { runs: [{ text: '3:45' }] },
        thumbnail: { thumbnails: [{ url: 'https://img.test/cover.jpg', width: 120, height: 120 }] },
      },
    });
    const initial = {
      contents: {
        singleColumnMusicWatchNextResultsRenderer: {
          tabbedRenderer: {
            watchNextTabbedResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    musicQueueRenderer: {
                      content: {
                        playlistPanelRenderer: {
                          contents: [track('seed-video', 'Seed track')],
                          continuations: [{
                            nextContinuationData: { continuation: 'watch page/2' },
                          }],
                        },
                      },
                    },
                  },
                },
              }],
            },
          },
        },
      },
    };
    const nextPage = {
      continuationContents: {
        playlistPanelContinuation: {
          contents: [track('next-video', 'Next track'), track('third-video', 'Third track')],
          continuations: [],
        },
      },
    };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === 'https://music.youtube.com') {
        return new Response('ytcfg.set({"VISITOR_DATA":"visitor-token"});', { status: 200 });
      }
      if (url.includes('ctoken=')) {
        return new Response(JSON.stringify(nextPage), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify(initial), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const client = new YouTubeMusicClient({ fetcher });

    const response = await client.getWatchPlaylist('seed-video', { limit: 2, radio: true });

    expect(response.tracks).toHaveLength(2);
    expect((response.tracks as any[]).map((entry) => entry.videoId)).toEqual(['seed-video', 'next-video']);
    expect((response.tracks as any[])[1]).toMatchObject({
      title: 'Next track',
      artists: [{ name: 'Radiohead', id: 'UCartist' }],
      album: { name: 'OK Computer', id: 'MPREalbum' },
      length: '3:45',
    });
    expect(String(fetcher.mock.calls[2][0])).toContain(
      'ctoken=watch%20page%2F2&continuation=watch%20page%2F2',
    );
  });

  it('does not request another watch page when the continuation is missing or empty', async () => {
    const initial = {
      contents: {
        musicQueueRenderer: {
          content: {
            playlistPanelRenderer: {
              contents: [],
              continuations: [{ nextContinuationData: { continuation: 'empty-page' } }],
            },
          },
        },
      },
    };
    const emptyPage = {
      continuationContents: {
        playlistPanelContinuation: { contents: [], continuations: [] },
      },
    };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === 'https://music.youtube.com') {
        return new Response('ytcfg.set({"VISITOR_DATA":"visitor-token"});', { status: 200 });
      }
      return new Response(JSON.stringify(String(input).includes('ctoken=') ? emptyPage : initial), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    });
    const client = new YouTubeMusicClient({ fetcher });

    const response = await client.getWatchPlaylist('seed-video', { limit: 10 });

    expect(response.tracks).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

});
