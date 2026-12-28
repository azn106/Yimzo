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

  /** Fetches Downtify's complete watch/radio playlist, following playlist-panel continuations. */
  async getWatchPlaylist(
    videoId: string,
    options: { limit?: number; radio?: boolean; signal?: AbortSignal } = {},
  ): Promise<YouTubeMusicResponse> {
    const id = videoId.trim();
    if (!id) throw new Error('videoId is required');

    const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 25)));
    const body: Record<string, unknown> = {
      enablePersistentPlaylistPanel: true,
      isAudioOnly: true,
      tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
      videoId: id,
      playlistId: 'RDAMVM' + id,
      ...(options.radio ? { params: 'wAEB' } : {}),
    };

    const findPanel = (value: any): any => {
      if (!value || typeof value !== 'object') return null;
      if (Array.isArray(value)) {
        for (const child of value) {
          const found = findPanel(child);
          if (found) return found;
        }
        return null;
      }
      if (value.playlistPanelRenderer && typeof value.playlistPanelRenderer === 'object') {
        return value.playlistPanelRenderer;
      }
      for (const child of Object.values(value)) {
        const found = findPanel(child);
        if (found) return found;
      }
      return null;
    };

    const readText = (value: any): string => {
      if (typeof value?.simpleText === 'string') return value.simpleText;
      if (Array.isArray(value?.runs)) {
        return value.runs.map((run: any) => typeof run?.text === 'string' ? run.text : '').join('');
      }
      return '';
    };

    const parsePanelTrack = (entry: any): Record<string, unknown> | null => {
      const row = entry?.playlistPanelVideoRenderer;
      if (!row) return null;
      const endpointId = row.navigationEndpoint?.watchEndpoint?.videoId;
      const videoId = typeof row.videoId === 'string' ? row.videoId
        : typeof endpointId === 'string' ? endpointId : undefined;
      const title = readText(row.title).trim();
      if (!videoId || !title) return null;

      const bylineRuns = row.longBylineText?.runs ?? row.shortBylineText?.runs ?? [];
      const artists: Array<{ name: string; id?: string }> = [];
      let album: { name: string; id?: string } | undefined;
      for (const run of bylineRuns) {
        const name = typeof run?.text === 'string' ? run.text.trim() : '';
        if (!name || name === '•' || name === '·') continue;
        const browseId = run.navigationEndpoint?.browseEndpoint?.browseId;
        if (typeof browseId === 'string' && (browseId.startsWith('MPRE') || browseId.includes('release_detail'))) {
          album = { name, id: browseId };
        } else if (typeof browseId === 'string') {
          artists.push({ name, id: browseId });
        } else if (!/^(\d+:)?\d{1,2}:\d{2}$/.test(name) && !/^\d{4}$/.test(name)) {
          artists.push({ name });
        }
      }

      const thumbnails = row.thumbnail?.thumbnails;
      const length = readText(row.lengthText).trim();
      const explicit = (row.badges ?? []).some((badge: any) =>
        /explicit/i.test(String(badge?.musicInlineBadgeRenderer?.accessibilityData?.accessibilityData?.label ?? '')),
      );
      return {
        videoId,
        title,
        artists,
        ...(album ? { album } : {}),
        ...(length ? { length } : {}),
        ...(Array.isArray(thumbnails) ? { thumbnail: thumbnails } : {}),
        isExplicit: explicit,
      };
    };

    const initial = await this.sendRequest('next', body, { signal: options.signal });
    const panel = findPanel(initial);
    if (!panel) {
      // Keep the wire response intact when YouTube changes its renderer shape;
      // callers still receive a safe empty tracks list rather than a false result.
      return { ...initial, tracks: Array.isArray((initial as any).tracks) ? (initial as any).tracks : [] };
    }

    const tracks: Array<Record<string, unknown>> = [];
    const appendRows = (rows: unknown) => {
      if (!Array.isArray(rows)) return;
      for (const row of rows) {
        if (tracks.length >= limit) break;
        const parsed = parsePanelTrack(row);
        if (parsed) tracks.push(parsed);
      }
    };

    appendRows(panel.contents);
    let continuations = panel.continuations;
    const seenTokens = new Set<string>();
    while (tracks.length < limit && Array.isArray(continuations) && continuations.length > 0) {
      const token = continuations[0]?.nextContinuationData?.continuation
        ?? continuations[0]?.reloadContinuationData?.continuation;
      if (typeof token !== 'string' || !token || seenTokens.has(token)) break;
      seenTokens.add(token);

      const encodedToken = encodeURIComponent(token);
      const next = await this.sendRequest('next', body, {
        signal: options.signal,
        additionalQuery: `&ctoken=${encodedToken}&continuation=${encodedToken}`,
      });
      const continuation = (next as any)?.continuationContents?.playlistPanelContinuation;
      if (!continuation || !Array.isArray(continuation.contents) || continuation.contents.length === 0) break;
      appendRows(continuation.contents);
      continuations = continuation.continuations;
    }

    return {
      ...initial,
      tracks,
      playlistId: typeof (initial as any).playlistId === 'string'
        ? (initial as any).playlistId : 'RDAMVM' + id,
      lyrics: (initial as any).lyrics ?? null,
      related: (initial as any).related ?? null,
    };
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
