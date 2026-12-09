import { describe, expect, it } from 'vitest';
import { resolveSpotifyAlbum } from '../../packages/domain/src/resolver.js';

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function spotifyAlbumEmbed(): Response {
  const nextData = {
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              name: 'SOS',
              artists: [{ name: 'SZA' }],
              trackList: [],
            },
          },
        },
      },
    },
  };
  return new Response(
    `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script>`,
    { status: 200, headers: { 'content-type': 'text/html' } },
  );
}

describe('Spotify album iTunes fallback', () => {
  it('imports only tracks from the matching album and credited album artist', async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/oembed?url=')) {
        return jsonResponse({
          title: 'SOS',
          thumbnail_url: 'https://i.scdn.co/image/sos-cover',
        });
      }
      if (url.includes('/embed/album/')) return spotifyAlbumEmbed();
      if (url.includes('itunes.apple.com/search')) {
        return jsonResponse({
          results: [
            {
              trackName: 'Unrelated SZA Track',
              artistName: 'SZA',
              collectionArtistName: 'SZA',
              collectionName: 'Ctrl',
              collectionId: 1,
              trackNumber: 1,
              trackCount: 14,
            },
            {
              trackName: 'Wrong Artist SOS Track',
              artistName: 'Other Artist',
              collectionArtistName: 'Other Artist',
              collectionName: 'SOS',
              collectionId: 2,
              trackNumber: 1,
              trackCount: 10,
            },
            {
              trackName: 'Snooze',
              artistName: 'SZA',
              collectionArtistName: 'SZA',
              collectionName: 'SOS',
              collectionId: 3,
              trackNumber: 3,
              trackCount: 23,
              discNumber: 1,
              trackTimeMillis: 202000,
              releaseDate: '2022-12-09T00:00:00Z',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/sos/100x100bb.jpg',
            },
            {
              trackName: 'Kill Bill',
              artistName: 'SZA',
              collectionArtistName: 'SZA',
              collectionName: 'SOS',
              collectionId: 3,
              trackNumber: 2,
              trackCount: 23,
              discNumber: 1,
              trackTimeMillis: 153000,
              releaseDate: '2022-12-09T00:00:00Z',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/sos/100x100bb.jpg',
            },
          ],
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const album = await resolveSpotifyAlbum('spotify-album-id', fetchFn);
    expect(album.type).toBe('album');
    expect(album.title).toBe('SOS');
    expect(album.artist).toBe('SZA');
    expect(album.tracks.map((track) => track.title)).toEqual(['Kill Bill', 'Snooze']);
    expect(album.tracks.every((track) => track.album === 'SOS')).toBe(true);
    expect(album.tracks.every((track) => track.artist === 'SZA')).toBe(true);
    expect(album.tracks.every((track) => track.provenance === 'itunes')).toBe(true);
    expect(album.tracks[1]).toMatchObject({
      trackNumber: 3,
      totalTracks: 23,
      duration: 202,
      releaseYear: 2022,
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/sos/600x600bb.jpg',
    });
  });

  it('does not fall back to unrelated tracks when album identity cannot be verified', async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/oembed?url=')) return jsonResponse({ title: 'SOS' });
      if (url.includes('/embed/album/')) return spotifyAlbumEmbed();
      if (url.includes('itunes.apple.com/search')) {
        return jsonResponse({
          results: [
            {
              trackName: 'Unrelated Track',
              artistName: 'SZA',
              collectionArtistName: 'SZA',
              collectionName: 'Ctrl',
              collectionId: 1,
            },
            {
              trackName: 'Wrong Artist Track',
              artistName: 'Other Artist',
              collectionArtistName: 'Other Artist',
              collectionName: 'SOS',
              collectionId: 2,
            },
          ],
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const album = await resolveSpotifyAlbum('spotify-album-id', fetchFn);
    expect(album.tracks).toHaveLength(0);
  });
});
