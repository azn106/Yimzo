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

  it('finds and reuses an imported playlist by provider identity in memory', async () => {
    const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
    const created = await repo.createPlaylist(7, 'My Spotify Mix', null, false, {
      sourceType: 'spotify',
      sourceId: 'playlist-123',
    });
    const found = await repo.findImportedPlaylist(7, 'spotify', 'playlist-123');
    expect(found?.id).toBe(created.id);
    expect(found?.sourceType).toBe('spotify');
    expect(await repo.findImportedPlaylist(8, 'spotify', 'playlist-123')).toBeNull();
  });

  it('preserves duplicate source occurrences and original positions idempotently', async () => {
    const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
    const playlist = await repo.createPlaylist(7, 'Repeated tracks', null, false, {
      sourceType: 'youtube',
      sourceId: 'PL1234567890',
    });
    await repo.addImportedSongsToPlaylist(playlist.id, 7, [
      { songId: 101, sourcePosition: 0 },
      { songId: 202, sourcePosition: 1 },
      { songId: 101, sourcePosition: 2 },
    ]);
    await repo.addImportedSongsToPlaylist(playlist.id, 7, [
      { songId: 101, sourcePosition: 0 },
      { songId: 202, sourcePosition: 1 },
      { songId: 101, sourcePosition: 2 },
    ]);
    const found = await repo.getPlaylistWithSongs(playlist.id, 7);
    expect(found?.songIds).toEqual([101, 202, 101]);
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
      `INSERT INTO playlists (user_id, name, description, is_public, source_type, source_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [7, 'Community mix', null, true, null, null],
    );
    expect(created.isPublic).toBe(true);
    const updated = await repo.updatePlaylist(4, 7, { isPublic: false });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('is_public = COALESCE($7, is_public)'),
      [4, 7, null, null, false, null, false],
    );
    expect(updated?.isPublic).toBe(true);
  });

  it('upserts imported playlist occurrences by source position in PostgreSQL', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ id: 4 }], rowCount: 1 });
    const withTransaction = vi.fn(async (callback: (tx: unknown, client: { query: typeof query }) => Promise<void>) =>
      callback({}, { query }),
    );
    const repo = new PgCatalogRepository({ query, withTransaction } as unknown as DbHandle);
    await repo.addImportedSongsToPlaylist(4, 7, [
      { songId: 101, sourcePosition: 0 },
      { songId: 101, sourcePosition: 1 },
    ]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT (playlist_id, source_position) WHERE source_position IS NOT NULL'),
      [4, 101, 0, 0],
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT (playlist_id, source_position) WHERE source_position IS NOT NULL'),
      [4, 101, 1, 1],
    );
  });

  it('finds imported playlists by owner and provider identity in PostgreSQL', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{
        id: 4, user_id: 7, name: 'Spotify mix', description: null,
        source_type: 'spotify', source_id: 'playlist-123',
        created_at: new Date(), updated_at: new Date(),
      }],
      rowCount: 1,
    });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);
    const found = await repo.findImportedPlaylist(7, 'spotify', 'playlist-123');
    expect(query).toHaveBeenCalledWith(
      'SELECT * FROM playlists WHERE user_id = $1 AND source_type = $2 AND source_id = $3 LIMIT 1',
      [7, 'spotify', 'playlist-123'],
    );
    expect(found).toEqual(expect.objectContaining({
      id: 4, sourceType: 'spotify', sourceId: 'playlist-123',
    }));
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
