import { beforeEach, describe, expect, it } from 'vitest';
import {
  DefaultExternalResolver,
  resetSpotifyResolverCaches,
} from '@yimsta/domain';

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Spotify canonical metadata search', () => {
  beforeEach(() => resetSpotifyResolverCaches());

  it('prioritizes Spotify metadata over iTunes results for a text search', async () => {
    const spotifyId = '4iZ4pt7kvcaH6Yo8UoZ4s2';
    const resolver = new DefaultExternalResolver(async (input) => {
      const url = String(input);
      if (url.includes('open.spotify.com/api/token')) {
        return jsonResponse({
          accessToken: 'test-spotify-token',
          accessTokenExpirationTimestampMs: Date.now() + 60 * 60 * 1000,
        });
      }
      if (url.includes('api.spotify.com/v1/search')) {
        return jsonResponse({
          tracks: {
            items: [{
              id: spotifyId,
              name: 'Snooze',
              artists: [{ name: 'SZA' }, { name: 'Justin Bieber' }],
              album: {
                name: 'SOS',
                artists: [{ name: 'SZA' }],
                images: [{
                  url: 'https://i.scdn.co/image/snooze-cover',
                  width: 640,
                  height: 640,
                }],
                release_date: '2022-12-09',
                total_tracks: 23,
              },
              track_number: 3,
              disc_number: 1,
              external_ids: { isrc: 'USRC12204001' },
              external_urls: { spotify: `https://open.spotify.com/track/${spotifyId}` },
              duration_ms: 202000,
            }],
          },
        });
      }
      if (url.includes('itunes.apple.com/search')) {
        return jsonResponse({
          results: [{
            trackId: 9001,
            trackName: 'Snooze',
            artistName: 'SZA',
            collectionName: 'Wrong iTunes Album',
            trackTimeMillis: 202000,
          }],
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const tracks = await resolver.resolveQuery('SZA Snooze', 1, 0);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({
      title: 'Snooze',
      artist: 'SZA, Justin Bieber',
      artists: ['SZA', 'Justin Bieber'],
      albumArtist: 'SZA',
      album: 'SOS',
      trackNumber: 3,
      totalTracks: 23,
      discNumber: 1,
      releaseYear: 2022,
      releaseDate: '2022-12-09',
      isrc: 'USRC12204001',
      spotifyId,
      provenance: 'spotify',
      source: 'spotify',
      spotifyUrl: `https://open.spotify.com/track/${spotifyId}`,
      artworkUrl: 'https://i.scdn.co/image/snooze-cover',
    });
  });
  it('enriches a direct YouTube video with Spotify metadata without replacing its audio URL', async () => {
    const spotifyId = '4iZ4pt7kvcaH6Yo8UoZ4s2';
    const resolver = new DefaultExternalResolver(async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/oembed')) {
        return jsonResponse({
          title: 'SZA - Snooze',
          author_name: 'SZA - Topic',
          thumbnail_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg',
        });
      }
      if (url.includes('open.spotify.com/api/token')) {
        return jsonResponse({
          accessToken: 'test-spotify-token',
          accessTokenExpirationTimestampMs: Date.now() + 60 * 60 * 1000,
        });
      }
      if (url.includes('api.spotify.com/v1/search')) {
        return jsonResponse({
          tracks: {
            items: [{
              id: spotifyId,
              name: 'Snooze',
              artists: [{ name: 'SZA' }],
              album: {
                name: 'SOS',
                artists: [{ name: 'SZA' }],
                images: [{
                  url: 'https://i.scdn.co/image/snooze-cover',
                  width: 640,
                  height: 640,
                }],
                release_date: '2022-12-09',
                total_tracks: 23,
              },
              track_number: 3,
              disc_number: 1,
              duration_ms: 202000,
              external_urls: { spotify: `https://open.spotify.com/track/${spotifyId}` },
            }],
          },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const page = await resolver.resolveCollection(
      'https://www.youtube.com/watch?v=abcdefghijk',
      10,
      0,
    );
    expect(page.type).toBe('track');
    expect(page.tracks[0]).toMatchObject({
      title: 'Snooze',
      artist: 'SZA',
      album: 'SOS',
      source: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      spotifyId,
      provenance: 'spotify',
      artworkUrl: 'https://i.scdn.co/image/snooze-cover',
    });
  });

});
