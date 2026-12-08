import { describe, expect, it, vi } from 'vitest';
import { ArtistArtworkProviders } from '../../apps/worker/src/artist-artwork-providers.js';

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('ArtistArtworkProviders (Deezer)', () => {
  it('searches with the combined artist and song title and accepts an exact match', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => jsonResponse({
      data: [{
        title: 'Another Love',
        artist: {
          id: 4044787,
          name: 'Tom Odell',
          picture_xl: 'https://cdn.example/tom-odell.jpg',
        },
      }],
    }));
    const providers = new ArtistArtworkProviders({ fetchImpl });

    await expect(providers.findPortraitForTrack('Tom Odell', 'Another Love')).resolves.toEqual({
      deezerArtistId: 4044787,
      artistName: 'Tom Odell',
      songTitle: 'Another Love',
      imageUrl: 'https://cdn.example/tom-odell.jpg',
      source: 'deezer',
    });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      encodeURIComponent('Tom Odell - Another Love'),
    );
  });

  it('rejects a song match when the returned artist is different', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      data: [{
        title: 'Another Love',
        artist: { id: 22, name: 'Cover Artist', picture_xl: 'https://cdn.example/cover.jpg' },
      }],
    }));
    const providers = new ArtistArtworkProviders({ fetchImpl });
    await expect(providers.findPortraitForTrack('Tom Odell', 'Another Love')).resolves.toBeNull();
  });

  it('rejects an artist match when the returned song is different', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      data: [{
        title: 'Another Love (Remix)',
        artist: { id: 4044787, name: 'Tom Odell', picture_xl: 'https://cdn.example/tom.jpg' },
      }],
    }));
    const providers = new ArtistArtworkProviders({ fetchImpl });
    await expect(providers.findPortraitForTrack('Tom Odell', 'Another Love')).resolves.toBeNull();
  });

  it('uses the next Deezer image size when picture_xl is unavailable', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      data: [{
        title: 'Heal',
        artist: { id: 4044787, name: 'Tom Odell', picture_big: 'https://cdn.example/tom-big.jpg' },
      }],
    }));
    const providers = new ArtistArtworkProviders({ fetchImpl });
    await expect(providers.findPortraitForTrack('Tom Odell', 'Heal')).resolves.toMatchObject({
      imageUrl: 'https://cdn.example/tom-big.jpg',
      source: 'deezer',
    });
  });

  it('rejects non-HTTPS image URLs and empty artist/song labels', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      data: [{
        title: 'Another Love',
        artist: { id: 4044787, name: 'Tom Odell', picture_xl: 'http://cdn.example/tom.jpg' },
      }],
    }));
    const providers = new ArtistArtworkProviders({ fetchImpl });
    await expect(providers.findPortraitForTrack('Tom Odell', 'Another Love')).resolves.toBeNull();
    await expect(providers.findPortraitForTrack('Unknown Artist', 'Song')).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('propagates Deezer HTTP errors so the artwork job can be retried', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: 'temporarily unavailable' } }, 503));
    const providers = new ArtistArtworkProviders({ fetchImpl });
    await expect(providers.findPortraitForTrack('Tom Odell', 'Another Love')).rejects.toThrow('HTTP 503');
  });
});
