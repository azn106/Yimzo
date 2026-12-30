export type DowntifyHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type DowntifyQueryValue = string | number | boolean | null | undefined;
export type DowntifyQuery = Readonly<Record<string, DowntifyQueryValue | readonly DowntifyQueryValue[]>>;

export interface DowntifyRequestOptions {
  readonly method?: DowntifyHttpMethod;
  readonly query?: DowntifyQuery;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly quiet?: boolean;
  readonly responseType?: 'json' | 'blob' | 'text';
  readonly headers?: HeadersInit;
}

export interface DowntifyHttpErrorPayload {
  readonly detail?: unknown;
  readonly message?: unknown;
  readonly [key: string]: unknown;
}

export class DowntifyHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly payload: unknown,
    readonly url: string,
  ) {
    super(message);
    this.name = 'DowntifyHttpError';
  }
}

export type DowntifyFetch = typeof fetch;

/**
 * Small transport shared by the native TSX application and NestJS-facing
 * browser modules. Endpoint-specific DTOs belong in their domain packages;
 * this class deliberately does not invent response envelopes.
 */
export class DowntifyHttpClient {
  private readonly unauthorized = new Set<() => void>();
  private readonly forbidden = new Set<() => void>();

  constructor(
    private readonly baseUrl = '',
    private readonly fetcher: DowntifyFetch = fetch,
  ) {}

  onUnauthorized(listener: () => void): () => void {
    this.unauthorized.add(listener);
    return () => this.unauthorized.delete(listener);
  }

  onForbidden(listener: () => void): () => void {
    this.forbidden.add(listener);
    return () => this.forbidden.delete(listener);
  }

  get<T>(path: string, options: Omit<DowntifyRequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(path: string, body?: unknown, options: Omit<DowntifyRequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'POST', body });
  }

  put<T>(path: string, body?: unknown, options: Omit<DowntifyRequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PUT', body });
  }

  patch<T>(path: string, body?: unknown, options: Omit<DowntifyRequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PATCH', body });
  }

  delete<T>(path: string, options: Omit<DowntifyRequestOptions, 'method'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }

  async request<T>(path: string, options: DowntifyRequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path, options.query);
    const headers = new Headers(options.headers);
    let body: BodyInit | undefined;

    if (options.body !== undefined && options.body !== null) {
      if (options.body instanceof Blob || options.body instanceof FormData || typeof options.body === 'string') {
        body = options.body;
      } else {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(options.body);
      }
    }

    const response = await this.fetcher(url, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body,
      signal: options.signal,
    });

    if (!response.ok) {
      const payload = await this.readErrorPayload(response);
      const detail = this.errorMessage(payload) ?? response.statusText ?? 'Request failed';
      if (response.status === 401 && !path.startsWith('/api/auth/')) {
        for (const listener of this.unauthorized) listener();
      }
      if (response.status === 403 && detail === 'This needs an admin' && !options.quiet) {
        for (const listener of this.forbidden) listener();
      }
      throw new DowntifyHttpError(detail, response.status, payload, url);
    }

    if (response.status === 204) return undefined as T;
    switch (options.responseType ?? 'json') {
      case 'blob': return await response.blob() as T;
      case 'text': return await response.text() as T;
      default: return await response.json() as T;
    }
  }

  private buildUrl(path: string, query?: DowntifyQuery): string {
    const url = new URL(path, this.baseUrl || (typeof location === 'undefined' ? 'http://localhost' : location.origin));
    if (query) {
      for (const [key, raw] of Object.entries(query)) {
        const values = Array.isArray(raw) ? raw : [raw];
        for (const value of values) {
          if (value !== null && value !== undefined) url.searchParams.append(key, String(value));
        }
      }
    }
    return this.baseUrl ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
  }

  private async readErrorPayload(response: Response): Promise<unknown> {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      try { return await response.json(); } catch { return undefined; }
    }
    try { return await response.text(); } catch { return undefined; }
  }

  private errorMessage(payload: unknown): string | undefined {
    if (typeof payload === 'string' && payload.trim()) return payload;
    if (!payload || typeof payload !== 'object') return undefined;
    const data = payload as DowntifyHttpErrorPayload;
    if (typeof data.detail === 'string') return data.detail;
    if (typeof data.message === 'string') return data.message;
    return undefined;
  }
}

export const downtifyApi = new DowntifyHttpClient();
