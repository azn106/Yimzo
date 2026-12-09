export interface PlaylistBatch<T> {
  offset: number;
  batchNumber: number;
  tracks: T[];
}

/**
 * Split a fully resolved playlist into API-admissible download jobs without
 * changing source order or collapsing repeated occurrences.
 */
export function splitPlaylistTracks<T>(
  tracks: readonly T[],
  batchSize = 20,
): PlaylistBatch<T>[] {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 20) {
    throw new RangeError('Playlist download batch size must be between 1 and 20');
  }

  const batches: PlaylistBatch<T>[] = [];
  for (let offset = 0; offset < tracks.length; offset += batchSize) {
    batches.push({
      offset,
      batchNumber: batches.length + 1,
      tracks: tracks.slice(offset, offset + batchSize),
    });
  }
  return batches;
}
