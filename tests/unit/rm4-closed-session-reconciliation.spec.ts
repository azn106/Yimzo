import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InMemoryYimstaStore,
  OutboxDispatcher,
  createOutboxEnvelope,
} from '@yimsta/db';
import {
  AuthService,
  InMemoryCatalogRepository,
  InMemoryPipelineRepository,
  InMemorySessionRepository,
  InMemoryUserRepository,
  PipelineService,
  ResilientRoomCoordinator,
  SessionCoordinatorService,
  SessionDomainError,
  type RedisLikeClient,
} from '@yimsta/domain';

function createStatefulRedis(): RedisLikeClient {
  const entries = new Map<string, { value: string; expiresAtMs: number | null }>();
  const counters = new Map<string, number>();

  const prune = (key: string): void => {
    const entry = entries.get(key);
    if (entry && entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
      entries.delete(key);
    }
  };

  return {
    async set(key: string, value: string, ...args: any[]) {
      prune(key);
      let px: number | null = null;
      let nx = false;
      for (let i = 0; i < args.length; i++) {
        const arg = String(args[i]).toUpperCase();
        if (arg === 'PX') {
          px = Number(args[i + 1]);
          i += 1;
        } else if (arg === 'NX') {
          nx = true;
        }
      }
      if (nx && entries.has(key)) {
        return null;
      }
      entries.set(key, {
        value: String(value),
        expiresAtMs: px !== null ? Date.now() + px : null,
      });
      return 'OK';
    },
    async get(key: string) {
      prune(key);
      if (entries.has(key)) return entries.get(key)!.value;
      if (counters.has(key)) return String(counters.get(key)!);
      return null;
    },
    async del(key: string) {
      prune(key);
      const existed = entries.delete(key) || counters.delete(key);
      return existed ? 1 : 0;
    },
    async incr(key: string) {
      const next = (counters.get(key) ?? Number(entries.get(key)?.value ?? 0)) + 1;
      counters.set(key, next);
      entries.set(key, { value: String(next), expiresAtMs: null });
      return next;
    },
    async eval(script: string, _numKeys: number, ...args: any[]) {
      const key = String(args[0]);
      const owner = String(args[1]);
      prune(key);
      const current = entries.get(key);
      if (!current || current.value !== owner) {
        return 0;
      }
      if (script.includes('pexpire')) {
        current.expiresAtMs = Date.now() + Number(args[2]);
        return 1;
      }
      if (script.includes('del')) {
        entries.delete(key);
        return 1;
      }
      return 0;
    },
    async ping() {
      return 'PONG';
    },
  };
}

async function createFixture() {
  const store = new InMemoryYimstaStore();
  const redis = createStatefulRedis();
  const userRepo = new InMemoryUserRepository(store);
  const sessionRepo = new InMemorySessionRepository(store);
  const catalogRepo = new InMemoryCatalogRepository(store);
  const pipelineRepo = new InMemoryPipelineRepository(store);
  const coordinator = new ResilientRoomCoordinator({
    redis,
    inMemoryStore: store,
    retryDelayMs: 5,
  });
  const auth = new AuthService(userRepo, {
    jwtSecret: 'rm4-user-secret-32chars-minimum-xxxx',
    guestJwtSecret: 'rm4-guest-secret-32chars-minimum-yyyy',
  });

  const host = await userRepo.createUser({
    username: 'rm4-host',
    passwordHash: 'hash',
    role: 'admin',
  });
  const lib = await catalogRepo.createLibrary('RM4 Lib', '/tmp/rm4-lib');
  const artist = await catalogRepo.getOrCreateArtist('RM4 Artist', 'rm4 artist');

  const svc = new SessionCoordinatorService(sessionRepo, coordinator, auth);
  const pipelineSvc = new PipelineService(pipelineRepo);
  const dispatcher = new OutboxDispatcher(store, 'api-consumer');

  const createReadySong = async (title: string) =>
    catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title,
      normalizedTitle: title.toLowerCase(),
      audioPath: `/tmp/rm4-lib/${title.toLowerCase().replace(/\s+/g, '-')}.mp3`,
      isInstrumental: false,
      duration: 195,
      fileSize: 4096,
      format: 'mp3',
    });

  return {
    store,
    redis,
    sessionRepo,
    catalogRepo,
    pipelineRepo,
    coordinator,
    svc,
    pipelineSvc,
    dispatcher,
    host,
    lib,
    createReadySong,
  };
}

