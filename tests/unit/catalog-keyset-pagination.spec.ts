import { describe, expect, it, vi } from 'vitest';
import type { DbHandle } from '@yimsta/db';
import { PgCatalogRepository } from '@yimsta/domain';

describe('PostgreSQL catalogue keyset pagination', () => {
  it('returns capped song, artist and album prefix suggestions from one indexed SQL query', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [
      { type: 'song', id: 12, title: 'Bohemian Rhapsody', subtitle: 'Queen', artwork_url: '/api/songs/12/artwork' },
      { type: 'artist', id: 4, title: 'Bon Jovi', subtitle: 'Artist', artwork_url: null },
      { type: 'album', id: 8, title: 'Born to Run', subtitle: 'Bruce Springsteen', artwork_url: '/api/albums/8/artwork' },
    ], rowCount: 3 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    const result = await repo.searchInstant('bo', 8);

    expect(result).toEqual([
      { type: 'song', id: '12', title: 'Bohemian Rhapsody', subtitle: 'Queen', artworkUrl: '/api/songs/12/artwork' },
      { type: 'artist', id: '4', title: 'Bon Jovi', subtitle: 'Artist', artworkUrl: null },
      { type: 'album', id: '8', title: 'Born to Run', subtitle: 'Bruce Springsteen', artworkUrl: '/api/albums/8/artwork' },
    ]);
    expect(query).toHaveBeenCalledOnce();
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('LOWER(s.title) LIKE LOWER($1) || \'%\'');
    expect(sql).toContain('LOWER(a.name) LIKE LOWER($1) || \'%\'');
    expect(sql).toContain('LOWER(alb.title) LIKE LOWER($1) || \'%\'');
    expect(sql).toContain('LIMIT GREATEST(1, $2 / 2)');
    expect(sql).toContain('LIMIT GREATEST(0, $2 / 4)');
    expect(params).toEqual(['bo', 8]);
  });

  it('filters, sorts and advances using a compound sort-value/id cursor in SQL', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 101 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    const result = await repo.listSongsPage({
      query: 'intro',
      startsWith: 'I',
      audioMode: 'original',
      sort: 'title',
      order: 'asc',
      limit: 20,
      cursorValue: 'intro',
      cursorId: 42,
    });

    expect(result).toEqual({ rows: [], total: 101 });
    expect(query).toHaveBeenCalledTimes(2);
    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain('(LOWER(s.title), s.id) > ($');
    expect(sql).toContain('ORDER BY LOWER(s.title) ASC, s.id ASC');
    expect(sql).toContain('LIMIT $');
    expect(sql).toContain('s.title ILIKE');
    expect(params).toEqual(expect.arrayContaining(['%intro%', 'I', 'intro', 42, 20]));
  });

  it('uses descending compound cursor ordering for recently added songs', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 2 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    await repo.listSongsPage({
      sort: 'recent',
      order: 'desc',
      limit: 20,
      cursorValue: '2026-12-01T00:00:00.000Z',
      cursorId: 99,
    });

    const [sql] = query.mock.calls[1];
    expect(sql).toContain('(s.created_at, s.id) < ($');
    expect(sql).toContain('ORDER BY s.created_at DESC, s.id DESC');
  });

  it('preserves offset pagination for older clients when no cursor is supplied', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 101 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    await repo.listSongsPage({ sort: 'title', order: 'asc', limit: 20, offset: 40 });

    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain('LIMIT $1 OFFSET $2');
    expect(params).toEqual([20, 40]);
  });

  it('clamps page sizes to the API maximum', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 0 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    await repo.listSongsPage({ sort: 'duration', order: 'asc', limit: 5000 });
    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain('ORDER BY s.duration ASC, s.id ASC');
    expect(params.at(-1)).toBe(500);
  });
});
  
  it('loads artists, albums and lyrics for a page in three batch queries', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM artists a')) return { rows: [
        { song_id: 11, id: 3, name: 'Artist A', artwork_path: '/a.jpg', artwork_source: null,
          artwork_source_url: null, artwork_verified: true, artwork_fetched_at: null,
          artwork_refresh_after: null, artwork_library_id: null, musicbrainz_id: null },
        { song_id: 11, id: 4, name: 'Artist B', artwork_path: null, artwork_source: null,
          artwork_source_url: null, artwork_verified: false, artwork_fetched_at: null,
          artwork_refresh_after: null, artwork_library_id: null, musicbrainz_id: null },
        { song_id: 12, id: 5, name: 'Artist C', artwork_path: null, artwork_source: null,
          artwork_source_url: null, artwork_verified: false, artwork_fetched_at: null,
          artwork_refresh_after: null, artwork_library_id: null, musicbrainz_id: null },
      ], rowCount: 3 };
      if (sql.includes('FROM albums')) return { rows: [
        { id: 21, artist_id: 3, title: 'Album A', year: 2024, artwork_path: '/album.jpg' },
      ], rowCount: 1 };
      if (sql.includes('FROM lyrics')) return { rows: [
        { id: 31, song_id: 11, lrc_path: '/11.lrc', elrc_path: '/11.elrc', source: 'local', updated_at: '2026-12-01T00:00:00Z' },
      ], rowCount: 1 };
      throw new Error('Unexpected SQL query');
    });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    const [artists, albums, lyrics] = await Promise.all([
      repo.getSongArtistsForSongs([11, 12]),
      repo.getAlbumsByIds([21]),
      repo.getLyricsBySongIds([11, 12]),
    ]);

    expect(query).toHaveBeenCalledTimes(3);
    expect(artists.get(11)?.map((artist) => artist.name)).toEqual(['Artist A', 'Artist B']);
    expect(artists.get(12)?.map((artist) => artist.name)).toEqual(['Artist C']);
    expect(albums.get(21)?.title).toBe('Album A');
    expect(lyrics.get(11)?.lrcPath).toBe('/11.lrc');
    expect(lyrics.has(12)).toBe(false);
  });

  
  it('loads an artist by ID without scanning the artist catalogue', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{
        id: 42,
        name: 'Example Artist',
        artwork_path: '/artists/42/cover.jpg',
        artwork_source: 'local',
        artwork_source_url: null,
        artwork_verified: true,
        artwork_fetched_at: null,
        artwork_refresh_after: null,
        artwork_library_id: 1,
        musicbrainz_id: null,
      }],
      rowCount: 1,
    });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    const artist = await repo.getArtistById(42);

    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][0]).toContain('FROM artists WHERE id = $1');
    expect(query.mock.calls[0][1]).toEqual([42]);
    expect(artist).toMatchObject({
      id: 42,
      name: 'Example Artist',
      artworkPath: '/artists/42/cover.jpg',
      artworkVerified: true,
    });
  });

  
  it('fetches playlist song IDs in one query and preserves playlist order', async () => {
    const row = (id: number) => ({
      id,
      library_id: 1,
      artist_id: 2,
      album_id: 3,
      title: `Track ${id}`,
      normalized_title: `track ${id}`,
      main_audio_path: `/media/${id}.mp3`,
      instrumental_audio_path: null,
      duration: 180,
      variant: 'original',
      file_size: 1024,
      format: 'mp3',
      artwork_path: null,
      lyric_offset_ms: 0,
      lrc_offset_ms: 0,
      elrc_offset_ms: 0,
      active_asset_version: 1,
      is_hidden: false,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    });
    const query = vi.fn().mockResolvedValue({ rows: [row(1), row(2)], rowCount: 2 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    const songs = await repo.findSongsByIds([2, 1]);

    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][0]).toContain('id = ANY($1::bigint[])');
    expect(query.mock.calls[0][1]).toEqual([[2, 1]]);
    expect(songs.map((song) => song.id)).toEqual([2, 1]);
  });
