import { describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore, type DbHandle } from '@yimsta/db';
import { InMemoryCatalogRepository, PgCatalogRepository } from '@yimsta/domain';

describe('lyric asset deletion repositories', () => {
  it('deactivates every active lyric asset for a song in memory', async () => {
    const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
    await repo.reconcileLocalLyricAsset({
      songId: 12,
      format: 'lrc',
      filePath: '/media/Artist/Song.lrc',
      checksum: 'lrc-checksum',
      source: 'local',
    });
    await repo.reconcileLocalLyricAsset({
      songId: 12,
      format: 'elrc',
      filePath: '/media/Artist/Song.elrc.lrc',
      checksum: 'elrc-checksum',
      source: 'manual',
    });
    await repo.reconcileLocalLyricAsset({
      songId: 13,
      format: 'lrc',
      filePath: '/media/Other/Song.lrc',
      checksum: 'other-checksum',
      source: 'local',
    });

    await expect(repo.deactivateAllLyricAssets(12)).resolves.toBe(2);
    await expect(repo.listLyricAssets(12)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ format: 'lrc', isActive: false }),
        expect.objectContaining({ format: 'elrc', isActive: false }),
      ]),
    );
    await expect(repo.listLyricAssets(13)).resolves.toEqual([
      expect.objectContaining({ format: 'lrc', isActive: true }),
    ]);
  });

  it('locks the song row and deactivates all active PostgreSQL lyric assets', async () => {
    const clientQuery = vi.fn().mockResolvedValue({ rows: [], rowCount: 2 });
    const withTransaction = vi.fn(async (callback: (tx: unknown, client: { query: typeof clientQuery }) => Promise<number>) =>
      callback({}, { query: clientQuery }),
    );
    const repo = new PgCatalogRepository({ withTransaction } as unknown as DbHandle);

    await expect(repo.deactivateAllLyricAssets(12)).resolves.toBe(2);
    expect(clientQuery).toHaveBeenNthCalledWith(1, 'SELECT id FROM songs WHERE id = $1 FOR UPDATE', [12]);
    expect(clientQuery).toHaveBeenNthCalledWith(
      2,
      'UPDATE lyric_assets SET is_active = FALSE, updated_at = NOW() WHERE song_id = $1 AND is_active = TRUE',
      [12],
    );
  });
});
