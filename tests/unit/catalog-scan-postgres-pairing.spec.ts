import { describe, expect, it, vi } from 'vitest';
import type { DbHandle } from '@yimsta/db';
import { PgCatalogRepository } from '@yimsta/domain';

describe('PostgreSQL instrumental pairing', () => {
  it('restores the original variant when the original file is imported after an instrumental-only row', async () => {
    const now = new Date();
    const existing = {
      id: 11,
      library_id: 1,
      artist_id: 2,
      album_id: 3,
      title: 'Snooze',
      normalized_title: 'snooze',
      main_audio_path: null,
      instrumental_audio_path: '/media/SZA/Snooze - Instrumental.flac',
      duration: 180,
      track_number: null,
      disc_number: null,
      genre: null,
      year: null,
      album_artist: 'SZA',
      release_date: null,
      isrc: null,
      metadata_provenance: null,
      variant: 'instrumental',
      file_size: 1000,
      format: 'flac',
      artwork_path: null,
      lyric_offset_ms: 0,
      lrc_offset_ms: 0,
      elrc_offset_ms: 0,
      active_asset_version: 1,
      is_hidden: false,
      created_at: now,
      updated_at: now,
    };
    const updated = {
      ...existing,
      main_audio_path: '/media/SZA/Snooze.flac',
      variant: 'original',
    };
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [existing], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [updated], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const withTransaction = vi.fn(async (callback: (tx: unknown, client: { query: typeof query }) => Promise<unknown>) =>
      callback({}, { query }),
    );
    const repo = new PgCatalogRepository({ withTransaction } as unknown as DbHandle);

    const song = await repo.upsertSongFromScan({
      libraryId: 1,
      primaryArtistId: 2,
      artistIds: [2],
      albumId: 3,
      title: 'Snooze',
      normalizedTitle: 'snooze',
      audioPath: '/media/SZA/Snooze.flac',
      isInstrumental: false,
      duration: 180,
      fileSize: 1000,
      format: 'flac',
    });

    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("variant = CASE WHEN $2::text = 'original' THEN 'original' ELSE variant END"),
      expect.arrayContaining([11, 'original', '/media/SZA/Snooze.flac']),
    );
    expect(song.variant).toBe('original');
    expect(song.mainAudioPath).toBe('/media/SZA/Snooze.flac');
    expect(song.instrumentalAudioPath).toBe('/media/SZA/Snooze - Instrumental.flac');
  });
});
