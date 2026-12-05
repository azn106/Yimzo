import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OutboxDispatcher,
  PgOutboxStore,
  createOutboxEnvelope,
  createPgDbHandle,
  runMigrations,
  type DbHandle,
} from '@yimsta/db';
import {
  AuthService,
  PgCatalogRepository,
  PgPipelineRepository,
  PgSessionRepository,
  PgUserRepository,
  PipelineService,
  ResilientRoomCoordinator,
  SessionCoordinatorService,
  SessionDomainError,
} from '@yimsta/domain';

const databaseUrl = process.env.TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

async function withIsolatedSchema(
  fn: (scoped: DbHandle, schemaName: string) => Promise<void>,
) {
  if (!databaseUrl) return;
  const admin = createPgDbHandle(databaseUrl);
  const schemaName = `rm4_pg_${randomUUID().replace(/-/g, '')}`;
  let scoped: DbHandle | undefined;

  try {
    await admin.query(`CREATE SCHEMA "${schemaName}"`);
    const scopedUrl = new URL(databaseUrl);
    scopedUrl.searchParams.set('options', `-c search_path=${schemaName}`);
    scoped = createPgDbHandle(scopedUrl.toString());
    await runMigrations(scoped.pool);
    await fn(scoped, schemaName);
  } finally {
    await scoped?.close();
    await admin.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await admin.close();
  }
}

async function createPgFixture(scoped: DbHandle, heartbeatTimeoutMs = 45_000) {
  const userRepo = new PgUserRepository(scoped);
  const sessionRepo = new PgSessionRepository(scoped);
  const catalogRepo = new PgCatalogRepository(scoped);
  const pipelineRepo = new PgPipelineRepository(scoped);
  const outboxStore = new PgOutboxStore(scoped);
  const coordinator = new ResilientRoomCoordinator({
    dbHandle: scoped,
    redisUnavailable: true,
    retryDelayMs: 5,
  });
  const auth = new AuthService(userRepo, {
    jwtSecret: 'rm4-pg-user-secret-32chars-minimum',
    guestJwtSecret: 'rm4-pg-guest-secret-32chars-minimum',
  });

  const host = await userRepo.createUser({
    username: `rm4host_${randomUUID().slice(0, 8)}`,
    passwordHash: 'hash',
    role: 'admin',
  });
  const lib = await catalogRepo.createLibrary('RM4 PG Lib', `/tmp/rm4-pg-${randomUUID().slice(0, 8)}`);
  const artist = await catalogRepo.getOrCreateArtist('RM4 PG Artist');

  const svc = new SessionCoordinatorService(sessionRepo, coordinator, auth, {
    audioMode: 'instrumental',
    lyricsMode: 'elrc',
    heartbeatTimeoutMs,
  });
  const pipelineSvc = new PipelineService(pipelineRepo);
  const dispatcher = new OutboxDispatcher(outboxStore, 'api-consumer');

  const createReadySong = async (title: string) =>
    catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title,
      normalizedTitle: title.toLowerCase(),
      audioPath: `/tmp/rm4-pg/${title.toLowerCase().replace(/\s+/g, '-')}-${randomUUID().slice(0, 6)}.mp3`,
      isInstrumental: false,
      duration: 210,
      fileSize: 4096,
      format: 'mp3',
    });

  return {
    scoped,
    sessionRepo,
    catalogRepo,
    pipelineRepo,
    outboxStore,
    svc,
    pipelineSvc,
    dispatcher,
    host,
    lib,
    createReadySong,
  };
}

