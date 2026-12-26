import type { SlskdSearchResponseGroup } from './slskd-client.js';
import {
  buildSlskdSearchQueries,
  buildSlskdRelaxedSearchQueries,
  type SlskdSongSearchMetadata,
} from './slskd-client.js';
import { orderSlskdCandidatesByPastFailures } from './slskd-failure-memory.js';
import {
  rankSlskdCandidates,
  selectSlskdDownloadCandidates,
  slskdMinimumMatchScore,
  type SlskdCandidate,
  type SlskdMatchSettings,
  type SlskdSongMetadata,
} from './slskd-matcher.js';

export type SlskdSearchMissReason =
  | 'search_failed'
  | 'search_timeout'
  | 'no_results'
  | 'no_match'
  | 'low_confidence'
  | 'quality_filtered'
  | 'transfer_failed';

export interface SlskdSearchSettings extends SlskdMatchSettings {
  search_retries?: number;
  search_poll_seconds?: number;
  download_timeout_seconds?: number;
  max_parallel_downloads?: number;
  queued_timeout_seconds?: number;
  poll_interval_seconds?: number;
  poll_max_attempts?: number;
}

export interface SlskdSearchClientPort {
  startSearch(query: string, signal?: AbortSignal): Promise<string>;
  getSearchStatus(searchId: string, signal?: AbortSignal): Promise<{
    isComplete?: boolean;
    fileCount?: number;
    lockedFileCount?: number;
  }>;
  getSearchResponses(searchId: string, signal?: AbortSignal): Promise<SlskdSearchResponseGroup[]>;
  deleteSearch(searchId: string, signal?: AbortSignal): Promise<void>;
}

export interface SlskdSearchProgress {
  (percent: number, message: string): void;
}

export interface SlskdSearchSelection {
  status: 'selected';
  query: string;
  searchId: string;
  deadline: number;
  candidates: SlskdCandidate[];
  selected: SlskdCandidate[];
  /** Keep the search alive through transfer polling; call both in the caller's finally. */
  cleanup(): Promise<void>;
  release(): void;
  dispose(): Promise<void>;
}

export interface SlskdSearchMiss {
  status: 'miss';
  reason: SlskdSearchMissReason | 'no_match';
  detail: string;
}

export type SlskdSearchResult = SlskdSearchSelection | SlskdSearchMiss;

function abortError(): Error {
  return Object.assign(new Error('Soulseek search was cancelled'), { name: 'AbortError' });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.trunc(parsed))) : fallback;
}

function orInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value) || fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Downtify holds one global Soulseek semaphore slot from search through the
 * transfer. This gate can be shared by every download in the worker process.
 */
export class SlskdConcurrencyGate {
  private active = 0;
  private limit = 3;
  private readonly waiters: Array<{
    resolve: (release: () => void) => void;
    reject: (error: Error) => void;
    signal?: AbortSignal;
    onAbort?: () => void;
  }> = [];

  async acquire(limit: number, signal?: AbortSignal): Promise<() => void> {
    this.limit = boundedInteger(limit, 3, 1, 8);
    throwIfAborted(signal);
    if (this.active < this.limit && this.waiters.length === 0) {
      this.active += 1;
      return this.makeRelease();
    }
    return new Promise((resolve, reject) => {
      const waiter: (typeof this.waiters)[number] = { resolve, reject, signal };
      waiter.onAbort = () => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(abortError());
        this.wake();
      };
      signal?.addEventListener('abort', waiter.onAbort, { once: true });
      this.waiters.push(waiter);
      this.wake();
    });
  }

  private makeRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      this.wake();
    };
  }

  private wake(): void {
    while (this.active < this.limit && this.waiters.length > 0) {
      const waiter = this.waiters.shift()!;
      waiter.signal?.removeEventListener('abort', waiter.onAbort!);
      if (waiter.signal?.aborted) {
        waiter.reject(abortError());
        continue;
      }
      this.active += 1;
      waiter.resolve(this.makeRelease());
    }
  }
}

export const sharedSlskdConcurrencyGate = new SlskdConcurrencyGate();

function busyResponses(responses: SlskdSearchResponseGroup[]): SlskdSearchResponseGroup[] {
  return responses.filter((response) =>
    response.hasFreeUploadSlot !== true && Number(response.fileCount || response.files?.length || 0) > 0,
  );
}

async function deleteSearchQuietly(client: SlskdSearchClientPort, searchId: string): Promise<void> {
  if (!searchId) return;
  await client.deleteSearch(searchId).catch(() => undefined);
}

