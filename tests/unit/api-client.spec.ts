import { describe, expect, it } from 'vitest';
import { UserSummarySchema } from '@yimsta/contracts';
import { ApiError, apiJson, apiRequest, type ApiFetch } from '../../apps/client/src/lib/api-client.ts';

describe('shared client API request boundary', () => {
  it('includes the HttpOnly-cookie credentials by default and returns parsed JSON', async () => {
    let capturedInit: RequestInit | undefined;
    const fetcher: ApiFetch = async (_input, init) => {
      capturedInit = init;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await expect(apiJson<{ ok: boolean }>('/api/health', {}, undefined, fetcher)).resolves.toEqual({ ok: true });
    expect(capturedInit?.credentials).toBe('include');
  });

  it('preserves explicit guest credentials and abort signals', async () => {
    const controller = new AbortController();
    let capturedInit: RequestInit | undefined;
    const fetcher: ApiFetch = async (_input, init) => {
      capturedInit = init;
      return new Response(null, { status: 204 });
    };

    await apiRequest('/api/downloader/resolve', {
      method: 'POST',
      headers: { Authorization: 'Bearer guest-token' },
      signal: controller.signal,
    }, fetcher);

    expect(capturedInit?.credentials).toBe('include');
    expect(new Headers(capturedInit?.headers).get('Authorization')).toBe('Bearer guest-token');
    expect(capturedInit?.signal).toBe(controller.signal);
  });

  it('maps structured API errors without losing status, code, details or request ID', async () => {
    const fetcher: ApiFetch = async () => new Response(JSON.stringify({
      message: ['Not allowed', 'Ask an administrator'],
      code: 'forbidden',
      details: { requiredRole: 'admin' },
      requestId: 'request-123',
    }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });

    await expect(apiJson('/api/admin', {}, undefined, fetcher)).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Not allowed; Ask an administrator',
      status: 403,
      code: 'forbidden',
      details: { requiredRole: 'admin' },
      requestId: 'request-123',
    });
  });

  it('uses a plain-text response as the error message and does not retry mutations', async () => {
    let calls = 0;
    const fetcher: ApiFetch = async () => {
      calls += 1;
      return new Response('upstream unavailable', { status: 502, statusText: 'Bad Gateway' });
    };

    await expect(apiRequest('/api/downloader/jobs', { method: 'POST' }, fetcher)).rejects.toMatchObject({
      name: 'ApiError',
      message: 'upstream unavailable',
      status: 502,
    });
    expect(calls).toBe(1);
  });

  it('validates JSON through the supplied shared-schema parse contract', async () => {
    const fetcher: ApiFetch = async () => new Response(JSON.stringify({ id: 7 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const schema = {
      parse(value: unknown) {
        if (!value || typeof value !== 'object' || !('id' in value)) throw new Error('Missing id');
        return { id: Number((value as { id: unknown }).id) };
      },
    };

    await expect(apiJson('/api/users/7', {}, schema, fetcher)).resolves.toEqual({ id: 7 });
  });

  it('accepts a shared Zod response schema from the contracts workspace', async () => {
    const fetcher: ApiFetch = async () => new Response(JSON.stringify({
      id: 7,
      username: 'listener',
      role: 'user',
      createdAt: '2026-12-25T00:00:00.000Z',
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    await expect(apiJson('/api/users/7', {}, UserSummarySchema, fetcher)).resolves.toMatchObject({
      id: 7,
      username: 'listener',
      role: 'user',
    });
  });

  it('returns undefined for 204 responses and reports malformed JSON consistently', async () => {
    const emptyFetcher: ApiFetch = async () => new Response(null, { status: 204 });
    await expect(apiJson('/api/queue', {}, undefined, emptyFetcher)).resolves.toBeUndefined();

    const malformedFetcher: ApiFetch = async () => new Response('{broken', { status: 200 });
    await expect(apiJson('/api/queue', {}, undefined, malformedFetcher)).rejects.toBeInstanceOf(ApiError);
    await expect(apiJson('/api/queue', {}, undefined, malformedFetcher)).rejects.toMatchObject({
      code: 'invalid_json',
      status: 200,
    });
  });
});
