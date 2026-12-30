import { DowntifyHttpError } from './http.js';
import {
  DowntifySearchApi,
  downtifySearchApi,
  type DowntifyMusicVideoSearchResult,
  type DowntifyReleaseSearchResult,
  type DowntifySongSearchResult,
} from './search.js';

export interface DowntifySearchSnapshot {
  readonly query: string;
  readonly songs: readonly DowntifySongSearchResult[];
  readonly albums: readonly DowntifyReleaseSearchResult[];
  readonly artists: readonly DowntifyReleaseSearchResult[];
  readonly videos: readonly DowntifyMusicVideoSearchResult[];
  readonly loading: boolean;
  readonly error: string;
}

export interface DowntifySearchOptions {
  readonly searchAlbums?: boolean;
  readonly libraryOnly?: boolean;
}

const EMPTY: DowntifySearchSnapshot = {
  query: '',
  songs: [],
  albums: [],
  artists: [],
  videos: [],
  loading: false,
  error: '',
};

/** Coordinates Downtify's independent search sections and stale-request guard. */
export class DowntifySearchCoordinator {
  private sequence = 0;
  private snapshot: DowntifySearchSnapshot = EMPTY;
  private readonly listeners = new Set<(snapshot: DowntifySearchSnapshot) => void>();

  constructor(private readonly api: DowntifySearchApi = downtifySearchApi) {}

  get state(): DowntifySearchSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: DowntifySearchSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  reset(): void {
    this.sequence += 1;
    this.publish(EMPTY);
  }

  async searchFor(rawQuery: string, options: DowntifySearchOptions = {}): Promise<DowntifySearchSnapshot> {
    const query = String(rawQuery ?? '').trim();
    if (!query) {
      this.reset();
      return this.snapshot;
    }

    const sequence = ++this.sequence;
    this.publish({ ...this.snapshot, query, loading: true, error: '' });
    const withAlbums = options.searchAlbums !== false;
    const libraryOnly = options.libraryOnly === true;
    const [songs, albums, artists, videos] = await Promise.allSettled([
      this.api.searchSongs(query),
      withAlbums ? this.api.searchAlbums(query) : Promise.resolve([]),
      this.api.searchArtists(query),
      libraryOnly ? Promise.resolve([]) : this.api.searchMusicVideos(query),
    ]);

    // A later search or reset owns the visible state. Never let an older
    // network response overwrite it.
    if (sequence !== this.sequence) return this.snapshot;

    const songRows = songs.status === 'fulfilled' ? songs.value : [];
    const error = songs.status === 'rejected'
      ? this.errorMessage(songs.reason)
      : '';
    this.publish({
      query,
      songs: songRows,
      albums: albums.status === 'fulfilled' ? albums.value : [],
      artists: artists.status === 'fulfilled' ? artists.value : [],
      videos: videos.status === 'fulfilled' ? videos.value : [],
      loading: false,
      error,
    });
    return this.snapshot;
  }

  private errorMessage(error: unknown): string {
    if (error instanceof DowntifyHttpError) return error.message;
    if (error instanceof Error) return error.message;
    if (error && typeof error === 'object') {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') return message;
    }
    return '';
  }

  private publish(snapshot: DowntifySearchSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }
}