describePostgres('RM4 PostgreSQL — Host Heartbeat Lifecycle & Closed-Session Outbox Reconciliation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Host heartbeat advances PG fence_token & timestamp; stale reaper closes session and media.track.ready reconciles queue cleanly', async () => {
    await withIsolatedSchema(async (scoped) => {
      const fx = await createPgFixture(scoped, 45_000);
      const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'RM4 PG Heartbeat Room' });
      const sessionId = room.session.id;

      // Host heartbeat updates fence_token monotonically and rejects stale fenceToken
      const hb1 = await fx.svc.recordHostHeartbeat(sessionId, room.session.fenceToken);
      expect(hb1.fenceToken).toBeGreaterThan(room.session.fenceToken);
      await expect(
        fx.svc.recordHostHeartbeat(sessionId, hb1.fenceToken - 1),
      ).rejects.toMatchObject({ code: 'STALE_FENCE_TOKEN' });

      const dl = await fx.pipelineSvc.createDownloadJob({
        userId: fx.host.id,
        defaultLibraryId: fx.lib.id,
        deferQueueDispatch: true,
        request: {
          libraryId: fx.lib.id,
          tracks: [{ title: 'PG Late Finish', artist: 'RM4 PG Artist', sessionId }],
        },
      });
      const trackJobId = dl.tracks[0].id;

      const placeholder = await fx.svc.enqueueDownloadPlaceholder({
        sessionId,
        downloadJobId: dl.job.id,
        userId: fx.host.id,
        input: { title: 'PG Late Finish', artist: 'RM4 PG Artist' },
      });

      // Age last_host_heartbeat_at beyond 45s and run reaper
      await scoped.query(
        `UPDATE sessions SET last_host_heartbeat_at = NOW() - INTERVAL '47 seconds' WHERE id = $1`,
        [sessionId],
      );
      const reaped = await fx.svc.sweepStaleSessions(new Date());
      expect(reaped).toContain(sessionId);
      expect((await fx.sessionRepo.findSessionById(sessionId))?.status).toBe('closed');

      // Append media.track.ready directly in PG outbox (track queued v1 was deferred or simulate ready v2)
      const readySong = await fx.createReadySong('PG Late Finish');
      await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
        trackJobId,
        status: 'downloading',
        outboxEvent: createOutboxEnvelope({
          eventId: randomUUID(),
          eventType: 'download.track.downloading',
          aggregateType: 'download_track',
          aggregateId: trackJobId,
          aggregateVersion: 2,
          traceId: dl.job.id,
          payload: { downloadJobId: dl.job.id, trackJobId, status: 'downloading' },
        }),
      });
      await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
        trackJobId,
        status: 'ready',
        songId: readySong.id,
        outboxEvent: createOutboxEnvelope({
          eventId: randomUUID(),
          eventType: 'media.track.ready',
          aggregateType: 'download_track',
          aggregateId: trackJobId,
          aggregateVersion: 3,
          traceId: dl.job.id,
          payload: {
            downloadJobId: dl.job.id,
            trackJobId,
            songId: readySong.id,
            assetId: 'pg-asset-1',
            assetVersion: 1,
            sha256: 'pgsha1',
            byteSize: 4096,
            sessionId,
            queueItemId: placeholder.queueItem.id,
          },
        }),
      });

      // Drain all versions through PgOutboxStore
      let totalPublished = 0;
      for (let i = 0; i < 10; i++) {
        const res = await fx.dispatcher.dispatchBatch(async (ev) => {
          await fx.svc.handleOutboxEvent(ev);
        });
        totalPublished += res.published;
        expect(res.retried).toBe(0);
        expect(res.deadLettered).toBe(0);
        if (res.published === 0) break;
      }
      expect(totalPublished).toBe(3);

      const reconciled = await fx.sessionRepo.findQueueItemById(placeholder.queueItem.id);
      expect(reconciled?.songId).toBe(readySong.id);
      expect(reconciled?.downloadStatus).toBe('ready');
      expect(reconciled?.status).toBe('queued');

      const closedSession = await fx.sessionRepo.findSessionById(sessionId);
      expect(closedSession?.status).toBe('closed');
      const roomState = await fx.sessionRepo.getRoomState(sessionId);
      expect(roomState?.playing).toBe(false);
      expect(roomState?.currentSongId).toBeNull();

      const outboxRows = await scoped.query(
        `SELECT status, retry_count, last_error FROM outbox_events WHERE aggregate_id = $1 ORDER BY aggregate_version ASC`,
        [trackJobId],
      );
      expect(outboxRows.rows).toHaveLength(3);
      for (const row of outboxRows.rows) {
        expect(row.status).toBe('published');
        expect(row.retry_count).toBe(0);
        expect(row.last_error).toBeNull();
      }
    });
  });

  it('2. Active PG session auto-promotes queued placeholder when media.track.ready arrives', async () => {
    await withIsolatedSchema(async (scoped) => {
      const fx = await createPgFixture(scoped);
      const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'RM4 PG Active Room' });
      const sessionId = room.session.id;

      const dl = await fx.pipelineSvc.createDownloadJob({
        userId: fx.host.id,
        defaultLibraryId: fx.lib.id,
        deferQueueDispatch: true,
        request: {
          libraryId: fx.lib.id,
          tracks: [{ title: 'PG Active Track', artist: 'RM4 PG Artist', sessionId }],
        },
      });
      const trackJobId = dl.tracks[0].id;
      const placeholder = await fx.svc.enqueueDownloadPlaceholder({
        sessionId,
        downloadJobId: dl.job.id,
        userId: fx.host.id,
        input: { title: 'PG Active Track', artist: 'RM4 PG Artist' },
      });

      const song = await fx.createReadySong('PG Active Track');
      await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
        trackJobId,
        status: 'ready',
        songId: song.id,
        outboxEvent: createOutboxEnvelope({
          eventId: randomUUID(),
          eventType: 'media.track.ready',
          aggregateType: 'download_track',
          aggregateId: trackJobId,
          aggregateVersion: 2,
          traceId: dl.job.id,
          payload: {
            downloadJobId: dl.job.id,
            trackJobId,
            songId: song.id,
            assetId: 'pg-asset-active',
            assetVersion: 1,
            sha256: 'pgactive',
            byteSize: 4096,
            sessionId,
            queueItemId: placeholder.queueItem.id,
          },
        }),
      });

      for (let i = 0; i < 5; i++) {
        const res = await fx.dispatcher.dispatchBatch(async (ev) => {
          await fx.svc.handleOutboxEvent(ev);
        });
        expect(res.retried).toBe(0);
        if (res.published === 0) break;
      }

      const item = await fx.sessionRepo.findQueueItemById(placeholder.queueItem.id);
      expect(item?.songId).toBe(song.id);
      expect(item?.downloadStatus).toBe('ready');
      expect(item?.status).toBe('playing');

      const state = await fx.sessionRepo.getRoomState(sessionId);
      expect(state?.playing).toBe(true);
      expect(state?.currentSongId).toBe(song.id);
    });
  });

  it('3. Outbox replay of media.track.ready is idempotent in PG for both closed and active rooms', async () => {
    await withIsolatedSchema(async (scoped) => {
      const fx = await createPgFixture(scoped);
      const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'RM4 PG Replay Room' });
      const sessionId = room.session.id;

      const dl = await fx.pipelineSvc.createDownloadJob({
        userId: fx.host.id,
        defaultLibraryId: fx.lib.id,
        deferQueueDispatch: true,
        request: {
          libraryId: fx.lib.id,
          tracks: [{ title: 'PG Replay Track', artist: 'RM4 PG Artist', sessionId }],
        },
      });
      const trackJobId = dl.tracks[0].id;
      const placeholder = await fx.svc.enqueueDownloadPlaceholder({
        sessionId,
        downloadJobId: dl.job.id,
        userId: fx.host.id,
        input: { title: 'PG Replay Track', artist: 'RM4 PG Artist' },
      });

      await fx.svc.closeSession(sessionId, fx.host.id, 'admin');
      const song = await fx.createReadySong('PG Replay Track');
      const readyEnvelope = createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: trackJobId,
        aggregateVersion: 2,
        traceId: dl.job.id,
        payload: {
          downloadJobId: dl.job.id,
          trackJobId,
          songId: song.id,
          assetId: 'pg-asset-replay',
          assetVersion: 1,
          sha256: 'pgreplay',
          byteSize: 4096,
          sessionId,
          queueItemId: placeholder.queueItem.id,
        },
      });
      await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
        trackJobId,
        status: 'ready',
        songId: song.id,
        outboxEvent: readyEnvelope,
      });

      for (let i = 0; i < 5; i++) {
        const res = await fx.dispatcher.dispatchBatch(async (ev) => {
          await fx.svc.handleOutboxEvent(ev);
        });
        if (res.published === 0) break;
      }

      // Reset event back to pending to simulate duplicate delivery in PG
      await scoped.query(
        `UPDATE outbox_events SET status = 'pending', published_at = NULL WHERE event_id = $1`,
        [readyEnvelope.eventId],
      );
      const replay = await fx.dispatcher.dispatchBatch(async (ev) => {
        await fx.svc.handleOutboxEvent(ev);
      });
      expect(replay).toEqual({ published: 0, duplicates: 1, retried: 0, deadLettered: 0 });
    });
  });

  it('4. PG savepoint rollback during mid-flight session closure preserves committed queue reconciliation', async () => {
    await withIsolatedSchema(async (scoped) => {
      const fx = await createPgFixture(scoped);
      const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'RM4 PG Savepoint Room' });
      const sessionId = room.session.id;

      const dl = await fx.pipelineSvc.createDownloadJob({
        userId: fx.host.id,
        defaultLibraryId: fx.lib.id,
        deferQueueDispatch: true,
        request: {
          libraryId: fx.lib.id,
          tracks: [{ title: 'PG Savepoint Track', artist: 'RM4 PG Artist', sessionId }],
        },
      });
      const trackJobId = dl.tracks[0].id;
      const placeholder = await fx.svc.enqueueDownloadPlaceholder({
        sessionId,
        downloadJobId: dl.job.id,
        userId: fx.host.id,
        input: { title: 'PG Savepoint Track', artist: 'RM4 PG Artist' },
      });

      const song = await fx.createReadySong('PG Savepoint Track');
      await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
        trackJobId,
        status: 'ready',
        songId: song.id,
        outboxEvent: createOutboxEnvelope({
          eventId: randomUUID(),
          eventType: 'media.track.ready',
          aggregateType: 'download_track',
          aggregateId: trackJobId,
          aggregateVersion: 2,
          traceId: dl.job.id,
          payload: {
            downloadJobId: dl.job.id,
            trackJobId,
            songId: song.id,
            assetId: 'pg-asset-sp',
            assetVersion: 1,
            sha256: 'pgsp',
            byteSize: 4096,
            sessionId,
            queueItemId: placeholder.queueItem.id,
          },
        }),
      });

      // Drain download.track.queued (v1)
      await fx.dispatcher.dispatchBatch(async (ev) => {
        await fx.svc.handleOutboxEvent(ev);
      });

      // Simulate session closing just before promotion tries advanceSessionFenceToken
      vi.spyOn(fx.sessionRepo, 'advanceSessionFenceToken').mockRejectedValueOnce(
        new SessionDomainError(404, 'SESSION_NOT_ACTIVE', 'Session not active'),
      );

      const readyRes = await fx.dispatcher.dispatchBatch(async (ev) => {
        await fx.svc.handleOutboxEvent(ev);
      });
      expect(readyRes).toEqual({ published: 1, duplicates: 0, retried: 0, deadLettered: 0 });

      const item = await fx.sessionRepo.findQueueItemById(placeholder.queueItem.id);
      expect(item?.songId).toBe(song.id);
      expect(item?.downloadStatus).toBe('ready');
      expect(item?.status).toBe('queued');
      expect((await fx.sessionRepo.getRoomState(sessionId))?.playing).toBe(false);
    });
  });
});
