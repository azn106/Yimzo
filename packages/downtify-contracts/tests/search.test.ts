import { describe, expect, it, vi } from 'vitest';
import { DowntifySearchApi } from '../src/search.js';
import { DowntifyHttpClient } from '../src/http.js';

describe('Downtify Search API contract', () => {
  it('uses the same parallel-search endpoint paths and parameters as the reference UI', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const get = vi.spyOn(http, 'get').mockResolvedValue([]);
    const api = new DowntifySearchApi(http);
    await api.searchSongs('Adele Hello');
    await api.searchAlbums('Adele Hello');
    await api.searchArtists('Adele Hello');
    await api.searchMusicVideos('Adele Hello');
    expect(get.mock.calls.map(([path, options]) => [path, options?.query])).toEqual([
      ['/api/songs/search', { query: 'Adele Hello' }],
      ['/api/albums/search', { query: 'Adele Hello', limit: 25 }],
      ['/api/artists/search', { query: 'Adele Hello' }],
      ['/api/music-video/search', { query: 'Adele Hello' }],
    ]);
  });

  it('preserves Finder query names and comma-separated album ids', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const get = vi.spyOn(http, 'get').mockResolvedValue({});
    const api = new DowntifySearchApi(http);
    await api.finderArtist('123', 'en');
    await api.finderArtistSongs('123', 'Artist');
    await api.finderTrackCounts(['11', '22']);
    await api.finderAlbum('33');
    expect(get.mock.calls.map(([path, options]) => [path, options?.query])).toEqual([
      ['/api/finder/artist', { artist_id: '123', lang: 'en' }],
      ['/api/finder/artist/songs', { artist_id: '123', name: 'Artist' }],
      ['/api/finder/albums/track_counts', { ids: '11,22' }],
      ['/api/finder/album', { album_id: '33' }],
    ]);
  });
});
