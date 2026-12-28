import { describe, expect, it } from 'vitest';
import { getYouTubeMusicSearchParams } from '../../packages/domain/src/youtube-music-client';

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
});
