import { describe, expect, it, vi } from 'vitest';
import { SearchController } from './search.controller.js';

describe('SearchController', () => {
  it('forwards Downtify search defaults and limits', async () => {
    const search = {
      searchSongs: vi.fn().mockResolvedValue([]),
      searchAlbums: vi.fn().mockResolvedValue([]),
      searchArtists: vi.fn().mockResolvedValue([]),
      searchVideos: vi.fn().mockResolvedValue([]),
    };
    const controller = new SearchController(search as never);
    await controller.searchSongs('song');
    await controller.searchAlbums('album');
    await controller.searchAlbums('album', '500');
    await controller.searchArtists('artist');
    await controller.searchVideos('video');
    expect(search.searchSongs).toHaveBeenCalledWith('song', 20);
    expect(search.searchAlbums).toHaveBeenNthCalledWith(1, 'album', 25);
    expect(search.searchAlbums).toHaveBeenNthCalledWith(2, 'album', 50);
    expect(search.searchArtists).toHaveBeenCalledWith('artist', 10);
    expect(search.searchVideos).toHaveBeenCalledWith('video', 20);
  });
});
