import { DowntifyHttpClient, downtifyApi } from './http.js';

export type DowntifyQueueStatus = 'queued' | 'downloading' | 'done' | 'failed' | string;

export interface DowntifyQueueJob {
  readonly song_id?: string;
  readonly status: DowntifyQueueStatus;
  /** 1-based position among queued/downloading jobs; null after completion. */
  readonly position: number | null;
  readonly user_ids: readonly string[];
  readonly [field: string]: unknown;
}

export interface DowntifyQueueState {
  readonly paused: boolean;
  readonly focus: boolean;
  readonly state: 'running' | 'pausing' | 'paused' | string;
  readonly active: number;
  readonly monitors_paused: boolean;
  readonly global_pause_supported: boolean;
  readonly can_control: boolean;
}

export interface DowntifyMissingQueueSongs {
  readonly songs: readonly Record<string, unknown>[];
  readonly total: number;
}

export class DowntifyQueueApi {
  constructor(private readonly http: DowntifyHttpClient = downtifyApi) {}

  list(): Promise<readonly DowntifyQueueJob[]> {
    return this.http.get('/api/queue');
  }

  state(): Promise<DowntifyQueueState> {
    return this.http.get('/api/queue/state');
  }

  missing(): Promise<DowntifyMissingQueueSongs> {
    return this.http.get('/api/queue/missing');
  }

  clear(): Promise<{ readonly cleared: boolean }> {
    return this.http.delete('/api/queue');
  }

  clearCompleted(): Promise<{ readonly removed: number }> {
    return this.http.delete('/api/queue/completed');
  }

  remove(songId: string): Promise<{ readonly removed: boolean }> {
    return this.http.delete('/api/queue/item', { query: { song_id: songId } });
  }

  pause(): Promise<DowntifyQueueState> {
    return this.http.post('/api/queue/pause');
  }

  resume(): Promise<DowntifyQueueState> {
    return this.http.post('/api/queue/resume');
  }
}

export const downtifyQueueApi = new DowntifyQueueApi();
