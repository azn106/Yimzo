/**
 * YouTube Music WEB_REMIX client primitives ported from Downtify's
 * ytmusicapi 1.12.4 implementation:
 * - ytmusicapi/helpers.py: initialize_context(), initialize_headers()
 * - ytmusicapi/parsers/search.py: get_search_params(), _get_param2()
 * - ytmusicapi/mixins/search.py: SearchMixin.search() request construction
 *
 * Keep this server-side. Do not expose the WEB_REMIX request to browser code.
 * Result parsing and continuation handling are deliberately separate so they
 * can be ported against Downtify's parser rather than approximated here.
 */

export type YouTubeMusicSearchFilter =
  | 'songs'
  | 'videos'
  | 'albums'
  | 'artists'
  | 'playlists'
  | 'community_playlists'
  | 'featured_playlists'
  | 'profiles'
  | 'podcasts'
  | 'episodes';

export interface YouTubeMusicSearchOptions {
  filter?: YouTubeMusicSearchFilter;
  ignoreSpelling?: boolean;
  limit?: number;
  signal?: AbortSignal;
}

export interface YouTubeMusicClientOptions {
  fetcher?: typeof fetch;
  timeoutMs?: number;
  clientVersionDate?: () => string;
}

type YouTubeMusicResponse = Record<string, unknown>;

const YTM_ORIGIN = 'https://music.youtube.com';
const YTM_API = YTM_ORIGIN + '/youtubei/v1/';
const YTM_PARAMS = '?alt=json';
const YTM_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:88.0) Gecko/20100101 Firefox/88.0';

const FILTER_PARAM2: Record<YouTubeMusicSearchFilter, string> = {
  songs: 'II',
  videos: 'IQ',
  albums: 'IY',
  artists: 'Ig',
  playlists: 'Io',
  profiles: 'JY',
  podcasts: 'JQ',
  episodes: 'JI',
  community_playlists: 'EA',
  featured_playlists: 'Dg',
};

/** Exact equivalent of ytmusicapi.parsers.search.get_search_params(). */
export function getYouTubeMusicSearchParams(
  filter?: YouTubeMusicSearchFilter,
  ignoreSpelling = false,
): string | undefined {
  if (!filter && !ignoreSpelling) return undefined;

  if (filter === 'playlists') {
    return 'Eg-KAQwIABAAGAAgACgB' +
      (ignoreSpelling ? 'MABCAggBagoQBBADEAkQBRAK' : 'MABqChAEEAMQCRAFEAo%3D');
  }

  if (filter === 'community_playlists' || filter === 'featured_playlists') {
    return 'EgeKAQQoA' + FILTER_PARAM2[filter] +
      (ignoreSpelling ? 'BQgIIAWoMEA4QChADEAQQCRAF' : 'BagwQDhAKEAMQBBAJEAU%3D');
  }

  if (filter) {
    return 'EgWKAQ' + FILTER_PARAM2[filter] +
      (ignoreSpelling ? 'AUICCAFqDBAOEAoQAxAEEAkQBQ%3D%3D' : 'AWoMEA4QChADEAQQCRAF');
  }

  return 'EhGKAQ4IARABGAEgASgAOAFAAUICCAE%3D';
}

