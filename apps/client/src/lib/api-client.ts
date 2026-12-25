export type ApiFetch = typeof fetch;

export interface ApiSchema<T> {
  parse(value: unknown): T;
}

export interface ApiErrorPayload {
  message?: string | string[];
  error?: string;
  code?: string;
  errorCode?: string;
  details?: unknown;
  errors?: unknown;
  requestId?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
  readonly requestId?: string;
  readonly payload?: unknown;

  constructor(options: {
    message: string;
    status: number;
    code?: string;
    details?: unknown;
    requestId?: string;
    payload?: unknown;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
    this.payload = options.payload;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function messageFrom(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const messages = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    if (messages.length) return messages.join('; ');
  }
  return undefined;
}

async function createApiError(response: Response): Promise<ApiError> {
  let payload: unknown;
  const body = await response.clone().text().catch(() => '');

  if (body) {
    try {
      payload = JSON.parse(body) as unknown;
    } catch {
      payload = body;
    }
  }

  const record = isRecord(payload) ? payload : undefined;
  const message =
    messageFrom(record?.message) ||
    messageFrom(record?.error) ||
    messageFrom(payload) ||
    response.statusText ||
    `Request failed (HTTP ${response.status})`;

  return new ApiError({
    message,
    status: response.status,
    code: messageFrom(record?.code) || messageFrom(record?.errorCode),
    details: record?.details ?? record?.errors,
    requestId:
      messageFrom(record?.requestId) ||
      response.headers.get('x-request-id') ||
      response.headers.get('x-correlation-id') ||
      undefined,
    payload,
  });
}

/**
 * Make an API request using the shared HttpOnly-cookie session by default.
 * Guest flows may pass an explicit Authorization header; no credentials are
 * generated, persisted or retried by this helper.
 */
export async function apiRequest(
  input: RequestInfo | URL,
  init: RequestInit = {},
  fetcher: ApiFetch = fetch,
): Promise<Response> {
  const response = await fetcher(input, {
    ...init,
    credentials: init.credentials ?? 'include',
  });

  if (!response.ok) {
    throw await createApiError(response);
  }

  return response;
}

/**
 * Read a JSON API response. Pass a shared Zod schema (or another parser with
 * the same parse contract) when runtime response validation is appropriate.
 * A 204 response resolves to undefined; use apiRequest for streaming or binary
 * responses and for endpoints that need direct Response access.
 */
export async function apiJson<T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  schema?: ApiSchema<T>,
  fetcher: ApiFetch = fetch,
): Promise<T> {
  const response = await apiRequest(input, init, fetcher);
  if (response.status === 204) return undefined as T;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    throw new ApiError({
      message: 'The server returned an invalid JSON response.',
      status: response.status,
      code: 'invalid_json',
      details: error,
    });
  }

  if (!schema) return payload as T;

  try {
    return schema.parse(payload);
  } catch (error) {
    throw new ApiError({
      message: 'The server response did not match the expected format.',
      status: response.status,
      code: 'invalid_response',
      details: error,
      payload,
    });
  }
}
