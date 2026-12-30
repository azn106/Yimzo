import { describe, expect, it, vi } from 'vitest';
import { DowntifyHttpClient, DowntifyHttpError } from '../src/http.js';

function response(status: number, payload: unknown, statusText = ''): Response {
  return new Response(payload === undefined ? null : JSON.stringify(payload), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Downtify HTTP transport', () => {
  it('sends credentials, serializes query parameters and JSON bodies', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      response(200, { ok: true }),
    ) as unknown as typeof fetch;
    const client = new DowntifyHttpClient('', fetcher);
    await expect(client.post('/api/example', { title: 'Song' }, { query: { page: 2, hidden: false } }))
      .resolves.toEqual({ ok: true });
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('/api/example?page=2&hidden=false');
    expect(init.credentials).toBe('include');
    expect(init.headers.get('Content-Type')).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ title: 'Song' }));
  });

  it('notifies unauthorized listeners for protected endpoints, not auth endpoints', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(response(401, { detail: 'Not signed in' }))
      .mockResolvedValueOnce(response(401, { detail: 'Bad credentials' }));
    const client = new DowntifyHttpClient('', fetcher as unknown as typeof fetch);
    const listener = vi.fn();
    client.onUnauthorized(listener);
    await expect(client.get('/api/library')).rejects.toBeInstanceOf(DowntifyHttpError);
    await expect(client.post('/api/auth/login', {})).rejects.toBeInstanceOf(DowntifyHttpError);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('notifies for the canonical admin denial unless the request is quiet', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(response(403, { detail: 'This needs an admin' }))
      .mockResolvedValueOnce(response(403, { detail: 'This needs an admin' }));
    const client = new DowntifyHttpClient('', fetcher as unknown as typeof fetch);
    const listener = vi.fn();
    client.onForbidden(listener);
    await expect(client.get('/api/maintenance')).rejects.toBeInstanceOf(DowntifyHttpError);
    await expect(client.get('/api/maintenance', { quiet: true })).rejects.toBeInstanceOf(DowntifyHttpError);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('supports binary responses and preserves status and payload on errors', async () => {
    const blob = new Blob(['audio']);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(blob, { status: 200 }))
      .mockResolvedValueOnce(response(507, { detail: 'Storage quota exceeded' }));
    const client = new DowntifyHttpClient('', fetcher as unknown as typeof fetch);
    await expect(client.get('/api/stream/file', { responseType: 'blob' })).resolves.toBeInstanceOf(Blob);
    await expect(client.post('/api/download/url', {})).rejects.toMatchObject({
      status: 507,
      message: 'Storage quota exceeded',
      payload: { detail: 'Storage quota exceeded' },
    });
  });
});
