import { describe, expect, it, vi } from 'vitest';
import type { SessionRecord } from '@yimsta/db';
import { AuthService } from '@yimsta/domain';
import { KaraokeGateway } from '../../apps/api/src/realtime/karaoke.gateway.js';
import type { YimstaContext } from '../../apps/api/src/runtime/yimsta-context.js';
import type { RoomCoordinationPort } from '../../packages/domain/src/coordination.js';
import {
  SessionCoordinatorService,
  type SessionRepositoryPort,
} from '../../packages/domain/src/session-coordinator.js';

describe('RM4 — OG-compatible host presence and room expiry', () => {
  it('does not expire a stale-heartbeat session while its authenticated host socket is connected', async () => {
    const now = new Date('2026-12-08T00:00:00.000Z');
    const staleSessions = [
      {
        id: 'host-connected',
        hostUserId: 7,
        lastHostHeartbeatAt: new Date(now.getTime() - 95_000),
      },
      {
        id: 'host-disconnected',
        hostUserId: 8,
        lastHostHeartbeatAt: new Date(now.getTime() - 95_000),
      },
    ] as SessionRecord[];
    const repo = {
      listStaleActiveSessions: vi.fn().mockResolvedValue(staleSessions),
    } as unknown as SessionRepositoryPort;
    const service = new SessionCoordinatorService(
      repo,
      {} as RoomCoordinationPort,
      {} as AuthService,
      {
        audioMode: 'instrumental',
        lyricsMode: 'elrc',
        heartbeatTimeoutMs: 90_000,
      },
    );
    const closeSession = vi.spyOn(service, 'closeSession').mockResolvedValue({} as SessionRecord);

    const closed = await service.sweepStaleSessions(
      now,
      async (session) => session.id === 'host-connected',
    );

    expect(closed).toEqual(['host-disconnected']);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(closeSession).toHaveBeenCalledWith('host-disconnected');
    expect(repo.listStaleActiveSessions).toHaveBeenCalledWith(
      new Date(now.getTime() - 90_000),
    );
  });

  it('expires a stale room after the grace period when the host is disconnected', async () => {
    const now = new Date('2026-12-08T00:00:00.000Z');
    const repo = {
      listStaleActiveSessions: vi.fn().mockResolvedValue([
        {
          id: 'disconnected-room',
          hostUserId: 9,
          lastHostHeartbeatAt: new Date(now.getTime() - 91_000),
        },
      ]),
    } as unknown as SessionRepositoryPort;
    const service = new SessionCoordinatorService(
      repo,
      {} as RoomCoordinationPort,
      {} as AuthService,
      {
        audioMode: 'instrumental',
        lyricsMode: 'elrc',
        heartbeatTimeoutMs: 90_000,
      },
    );
    const closeSession = vi.spyOn(service, 'closeSession').mockResolvedValue({} as SessionRecord);

    await expect(
      service.sweepStaleSessions(now, async () => false),
    ).resolves.toEqual(['disconnected-room']);
    expect(closeSession).toHaveBeenCalledWith('disconnected-room');
  });

  it('recognizes only the current host or an administrator in the joined host room', async () => {
    const ctx = { logger: { warn: vi.fn() } } as unknown as YimstaContext;
    const gateway = new KaraokeGateway(ctx);
    const fetchSockets = vi.fn().mockResolvedValue([
      {
        data: {
          yimstaIdentity: { kind: 'user', userId: 42, userRole: 'user' },
          yimstaRoom: { sessionId: 'room-1', role: 'stage' },
        },
      },
    ]);
    gateway.server = {
      in: vi.fn(() => ({ fetchSockets })),
    } as never;

    await expect(gateway.hasActiveHostConnection('room-1', 42)).resolves.toBe(true);
    await expect(gateway.hasActiveHostConnection('room-1', 99)).resolves.toBe(false);

    fetchSockets.mockResolvedValue([
      {
        data: {
          yimstaIdentity: { kind: 'user', userId: 100, userRole: 'admin' },
          yimstaRoom: { sessionId: 'room-1', role: 'stage' },
        },
      },
    ]);
    await expect(gateway.hasActiveHostConnection('room-1', 99)).resolves.toBe(true);
  });

  it('defers expiry if distributed socket presence cannot be checked', async () => {
    const logger = { warn: vi.fn() };
    const gateway = new KaraokeGateway({ logger } as unknown as YimstaContext);
    gateway.server = {
      in: () => ({ fetchSockets: vi.fn().mockRejectedValue(new Error('redis unavailable')) }),
    } as never;

    await expect(gateway.hasActiveHostConnection('room-1', 42)).resolves.toBe(true);
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});
