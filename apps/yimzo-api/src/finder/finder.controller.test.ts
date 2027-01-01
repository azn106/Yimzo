import { describe, expect, it, vi } from 'vitest';
import { FinderController } from './finder.controller.js';
import type { FinderService } from './finder.service.js';

describe('FinderController', () => {
  it('forwards the query and clamps the requested result limit', async () => {
    const result = { songs: [], albums: [], artists: [] };
    const finder = { search: vi.fn().mockResolvedValue(result) } as unknown as FinderService;
    const controller = new FinderController(finder);
    await expect(controller.search('  radiohead  ', '500')).resolves.toBe(result);
    expect(finder.search).toHaveBeenCalledWith('  radiohead  ', 50);
  });

  it('uses the default limit when it is missing or invalid', async () => {
    const finder = { search: vi.fn().mockResolvedValue({ songs: [], albums: [], artists: [] }) } as unknown as FinderService;
    const controller = new FinderController(finder);
    await controller.search('artist');
    await controller.search('artist', 'not-a-number');
    expect(finder.search).toHaveBeenNthCalledWith(1, 'artist', 25);
    expect(finder.search).toHaveBeenNthCalledWith(2, 'artist', 25);
  });

  it('clamps limits below one to one', async () => {
    const finder = { search: vi.fn().mockResolvedValue({ songs: [], albums: [], artists: [] }) } as unknown as FinderService;
    const controller = new FinderController(finder);
    await controller.search('artist', '-10');
    expect(finder.search).toHaveBeenCalledWith('artist', 1);
  });

  it('exposes artist, artist songs, discography, track counts and album details', async () => {
    const finder = {
      artist: vi.fn().mockResolvedValue({ artist_id: '7' }),
      artistSongs: vi.fn().mockResolvedValue([]),
      artistAlbums: vi.fn().mockResolvedValue([]),
      albumTrackCounts: vi.fn().mockResolvedValue({ '9': 12 }),
      albumDetails: vi.fn().mockResolvedValue({ album_id: '9' }),
    } as unknown as FinderService;
    const controller = new FinderController(finder);
    await expect(controller.artist('7', 'en')).resolves.toEqual({ artist_id: '7' });
    await expect(controller.artistSongs('7', 'Example')).resolves.toEqual([]);
    await expect(controller.artistAlbums('7')).resolves.toEqual([]);
    await expect(controller.albumTrackCounts('9')).resolves.toEqual({ '9': 12 });
    await expect(controller.album('9')).resolves.toEqual({ album_id: '9' });
    expect(finder.artist).toHaveBeenCalledWith('7', 'en');
    expect(finder.artistSongs).toHaveBeenCalledWith('7', 'Example');
    expect(finder.artistAlbums).toHaveBeenCalledWith('7');
    expect(finder.albumTrackCounts).toHaveBeenCalledWith('9');
    expect(finder.albumDetails).toHaveBeenCalledWith('9');
  });
});