async function drainOutbox(
  dispatcher: OutboxDispatcher,
  svc: SessionCoordinatorService,
) {
  let totals = { published: 0, duplicates: 0, retried: 0, deadLettered: 0 };
  for (let i = 0; i < 20; i++) {
    const step = await dispatcher.dispatchBatch(async (ev) => {
      await svc.handleOutboxEvent(ev);
    });
    totals.published += step.published;
    totals.duplicates += step.duplicates;
    totals.retried += step.retried;
    totals.deadLettered += step.deadLettered;
    if (step.published === 0 && step.duplicates === 0 && step.retried === 0 && step.deadLettered === 0) {
      break;
    }
  }
  return totals;
}

describe('RM4 — media.track.ready reconciliation for closed and racing sessions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reconciles queue item on a session closed by heartbeat reaper without promoting playback or failing outbox delivery', async () => {
    const fx = await createFixture();
    const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'RM4 Closed Room' });
    const sessionId = room.session.id;

    const dl = await fx.pipelineSvc.createDownloadJob({
      userId: fx.host.id,
      defaultLibraryId: fx.lib.id,
      deferQueueDispatch: true,
      request: {
        libraryId: fx.lib.id,
        tracks: [{ title: 'Late Finish Track', artist: 'RM4 Artist', sessionId }],
      },
    });
    const trackJobId = dl.tracks[0].id;

    const placeholder = await fx.svc.enqueueDownloadPlaceholder({
      sessionId,
      downloadJobId: dl.job.id,
      userId: fx.host.id,
      input: {
        title: 'Late Finish Track',
        artist: 'RM4 Artist',
      },
    });

    // Simulate worker moving track to processing
    await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
      trackJobId,
      status: 'processing',
      outboxEvent: createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'download.track.processing',
        aggregateType: 'download_track',
        aggregateId: trackJobId,
        aggregateVersion: 2,
        traceId: dl.job.id,
        payload: {
          downloadJobId: dl.job.id,
          trackJobId,
          sessionId,
          queueItemId: placeholder.queueItem.id,
          status: 'processing',
        },
      }),
    });

    // Drain queued + processing events while room is active
    await drainOutbox(fx.dispatcher, fx.svc);

    // Reap session due to expired host heartbeat (> 45s timeout)
    const closedIds = await fx.svc.sweepStaleSessions(new Date(Date.now() + 47_000));
    expect(closedIds).toEqual([sessionId]);

    const closedSessionBefore = await fx.sessionRepo.findSessionById(sessionId);
    expect(closedSessionBefore?.status).toBe('closed');
    const closedAt = closedSessionBefore?.closedAt?.getTime();

    // Worker finishes download and emits media.track.ready
    const song = await fx.createReadySong('Late Finish Track');
    await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
      trackJobId,
      status: 'ready',
      songId: song.id,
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
          songId: song.id,
          assetId: 'asset-1',
          assetVersion: 1,
          sha256: 'abc',
          byteSize: 4096,
          sessionId,
          queueItemId: placeholder.queueItem.id,
        },
      }),
    });

    const dispatchRes = await fx.dispatcher.dispatchBatch(async (ev) => {
      await fx.svc.handleOutboxEvent(ev);
    });
    expect(dispatchRes).toEqual({
      published: 1,
      duplicates: 0,
      retried: 0,
      deadLettered: 0,
    });

    const outboxEvents = await fx.store.listOutboxEvents();
    const readyOutbox = outboxEvents.find((e) => e.eventType === 'media.track.ready');
    expect(readyOutbox?.status).toBe('published');
    expect(readyOutbox?.retryCount).toBe(0);
    expect(readyOutbox?.lastError).toBeNull();

    // Queue item is reconciled, NOT promoted, NOT deleted
    const updatedItem = await fx.sessionRepo.findQueueItemById(placeholder.queueItem.id);
    expect(updatedItem).not.toBeNull();
    expect(updatedItem?.songId).toBe(song.id);
    expect(updatedItem?.downloadStatus).toBe('ready');
    expect(updatedItem?.status).toBe('queued');

    // Session stays closed and playback remains stopped
    const sessionAfter = await fx.sessionRepo.findSessionById(sessionId);
    expect(sessionAfter?.status).toBe('closed');
    expect(sessionAfter?.closedAt?.getTime()).toBe(closedAt);

    const roomStateAfter = await fx.sessionRepo.getRoomState(sessionId);
    expect(roomStateAfter?.playing).toBe(false);
    expect(roomStateAfter?.currentSongId).toBeNull();
    expect(roomStateAfter?.currentQueueItemId).toBeNull();
  });

  it('preserves automatic playback promotion on media.track.ready when the session is active', async () => {
    const fx = await createFixture();
    const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'RM4 Active Room' });
    const sessionId = room.session.id;

    const dl = await fx.pipelineSvc.createDownloadJob({
      userId: fx.host.id,
      defaultLibraryId: fx.lib.id,
      deferQueueDispatch: true,
      request: {
        libraryId: fx.lib.id,
        tracks: [{ title: 'Active Room Track', artist: 'RM4 Artist', sessionId }],
      },
    });
    const trackJobId = dl.tracks[0].id;

    const placeholder = await fx.svc.enqueueDownloadPlaceholder({
      sessionId,
      downloadJobId: dl.job.id,
      userId: fx.host.id,
      input: {
        title: 'Active Room Track',
        artist: 'RM4 Artist',
      },
    });

    await drainOutbox(fx.dispatcher, fx.svc);

    const song = await fx.createReadySong('Active Room Track');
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
          assetId: 'asset-2',
          assetVersion: 1,
          sha256: 'def',
          byteSize: 4096,
          sessionId,
          queueItemId: placeholder.queueItem.id,
        },
      }),
    });

    const dispatchRes = await fx.dispatcher.dispatchBatch(async (ev) => {
      await fx.svc.handleOutboxEvent(ev);
    });
    expect(dispatchRes.published).toBe(1);

    const item = await fx.sessionRepo.findQueueItemById(placeholder.queueItem.id);
    expect(item?.songId).toBe(song.id);
    expect(item?.downloadStatus).toBe('ready');
    expect(item?.status).toBe('playing');

    const state = await fx.svc.getSessionState(sessionId);
    expect(state.session.status).toBe('active');
    expect(state.playback.playing).toBe(true);
    expect(state.playback.songId).toBe(song.id);
    expect(state.playback.queueItemId).toBe(placeholder.queueItem.id);
  });

  it('is idempotent when media.track.ready is replayed on both closed and active sessions', async () => {
    const fx = await createFixture();
    const closedRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Closed Replay' });
    const activeRoom = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Active Replay' });

    const closedPlaceholder = await fx.svc.enqueueDownloadPlaceholder({
      sessionId: closedRoom.session.id,
      downloadJobId: 'dl-replay-closed',
      userId: fx.host.id,
      input: { title: 'Replay Closed', artist: 'RM4 Artist' },
    });
    const activePlaceholder = await fx.svc.enqueueDownloadPlaceholder({
      sessionId: activeRoom.session.id,
      downloadJobId: 'dl-replay-active',
      userId: fx.host.id,
      input: { title: 'Replay Active', artist: 'RM4 Artist' },
    });

    await fx.svc.closeSession(closedRoom.session.id, fx.host.id, 'admin');

    const closedSong = await fx.createReadySong('Replay Closed');
    const activeSong = await fx.createReadySong('Replay Active');

    const closedEvent = {
      ...createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: 'tr-replay-closed',
        aggregateVersion: 1,
        traceId: 'dl-replay-closed',
        payload: {
          downloadJobId: 'dl-replay-closed',
          trackJobId: 'tr-replay-closed',
          songId: closedSong.id,
          assetId: 'a-c',
          assetVersion: 1,
          sha256: '111',
          byteSize: 100,
        },
      }),
      sequenceNo: 1,
      status: 'pending' as const,
      retryCount: 0,
      nextAttemptAt: new Date(0),
      publishedAt: null,
      lastError: null,
      createdAt: new Date(),
    };

    const activeEvent = {
      ...createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: 'tr-replay-active',
        aggregateVersion: 1,
        traceId: 'dl-replay-active',
        payload: {
          downloadJobId: 'dl-replay-active',
          trackJobId: 'tr-replay-active',
          songId: activeSong.id,
          assetId: 'a-a',
          assetVersion: 1,
          sha256: '222',
          byteSize: 100,
        },
      }),
      sequenceNo: 2,
      status: 'pending' as const,
      retryCount: 0,
      nextAttemptAt: new Date(0),
      publishedAt: null,
      lastError: null,
      createdAt: new Date(),
    };

    // Replay twice directly on handleOutboxEvent
    await expect(fx.svc.handleOutboxEvent(closedEvent)).resolves.toEqual([closedRoom.session.id]);
    await expect(fx.svc.handleOutboxEvent(closedEvent)).resolves.toEqual([closedRoom.session.id]);
    await expect(fx.svc.handleOutboxEvent(activeEvent)).resolves.toEqual([activeRoom.session.id]);
    await expect(fx.svc.handleOutboxEvent(activeEvent)).resolves.toEqual([activeRoom.session.id]);

    const closedItem = await fx.sessionRepo.findQueueItemById(closedPlaceholder.queueItem.id);
    expect(closedItem?.songId).toBe(closedSong.id);
    expect(closedItem?.downloadStatus).toBe('ready');
    expect(closedItem?.status).toBe('queued');
    expect((await fx.sessionRepo.findSessionById(closedRoom.session.id))?.status).toBe('closed');
    expect((await fx.sessionRepo.getRoomState(closedRoom.session.id))?.playing).toBe(false);

    const activeItem = await fx.sessionRepo.findQueueItemById(activePlaceholder.queueItem.id);
    expect(activeItem?.songId).toBe(activeSong.id);
    expect(activeItem?.downloadStatus).toBe('ready');
    expect(activeItem?.status).toBe('playing');
    expect((await fx.sessionRepo.getRoomState(activeRoom.session.id))?.playing).toBe(true);
  });

  it('handles concurrent session closure cleanly under both advisory coordination and Redis lock contention retry', async () => {
    // Part 1: Degraded / PG advisory lock serialization between closeSession and media.track.ready
    const store1 = new InMemoryYimstaStore();
    const userRepo1 = new InMemoryUserRepository(store1);
    const sessionRepo1 = new InMemorySessionRepository(store1);
    const catalogRepo1 = new InMemoryCatalogRepository(store1);
    const pipelineRepo1 = new InMemoryPipelineRepository(store1);
    const coord1 = new ResilientRoomCoordinator({ inMemoryStore: store1, redisUnavailable: true });
    const auth1 = new AuthService(userRepo1, {
      jwtSecret: 'rm4-user-secret-32chars-minimum-xxxx',
      guestJwtSecret: 'rm4-guest-secret-32chars-minimum-yyyy',
    });
    const host1 = await userRepo1.createUser({ username: 'h1', passwordHash: 'x', role: 'admin' });
    const lib1 = await catalogRepo1.createLibrary('L1', '/tmp/l1');
    const art1 = await catalogRepo1.getOrCreateArtist('A1', 'a1');
    const svc1 = new SessionCoordinatorService(sessionRepo1, coord1, auth1);
    const pSvc1 = new PipelineService(pipelineRepo1);
    const disp1 = new OutboxDispatcher(store1, 'api-consumer');

    const room1 = await svc1.createSession({ hostUserId: host1.id, name: 'Concurrent Advisory' });
    const dl1 = await pSvc1.createDownloadJob({
      userId: host1.id,
      defaultLibraryId: lib1.id,
      deferQueueDispatch: true,
      request: { libraryId: lib1.id, tracks: [{ title: 'Adv Track', artist: 'A1', sessionId: room1.session.id }] },
    });
    const ph1 = await svc1.enqueueDownloadPlaceholder({
      sessionId: room1.session.id,
      downloadJobId: dl1.job.id,
      userId: host1.id,
      input: { title: 'Adv Track', artist: 'A1' },
    });
    await drainOutbox(disp1, svc1);

    const song1 = await catalogRepo1.upsertSongFromScan({
      libraryId: lib1.id,
      primaryArtistId: art1.id,
      artistIds: [art1.id],
      albumId: null,
      title: 'Adv Track',
      normalizedTitle: 'adv track',
      audioPath: '/tmp/l1/adv.mp3',
      isInstrumental: false,
      duration: 180,
      fileSize: 2048,
      format: 'mp3',
    });
    const readyEnvelope = createOutboxEnvelope({
      eventId: randomUUID(),
      eventType: 'media.track.ready',
      aggregateType: 'download_track',
      aggregateId: dl1.tracks[0].id,
      aggregateVersion: 2,
      traceId: dl1.job.id,
      payload: {
        downloadJobId: dl1.job.id,
        trackJobId: dl1.tracks[0].id,
        songId: song1.id,
        assetId: 'asset-adv',
        assetVersion: 1,
        sha256: 'adv',
        byteSize: 2048,
        sessionId: room1.session.id,
        queueItemId: ph1.queueItem.id,
      },
    });
    const storedReadyEvent = {
      ...readyEnvelope,
      sequenceNo: 99,
      status: 'pending' as const,
      retryCount: 0,
      nextAttemptAt: new Date(0),
      publishedAt: null,
      lastError: null,
      createdAt: new Date(),
    };

    const origClose1 = sessionRepo1.closeSession.bind(sessionRepo1);
    vi.spyOn(sessionRepo1, 'closeSession').mockImplementationOnce(async (id, closedAt, opts) => {
      await new Promise((r) => setTimeout(r, 15));
      return origClose1(id, closedAt, opts);
    });

    const [closed1, affected] = await Promise.all([
      svc1.closeSession(room1.session.id, host1.id, 'admin'),
      svc1.handleOutboxEvent(storedReadyEvent),
    ]);

    expect(closed1.status).toBe('closed');
    expect(affected).toEqual([room1.session.id]);
    const item1 = await sessionRepo1.findQueueItemById(ph1.queueItem.id);
    expect(item1?.songId).toBe(song1.id);
    expect(item1?.downloadStatus).toBe('ready');
    expect(item1?.status).toBe('queued');
    expect((await sessionRepo1.getRoomState(room1.session.id))?.playing).toBe(false);

    // Part 2: Redis lock held by closeSession when media.track.ready arrives -> retries once, then reconciles on retry
    const fx = await createFixture();
    const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Concurrent Redis Room' });
    const sessionId = room.session.id;

    const dl = await fx.pipelineSvc.createDownloadJob({
      userId: fx.host.id,
      defaultLibraryId: fx.lib.id,
      deferQueueDispatch: true,
      request: {
        libraryId: fx.lib.id,
        tracks: [{ title: 'Race Track', artist: 'RM4 Artist', sessionId }],
      },
    });
    const placeholder = await fx.svc.enqueueDownloadPlaceholder({
      sessionId,
      downloadJobId: dl.job.id,
      userId: fx.host.id,
      input: { title: 'Race Track', artist: 'RM4 Artist' },
    });
    await drainOutbox(fx.dispatcher, fx.svc);

    const song = await fx.createReadySong('Race Track');
    await fx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
      trackJobId: dl.tracks[0].id,
      status: 'ready',
      songId: song.id,
      outboxEvent: createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: dl.tracks[0].id,
        aggregateVersion: 2,
        traceId: dl.job.id,
        payload: {
          downloadJobId: dl.job.id,
          trackJobId: dl.tracks[0].id,
          songId: song.id,
          assetId: 'asset-race',
          assetVersion: 1,
          sha256: 'race',
          byteSize: 2048,
          sessionId,
          queueItemId: placeholder.queueItem.id,
        },
      }),
    });

    // Simulate closeSession currently holding the Redis lock while outbox runs
    await fx.redis.set(`yimsta:room:lock:${sessionId}`, 'close-owner', 'PX', 5000, 'NX');
    const firstAttempt = await fx.dispatcher.dispatchBatch(async (ev) => {
      await fx.svc.handleOutboxEvent(ev);
    });
    expect(firstAttempt.retried).toBe(1);
    await fx.redis.del(`yimsta:room:lock:${sessionId}`);
    await fx.svc.closeSession(sessionId, fx.host.id, 'admin');

    // Make retried event eligible immediately
    const pendingReady = fx.store.data.outboxEvents.find((e) => e.eventType === 'media.track.ready');
    expect(pendingReady?.lastError).toContain('mutation lock is held');
    if (pendingReady) pendingReady.nextAttemptAt = new Date(0);

    const retryAttempt = await fx.dispatcher.dispatchBatch(async (ev) => {
      await fx.svc.handleOutboxEvent(ev);
    });
    expect(retryAttempt).toEqual({ published: 1, duplicates: 0, retried: 0, deadLettered: 0 });

    const item = await fx.sessionRepo.findQueueItemById(placeholder.queueItem.id);
    expect(item?.songId).toBe(song.id);
    expect(item?.downloadStatus).toBe('ready');
    expect(item?.status).toBe('queued');
    expect((await fx.sessionRepo.getRoomState(sessionId))?.playing).toBe(false);
  });

  it('commits queue reconciliation cleanly when session closes after pre-check or throws SESSION_NOT_ACTIVE mid-flight', async () => {
    // Subcase A: session closes after pre-check and before forUpdate lock inside withTransaction
    const fxA = await createFixture();
    const roomA = await fxA.svc.createSession({ hostUserId: fxA.host.id, name: 'Post-Precheck Race' });
    const placeholderA = await fxA.svc.enqueueDownloadPlaceholder({
      sessionId: roomA.session.id,
      downloadJobId: 'dl-post-precheck',
      userId: fxA.host.id,
      input: { title: 'Post Precheck', artist: 'RM4 Artist' },
    });
    const songA = await fxA.createReadySong('Post Precheck');
    await fxA.svc.closeSession(roomA.session.id, fxA.host.id, 'admin');

    const origFindA = fxA.sessionRepo.findSessionById.bind(fxA.sessionRepo);
    vi.spyOn(fxA.sessionRepo, 'findSessionById').mockImplementationOnce(async (sid, opts) => {
      const actual = await origFindA(sid, opts);
      // Simulate pre-check seeing 'active' right before concurrent closeSession commits
      return actual ? { ...actual, status: 'active', closedAt: null } : null;
    });

    await fxA.store.appendOutboxEvent(
      createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: 'tr-post-precheck',
        aggregateVersion: 1,
        traceId: 'dl-post-precheck',
        payload: {
          downloadJobId: 'dl-post-precheck',
          trackJobId: 'tr-post-precheck',
          songId: songA.id,
          assetId: 'asset-a',
          assetVersion: 1,
          sha256: 'aaa',
          byteSize: 1024,
        },
      }),
    );

    const resA = await fxA.dispatcher.dispatchBatch(async (ev) => {
      await fxA.svc.handleOutboxEvent(ev);
    });
    expect(resA).toEqual({ published: 1, duplicates: 0, retried: 0, deadLettered: 0 });
    const itemA = await fxA.sessionRepo.findQueueItemById(placeholderA.queueItem.id);
    expect(itemA?.songId).toBe(songA.id);
    expect(itemA?.downloadStatus).toBe('ready');
    expect(itemA?.status).toBe('queued');
    expect((await fxA.sessionRepo.getRoomState(roomA.session.id))?.playing).toBe(false);

    // Subcase B: advanceSessionFenceToken throws SESSION_NOT_ACTIVE mid-flight (savepoint rolls back, outer reconciliation commits)
    const fxB = await createFixture();
    const roomB = await fxB.svc.createSession({ hostUserId: fxB.host.id, name: 'Mid-Flight Fence Race' });
    const placeholderB = await fxB.svc.enqueueDownloadPlaceholder({
      sessionId: roomB.session.id,
      downloadJobId: 'dl-midflight',
      userId: fxB.host.id,
      input: { title: 'Midflight Track', artist: 'RM4 Artist' },
    });
    const songB = await fxB.createReadySong('Midflight Track');
    await fxB.store.appendOutboxEvent(
      createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: 'tr-midflight',
        aggregateVersion: 1,
        traceId: 'dl-midflight',
        payload: {
          downloadJobId: 'dl-midflight',
          trackJobId: 'tr-midflight',
          songId: songB.id,
          assetId: 'asset-mf',
          assetVersion: 1,
          sha256: 'mf',
          byteSize: 1024,
        },
      }),
    );

    vi.spyOn(fxB.sessionRepo, 'advanceSessionFenceToken').mockRejectedValueOnce(
      new SessionDomainError(404, 'SESSION_NOT_ACTIVE', 'Session not active'),
    );

    const resB = await fxB.dispatcher.dispatchBatch(async (ev) => {
      await fxB.svc.handleOutboxEvent(ev);
    });
    expect(resB).toEqual({ published: 1, duplicates: 0, retried: 0, deadLettered: 0 });

    const itemB = await fxB.sessionRepo.findQueueItemById(placeholderB.queueItem.id);
    expect(itemB?.songId).toBe(songB.id);
    expect(itemB?.downloadStatus).toBe('ready');
    expect(itemB?.status).toBe('queued');
    expect((await fxB.sessionRepo.getRoomState(roomB.session.id))?.playing).toBe(false);
  });

  it('still propagates STALE_FENCE_TOKEN when session remains active', async () => {
    const fx = await createFixture();
    const room = await fx.svc.createSession({ hostUserId: fx.host.id, name: 'Active Stale Fence' });
    const sessionId = room.session.id;

    await fx.svc.enqueueDownloadPlaceholder({
      sessionId,
      downloadJobId: 'dl-stale',
      userId: fx.host.id,
      input: { title: 'Stale Fence Track', artist: 'RM4 Artist' },
    });
    const song = await fx.createReadySong('Stale Fence Track');

    vi.spyOn(fx.sessionRepo, 'advanceSessionFenceToken').mockRejectedValueOnce(
      new SessionDomainError(409, 'STALE_FENCE_TOKEN', 'Simulated stale fence on active session'),
    );

    const readyEvent = {
      ...createOutboxEnvelope({
        eventId: randomUUID(),
        eventType: 'media.track.ready',
        aggregateType: 'download_track',
        aggregateId: 'tr-stale',
        aggregateVersion: 1,
        traceId: 'dl-stale',
        payload: {
          downloadJobId: 'dl-stale',
          trackJobId: 'tr-stale',
          songId: song.id,
          assetId: 'asset-stale',
          assetVersion: 1,
          sha256: 'stale',
          byteSize: 1024,
        },
      }),
      sequenceNo: 1,
      status: 'pending' as const,
      retryCount: 0,
      nextAttemptAt: new Date(0),
      publishedAt: null,
      lastError: null,
      createdAt: new Date(),
    };

    await expect(fx.svc.handleOutboxEvent(readyEvent)).rejects.toMatchObject({
      code: 'STALE_FENCE_TOKEN',
    });
  });
});
