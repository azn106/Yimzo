import { DowntifyHttpClient, downtifyApi } from './http.js';

export interface DowntifySongSearchResult {
  readonly song_id?: string;
  readonly name: string;
  readonly title?: string;
  readonly artists?: readonly string[];
  readonly artist?: string;
  readonly artist_urls?: Readonly<Record<string, string>>;
  readonly album_name?: string;
  readonly album_url?: string;
  readonly cover_url?: string;
  readonly duration?: number;
  readonly explicit?: boolean;
  readonly source?: string;
  readonly url?: string;
  readonly download_by_metadata?: boolean;
  readonly [field: string]: unknown;
}

export interface DowntifyReleaseSearchResult {
  readonly album_id?: string;
  readonly artist_id?: string;
  readonly name: string;
  readonly artist?: string;
  readonly year?: number | string;
  readonly release_type?: string;
  readonly cover_url?: string;
  readonly url?: string;
  readonly source?: string;
  readonly [field: string]: unknown;
}

export interface DowntifyMusicVideoSearchResult {
  readonly video_id: string;
  readonly title: string;
  readonly song_title?: string;
  readonly artists?: readonly string[];
  readonly song_artists?: readonly string[];
  readonly duration?: string;
  readonly duration_seconds?: number;
  readonly thumbnail_url?: string;
  readonly official?: boolean;
  readonly views?: number;
  readonly url?: string;
  readonly library?: {
    readonly file: string;
    readonly title: string;
    readonly artist: string;
    readonly has_video: boolean;
    readonly saved: boolean;
  } | null;
}

export interface DowntifyFinderSearchResult {
  readonly songs: readonly DowntifySongSearchResult[];
  readonly albums: readonly DowntifyReleaseSearchResult[];
  readonly artists: readonly DowntifyReleaseSearchResult[];
}

export interface DowntifyResolvedLink {
  readonly kind: 'track' | 'album' | 'playlist' | 'artist';
  readonly name: string;
  readonly subtitle?: string;
  readonly cover_url?: string;
  readonly year?: string | number;
  readonly tracks?: readonly DowntifySongSearchResult[];
  readonly albums?: readonly DowntifyReleaseSearchResult[];
  readonly [field: string]: unknown;
}

export interface DowntifySimilarTracksResult {
  readonly artist: string;
  readonly track: string;
  readonly source: string;
  readonly tracks: readonly DowntifySongSearchResult[];
}

/**
 * Search/Finder transport for the pinned Downtify API. Results intentionally
 * use the fields consumed by Downtify's cards plus an open extension index:
 * provider payloads contain additional source-specific metadata.
 */
export class DowntifySearchApi {
  constructor(private readonly http: DowntifyHttpClient = downtifyApi) {}

  searchSongs(query: string): Promise<readonly DowntifySongSearchResult[]> {
    return this.http.get('/api/songs/search', { query: { query } });
  }

  searchAlbums(query: string, limit = 25): Promise<readonly DowntifyReleaseSearchResult[]> {
    return this.http.get('/api/albums/search', { query: { query, limit } });
  }

  searchArtists(query: string): Promise<readonly DowntifyReleaseSearchResult[]> {
    return this.http.get('/api/artists/search', { query: { query } });
  }

  searchMusicVideos(query: string): Promise<readonly DowntifyMusicVideoSearchResult[]> {
    return this.http.get('/api/music-video/search', { query: { query } });
  }

  finderSearch(query: string, limit = 25): Promise<DowntifyFinderSearchResult> {
    return this.http.get('/api/finder/search', { query: { query, limit } });
  }

  finderArtist(artistId: string, lang = 'en'): Promise<Record<string, unknown>> {
    return this.http.get('/api/finder/artist', { query: { artist_id: artistId, lang } });
  }

  finderArtistSongs(artistId: string, name: string): Promise<DowntifyFinderSearchResult> {
    return this.http.get('/api/finder/artist/songs', { query: { artist_id: artistId, name } });
  }

  finderArtistAlbums(artistId: string): Promise<readonly DowntifyReleaseSearchResult[]> {
    return this.http.get('/api/finder/artist/albums', { query: { artist_id: artistId } });
  }

  finderTrackCounts(albumIds: readonly string[]): Promise<Readonly<Record<string, number>>> {
    return this.http.get('/api/finder/albums/track_counts', { query: { ids: albumIds.join(',') } });
  }

  finderAlbum(albumId: string): Promise<Record<string, unknown>> {
    return this.http.get('/api/finder/album', { query: { album_id: albumId } });
  }

  resolveLink(url: string): Promise<DowntifyResolvedLink> {
    return this.http.get('/api/url/resolve', { query: { url } });
  }

  similarTracks(artist: string, track: string, limit = 20): Promise<DowntifySimilarTracksResult> {
    return this.http.get('/api/similar/tracks', { query: { artist, track, limit } });
  }
}

export const downtifySearchApi = new DowntifySearchApi();
