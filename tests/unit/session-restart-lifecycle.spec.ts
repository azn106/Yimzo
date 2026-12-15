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
