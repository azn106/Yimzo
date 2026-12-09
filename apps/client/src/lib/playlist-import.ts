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

/** Return source positions without exactly one worker result (missing or duplicated). */
export function getUnresolvedPlaylistTrackPositions(
  expectedTrackCount: number,
  returnedPositions: readonly unknown[],
): number[] {
  if (!Number.isSafeInteger(expectedTrackCount) || expectedTrackCount < 0) return [];
  const counts = new Map<number, number>();
  for (const position of returnedPositions) {
    if (typeof position === 'number' && Number.isSafeInteger(position) && position >= 0 && position < expectedTrackCount) {
      counts.set(position, (counts.get(position) ?? 0) + 1);
    }
  }
  return Array.from({ length: expectedTrackCount }, (_, position) => position)
    .filter((position) => counts.get(position) !== 1);
}

export interface PersistedPlaylistTrack {
  title: string;
  artist: string;
  artists?: string[];
  album: string;
  albumArtist?: string | null;
  duration?: number;
  trackNumber?: number;
  totalTracks?: number;
  discNumber?: number;
  releaseYear?: number;
  releaseDate?: string;
  genre?: string;
  isrc?: string;
  spotifyId?: string;
  provenance?: string;
  spotifyUrl?: string;
  youtubeUrl?: string;
  artworkUrl?: string;
  sourcePosition: number;
}

export interface PlaylistImportCheckpoint {
  version: 1;
  playlistId: number;
  sourceType: 'spotify' | 'youtube';
  sourceId: string;
  title: string;
  artworkUrl?: string | null;
  query: string;
  libraryId: number;
  tracks: PersistedPlaylistTrack[];
  failedTracks?: PersistedPlaylistTrack[];
  retryingFailedTracks?: boolean;
  nextBatchOffset: number;
  activeJobId: string | null;
  activeBatchOffset: number | null;
  completedSongs: number;
  lastJobCreatedAt: number;
  failures: string[];
}

export const PLAYLIST_IMPORT_CHECKPOINT_KEY = 'yimzo.playlist-import.checkpoint.v1';

type CheckpointStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getCheckpointStorage(storage?: CheckpointStorage): CheckpointStorage | null {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function savePlaylistImportCheckpoint(
  checkpoint: PlaylistImportCheckpoint,
  storage?: CheckpointStorage,
): boolean {
  const target = getCheckpointStorage(storage);
  if (!target) return false;
  try {
    target.setItem(PLAYLIST_IMPORT_CHECKPOINT_KEY, JSON.stringify(checkpoint));
    return true;
  } catch {
    // Storage quota/privacy restrictions must not abort an active download.
    return false;
  }
}

export function loadPlaylistImportCheckpoint(
  storage?: CheckpointStorage,
): PlaylistImportCheckpoint | null {
  const target = getCheckpointStorage(storage);
  if (!target) return null;
  try {
    const raw = target.getItem(PLAYLIST_IMPORT_CHECKPOINT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PlaylistImportCheckpoint>;
    if (
      value.version !== 1 ||
      !Number.isSafeInteger(value.playlistId) ||
      Number(value.playlistId) <= 0 ||
      (value.sourceType !== 'spotify' && value.sourceType !== 'youtube') ||
      typeof value.sourceId !== 'string' ||
      typeof value.title !== 'string' ||
      typeof value.query !== 'string' ||
      !Number.isSafeInteger(value.libraryId) ||
      !Array.isArray(value.tracks) ||
      !Number.isSafeInteger(value.nextBatchOffset) ||
      Number(value.nextBatchOffset) < 0 ||
      !Array.isArray(value.failures)
    ) {
      return null;
    }
    const validTracks = (tracks: unknown): tracks is PersistedPlaylistTrack[] =>
      Array.isArray(tracks) && tracks.every((track) =>
        track &&
        typeof track.title === 'string' &&
        typeof track.artist === 'string' &&
        typeof track.album === 'string' &&
        Number.isSafeInteger(track.sourcePosition) &&
        Number(track.sourcePosition) >= 0,
      );
    if (!validTracks(value.tracks) || (value.failedTracks !== undefined && !validTracks(value.failedTracks))) {
      return null;
    }
    return {
      version: 1,
      playlistId: Number(value.playlistId),
      sourceType: value.sourceType,
      sourceId: value.sourceId,
      title: value.title,
      artworkUrl: value.artworkUrl,
      query: value.query,
      libraryId: Number(value.libraryId),
      tracks: value.tracks,
      failedTracks: value.failedTracks ?? [],
      retryingFailedTracks: value.retryingFailedTracks === true,
      nextBatchOffset: Number(value.nextBatchOffset),
      activeJobId: typeof value.activeJobId === 'string' ? value.activeJobId : null,
      activeBatchOffset: Number.isSafeInteger(value.activeBatchOffset)
        ? Number(value.activeBatchOffset)
        : null,
      completedSongs: Number.isSafeInteger(value.completedSongs) ? Number(value.completedSongs) : 0,
      lastJobCreatedAt: Number.isFinite(value.lastJobCreatedAt) ? Number(value.lastJobCreatedAt) : 0,
      failures: value.failures.filter((failure): failure is string => typeof failure === 'string'),
    };
  } catch {
    return null;
  }
}

export function clearPlaylistImportCheckpoint(storage?: CheckpointStorage): void {
  const target = getCheckpointStorage(storage);
  if (!target) return;
  try {
    target.removeItem(PLAYLIST_IMPORT_CHECKPOINT_KEY);
  } catch {
    // Clearing local recovery metadata is best-effort.
  }
}
