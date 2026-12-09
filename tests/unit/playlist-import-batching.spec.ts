import { describe, expect, it } from 'vitest';
import { splitPlaylistTracks } from '../../apps/client/src/lib/playlist-import.js';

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

  it('returns no batches for an empty playlist and rejects invalid batch sizes', () => {
    expect(splitPlaylistTracks([])).toEqual([]);
    expect(() => splitPlaylistTracks([1, 2], 0)).toThrow(RangeError);
    expect(() => splitPlaylistTracks([1, 2], 21)).toThrow(RangeError);
  });
});
