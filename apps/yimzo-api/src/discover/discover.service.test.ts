import { describe, expect, it, vi } from 'vitest';
import { DiscoverService } from './discover.service.js';

function response(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 502, json: async () => body } as Response;
}

describe('DiscoverService', () => {
  it('maps the four Deezer chart shelves into Downtify result shapes', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({
      tracks: { data: [{ id: 11, title: 'Track', duration: 190, preview: 'https://cdn.test/clip.mp3', link: 'https://deezer.test/track/11', artist: { name: 'Artist' }, album: { title: 'Album', cover_xl: 'https://cdn.test/cover.jpg' }, contributors: [{ name: 'Guest' }] }] },
      albums: { data: [{ id: 12, title: 'Release', link: 'https://deezer.test/album/12', artist: { name: 'Artist' }, cover_big: 'https://cdn.test/release.jpg' }] },
      artists: { data: [{ id: 13, name: 'Artist', link: 'https://deezer.test/artist/13', picture_xl: 'https://cdn.test/artist.jpg' }] },
      playlists: { data: [{ id: 14, title: 'Mix', link: 'https://deezer.test/playlist/14', user: { name: 'Owner' }, picture_xl: 'https://cdn.test/mix.jpg' }] },
    }));
    await expect(new DiscoverService(fetcher).chart(80)).resolves.toEqual({
      tracks: [{ song_id: 'deezer-11', name: 'Track', artists: ['Artist', 'Guest'], album_name: 'Album', cover_url: 'https://cdn.test/cover.jpg', duration: 190, url: 'https://deezer.test/track/11', preview_url: 'https://cdn.test/clip.mp3', explicit: false, year: '', release_date: '', source: 'deezer' }],
      albums: [{ album_id: '12', name: 'Release', artist: 'Artist', cover_url: 'https://cdn.test/release.jpg', url: 'https://deezer.test/album/12', source: 'deezer' }],
      artists: [{ artist_id: '13', name: 'Artist', cover_url: 'https://cdn.test/artist.jpg', url: 'https://deezer.test/artist/13', source: 'deezer' }],
      playlists: [{ playlist_id: '14', name: 'Mix', owner: 'Owner', cover_url: 'https://cdn.test/mix.jpg', url: 'https://deezer.test/playlist/14', source: 'deezer' }],
    });
    expect(fetcher).toHaveBeenCalledWith('https://api.deezer.com/chart?limit=50', expect.any(Object));
  });

  it('filters malformed rows and refuses provider errors rather than returning an empty chart', async () => {
    const malformed = new DiscoverService(vi.fn<typeof fetch>().mockResolvedValue(response({
      tracks: { data: [null, { id: 1, title: 'No artist' }] },
      albums: { data: [null] }, artists: { data: [{ id: 2, name: 'No photo', picture_xl: 'https://x/d41d8cd98f00b204e9800998ecf8427e.jpg' }] },
    })));
    await expect(malformed.chart()).resolves.toEqual({ tracks: [], albums: [], artists: [{ artist_id: '2', name: 'No photo', cover_url: '', url: '', source: 'deezer' }], playlists: [] });
    const refused = new DiscoverService(vi.fn<typeof fetch>().mockResolvedValue(response({ error: { code: 4 } })));
    await expect(refused.chart()).rejects.toThrow('Deezer refused the chart request');
  });
});
