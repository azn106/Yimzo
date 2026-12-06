import { describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore, type DbHandle } from '@yimsta/db';
import { InMemoryCatalogRepository, PgCatalogRepository } from '@yimsta/domain';

describe('playlist cover and public visibility repository support', () => {
  it('stores and clears a playlist cover path in memory', async () => {
    const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
    const playlist = await repo.createPlaylist(7, 'My playlist');
    await repo.updatePlaylist(playlist.id, 7, { coverPath: 'abc123.webp' });
    let found = await repo.getPlaylistWithSongs(playlist.id, 7);
    expect(found?.playlist.coverPath).toBe('abc123.webp');

    await repo.updatePlaylist(playlist.id, 7, { coverPath: null });
    found = await repo.getPlaylistWithSongs(playlist.id, 7);
    expect(found?.playlist.coverPath).toBeNull();
  });

  it('makes public playlists discoverable and readable by other users', async () => {
    const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
    const playlist = await repo.createPlaylist(7, 'Community mix', null, true);
    const visible = await repo.listPlaylistsForUser(9);
    expect(visible).toEqual([expect.objectContaining({ id: playlist.id, isPublic: true, shared: true })]);
    const detail = await repo.getPlaylistWithSongs(playlist.id, 9);
    expect(detail?.playlist.isPublic).toBe(true);
  });

  it('persists public visibility in PostgreSQL playlist writes', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{
        id: 4, user_id: 7, name: 'Community mix', description: null,
        is_public: true, created_at: new Date(), updated_at: new Date(),
      }],
      rowCount: 1,
    });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);
    const created = await repo.createPlaylist(7, 'Community mix', null, true);
    expect(query).toHaveBeenCalledWith(
      'INSERT INTO playlists (user_id, name, description, is_public) VALUES ($1, $2, $3, $4) RETURNING *',
      [7, 'Community mix', null, true],
    );
    expect(created.isPublic).toBe(true);
    const updated = await repo.updatePlaylist(4, 7, { isPublic: false });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('is_public = COALESCE($7, is_public)'),
      [4, 7, null, null, false, null, false],
    );
    expect(updated?.isPublic).toBe(true);
  });

  it('persists coverPath with an explicit clear flag in PostgreSQL', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{
        id: 4, user_id: 7, name: 'My playlist', description: null,
        cover_path: 'abc123.webp', created_at: new Date(), updated_at: new Date(),
      }],
      rowCount: 1,
    });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);
    const updated = await repo.updatePlaylist(4, 7, { coverPath: 'abc123.webp' });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('cover_path = CASE WHEN $5 THEN $6 ELSE cover_path END'),
      [4, 7, null, null, true, 'abc123.webp', null],
    );
    expect(updated?.coverPath).toBe('abc123.webp');
  });
});
