import { randomUUID } from 'node:crypto';

export interface SlskdClientConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

export interface SlskdSearchResponse {
  id?: string | number;
  searchId?: string | number;
}

export interface SlskdSearchStatus {
  id?: string | number;
  isComplete?: boolean;
  fileCount?: number;
  lockedFileCount?: number;
  responses?: SlskdSearchResponseGroup[];
}

export interface SlskdSearchFile {
  filename?: string;
  fileName?: string;
  path?: string;
  fullPath?: string;
  size?: number;
  bitRate?: number;
  bitrate?: number;
  isVariableBitRate?: boolean;
  length?: number;
  isLocked?: boolean;
  [key: string]: unknown;
}

export interface SlskdSearchResponseGroup {
  username?: string;
  userName?: string;
  fileCount?: number;
  hasFreeUploadSlot?: boolean;
  files?: SlskdSearchFile[];
  lockedFiles?: SlskdSearchFile[];
}

export interface SlskdTransferFile {
  id?: string;
  filename?: string;
  fileName?: string;
  state?: string;
  size?: number;
  bytesTransferred?: number;
  [key: string]: unknown;
}

export interface SlskdTransferPeer {
  username?: string;
  directories?: Array<{ directory?: string; files?: SlskdTransferFile[] }>;
}

export interface SlskdDownloadBatchTransfer {
  id?: string;
  username?: string;
  filename?: string;
  state?: string;
  size?: number;
  bytesTransferred?: number;
  averageSpeed?: number;
  stateDescription?: string | null;
  exception?: string | null;
  requestedAt?: string;
  enqueuedAt?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
}

export interface SlskdDownloadBatch {
  id?: string;
  searchId?: string | null;
  username?: string | null;
  transfers?: SlskdDownloadBatchTransfer[] | null;
}

export interface SlskdDownloadBatchFailure {
  filename?: string | null;
  message?: string | null;
}

export interface SlskdDownloadBatchResult {
  batch?: SlskdDownloadBatch;
  failures?: SlskdDownloadBatchFailure[] | null;
}

export interface SlskdConnectionStatus {
  reachable: boolean;
  loggedIn: boolean | null;
  connected: boolean | null;
  message: string;
}

export type SlskdTransferOutcome = 'queued' | 'active' | 'succeeded' | 'failed' | 'unknown';

/**
 * slskd serializes TransferStates as comma-separated flags, not always as a
 * single state. Normalize the flags before deciding whether a transfer ended.
 */
export function classifySlskdTransferState(state: unknown): SlskdTransferOutcome {
  if (typeof state !== 'string' || !state.trim()) return 'unknown';
  const flags = new Set(state.split(',').map((part) => part.trim().toLowerCase()).filter(Boolean));
  if (flags.has('succeeded')) return 'succeeded';
  if (['cancelled', 'timedout', 'errored', 'rejected', 'aborted'].some((flag) => flags.has(flag))) {
    return 'failed';
  }
  if (flags.has('inprogress') || flags.has('initializing')) return 'active';
  if (flags.has('queued') || flags.has('requested')) return 'queued';
  return 'unknown';
}

export class SlskdClientError extends Error {
  constructor(message: string, public readonly statusCode?: number) {
    super(message);
    this.name = 'SlskdClientError';
  }
}

type FetchLike = typeof fetch;

/**
 * Credential-safe slskd v0 API client. It does not download or trust files:
 * the worker must verify a completed transfer from an explicitly mounted
 * download directory before importing it.
 */
