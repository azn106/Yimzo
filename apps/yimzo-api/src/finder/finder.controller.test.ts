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
});
