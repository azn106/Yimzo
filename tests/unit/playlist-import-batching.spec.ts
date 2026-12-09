import { describe, expect, it } from 'vitest';
import {
  clearPlaylistImportCheckpoint,
  getUnresolvedPlaylistTrackPositions,
  loadPlaylistImportCheckpoint,
  savePlaylistImportCheckpoint,
  splitPlaylistTracks,
  type PlaylistImportCheckpoint,
} from '../../apps/client/src/lib/playlist-import.js';

describe('playlist import batching', () => {
  it('splits more than 20 tracks into sequential batches without loss or reordering', () => {
    const tracks = Array.from({ length: 45 }, (_, sourcePosition) => ({
      id: sourcePosition === 0 || sourcePosition === 20 ? 'repeated-song' : `song-${sourcePosition}`,
      sourcePosition,
    }));

    const batches = splitPlaylistTracks(tracks, 20);

    expect(batches.map((batch) => batch.tracks.length)).toEqual([20, 20, 5]);
    expect(batches.map((batch) => batch.offset)).toEqual([0, 20, 40]);
    expect(batches.map((batch) => batch.batchNumber)).toEqual([1, 2, 3]);
    expect(batches.flatMap((batch) => batch.tracks)).toEqual(tracks);
    expect(batches.flatMap((batch) => batch.tracks).map((track) => track.sourcePosition))
      .toEqual(Array.from({ length: 45 }, (_, index) => index));
    expect(batches.flatMap((batch) => batch.tracks).filter((track) => track.id === 'repeated-song'))
      .toHaveLength(2);
  });


  it('detects missing and duplicated worker results so playlist positions are retried', () => {
    expect(getUnresolvedPlaylistTrackPositions(4, [0, 1, 1, 3])).toEqual([1, 2]);
    expect(getUnresolvedPlaylistTrackPositions(3, [0, 1, 2])).toEqual([]);
    expect(getUnresolvedPlaylistTrackPositions(2, [0, 1, 9])).toEqual([]);
    // Missing/null/string positions must never be coerced into a valid index (especially 0).
    expect(getUnresolvedPlaylistTrackPositions(2, [null, '1'])).toEqual([0, 1]);
    expect(getUnresolvedPlaylistTrackPositions(2, [0, null])).toEqual([1]);
  });

  it('persists and restores an interrupted playlist import checkpoint', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    const checkpoint: PlaylistImportCheckpoint = {
      version: 1,
      playlistId: 42,
      sourceType: 'youtube',
      sourceId: 'PL1234567890',
      title: 'Long Playlist',
      artworkUrl: 'https://i.ytimg.com/vi/video000001/hqdefault.jpg',
      query: 'https://www.youtube.com/playlist?list=PL1234567890',
      libraryId: 1,
      tracks: [{
        title: 'Song 21',
        artist: 'Artist',
        album: 'Album',
        youtubeUrl: 'https://www.youtube.com/watch?v=video000021',
        sourcePosition: 20,
      }],
      failedTracks: [{
        title: 'Song 8',
        artist: 'Artist',
        album: 'Album',
        sourcePosition: 7,
      }],
      retryingFailedTracks: true,
      nextBatchOffset: 20,
      activeJobId: 'job-20',
      activeBatchOffset: 20,
      completedSongs: 20,
      lastJobCreatedAt: 123456,
      failures: [],
    };

    expect(savePlaylistImportCheckpoint(checkpoint, storage)).toBe(true);
    expect(loadPlaylistImportCheckpoint(storage)).toEqual(checkpoint);
    clearPlaylistImportCheckpoint(storage);
    expect(loadPlaylistImportCheckpoint(storage)).toBeNull();
  });

  it('ignores malformed checkpoints and tolerates storage quota failures', () => {
    const malformedStorage = {
      getItem: () => '{not-json',
      setItem: () => { throw new Error('quota exceeded'); },
      removeItem: () => {},
    };
    expect(loadPlaylistImportCheckpoint(malformedStorage)).toBeNull();
    const checkpoint: PlaylistImportCheckpoint = {
      version: 1,
      playlistId: 42,
      sourceType: 'spotify',
      sourceId: 'spotify-playlist-id',
      title: 'Playlist',
      query: 'spotify-playlist-id',
      libraryId: 1,
      tracks: [],
      nextBatchOffset: 0,
      activeJobId: null,
      activeBatchOffset: null,
      completedSongs: 0,
      lastJobCreatedAt: 0,
      failures: [],
    };
    expect(savePlaylistImportCheckpoint(checkpoint, malformedStorage)).toBe(false);
  });

  it('returns no batches for an empty playlist and rejects invalid batch sizes', () => {
    expect(splitPlaylistTracks([])).toEqual([]);
    expect(() => splitPlaylistTracks([1, 2], 0)).toThrow(RangeError);
    expect(() => splitPlaylistTracks([1, 2], 21)).toThrow(RangeError);
  });
});
