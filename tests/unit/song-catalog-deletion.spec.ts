import { describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore, type DbHandle } from '@yimsta/db';
import { InMemoryCatalogRepository, PgCatalogRepository } from '@yimsta/domain';

describe('non-destructive song catalogue deletion', () => {
  it('hides a song and removes playlist/favourite references without touching media paths', async () => {
    const store = new InMemoryYimstaStore();
    const repo = new InMemoryCatalogRepository(store);
    store.data.artists.push({ id: 1, name: 'Artist', artworkPath: null });
    store.data.albums.push({ id: 3, artistId: 1, title: 'Album', year: null, artworkPath: null });
    store.data.songs.push({
      id: 41,
      libraryId: 1,
      artistId: 1,
      albumId: 3,
      title: 'Keep the Audio',
      normalizedTitle: 'keep the audio',
      mainAudioPath: '/media/Artist/Keep the Audio.flac',
      instrumentalAudioPath: '/media/Artist/Keep the Audio - Instrumental.flac',
      duration: 180,
      trackNumber: null,
      discNumber: null,
      genre: null,
      year: null,
      variant: 'original',
      fileSize: 1000,
      format: 'flac',
      artworkPath: null,
      lyricOffsetMs: 0,
      lrcOffsetMs: 0,
      elrcOffsetMs: 0,
      activeAssetVersion: 1,
      isHidden: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    store.data.playlistSongs.push({ playlistId: 7, songId: 41, position: 0 });
    store.data.favorites.push({ userId: 9, songId: 41 });

    await expect(repo.deleteSong(41)).resolves.toBe(true);
    const retained = await repo.findSongById(41);
    expect(retained?.isHidden).toBe(true);
    expect(retained?.mainAudioPath).toBe('/media/Artist/Keep the Audio.flac');
    expect(retained?.instrumentalAudioPath).toBe('/media/Artist/Keep the Audio - Instrumental.flac');
    await expect(repo.listSongs()).resolves.toEqual([]);
    expect(store.data.playlistSongs).toEqual([]);
    expect(store.data.favorites).toEqual([]);
    expect((await repo.listArtists()).map((artist) => artist.songCount)).toEqual([0]);
    expect((await repo.listAlbums()).map((album) => album.songCount)).toEqual([0]);

    // A later library scan that rediscovers the same audio path must not
    // silently restore a song the user has deliberately hidden.
    await repo.upsertSongFromScan({
      libraryId: 1,
      primaryArtistId: 1,
      artistIds: [1],
      albumId: null,
      title: 'Keep the Audio',
      normalizedTitle: 'keep the audio',
      audioPath: '/media/Artist/Keep the Audio.flac',
      isInstrumental: false,
      duration: 180,
      fileSize: 1000,
      format: 'flac',
    });
    expect((await repo.findSongById(41))?.isHidden).toBe(true);
    await expect(repo.listSongs()).resolves.toEqual([]);
    await expect(repo.deleteSong(41)).resolves.toBe(true);
  });

  it('locks the song row and hides it transactionally without issuing filesystem deletes', async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 41 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const withTransaction = vi.fn(async (callback: (tx: unknown, client: { query: typeof clientQuery }) => Promise<boolean>) =>
      callback({}, { query: clientQuery }),
    );
    const repo = new PgCatalogRepository({ withTransaction } as unknown as DbHandle);

    await expect(repo.deleteSong(41)).resolves.toBe(true);
    expect(clientQuery).toHaveBeenNthCalledWith(1, 'SELECT id FROM songs WHERE id = $1 FOR UPDATE', [41]);
    expect(clientQuery).toHaveBeenNthCalledWith(
      2,
      'UPDATE songs SET is_hidden = TRUE, updated_at = NOW() WHERE id = $1 AND is_hidden = FALSE',
      [41],
    );
    expect(clientQuery).toHaveBeenNthCalledWith(3, 'DELETE FROM playlist_songs WHERE song_id = $1', [41]);
    expect(clientQuery).toHaveBeenNthCalledWith(4, 'DELETE FROM favorites WHERE song_id = $1', [41]);
  });
});
