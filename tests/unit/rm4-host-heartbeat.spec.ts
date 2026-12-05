import { describe, expect, it, vi } from 'vitest';
import {
  interpretHeartbeatHttpResponse,
  mergeFenceToken,
  sendHostHeartbeatRequest,
} from '../../apps/client/src/lib/room-heartbeat.js';

describe('RM4 — client host heartbeat lifecycle and fenceToken synchronization', () => {
  it('merges fence tokens monotonically without regressing on older or malformed values', () => {
    expect(mergeFenceToken(0, 1)).toBe(1);
    expect(mergeFenceToken(5, 3)).toBe(5);
    expect(mergeFenceToken(5, 8)).toBe(8);
    expect(mergeFenceToken(5, null)).toBe(5);
    expect(mergeFenceToken(5, -2)).toBe(5);
    expect(mergeFenceToken(5, 'NaN')).toBe(5);
  });

  it('sends POST heartbeat with credentials and fenceToken, and propagates server fenceToken', async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      json: async () => ({ fenceToken: 7 }),
    })) as unknown as typeof fetch;

    const result = await sendHostHeartbeatRequest({
      sessionId: 'room-123',
      fenceToken: 6,
      fetchImpl: fetchMock,
    });

    expect(result).toEqual({ kind: 'ok', fenceToken: 7 });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/karaoke/sessions/room-123/heartbeat',
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fenceToken: 6 }),
      },
    );
  });

  it('transitions closed/reaped sessions (404 SESSION_NOT_ACTIVE and 410) to expired', async () => {
    const fetchNotActive = vi.fn(async () => ({
      status: 404,
      json: async () => ({ code: 'SESSION_NOT_ACTIVE', message: 'Session is not active' }),
    })) as unknown as typeof fetch;

    expect(
      await sendHostHeartbeatRequest({
        sessionId: 'room-closed',
        fenceToken: 2,
        fetchImpl: fetchNotActive,
      }),
    ).toEqual({
      kind: 'expired',
      message: 'Session is not active',
    });

    expect(interpretHeartbeatHttpResponse(410, { code: 'SESSION_CLOSED' })).toEqual({
      kind: 'expired',
      message: 'This karaoke room has ended or expired.',
    });
  });

  it('distinguishes unknown session 404, unauthorized 401/403, and stale fence 409 resync', () => {
    expect(
      interpretHeartbeatHttpResponse(404, {
        code: 'SESSION_NOT_FOUND',
        message: 'Session room-missing not found',
      }),
    ).toEqual({
      kind: 'not_found',
      message: 'Session room-missing not found',
    });

    expect(
      interpretHeartbeatHttpResponse(403, {
        code: 'FORBIDDEN_HOST_OR_ADMIN',
        message: 'Only the room host or an administrator can perform this action',
      }),
    ).toEqual({
      kind: 'unauthorized',
      message: 'Only the room host or an administrator can perform this action',
    });

    expect(
      interpretHeartbeatHttpResponse(401, { message: 'Authentication required' }),
    ).toEqual({
      kind: 'unauthorized',
      message: 'Authentication required',
    });

    expect(
      interpretHeartbeatHttpResponse(409, {
        code: 'STALE_FENCE_TOKEN',
        message: 'Stale host heartbeat fence token',
      }),
    ).toEqual({
      kind: 'resync',
      message: 'Stale host heartbeat fence token',
    });
  });

  it('treats transient network failures or 5xx responses as retryable without killing active room state', async () => {
    const fetchNetworkErr = vi.fn(async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch;

    expect(
      await sendHostHeartbeatRequest({
        sessionId: 'room-net',
        fetchImpl: fetchNetworkErr,
      }),
    ).toEqual({
      kind: 'transient_error',
      message: 'ECONNRESET',
    });

    expect(interpretHeartbeatHttpResponse(503, { error: 'Temporary unavailable' })).toEqual({
      kind: 'transient_error',
      status: 503,
      message: 'Temporary unavailable',
    });
  });
});
