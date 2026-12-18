import { describe, expect, it, vi } from 'vitest';
import { CatalogController } from '../../apps/api/src/modules/catalog.controller.js';
import type { YimstaContext } from '../../apps/api/src/runtime/yimsta-context.js';

describe('playlist song instrumental availability', () => {
  it('enriches playlist detail songs with committed instrumental assets just like the main catalogue', async () => {
    const ctx = {
      authService: {
        authenticateUserToken: vi.fn().mockResolvedValue({
          claims: { sub: 1, role: 'admin' },
        }),
      },
      catalogRepo: {
        getPlaylistWithSongs: vi.fn().mockResolvedValue({
          playlist: { id: 7, userId: 1, coverPath: null },
          songIds: [41],
          sharedUserIds: [],
          sharedUsers: [],
        }),
        findSongById: vi.fn().mockResolvedValue({ id: 41, isHidden: false }),
        findSongsByIds: vi.fn().mockResolvedValue([{ id: 41, isHidden: false }]),
      },
      catalogService: {
        toSongDto: vi.fn().mockResolvedValue({
          id: 41,
          hasInstrumental: false,
        }),
        toSongDtos: vi.fn().mockResolvedValue([{
          id: 41,
          hasInstrumental: false,
        }]),
      },
      mediaStorage: {
        // process.execPath is a real file in the test runtime. The availability
        // helper only needs to confirm that the active asset path exists.
        resolveActivePath: vi.fn().mockReturnValue(process.execPath),
      },
    } as unknown as YimstaContext;

    const controller = new CatalogController(ctx);
    const response = await controller.getPlaylist(
      { headers: { authorization: 'Bearer test-token' } } as never,
      7,
    );

    expect(response.songs).toHaveLength(1);
    expect(response.songs[0]).toMatchObject({
      id: 41,
      hasInstrumental: true,
    });
    expect(ctx.mediaStorage.resolveActivePath).toHaveBeenCalledWith(41, 'instrumental');
  });
});
