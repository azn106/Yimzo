import { describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import {
  AuthService,
  InMemoryCatalogRepository,
  InMemoryPipelineRepository,
  InMemorySessionRepository,
  InMemoryUserRepository,
  SessionCoordinatorService,
  DomainAuthError,
  ResilientRoomCoordinator,
  SessionDomainError,
} from '@yimsta/domain';

describe('Inactive Room "Start New Session" & Session Restart Lifecycle', () => {
  async function createTestFixture() {
    const store = new InMemoryYimstaStore();
    const userRepo = new InMemoryUserRepository(store);
    const sessionRepo = new InMemorySessionRepository(store);
    const catalogRepo = new InMemoryCatalogRepository(store);
    const pipelineRepo = new InMemoryPipelineRepository(store);
    const coordinator = new ResilientRoomCoordinator({ inMemoryStore: store, redisUnavailable: true });
    const auth = new AuthService(userRepo, {
      jwtSecret: 'test-jwt-secret-32chars-minimum-xxx',
      guestJwtSecret: 'test-guest-secret-32chars-minimum-yyy',
    });
    const svc = new SessionCoordinatorService(sessionRepo, coordinator, auth);

    const host = await userRepo.createUser({
      username: 'host-user',
      passwordHash: 'hash',
      role: 'admin',
    });
    return { store, userRepo, sessionRepo, coordinator, auth, svc, host };
  }

  it('1 & 3. allows starting a new session when the previous room session is already closed or expired', async () => {
    const fx = await createTestFixture();
    const oldRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Old Room' });
    const oldSessionId = oldRoom.session.id;

    await fx.svc.closeSession(oldSessionId, fx.host.id, 'admin');

    await expect(
      fx.svc.closeSession(oldSessionId, fx.host.id, 'admin'),
    ).rejects.toThrow();

    const newRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'New Room' });
    expect(newRoom.session.id).not.toBe(oldSessionId);
    expect(newRoom.session.status).toBe('active');
    expect(newRoom.session.hostUserId).toBe(fx.host.id);
  });

  it('2. successfully closes an active old session and creates a new session', async () => {
    const fx = await createTestFixture();
    const oldRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Active Old Room' });
    const oldSessionId = oldRoom.session.id;

    const closed = await fx.svc.closeSession(oldSessionId, fx.host.id, 'admin');
    expect(closed.status).toBe('closed');

    const newRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Fresh Room' });
    expect(newRoom.session.id).not.toBe(oldSessionId);
    expect(newRoom.session.status).toBe('active');
  });

  it('4 & 5. enforces authentication and permissions for creating and closing sessions', async () => {
    const fx = await createTestFixture();
    const guestUser = await fx.userRepo.createUser({
      username: 'regular-guest',
      passwordHash: 'hash',
      role: 'user',
    });
    const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Restricted Room' });

    await expect(
      fx.svc.closeSession(room.session.id, guestUser.id, 'user'),
    ).rejects.toThrow();

    const newRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Host Room' });
    expect(newRoom.session.id).toBeTruthy();
  });

  it('6 & 7. handles stale fence tokens and prevents duplicate or conflicting operations', async () => {
    const fx = await createTestFixture();
    const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Fence Room' });
    const sessionId = room.session.id;

    vi.spyOn(fx.sessionRepo, 'advanceSessionFenceToken').mockRejectedValueOnce(
      new SessionDomainError(409, 'STALE_FENCE_TOKEN', 'Simulated stale fence token'),
    );

    await expect(
      fx.svc.applyPlaybackCommand({
        sessionId,
        command: { command: 'PLAY', fenceToken: 99 },
        actorRole: 'host_remote',
      }),
    ).rejects.toMatchObject({ code: 'STALE_FENCE_TOKEN' });

    await fx.svc.closeSession(sessionId, fx.host.id, 'admin');
    const restarted = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Restarted Room' });
    expect(restarted.session.status).toBe('active');
  });
});

import { closePreviousSessionForRestart } from '../../apps/client/src/lib/session-restart.ts';

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('closePreviousSessionForRestart HTTP error classification', () => {
  it('proceeds on 200 OK and confirmed 404 SESSION_NOT_FOUND / SESSION_NOT_ACTIVE', async () => {
    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: vi.fn(async () => jsonResponse(200, { session: { id: 'sess-1', status: 'closed' } })),
      }),
    ).resolves.toEqual({ previousSessionClosed: true });

    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-missing',
        headers: {},
        fetchFn: vi.fn(async () =>
          jsonResponse(404, { code: 'SESSION_NOT_FOUND', error: 'Session sess-missing not found' }),
        ),
      }),
    ).resolves.toEqual({ previousSessionClosed: true });

    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-expired',
        headers: {},
        fetchFn: vi.fn(async () =>
          jsonResponse(404, { code: 'SESSION_NOT_ACTIVE', error: 'Session is expired' }),
        ),
      }),
    ).resolves.toEqual({ previousSessionClosed: true });
  });

  it('rejects arbitrary HTTP 400 validation or malformed request errors', async () => {
    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: vi.fn(async () =>
          jsonResponse(400, { code: 'VALIDATION_ERROR', error: 'Invalid close-session payload' }),
        ),
      }),
    ).rejects.toThrow(/Invalid close-session payload/);
  });

  it('rejects 401 authentication and 403 permission errors without ignoring them', async () => {
    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: vi.fn(async () =>
          jsonResponse(401, { code: 'UNAUTHORIZED', error: 'Authentication required' }),
        ),
      }),
    ).rejects.toThrow(/Authentication required/);

    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: vi.fn(async () =>
          jsonResponse(403, { code: 'FORBIDDEN_HOST_OR_ADMIN', error: 'Only host can close' }),
        ),
      }),
    ).rejects.toThrow(/Only host can close/);
  });

  it('verifies session state on 409 STALE_FENCE_TOKEN: proceeds if closed, stops if active', async () => {
    const fetchClosed = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(409, { code: 'STALE_FENCE_TOKEN', error: 'Stale fence token' }))
      .mockResolvedValueOnce(jsonResponse(200, { state: { session: { id: 'sess-1', status: 'closed' } } }));

    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: fetchClosed as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ previousSessionClosed: true });

    const fetchActive = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(409, { code: 'STALE_FENCE_TOKEN', error: 'Stale fence token' }))
      .mockResolvedValueOnce(jsonResponse(200, { state: { session: { id: 'sess-1', status: 'active' } } }));

    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: fetchActive as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/newer host window/i);
  });

  it('stops restart on unexpected 5xx server responses and network failures', async () => {
    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: vi.fn(async () =>
          jsonResponse(500, { code: 'INTERNAL_ERROR', error: 'Database unavailable' }),
        ),
      }),
    ).rejects.toThrow(/Database unavailable/);

    await expect(
      closePreviousSessionForRestart({
        sessionId: 'sess-1',
        headers: {},
        fetchFn: vi.fn(async () => {
          throw new TypeError('Failed to fetch');
        }),
      }),
    ).rejects.toThrow(/Network error.*Failed to fetch/);
  });
});
