import { describe, expect, it, vi } from 'vitest';
import { FinderService } from './finder.service.js';

function response(data: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 502,
    json: async () => data,
  } as Response;
}

describe('FinderService', () => {
  it('returns Downtify-shaped Deezer songs, albums and artists', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response({ data: [{
        id: 42, title: 'Example track', duration: 211, preview: 'https://cdn.example/preview.mp3',
        explicit_lyrics: true, link: 'https://www.deezer.com/track/42',
        artist: { id: 7, name: 'Example artist' },
        album: { id: 9, title: 'Example album', cover_xl: 'https://cdn.example/cover.jpg', release_date: '2024-03-01' },
      }] }))
      .mockResolvedValueOnce(response({ data: [{
        id: 9, title: 'Example album', release_date: '2024-03-01', nb_tracks: 12,
        artist: { id: 7, name: 'Example artist' }, cover_xl: 'https://cdn.example/album.jpg',
      }] }))
      .mockResolvedValueOnce(response({ data: [{
        id: 7, name: 'Example artist', nb_fan: 1234, nb_album: 8,
        picture_xl: 'https://cdn.example/artist.jpg',
      }] }));
    const service = new FinderService(fetcher);

    await expect(service.search('  example  ', 100)).resolves.toEqual({
      songs: [{
        song_id: 'deezer-42', name: 'Example track', artists: ['Example artist'],
        album_name: 'Example album', cover_url: 'https://cdn.example/cover.jpg',
        duration: 211, url: 'https://www.deezer.com/track/42',
        preview_url: 'https://cdn.example/preview.mp3', explicit: true,
        year: '2024', release_date: '2024-03-01', source: 'deezer',
        deezer_artist_id: '7', deezer_album_id: '9',
      }],
      albums: [{
        album_id: '9', artist_id: '7', name: 'Example album', artist: 'Example artist',
        cover_url: 'https://cdn.example/album.jpg', year: '2024', release_date: '2024-03-01',
        explicit: false, url: '', source: 'deezer', release_type: 'Album', track_count: 12, fans: 0,
      }],
      artists: [{
        artist_id: '7', name: 'Example artist', cover_url: 'https://cdn.example/artist.jpg',
        year: '', url: '', source: 'deezer', fans: 1234, album_count: 8,
      }],
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.every(([url]) => String(url).includes('limit=50'))).toBe(true);
  });

  it('returns empty collections for a blank query without contacting Deezer', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(new FinderService(fetcher).search('   ')).resolves.toEqual({
      songs: [], albums: [], artists: [],
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps album and artist enrichment optional when those searches fail', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response({ data: [] }))
      .mockRejectedValueOnce(new Error('album search unavailable'))
      .mockRejectedValueOnce(new Error('artist search unavailable'));
    await expect(new FinderService(fetcher).search('query')).resolves.toEqual({
      songs: [], albums: [], artists: [],
    });
  });

  it('fails the Finder search when the required song search fails', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('provider offline'));
    await expect(new FinderService(fetcher).search('query')).rejects.toThrow('provider offline');
  });
});
