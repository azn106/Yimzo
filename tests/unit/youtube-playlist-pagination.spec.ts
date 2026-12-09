import { describe, expect, it } from 'vitest';
import { DefaultExternalResolver } from '../../packages/domain/src/resolver.js';

function video(id: string, title: string, occurrenceId?: string, sourceIndex?: string) {
  return {
    playlistVideoRenderer: {
      videoId: id,
      playlistSetVideoId: occurrenceId,
      index: sourceIndex ? { simpleText: sourceIndex } : undefined,
      title: { runs: [{ text: title }] },
      shortBylineText: { runs: [{ text: 'Test Artist' }] },
      lengthSeconds: '180',
      thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }] },
    },
  };
}

describe('YouTube playlist pagination', () => {
  it('follows continuation tokens and returns playlist metadata with every page in source order', async () => {
    const requests: any[] = [];
    const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = String(input);
      if (!requestUrl.includes('youtubei/v1/browse')) {
        return new Response('Provider enrichment disabled in pagination test', { status: 503 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      requests.push(body);
      if (requests.length === 1) {
        return new Response(JSON.stringify({
          header: {
            playlistHeaderRenderer: {
              title: { simpleText: 'My YouTube Mix' },
              thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/cover/hqdefault.jpg' }] },
            },
          },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    richGridRenderer: {
                      contents: [
                        video('video000001', 'First Song'),
                        { continuationItemRenderer: {
                          continuationEndpoint: {
                            continuationCommand: { token: 'next-page-token' },
                          },
                        } },
                      ],
                    },
                  },
                },
              }],
            },
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        onResponseReceivedActions: [{
          appendContinuationItemsAction: {
            continuationItems: [video('video000001', 'First Song Repeated', 'occurrence-2'), video('video000002', 'Second Song')],
          },
        }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    const resolver = new DefaultExternalResolver(fetchFn as typeof fetch);
    const result = await resolver.resolveCollection(
      'https://www.youtube.com/playlist?list=PL1234567890',
      50,
      0,
    );

    expect(requests).toHaveLength(2);
    expect(requests[1].continuation).toBe('next-page-token');
    expect(result.type).toBe('playlist');
    expect(result.sourceType).toBe('youtube');
    expect(result.title).toBe('My YouTube Mix');
    expect(result.artworkUrl).toContain('i.ytimg.com');
    expect(result.totalTracks).toBe(3);
    expect(result.tracks.map((track) => track.title)).toEqual(['First Song', 'First Song Repeated', 'Second Song']);
    expect(result.hasMore).toBe(false);
  });

  it('preserves repeated videos by source index when YouTube omits occurrence IDs', async () => {
    const requests: any[] = [];
    const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = String(input);
      if (!requestUrl.includes('youtubei/v1/browse')) {
        return new Response('Provider enrichment disabled in pagination test', { status: 503 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      requests.push(body);
      if (!body.continuation) {
        return new Response(JSON.stringify({
          header: { playlistHeaderRenderer: { title: { simpleText: 'Repeated Tracks' } } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    richGridRenderer: {
                      contents: [
                        video('video000001', 'First Occurrence', undefined, '1'),
                        video('video000001', 'Second Occurrence', undefined, '2'),
                        { continuationItemRenderer: {
                          continuationEndpoint: {
                            continuationCommand: { token: 'next-page' },
                          },
                        } },
                      ],
                    },
                  },
                },
              }],
            },
          },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        onResponseReceivedActions: [{
          appendContinuationItemsAction: {
            continuationItems: [
              video('video000001', 'Second Occurrence', undefined, '2'),
              video('video000002', 'Third Song', undefined, '3'),
            ],
          },
        }],
      }), { status: 200 });
    };

    const resolver = new DefaultExternalResolver(fetchFn as typeof fetch);
    const result = await resolver.resolveCollection(
      'https://www.youtube.com/playlist?list=PL1234567890',
      50,
      0,
    );
    expect(requests).toHaveLength(2);
    expect(result.tracks.map((track) => track.title)).toEqual([
      'First Occurrence',
      'Second Occurrence',
      'Third Song',
    ]);
    expect(result.tracks).toHaveLength(3);
  });

  it('does not collapse repeated video entries when YouTube omits occurrence IDs and indexes', async () => {
    const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = String(input);
      if (!requestUrl.includes('youtubei/v1/browse')) return new Response('Provider enrichment disabled', { status: 503 });
      const body = JSON.parse(String(init?.body || '{}'));
      if (!body.continuation) {
        return new Response(JSON.stringify({
          header: { playlistHeaderRenderer: { title: { simpleText: 'Repeated Without IDs' } } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    richGridRenderer: {
                      contents: [
                        video('video000001', 'First Occurrence'),
                        video('video000001', 'Second Occurrence'),
                      ],
                    },
                  },
                },
              }],
            },
          },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
    const resolver = new DefaultExternalResolver(fetchFn as typeof fetch);
    const result = await resolver.resolveCollection('https://www.youtube.com/playlist?list=PL1234567890', 50, 0);
    expect(result.tracks).toHaveLength(2);
    expect(result.tracks.map((track) => track.title)).toEqual(['First Occurrence', 'Second Occurrence']);
  });

  it('returns the correct page and next offset for a playlist with more than one UI page', async () => {
    const fetchFn = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.continuation) {
        return new Response(JSON.stringify({
          onResponseReceivedActions: [{
            appendContinuationItemsAction: {
              continuationItems: [video('video000002', 'Second Song')],
            },
          }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        header: { playlistHeaderRenderer: { title: { simpleText: 'Paged Playlist' } } },
        contents: {
          twoColumnBrowseResultsRenderer: {
            tabs: [{
              tabRenderer: {
                content: {
                  richGridRenderer: {
                    contents: [
                      video('video000001', 'First Song'),
                      { continuationItemRenderer: {
                        continuationEndpoint: { continuationCommand: { token: 'next' } },
                      } },
                    ],
                  },
                },
              },
            }],
          },
        },
      }), { status: 200 });
    };
    const resolver = new DefaultExternalResolver(fetchFn as typeof fetch);
    const first = await resolver.resolveCollection(
      'https://www.youtube.com/playlist?list=PL1234567890',
      1,
      0,
    );
    expect(first.tracks).toHaveLength(1);
    expect(first.sourceType).toBe('youtube');
    expect(first.hasMore).toBe(true);
    expect(first.nextOffset).toBe(1);
    const second = await resolver.resolveCollection(
      'https://www.youtube.com/playlist?list=PL1234567890',
      1,
      1,
    );
    expect(second.tracks.map((track) => track.title)).toEqual(['Second Song']);
    expect(second.hasMore).toBe(false);
  });
});
