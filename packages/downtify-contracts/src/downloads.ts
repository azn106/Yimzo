import { DowntifyHttpClient, downtifyApi } from './http.js';
import type { DowntifySongSearchResult } from './search.js';

export interface DowntifyDownloadBatchRequest {
  readonly songs: readonly DowntifySongSearchResult[];
  readonly playlist_url?: string;
  readonly playlist_name?: string;
  readonly cover_url?: string;
  readonly generate_m3u?: boolean;
  readonly as_album?: boolean;
  readonly skip_if_in_library?: boolean;
}

export interface DowntifyDownloadBatchResponse {
  readonly job_ids: readonly (string | number)[];
  readonly count: number;
  readonly already_in_library?: readonly unknown[];
  readonly [field: string]: unknown;
}

export interface DowntifyMusicVideoSongRequest {
  readonly title: string;
  readonly artists?: readonly string[];
  readonly duration?: number;
  readonly video_id?: string;
}

export interface DowntifyMusicVideoSaved {
  readonly file: string;
  readonly video: string;
  readonly video_id: string;
}

export interface DowntifyDownloadUrlHints extends Record<string, unknown> {
  readonly url: string;
}

function createClientId(): string {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) throw new Error('Secure random UUID support is required for Downtify client sessions');
  return id;
}

/** Native client for Downtify's download and music-video operations. */
export class DowntifyDownloadApi {
  readonly clientId: string;

  constructor(
    private readonly http: DowntifyHttpClient = downtifyApi,
    clientId = createClientId(),
  ) {
    this.clientId = clientId;
  }

  downloadUrl(song: string | DowntifyDownloadUrlHints): Promise<string> {
    const url = typeof song === 'string' ? song : song.url;
    const hints = typeof song === 'string' ? undefined : song;
    return this.http.post('/api/download/url', hints, {
      query: { url, client_id: this.clientId },
    });
  }

  downloadBatch(payload: DowntifyDownloadBatchRequest): Promise<DowntifyDownloadBatchResponse> {
    return this.http.post('/api/download/batch', payload);
  }

  downloadAlbum(url: string): Promise<unknown> {
    return this.http.post('/api/download/album', null, { query: { url } });
  }

  downloadCsv(payload: {
    readonly csv: string;
    readonly playlist_name?: string;
    readonly generate_m3u?: boolean;
  }): Promise<unknown> {
    return this.http.post('/api/download/csv', payload);
  }

  musicVideoSong(input: DowntifyMusicVideoSongRequest): Promise<DowntifySongSearchResult> {
    return this.http.get('/api/music-video/song', {
      query: {
        title: input.title,
        artist: input.artists ?? [],
        duration: input.duration ?? 0,
        video_id: input.video_id ?? '',
      },
    });
  }

  saveMusicVideo(videoId: string, file: string): Promise<DowntifyMusicVideoSaved> {
    return this.http.post('/api/music-video/download', { video_id: videoId, file });
  }

  musicVideoPreviewUrl(videoId: string, duration = 0): string {
    const params = new URLSearchParams({ video_id: videoId });
    if (Number(duration) > 0) params.set('duration', String(duration));
    return `/api/music-video/preview?${params.toString()}`;
  }
}

export const downtifyDownloadApi = new DowntifyDownloadApi();