export async function searchSlskdCandidates(params: {
  client: SlskdSearchClientPort;
  song: SlskdSongMetadata;
  settings: SlskdSearchSettings;
  signal?: AbortSignal;
  onProgress?: SlskdSearchProgress;
  gate?: SlskdConcurrencyGate;
  now?: () => number;
}): Promise<SlskdSearchResult> {
  const { client, song, settings, signal, onProgress } = params;
  const now = params.now ?? (() => performance.now());
  const gate = params.gate ?? sharedSlskdConcurrencyGate;
  const release = await gate.acquire(settings.max_parallel_downloads ?? 3, signal);
  let keepSlot = false;
  let activeSearchId = '';
  const missOrder: SlskdSearchMissReason[] = [
    'search_failed','search_timeout','no_results','no_match','low_confidence','quality_filtered','transfer_failed',
  ];
  let miss: SlskdSearchMiss | null = null;
  const recordMiss = (reason: SlskdSearchMissReason, detail = '') => {
    if (!miss || missOrder.indexOf(reason) >= missOrder.indexOf(miss.reason as SlskdSearchMissReason)) {
      miss = { status: 'miss', reason, detail: detail.slice(0, 200) };
    }
  };
  const cleanupActiveSearch = async () => {
    const id = activeSearchId;
    activeSearchId = '';
    await deleteSearchQuietly(client, id);
  };

  try {
    const queries = buildSlskdSearchQueries(song as SlskdSongSearchMetadata);
    if (!queries.length) return { status: 'miss', reason: 'no_match', detail: 'no title or artist to search for' };
    const timeoutSeconds = boundedInteger(settings.download_timeout_seconds, 600, 30, 3600);
    const deadline = now() + timeoutSeconds * 1000;
    const retries = orInteger(settings.search_retries, 5, 1, 100);
    const pollMs = orInteger(settings.search_poll_seconds, 15, 1, 120) * 1_000;
    const report = (percent: number, message: string) => { try { onProgress?.(percent, message); } catch { /* progress reporting must not break provider work */ } };
    const minScore = slskdMinimumMatchScore(settings);
    let answered = false;
    let loosenedFrom: number | null = null;
  
    for (let index = 0; index < queries.length; index += 1) {
      if (loosenedFrom !== null && index >= loosenedFrom && answered) break;
      if (loosenedFrom === null && index === queries.length - 1 && !answered) {
        loosenedFrom = queries.length;
        queries.push(...buildSlskdRelaxedSearchQueries(song, queries));
      }
      throwIfAborted(signal);
      if (now() >= deadline) {
        recordMiss('search_timeout', 'Soulseek search deadline elapsed');
        break;
      }

      const query = queries[index];
      report(8, 'searching');
      try {
        activeSearchId = await client.startSearch(query, signal);
      } catch {
        recordMiss('search_failed', query);
        activeSearchId = '';
        continue;
      }

      let complete = false;
      let searchCompletedEmpty = false;
      for (let attempt = 0; attempt < retries; attempt += 1) {
        throwIfAborted(signal);
        if (now() >= deadline) break;
        try {
          report(5 + (attempt / retries) * 30, 'searching');
          const status = await client.getSearchStatus(activeSearchId, signal);
          if (status.isComplete) {
            const fileCount = Number(status.fileCount ?? 0);
            const lockedCount = Number(status.lockedFileCount ?? 0);
            complete = fileCount > 0 && fileCount !== lockedCount;
            searchCompletedEmpty = !complete;
            break;
          }
        } catch {
          break;
        }
        if (attempt + 1 < retries) {
          await sleep(Math.min(pollMs, Math.max(0, deadline - now())), signal);
        }
      }
      if (!complete) {
        recordMiss(searchCompletedEmpty ? 'no_results' : 'search_timeout', searchCompletedEmpty ? 'search completed with no free files' : query);
        await cleanupActiveSearch();
        continue;
      }

      let rawResponses: SlskdSearchResponseGroup[] = [];
      try {
        rawResponses = await client.getSearchResponses(activeSearchId, signal);
      } catch {
        rawResponses = [];
      }
      if (rawResponses.length > 0) answered = true;
      const free = rawResponses.filter((response) => response.hasFreeUploadSlot === true);
      const busy = busyResponses(rawResponses);
      if (free.length === 0 && busy.length === 0) {
        recordMiss('no_results', rawResponses.length ? 'no free peer has an unlocked file' : 'nobody had the song');
        await cleanupActiveSearch();
        continue;
      }

      let ranked = rankSlskdCandidates(song, free, settings);
      if (ranked.length === 0 && busy.length > 0) {
        ranked = rankSlskdCandidates(song, busy, settings, { includeBusy: true });
      }
      if (ranked.length === 0 && free.length > 0) {
        ranked = rankSlskdCandidates(song, free, settings, { allowMixVariants: true });
      }
      if (ranked.length === 0) {
        recordMiss('no_match', `${rawResponses.length} users answered`);
        await cleanupActiveSearch();
        continue;
      }

      const qualified = ranked.filter((candidate) => candidate.match_score >= minScore);
      if (qualified.length === 0) {
        const top = ranked[0];
        recordMiss('low_confidence', `best match ${top.match_score}, needs ${minScore}: ${top.filename.split(/[\\/]/).pop() ?? top.filename}`);
        await cleanupActiveSearch();
        continue;
      }
      const qualitySelected = selectSlskdDownloadCandidates(qualified, settings);
      if (qualitySelected.length === 0) {
        recordMiss('quality_filtered', `${qualified.length} matching files failed format/bitrate rules`);
        await cleanupActiveSearch();
        continue;
      }
      const selected = orderSlskdCandidatesByPastFailures(qualitySelected);
      if (selected.length === 0) {
        recordMiss('transfer_failed', 'all selected copies failed recently');
        await cleanupActiveSearch();
        return miss ?? { status: 'miss', reason: 'transfer_failed', detail: 'all selected copies failed recently' };
      }

      const searchId = activeSearchId;
      const cleanup = async () => {
        if (activeSearchId === searchId) activeSearchId = '';
        await deleteSearchQuietly(client, searchId);
      };
      const selectedResult: SlskdSearchSelection = {
        status: 'selected',
        query,
        searchId,
        deadline,
        candidates: ranked,
        selected,
        cleanup,
        release,
        dispose: async () => { try { await cleanup(); } finally { release(); } },
      };
      keepSlot = true;
      return selectedResult;
    }

    await cleanupActiveSearch();
    return miss ?? { status: 'miss', reason: 'no_match', detail: '' };
  } catch (error) {
    await cleanupActiveSearch();
    throw error;
  } finally {
    if (!keepSlot) release();
  }
}
