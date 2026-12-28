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
    ['episodes', 'EgWKAQJI AWoMEA4QChADEAQQCRAF'.replace(' ', '')],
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
      'EgeKAQQoAEA BagwQDhAKEAMQBBAJEAU%3D'.replace(' ', ''),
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

});