function utcClientVersionDate(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export class YouTubeMusicClient {
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly clientVersionDate: () => string;
  private visitorIdPromise?: Promise<string>;

  constructor(options: YouTubeMusicClientOptions = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.clientVersionDate = options.clientVersionDate ?? utcClientVersionDate;
  }

  private context(): { context: { client: { clientName: string; clientVersion: string }; user: Record<string, never> } } {
    return {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: `1.${this.clientVersionDate()}.01.00`,
        },
        user: {},
      },
    };
  }

  private getVisitorId(signal: AbortSignal): Promise<string> {
    if (!this.visitorIdPromise) {
      this.visitorIdPromise = (async () => {
        const response = await this.fetcher(YTM_ORIGIN, {
          method: 'GET',
          headers: {
            'user-agent': YTM_USER_AGENT,
            accept: '*/*',
            cookie: 'SOCS=CAI',
          },
          signal,
        });
        if (!response.ok) {
          throw new Error(`YouTube Music visitor configuration request failed (HTTP ${response.status})`);
        }
        const html = await response.text();
        const match = html.match(/ytcfg\.set\s*\(\s*({.+?})\s*\)\s*;/s);
        if (!match) return '';
        try {
          const config = JSON.parse(match[1]) as { VISITOR_DATA?: unknown };
          return typeof config.VISITOR_DATA === 'string' ? config.VISITOR_DATA : '';
        } catch {
          return '';
        }
      })().catch((error) => {
        this.visitorIdPromise = undefined;
        throw error;
      });
    }
    return this.visitorIdPromise;
  }

  private async sendRequest(
    endpoint: 'search' | 'browse' | 'next' | 'navigation/resolve_url',
    body: Record<string, unknown>,
    options: { signal?: AbortSignal; additionalQuery?: string } = {},
  ): Promise<YouTubeMusicResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const abortFromCaller = () => controller.abort();
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });

    try {
      const visitorId = await this.getVisitorId(controller.signal);
      const response = await this.fetcher(YTM_API + endpoint + YTM_PARAMS + (options.additionalQuery ?? ''), {
        method: 'POST',
        headers: {
          'user-agent': YTM_USER_AGENT,
          accept: '*/*',
          'content-type': 'application/json',
          origin: YTM_ORIGIN,
          cookie: 'SOCS=CAI',
          ...(visitorId ? { 'x-goog-visitor-id': visitorId } : {}),
        },
        body: JSON.stringify({ ...body, ...this.context() }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`YouTube Music ${endpoint} request failed (HTTP ${response.status})`);
      }

      const payload: unknown = await response.json();
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('YouTube Music returned an invalid response');
      }
      return payload as YouTubeMusicResponse;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  private async fetchSearchContinuations(
    initial: YouTubeMusicResponse,
    body: Record<string, unknown>,
    limit: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const findShelves = (value: any, output: any[] = []): any[] => {
      if (!value || typeof value !== 'object') return output;
      if (Array.isArray(value)) {
        for (const child of value) findShelves(child, output);
        return output;
      }
      if (value.musicShelfRenderer && Array.isArray(value.musicShelfRenderer.contents)) {
        output.push(value.musicShelfRenderer);
        return output;
      }
      for (const child of Object.values(value)) findShelves(child, output);
      return output;
    };

    const shelves = findShelves(initial);
    for (const shelf of shelves) {
      if (!Array.isArray(shelf.contents)) shelf.contents = [];
      if (shelf.contents.length > limit) shelf.contents.splice(limit);
      let count = shelf.contents.length;
      while (count < limit && Array.isArray(shelf.continuations) && shelf.continuations.length > 0) {
        const token = shelf.continuations[0]?.nextContinuationData?.continuation;
        if (typeof token !== 'string' || !token) break;

        // Downtify's get_continuation_params() builds this exact query suffix.
        const suffix = `&ctoken=${token}&continuation=${token}`;
        const response = await this.sendRequest('search', body, {
          signal,
          additionalQuery: suffix,
        });
        const continuation = (response as any)?.continuationContents?.musicShelfContinuation;
        const incoming = continuation?.contents;
        if (!Array.isArray(incoming) || incoming.length === 0) break;

        const remaining = limit - count;
        const accepted = incoming.slice(0, remaining);
        shelf.contents.push(...accepted);
        count += accepted.length;
        shelf.continuations = continuation.continuations ?? [];
      }
    }
  }

  /** Sends the same filtered search request used by Downtify's SearchMixin. */
  async search(
    query: string,
    options: YouTubeMusicSearchOptions = {},
  ): Promise<YouTubeMusicResponse> {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) return {};

    const body: Record<string, unknown> = { query: normalizedQuery };
    const params = getYouTubeMusicSearchParams(options.filter, options.ignoreSpelling ?? false);
    if (params) body.params = params;

    const response = await this.sendRequest('search', body, { signal: options.signal });
    if (options.filter) {
      await this.fetchSearchContinuations(
        response,
        body,
        Math.max(1, options.limit ?? 20),
        options.signal,
      );
    }
    return response;
  }

  /** Resolves YouTube Music URLs to the browse endpoint metadata used by Downtify. */
  async resolveUrl(url: string, options: { signal?: AbortSignal } = {}): Promise<YouTubeMusicResponse> {
    return this.sendRequest('navigation/resolve_url', { url }, { signal: options.signal });
  }

  /** Fetch the same per-track radio queue used by Downtify's Similar tracks. */
  async getWatchPlaylist(videoId: string, options: { limit?: number; radio?: boolean; signal?: AbortSignal } = {}): Promise<YouTubeMusicResponse> {
    const id = videoId.trim();
    if (!id) throw new Error('videoId is required');
    const body: Record<string, unknown> = {
      enablePersistentPlaylistPanel: true,
      isAudioOnly: true,
      tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
      videoId: id,
      playlistId: 'RDAMVM' + id,
      ...(options.radio ? { params: 'wAEB' } : {}),
    };
    return this.sendRequest('next', body, { signal: options.signal });
  }

  /** Artist/channel and album browse calls use the same WEB_REMIX context. */
  async browse(
    browseId: string,
    options: { params?: string; signal?: AbortSignal } = {},
  ): Promise<YouTubeMusicResponse> {
    const body: Record<string, unknown> = { browseId };
    if (options.params) body.params = options.params;
    return this.sendRequest('browse', body, { signal: options.signal });
  }

  /** Fetches the complete grid for a browse endpoint, following continuation tokens up to limit. */
  async browseWithContinuations(
    browseId: string,
    options: { params?: string; limit?: number; signal?: AbortSignal } = {},
  ): Promise<YouTubeMusicResponse> {
    const body: Record<string, unknown> = { browseId };
    if (options.params) body.params = options.params;
    const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 100)));
    const response = await this.sendRequest('browse', body, { signal: options.signal });
    const findGrid = (value: any): any => {
      if (!value || typeof value !== 'object') return null;
      if (Array.isArray(value)) {
        for (const child of value) {
          const found = findGrid(child);
          if (found) return found;
        }
        return null;
      }
      if (value.gridRenderer && typeof value.gridRenderer === 'object') return value.gridRenderer;
      for (const child of Object.values(value)) {
        const found = findGrid(child);
        if (found) return found;
      }
      return null;
    };
    const grid = findGrid(response);
    if (!grid) return response;
    if (!Array.isArray(grid.items)) grid.items = [];
    if (grid.items.length > limit) grid.items.splice(limit);
    while (grid.items.length < limit && Array.isArray(grid.continuations) && grid.continuations.length > 0) {
      const token = grid.continuations[0]?.nextContinuationData?.continuation;
      if (typeof token !== 'string' || !token) break;
      const encodedToken = encodeURIComponent(token);
      const next = await this.sendRequest('browse', body, {
        signal: options.signal,
        additionalQuery: `&ctoken=${encodedToken}&continuation=${encodedToken}`,
      });
      const continuation = (next as any)?.continuationContents?.gridContinuation;
      const incoming = continuation?.items;
      if (!Array.isArray(incoming) || incoming.length === 0) break;
      const accepted = incoming.slice(0, limit - grid.items.length);
      grid.items.push(...accepted);
      grid.continuations = continuation.continuations ?? [];
    }
    return response;
  }
}
