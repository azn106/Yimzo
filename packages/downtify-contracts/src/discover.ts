import { DowntifyHttpClient, downtifyApi } from './http.js';

export interface DowntifyDiscoverChartTrack {
  readonly song_id: string;
  readonly name: string;
  readonly artists: readonly string[];
  readonly album_name: string;
  readonly cover_url: string;
  readonly duration: number;
  readonly url: string;
  readonly preview_url: string;
  readonly explicit: boolean;
  readonly year: string;
  readonly release_date: string;
  readonly source: 'deezer';
}

export interface DowntifyDiscoverRelease {
  readonly name: string;
  readonly source: 'deezer' | 'spotify' | 'library';
  readonly url?: string;
  readonly cover_url?: string;
  readonly [field: string]: unknown;
}

export interface DowntifyDiscoverChart {
  readonly tracks: readonly DowntifyDiscoverChartTrack[];
  readonly albums: readonly DowntifyDiscoverRelease[];
  readonly artists: readonly DowntifyDiscoverRelease[];
  readonly playlists: readonly DowntifyDiscoverRelease[];
}

export interface DowntifyDiscoverLibraryArtist {
  readonly name: string;
  readonly tracks: number;
  readonly liked: number;
}

export interface DowntifyDiscoverLibraryAlbum {
  readonly artist: string;
  readonly title: string;
}

export interface DowntifyDiscoverBasePayload {
  readonly library: readonly DowntifyDiscoverLibraryArtist[];
}

export interface DowntifyDiscoverCollectionsPayload extends DowntifyDiscoverBasePayload {
  readonly albums: readonly DowntifyDiscoverLibraryAlbum[];
  readonly playlist_ids: readonly string[];
}

export interface DowntifyDiscoverDeezerCollectionsPayload extends DowntifyDiscoverBasePayload {
  readonly albums: readonly DowntifyDiscoverLibraryAlbum[];
  readonly playlist_names: readonly string[];
}

export interface DowntifyDiscoverSpotifyCollectionsPayload extends DowntifyDiscoverCollectionsPayload {
  readonly shown: readonly string[];
}

export interface DowntifyDiscoverArtist {
  readonly name: string;
  readonly deezer_id: string;
  readonly picture_url: string;
  readonly fans: number;
  readonly score: number;
  readonly because: string;
}

export interface DowntifyDiscoverArtists {
  readonly artists: readonly DowntifyDiscoverArtist[];
  readonly seeds: readonly string[];
  readonly partial: boolean;
}

export interface DowntifyDiscoverCollections {
  readonly albums: readonly DowntifyDiscoverRelease[];
  readonly more_albums: readonly DowntifyDiscoverRelease[];
  readonly playlists: readonly DowntifyDiscoverRelease[];
  readonly artist_urls: Readonly<Record<string, string>>;
  readonly partial: boolean;
}

export interface DowntifyDiscoverListenPayload {
  readonly artist?: string;
  readonly track_id?: string;
  readonly played_at?: string;
  readonly play_id?: string;
  readonly title?: string;
  readonly album?: string;
  readonly duration?: number;
  readonly genre?: string;
  readonly file?: string;
}

export interface DowntifyDiscoverListen {
  readonly artist: string;
  readonly [field: string]: unknown;
}

export interface DowntifyDiscoverBlockedArtist {
  readonly name: string;
  readonly [field: string]: unknown;
}

/** Exact endpoint family exposed by Downtify's Discover page and player. */
export class DowntifyDiscoverApi {
  constructor(private readonly http: DowntifyHttpClient = downtifyApi) {}

  chart(limit = 25): Promise<DowntifyDiscoverChart> {
    return this.http.get('/api/discover/chart', { query: { limit } });
  }

  artists(payload: DowntifyDiscoverBasePayload): Promise<DowntifyDiscoverArtists> {
    return this.http.post('/api/discover', payload);
  }

  collections(payload: DowntifyDiscoverCollectionsPayload): Promise<DowntifyDiscoverCollections> {
    return this.http.post('/api/discover/collections', payload);
  }

  deezerCollections(payload: DowntifyDiscoverDeezerCollectionsPayload): Promise<DowntifyDiscoverCollections> {
    return this.http.post('/api/discover/collections/deezer', payload);
  }

  spotifyCollections(payload: DowntifyDiscoverSpotifyCollectionsPayload): Promise<DowntifyDiscoverCollections> {
    return this.http.post('/api/discover/collections/spotify', payload);
  }

  recordListen(payload: DowntifyDiscoverListenPayload | string): Promise<DowntifyDiscoverListen> {
    return this.http.post('/api/discover/listens', typeof payload === 'string' ? { artist: payload } : payload);
  }

  clearListens(): Promise<{ readonly cleared: number }> {
    return this.http.delete('/api/discover/listens');
  }

  blockedArtists(): Promise<readonly DowntifyDiscoverBlockedArtist[]> {
    return this.http.get('/api/discover/blocked');
  }

  blockArtist(name: string): Promise<DowntifyDiscoverBlockedArtist> {
    return this.http.post('/api/discover/blocked', { name });
  }

  unblockArtist(name: string): Promise<{ readonly name: string; readonly removed: boolean }> {
    return this.http.delete('/api/discover/blocked', { query: { name } });
  }
}

export const downtifyDiscoverApi = new DowntifyDiscoverApi();
