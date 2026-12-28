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

  private async sendRequest(
    endpoint: 'search' | 'browse',
    body: Record<string, unknown>,
    options: { signal?: AbortSignal } = {},
  ): Promise<YouTubeMusicResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const abortFromCaller = () => controller.abort();
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });

    try {
      const response = await this.fetcher(YTM_API + endpoint, {
        method: 'POST',
        headers: {
          'user-agent': YTM_USER_AGENT,
          accept: '*/*',
          'content-type': 'application/json',
          origin: YTM_ORIGIN,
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

    return this.sendRequest('search', body, { signal: options.signal });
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
}