export class SlskdClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: SlskdClientConfig, private readonly fetchImpl: FetchLike = fetch) {
    const rawBaseUrl = config.baseUrl.trim().replace(/\\/+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(rawBaseUrl);
    } catch {
      throw new SlskdClientError('slskd base URL must be a valid HTTP(S) URL');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new SlskdClientError('slskd base URL must use HTTP(S) and must not contain credentials');
    }
    if (!config.apiKey.trim()) {
      throw new SlskdClientError('slskd API key is required');
    }
    this.baseUrl = rawBaseUrl;
    this.apiKey = config.apiKey.trim();
    this.timeoutMs = Math.min(120_000, Math.max(1_000, config.timeoutMs ?? 20_000));
  }

  private async request<T>(
    method: string,
    endpoint: string,
    options: { body?: unknown; signal?: AbortSignal } = {},
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('slskd request timed out')), this.timeoutMs);
    const abort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', abort, { once: true });
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
        method,
        headers: {
          'X-API-Key': this.apiKey,
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new SlskdClientError(`slskd request failed with HTTP ${response.status}`, response.status);
      }
      if (response.status === 204) return {} as T;
      const text = await response.text();
      if (!text.trim()) return {} as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new SlskdClientError('slskd returned an invalid JSON response');
      }
    } catch (error) {
      if (error instanceof SlskdClientError) throw error;
      if (options.signal?.aborted) throw new SlskdClientError('slskd request was cancelled');
      throw new SlskdClientError(
        controller.signal.aborted ? 'slskd request timed out' : 'slskd is unreachable',
      );
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abort);
    }
  }

  async testConnection(signal?: AbortSignal): Promise<SlskdConnectionStatus> {
    try {
      const application = await this.request<{ server?: { isLoggedIn?: boolean; isConnected?: boolean } }>(
        'GET',
        '/api/v0/application',
        { signal },
      );
      const loggedIn = typeof application.server?.isLoggedIn === 'boolean'
        ? application.server.isLoggedIn
        : null;
      const connected = typeof application.server?.isConnected === 'boolean'
        ? application.server.isConnected
        : null;
      return {
        reachable: true,
        loggedIn,
        connected,
        message: connected === true
          ? loggedIn === false
            ? 'slskd is connected to Soulseek but the user session is not logged in'
            : 'slskd is reachable and connected to Soulseek'
          : connected === false
            ? 'slskd is reachable but not connected to Soulseek'
            : 'slskd is reachable; Soulseek connection state is not reported by this version',
      };
    } catch {
      return { reachable: false, loggedIn: null, connected: null, message: 'Unable to reach slskd or authenticate with its API key' };
    }
  }

  async startSearch(query: string, signal?: AbortSignal, searchTimeoutMs = 15_000): Promise<string> {
    const searchText = query.trim();
    if (!searchText) throw new SlskdClientError('Soulseek search query cannot be empty');
    const id = randomUUID();
    const result = await this.request<SlskdSearchResponse>('POST', '/api/v0/searches', {
      signal,
      body: {
        id,
        searchText,
        searchTimeout: Math.min(60_000, Math.max(1_000, searchTimeoutMs)),
        fileLimit: 10_000,
        responseLimit: 500,
        filterResponses: true,
        maximumPeerQueueLength: 100,
        minimumResponseFileCount: 1,
      },
    });
    return String(result.id ?? result.searchId ?? id);
  }

  getSearchStatus(searchId: string, signal?: AbortSignal): Promise<SlskdSearchStatus> {
    return this.request('GET', `/api/v0/searches/${encodeURIComponent(searchId)}?includeResponses=true`, { signal });
  }

  async getSearchResponses(searchId: string, signal?: AbortSignal): Promise<SlskdSearchResponseGroup[]> {
    const status = await this.getSearchStatus(searchId, signal);
    if (Array.isArray(status.responses)) return status.responses;
    const result = await this.request<unknown>(
      'GET',
      `/api/v0/searches/${encodeURIComponent(searchId)}/responses`,
      { signal },
    );
    return Array.isArray(result)
      ? result.filter((row): row is SlskdSearchResponseGroup => Boolean(row && typeof row === 'object'))
      : [];
  }

  async stopSearch(searchId: string, signal?: AbortSignal): Promise<void> {
    await this.request('PUT', `/api/v0/searches/${encodeURIComponent(searchId)}`, { signal });
  }

  async deleteSearch(searchId: string, signal?: AbortSignal): Promise<void> {
    await this.request('DELETE', `/api/v0/searches/${encodeURIComponent(searchId)}`, { signal });
  }

  /**
   * Enqueue one selected file using the same per-peer endpoint and payload
   * used by Downtify. Keep this per candidate: it lets the worker try peers
   * in ranked order and observe each peer's own transfer record.
   */
  async enqueueDownload(
    usernameValue: string,
    file: SlskdSearchFile,
    signal?: AbortSignal,
  ): Promise<void> {
    const username = usernameValue.trim();
    const filename = String(file.filename ?? file.fileName ?? file.path ?? file.fullPath ?? '').trim();
    if (!username || !filename) {
      throw new SlskdClientError('Soulseek result is missing its peer or filename');
    }
    const size = Number.isFinite(file.size) ? Math.max(0, Number(file.size)) : 0;
    await this.request<unknown>(
      'POST',
      `/api/v0/transfers/downloads/${encodeURIComponent(username)}`,
      {
        signal,
        body: [{ filename, size }],
      },
    );
  }

  /**
   * Read the shared transfer snapshot and locate the peer/file record.
   * slskd groups downloads by peer, then directory, then file.
   */
  async findTransfer(
    username: string,
    filename: string,
    signal?: AbortSignal,
  ): Promise<SlskdTransferFile | null> {
    const peers = await this.listDownloadTransfers(signal);
    const basename = (value: string) => value.replace(/\\\\/g, '/').split('/').pop()?.toLocaleLowerCase() ?? '';
    for (const peerFilter of [username, '']) {
      for (const peer of peers) {
        if (peerFilter && peer.username !== peerFilter) continue;
        for (const directory of peer.directories ?? []) {
          for (const file of directory.files ?? []) {
            const candidate = String(file.filename ?? file.fileName ?? '');
            if (candidate === filename || (basename(candidate) && basename(candidate) === basename(filename))) {
              return file;
            }
          }
        }
      }
    }
    return null;
  }

  /**
   * Discover slskd's configured download/incomplete folders. These paths
   * are only hints; the worker must confirm that they are mounted locally.
   */
  async remoteDownloadDirectories(signal?: AbortSignal): Promise<string[]> {
    const collect = (value: unknown, found: string[]) => {
      if (Array.isArray(value)) {
        for (const item of value) collect(item, found);
        return;
      }
      if (!value || typeof value !== 'object') return;
      const row = value as Record<string, unknown>;
      const directories = row.directories;
      if (directories && typeof directories === 'object' && !Array.isArray(directories)) {
        const paths = directories as Record<string, unknown>;
        for (const key of ['downloads', 'incomplete', 'download']) {
          const candidate = paths[key];
          if (typeof candidate === 'string' && candidate.trim()) found.push(candidate.trim());
        }
      }
      for (const child of Object.values(row)) collect(child, found);
    };
    for (const endpoint of ['/api/v0/options', '/api/v0/application']) {
      try {
        const data = await this.request<unknown>('GET', endpoint, { signal });
        const found: string[] = [];
        collect(data, found);
        const unique = [...new Set(found)];
        if (unique.length) return unique;
      } catch {
        // Downtify treats these configuration endpoints as best-effort.
      }
    }
    return [];
  }

  /** Fetch one batch and its associated transfer records for progress tracking. */
  getDownloadBatch(batchId: string, signal?: AbortSignal): Promise<SlskdDownloadBatch> {
    const id = batchId.trim();
    if (!id) throw new SlskdClientError('Soulseek batch ID is required');
    return this.request<SlskdDownloadBatch>(
      'GET',
      `/api/v0/transfers/downloads/batches/${encodeURIComponent(id)}`,
      { signal },
    );
  }

  async listDownloadTransfers(signal?: AbortSignal): Promise<SlskdTransferPeer[]> {
    const result = await this.request<unknown>('GET', '/api/v0/transfers/downloads', { signal });
    return Array.isArray(result)
      ? result.filter((row): row is SlskdTransferPeer => Boolean(row && typeof row === 'object'))
      : [];
  }

  async cancelDownload(username: string, transferId: string, signal?: AbortSignal): Promise<void> {
    if (!username.trim() || !transferId.trim()) {
      throw new SlskdClientError('Soulseek transfer peer and ID are required to cancel a transfer');
    }
    await this.request(
      'DELETE',
      `/api/v0/transfers/downloads/${encodeURIComponent(username)}/${encodeURIComponent(transferId)}`,
      { signal },
    );
  }
}
