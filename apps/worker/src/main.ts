import crypto from 'node:crypto';
import fsSync from 'node:fs';
import { DelayedError, Queue, QueueEvents, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { assertPreviewModeSafety, createLogger, loadConfig } from '@yimsta/config';
import { OUTBOX_REDIS_CHANNEL } from '@yimsta/contracts';
import { createPgDbHandle, runInitialSqlMigration } from '@yimsta/db';
import {
  CatalogService,
  CatalogueDiscoveryService,
  KugouProviderAdapter,
  LrcLibProviderAdapter,
  LyricsService,
  MediaAssetStorage,
  MusixmatchProviderAdapter,
  NetEaseProviderAdapter,
  PgCatalogRepository,
  PgMediaAssetRepository,
  PgPipelineRepository,
  PipelineService,
  PipelineRepositoryPort,
  getFairDownloadTrackPriorities,
  QQMusicProviderAdapter,
  verifyValidMp3File,
  YouTubeCookieStore,
} from '@yimsta/domain';
import { ArtistArtworkProviders } from './artist-artwork-providers.js';
import { processArtistArtworkJob, shouldEnqueueArtistArtwork } from './artist-artwork-worker.js';
import { AudioEngineClient, CancellationNotConfirmedError } from './audio-engine-client.js';
import { DownloadQueuePausedError, TrackPipelineProcessor, YtDlpTrackExecutor } from './download-processor.js';
import { inspectYtDlpRuntime } from './ytdlp-diagnostics.js';
import { GPU_SEPARATION_LOCK_KEY, withGlobalGpuLock } from './gpu-lock.js';
import { LibraryWatcher } from './library-watcher.js';
import { createYimzoMusicVideoWorker, YIMZO_MUSIC_VIDEO_QUEUE } from './yimzo-music-video-worker.js';
import { BullMqSeparationQueue } from './separation-queue.js';
import {
  DEFAULT_WORKER_REDIS_STARTUP_TIMEOUT_MS,
  WorkerReadinessTracker,
  WorkerRedisConnectionHandle,
  closeWorkerRedis,
  connectWorkerRedisWithTimeout,
  resolvePositiveTimeoutMs,
  runWithTimeout,
} from './startup-health.js';

export async function syncDownloadQueuePauseState(params: {
  pipelineRepo: Pick<PipelineRepositoryPort, 'isDownloadQueuePaused'>;
  downloadQueue: Pick<Queue, 'isPaused' | 'pause' | 'resume'>;
  logger?: { info: (obj: unknown, msg: string) => void; warn?: (obj: unknown, msg: string) => void };
}): Promise<boolean> {
  const shouldPause = Boolean(await params.pipelineRepo.isDownloadQueuePaused?.());
  const currentlyPaused = await params.downloadQueue.isPaused();
  if (shouldPause && !currentlyPaused) {
    await params.downloadQueue.pause();
    params.logger?.info({ paused: true }, 'Paused BullMQ download queue to match persisted queue state');
  } else if (!shouldPause && currentlyPaused) {
    await params.downloadQueue.resume();
    params.logger?.info({ paused: false }, 'Resumed BullMQ download queue to match persisted queue state');
  }
  return shouldPause;
}

export async function dispatchDownloadWorkerJob(
  processor: Pick<
    TrackPipelineProcessor,
    'processTrackJob' | 'processReplaceAudioJob' | 'processReplaceInstrumentalJob'
  >,
  job: { name: string; data: Record<string, unknown>; attemptsMade?: number },
  opts?: {
    signal?: AbortSignal;
    pipelineRepo?: Pick<PipelineRepositoryPort, 'isDownloadQueuePaused'>;
    delayPausedJob?: () => Promise<void> | void;
  },
): Promise<void> {
  const attemptNumber = (job.attemptsMade ?? 0) + 1;
  const passOpts = { signal: opts?.signal, attemptNumber };

  if (job.name === 'replace-audio') {
    await processor.processReplaceAudioJob(String(job.data.replacementJobId), passOpts);
    return;
  }
  if (job.name === 'replace-instrumental') {
    await processor.processReplaceInstrumentalJob(String(job.data.replacementJobId), passOpts);
    return;
  }
  if (job.name === 'process-track' || job.data.trackJobId) {
    if (opts?.delayPausedJob && (await opts.pipelineRepo?.isDownloadQueuePaused?.())) {
      await opts.delayPausedJob();
      return;
    }
    try {
      await processor.processTrackJob(String(job.data.trackJobId), {
        ...passOpts,
        throwOnQueuePaused: Boolean(opts?.delayPausedJob),
      });
    } catch (err) {
      if (err instanceof DownloadQueuePausedError && opts?.delayPausedJob) {
        await opts.delayPausedJob();
        return;
      }
      throw err;
    }
    return;
  }
  throw new Error(`Unsupported download queue job type: ${job.name}`);
}

export async function processSeparationWorkerJob(params: {
  job: { id?: string; name: string; data: Record<string, unknown>; attemptsMade?: number; opts?: { attempts?: number } };
  audioEngine: AudioEngineClient;
  withGpuLock: <T>(fn: (signal: AbortSignal) => Promise<T>, options?: { signal?: AbortSignal }) => Promise<T>;
  pipelineRepo?: Pick<
    PipelineRepositoryPort,
    'findDownloadTrackJob' | 'findReplacementJob' | 'finalizeCancelledDownloadTrack' | 'updateReplacementJob'
  >;
  songSeparationHandler?: (p: {
    songId: number;
    forceRegenerate?: boolean;
    requestId?: string;
    signal?: AbortSignal;
    attemptNumber?: number;
    maxAttempts?: number;
  }) => Promise<unknown>;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  maxAttempts?: number;
}): Promise<string | null> {
  const data = params.job.data ?? {};
  if (params.job.name === 'separate-song-stems') {
    if (!params.songSeparationHandler) {
      throw new Error('Song separation handler is not configured for separate-song-stems job');
    }
    const songId = Number(data.songId);
    if (!Number.isSafeInteger(songId) || songId <= 0) {
      throw new Error('Separation queue job separate-song-stems is missing a valid songId');
    }
    const attemptNumber = (params.job.attemptsMade ?? 0) + 1;
    const requestId =
      typeof data.requestId === 'string' && data.requestId.trim()
        ? data.requestId.trim()
        : `sep-song-${songId}`;
    await params.songSeparationHandler({
      songId,
      forceRegenerate: Boolean(data.forceRegenerate),
      requestId,
      signal: params.signal,
      attemptNumber,
      maxAttempts: params.maxAttempts ?? params.job.opts?.attempts ?? 3,
    });
    return null;
  }

  const trackJobId = typeof data.trackJobId === 'string' && data.trackJobId ? data.trackJobId : null;
  const replacementJobId =
    typeof data.replacementJobId === 'string' && data.replacementJobId ? data.replacementJobId : null;

  type ParentJobState = 'active' | 'cancelled' | 'superseded';
  const getParentJobState = async (): Promise<ParentJobState> => {
    if (!params.pipelineRepo) return params.signal?.aborted ? 'cancelled' : 'active';
    if (trackJobId) {
      if (typeof params.pipelineRepo.findDownloadTrackJob !== 'function') {
        throw new Error('Pipeline repository cannot verify the parent download track state');
      }
      const found = await params.pipelineRepo.findDownloadTrackJob(trackJobId);
      if (
        !found ||
        found.track.status === 'cancelled' ||
        found.track.status === 'cancelling' ||
        found.job.status === 'cancelled' ||
        found.job.status === 'cancelling'
      ) {
        return 'cancelled';
      }
      // A child separation must not outlive a failed, completed or otherwise
      // superseded parent attempt (for example after startup reconciliation).
      if (found.track.status !== 'processing' || found.job.status !== 'processing') {
        return 'superseded';
      }
    }
    if (replacementJobId) {
      const rep = await params.pipelineRepo.findReplacementJob(replacementJobId);
      if (!rep || rep.status === 'cancelled' || rep.status === 'cancelling') {
        return 'cancelled';
      }
      if (rep.status !== 'separating') return 'superseded';
    }
    return params.signal?.aborted ? 'cancelled' : 'active';
  };

  const finalizeCancelledInRepo = async () => {
    if (!params.pipelineRepo) return;
    if (trackJobId) {
      await params.pipelineRepo.finalizeCancelledDownloadTrack(trackJobId).catch(() => {});
    }
    if (replacementJobId) {
      await params.pipelineRepo
        .updateReplacementJob(replacementJobId, {
          status: 'cancelled',
          progress: 0,
          message: 'Separation cancelled',
          error: null,
        })
        .catch(() => {});
    }
  };

  if (params.job.name !== 'separate-instrumental') {
    throw new Error(`Unsupported separation queue job type: ${params.job.name}`);
  }
  const inputPath = typeof data.inputPath === 'string' ? data.inputPath : '';
  const outputInstrumentalPath = typeof data.outputInstrumentalPath === 'string' ? data.outputInstrumentalPath : '';
  if (!trackJobId && !replacementJobId) {
    throw new Error('Separation queue job is missing its parent download or replacement job id');
  }
  if (!inputPath || !outputInstrumentalPath) {
    throw new Error('Separation queue job is missing inputPath or outputInstrumentalPath');
  }

  const initialParentState = await getParentJobState();
  if (initialParentState !== 'active') {
    if (initialParentState === 'cancelled') await finalizeCancelledInRepo();
    return null;
  }

  const attemptNumber = (params.job.attemptsMade ?? 0) + 1;
  const entityKey = replacementJobId ?? trackJobId ?? params.job.id ?? crypto.randomUUID();
  const requestId =
    typeof data.requestId === 'string' && data.requestId.trim()
      ? data.requestId.trim()
      : `sep-${entityKey}-att-${attemptNumber}`;

  const abortController = new AbortController();
  const onExternalAbort = () => abortController.abort();
  if (params.signal?.aborted) {
    abortController.abort();
  } else {
    params.signal?.addEventListener('abort', onExternalAbort, { once: true });
  }

  const watchTimer = params.pipelineRepo
    ? setInterval(() => {
        void getParentJobState()
          .then((state) => {
            if (state !== 'active') abortController.abort();
          })
          .catch(() => {});
      }, params.pollIntervalMs ?? 500)
    : null;

  try {
    const engineHealth = await params.audioEngine.health();
    const parentStateAfterHealth = await getParentJobState();
    if (abortController.signal.aborted || parentStateAfterHealth !== 'active') {
      if (parentStateAfterHealth === 'cancelled') await finalizeCancelledInRepo();
      return null;
    }
    if (!engineHealth.ok || !engineHealth.cudaAvailable) {
      throw new Error(
        'Audio engine GPU separation unavailable; CPU fallback is disabled by policy',
      );
    }

    const sep = await params.withGpuLock((lockSignal) =>
      params.audioEngine.separateInstrumental({
        inputPath,
        outputInstrumentalPath,
        outputVocalPath: typeof data.outputVocalPath === 'string' ? data.outputVocalPath : undefined,
        requestId,
        title: typeof data.title === 'string' ? data.title : undefined,
        artist: typeof data.artist === 'string' ? data.artist : undefined,
        album: typeof data.album === 'string' ? data.album : undefined,
        albumArtist: typeof data.albumArtist === 'string' ? data.albumArtist : undefined,
        track: typeof data.track === 'string' ? data.track : undefined,
        disc: typeof data.disc === 'string' ? data.disc : undefined,
        date: typeof data.date === 'string' ? data.date : undefined,
        genre: typeof data.genre === 'string' ? data.genre : undefined,
        isrc: typeof data.isrc === 'string' ? data.isrc : undefined,
        artworkPath: typeof data.artworkPath === 'string' ? data.artworkPath : undefined,
        bitrate: typeof data.bitrate === 'string' ? data.bitrate : undefined,
        signal: AbortSignal.any([abortController.signal, lockSignal]),
      }),
      { signal: abortController.signal },
    );

    if (sep.cancelled || sep.code === 'OPERATION_CANCELLED' || abortController.signal.aborted) {
      const parentStateAfterSeparation = await getParentJobState();
      if (parentStateAfterSeparation === 'cancelled') await finalizeCancelledInRepo();
      if (parentStateAfterSeparation !== 'active') return null;
      throw new Error('Audio Engine cancelled separation while the parent job remains active');
    }

    if (!sep.ok || !sep.instrumental_mp3_path) {
      throw new Error(sep.error || sep.code || 'Audio separation did not produce an instrumental file');
    }
    await verifyValidMp3File(sep.instrumental_mp3_path);
    return sep.instrumental_mp3_path;
  } catch (err) {
    if (err instanceof CancellationNotConfirmedError) {
      throw err;
    }
    const parentStateAfterError = await getParentJobState().catch(() => 'active' as const);
    if (parentStateAfterError === 'cancelled') {
      await finalizeCancelledInRepo();
      return null;
    }
    if (parentStateAfterError === 'superseded') return null;
    throw err;
  } finally {
    if (watchTimer) clearInterval(watchTimer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function reEnqueueQueuedJobs(params: {
  pipelineRepo: Pick<PgPipelineRepository, 'listQueuedDownloadTracks' | 'listQueuedReplacementJobs'> &
    Partial<Pick<PgPipelineRepository, 'findDownloadJob' | 'findReplacementJob' | 'listDownloadTracksForScheduling'>>;
  downloadQueue: Pick<Queue, 'getJob' | 'add'>;
  logger?: { info: (obj: unknown, msg: string) => void; warn?: (obj: unknown, msg: string) => void };
}): Promise<{ reEnqueuedTracks: number; reEnqueuedReplacements: number }> {
  let reEnqueuedTracks = 0;
  let reEnqueuedReplacements = 0;

  const queuedTracks = await params.pipelineRepo.listQueuedDownloadTracks();
  const schedulingTracks = params.pipelineRepo.listDownloadTracksForScheduling
    ? await params.pipelineRepo.listDownloadTracksForScheduling()
    : queuedTracks;
  const priorities = getFairDownloadTrackPriorities(schedulingTracks);
  for (const track of queuedTracks) {
    try {
      const existing = await params.downloadQueue.getJob(track.id);
      if (existing) continue;

      if (typeof params.pipelineRepo.findDownloadJob === 'function') {
        const latest = await params.pipelineRepo.findDownloadJob(track.downloadJobId);
        const latestTrack = latest?.tracks.find((t) => t.id === track.id);
        if (
          !latest ||
          !latestTrack ||
          latest.job.status === 'cancelled' ||
          latest.job.status === 'cancelling' ||
          latest.job.status === 'ready' ||
          latest.job.status === 'failed' ||
          latestTrack.status !== 'queued'
        ) {
          continue;
        }
      }

      await params.downloadQueue.add(
        'process-track',
        { trackJobId: track.id },
        { jobId: track.id, priority: priorities.get(track.id) ?? 1 },
      );
      reEnqueuedTracks++;
    } catch (err) {
      params.logger?.warn?.(
        { trackJobId: track.id, err },
        'Failed to re-enqueue queued download track during recovery',
      );
    }
  }

  const queuedReplacements = await params.pipelineRepo.listQueuedReplacementJobs();
  for (const rep of queuedReplacements) {
    try {
      const existing = await params.downloadQueue.getJob(rep.id);
      if (existing) continue;

      if (typeof params.pipelineRepo.findReplacementJob === 'function') {
        const latestRep = await params.pipelineRepo.findReplacementJob(rep.id);
        if (!latestRep || latestRep.status !== 'queued') {
          continue;
        }
      }

      const jobName =
        rep.type === 'replace_instrumental' ? 'replace-instrumental' : 'replace-audio';
      await params.downloadQueue.add(
        jobName,
        { replacementJobId: rep.id },
        { jobId: rep.id, priority: 1 },
      );
      reEnqueuedReplacements++;
    } catch (err) {
      params.logger?.warn?.(
        { replacementJobId: rep.id, err },
        'Failed to re-enqueue queued replacement job during recovery',
      );
    }
  }

  params.logger?.info(
    { reEnqueuedTracks, reEnqueuedReplacements },
    'Startup queued job recovery complete',
  );
  return { reEnqueuedTracks, reEnqueuedReplacements };
}

export async function reEnqueuePendingSeparations(params: {
  catalogRepo: Pick<PgCatalogRepository, 'listSongsForSeparation' | 'updateSongPathsAndVersion'>;
  mediaStorage?: Pick<MediaAssetStorage, 'resolveActivePath'>;
  pipelineRepo?: Pick<PipelineRepositoryPort, 'appendSongSeparationOutboxEvent'>;
  separationQueue: Pick<Queue, 'getJob' | 'add'>;
  redis?: Pick<Redis, 'get' | 'publish'> | null;
  logger?: { info: (obj: unknown, msg: string) => void; warn?: (obj: unknown, msg: string) => void };
}): Promise<{ reEnqueuedSeparations: number; failedMissingOriginal: number }> {
  let reEnqueuedSeparations = 0;
  let failedMissingOriginal = 0;

  const songs = await params.catalogRepo.listSongsForSeparation(['pending', 'queued', 'processing']);
  const gpuLockHeld = params.redis
    ? Boolean(await params.redis.get(GPU_SEPARATION_LOCK_KEY).catch(() => null))
    : false;

  for (const song of songs) {
    try {
      const activeOrig = params.mediaStorage?.resolveActivePath(song.id, 'original') ?? null;
      const originalPath =
        activeOrig && fsSync.existsSync(activeOrig)
          ? activeOrig
          : song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)
            ? song.mainAudioPath
            : null;

      if (!originalPath) {
        const errMsg = 'Original audio file missing on separation recovery';
        await params.catalogRepo.updateSongPathsAndVersion(song.id, {
          separationStatus: 'failed',
          separationError: errMsg,
        });
        if (params.pipelineRepo?.appendSongSeparationOutboxEvent) {
          const env = await params.pipelineRepo
            .appendSongSeparationOutboxEvent({
              songId: song.id,
              status: 'failed',
              hasInstrumental: Boolean(
                (song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath)) ||
                  params.mediaStorage?.resolveActivePath(song.id, 'instrumental'),
              ),
              hasVocal: Boolean(
                (song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath)) ||
                  params.mediaStorage?.resolveActivePath(song.id, 'vocal'),
              ),
              error: errMsg,
            })
            .catch(() => null);
          if (env && params.redis && typeof params.redis.publish === 'function') {
            await params.redis.publish(OUTBOX_REDIS_CHANNEL, env.eventId).catch(() => {});
          }
        }
        failedMissingOriginal++;
        continue;
      }

      const jobId = `sep-song-${song.id}`;
      const existing = await params.separationQueue.getJob(jobId);
      let existingState: string | null = null;
      if (existing) {
        existingState =
          typeof (existing as { getState?: () => Promise<string> }).getState === 'function'
            ? await (existing as { getState: () => Promise<string> }).getState().catch(() => null)
            : 'waiting';
      }

      if (song.separationStatus === 'processing') {
        if (existingState === 'active' || gpuLockHeld) {
          continue;
        }
        await params.catalogRepo.updateSongPathsAndVersion(song.id, {
          separationStatus: 'queued',
          separationJobId: jobId,
          separationError: null,
        });
      } else if (song.separationStatus === 'pending') {
        await params.catalogRepo.updateSongPathsAndVersion(song.id, {
          separationStatus: 'queued',
          separationJobId: jobId,
          separationError: null,
        });
      }

      if (existing) {
        if (
          existingState === null ||
          ['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'].includes(existingState)
        ) {
          continue;
        }
        await (existing as { remove?: () => Promise<void> }).remove?.().catch(() => {});
      }

      await params.separationQueue.add(
        'separate-song-stems',
        {
          songId: song.id,
          requestId: jobId,
          forceRegenerate: false,
        },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 1000,
          removeOnFail: 1000,
        },
      );
      reEnqueuedSeparations++;
    } catch (err) {
      params.logger?.warn?.(
        { songId: song.id, err },
        'Failed to recover pending Demucs separation job',
      );
    }
  }

  if (reEnqueuedSeparations > 0 || failedMissingOriginal > 0) {
    params.logger?.info(
      { reEnqueuedSeparations, failedMissingOriginal },
      'Demucs separation recovery scan complete',
    );
  }
  return { reEnqueuedSeparations, failedMissingOriginal };
}

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  assertPreviewModeSafety(config);
  const logger = createLogger({ service: 'yimsta-worker', level: config.logLevel });
  const redisStartupTimeoutMs = resolvePositiveTimeoutMs(
    process.env.WORKER_REDIS_STARTUP_TIMEOUT_MS,
    DEFAULT_WORKER_REDIS_STARTUP_TIMEOUT_MS,
  );

  const dbHandle = createPgDbHandle(config.databaseUrl);
  let redisHandle: WorkerRedisConnectionHandle | null = null;
  let redis: Redis | null = null;
  let artistArtworkQueue: Queue | null = null;
  let artistArtworkWorker: Worker | null = null;
  let musicVideoQueue: Queue | null = null;
  let musicVideoWorker: Worker | null = null;
  let separationQueue: Queue | null = null;
  let separationQueueEvents: QueueEvents | null = null;
  let downloadQueue: Queue | null = null;
  let downloadWorker: Worker | null = null;
  let separationWorker: Worker | null = null;
  let scanWorker: Worker | null = null;
  let recommendationWorker: Worker | null = null;
  let artistArtworkRefreshInterval: ReturnType<typeof setInterval> | null = null;
  let catalogueCacheWarmInterval: ReturnType<typeof setInterval> | null = null;
  let ytDlpDiagnosticsInterval: ReturnType<typeof setInterval> | null = null;
  let recoveryInterval: ReturnType<typeof setInterval> | null = null;
  let watcher: LibraryWatcher | null = null;
  const workerShutdownController = new AbortController();

  const readiness = new WorkerReadinessTracker({
    checkDependencies: async () => {
      if (!redis || redis.status !== 'ready') return false;
      if (
        !artistArtworkWorker?.isRunning() ||
        !downloadWorker?.isRunning() ||
        !separationWorker?.isRunning() ||
        !scanWorker?.isRunning() ||
        !recommendationWorker?.isRunning()
      ) {
        return false;
      }
      const [pgOk, redisPong] = await runWithTimeout(
        Promise.all([dbHandle.ping(), redis.ping()]),
        3_000,
        'Worker readiness dependency check',
      );
      if (!pgOk || redisPong !== 'PONG') return false;

      const potProviderUrl = process.env.YTDLP_POT_PROVIDER_URL?.trim();
      if (potProviderUrl) {
        try {
          const providerHealthUrl = new URL('/ping', potProviderUrl);
          const providerResponse = await fetch(providerHealthUrl, {
            signal: AbortSignal.timeout(1_500),
          });
          if (!providerResponse.ok) return false;
        } catch {
          return false;
        }
      }

      return true;
    },
    onUnhealthy: (reason) => {
      logger.warn({ reason }, 'Worker readiness transitioned to unhealthy');
    },
    onRecovered: () => {
      logger.info('Worker readiness recovered');
    },
  });

  // Remove any stale readiness marker from an earlier crash/restart before checks begin.
  readiness.clearSync();

  let cleanupPromise: Promise<void> | null = null;
  const cleanupResources = async () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      readiness.stopAndClearSync();
      redisHandle?.markStopping();
      if (recoveryInterval) {
        clearInterval(recoveryInterval);
        recoveryInterval = null;
      }
      if (artistArtworkRefreshInterval) {
        clearInterval(artistArtworkRefreshInterval);
        artistArtworkRefreshInterval = null;
      }
      if (catalogueCacheWarmInterval) {
        clearInterval(catalogueCacheWarmInterval);
        catalogueCacheWarmInterval = null;
      }
      if (ytDlpDiagnosticsInterval) {
        clearInterval(ytDlpDiagnosticsInterval);
        ytDlpDiagnosticsInterval = null;
      }
      workerShutdownController.abort();
      watcher?.stop();
      await runWithTimeout(
        Promise.allSettled([
          downloadWorker?.close(),
          separationWorker?.close(),
          scanWorker?.close(),
          recommendationWorker?.close(),
          artistArtworkWorker?.close(),
          musicVideoWorker?.close(),
          musicVideoQueue?.close(),
          artistArtworkQueue?.close(),
          separationQueueEvents?.close(),
          separationQueue?.close(),
          downloadQueue?.close(),
        ]),
        5_000,
        'Worker BullMQ resource shutdown',
      ).catch(() => {});
      if (redisHandle) {
        await redisHandle.close().catch(() => {});
      } else if (redis) {
        await closeWorkerRedis(redis).catch(() => {});
      }
      await dbHandle.close().catch(() => {});
    })();
    return cleanupPromise;
  };

  try {
    try {
      await runInitialSqlMigration(dbHandle.pool);
      logger.info('Worker PostgreSQL connection and schema verified');
    } catch (err) {
      const pgCode = (err as { code?: string } | null)?.code;
      logger.error(
        { err, pgCode },
        pgCode === '28P01'
          ? 'Worker PostgreSQL authentication failed (28P01). Ensure POSTGRES_PASSWORD in .env matches the password stored in the PostgreSQL pgdata volume (local/127.0.0.1 psql inside the postgres container uses trust auth and does not verify passwords).'
          : 'Worker PostgreSQL connection or migration check failed',
      );
      throw err;
    }

    redisHandle = await connectWorkerRedisWithTimeout({
      redisUrl: config.redisUrl,
      startupTimeoutMs: redisStartupTimeoutMs,
      logger,
    });
    redis = redisHandle.redis;
    logger.info('Worker Redis connection verified');

    const publishYtDlpDiagnostics = async () => {
      try {
        const diagnostics = await inspectYtDlpRuntime(config.storage.ytdlpBinPath);
        await redis!.set('yimzo:worker:ytdlp:diagnostics:v1', JSON.stringify(diagnostics), 'EX', 600);
        if (diagnostics.state === 'available') {
          logger.info({ version: diagnostics.version }, 'yt-dlp runtime diagnostics updated');
        } else {
          logger.warn({ error: diagnostics.error }, 'yt-dlp runtime diagnostics unavailable');
        }
      } catch (error) {
        logger.warn({ error }, 'Unable to publish yt-dlp runtime diagnostics');
      }
    };
    void publishYtDlpDiagnostics();
    ytDlpDiagnosticsInterval = setInterval(() => { void publishYtDlpDiagnostics(); }, 5 * 60 * 1000);
    ytDlpDiagnosticsInterval.unref?.();

    const catalogRepo = new PgCatalogRepository(dbHandle);
    const pipelineRepo = new PgPipelineRepository(dbHandle);
    const mediaRepo = new PgMediaAssetRepository(dbHandle);

    const catalogService = new CatalogService(catalogRepo, config.storage.artworkDir);
    const recommendationDiscovery = new CatalogueDiscoveryService(
      catalogRepo,
      catalogService,
      pipelineRepo,
      new PipelineService(pipelineRepo),
      {
        providerCache: {
          async get(key) {
            return redis!.get(`yimzo:discovery:provider:v1:${encodeURIComponent(key)}`);
          },
          async set(key, value, ttlSeconds) {
            await redis!.set(`yimzo:discovery:provider:v1:${encodeURIComponent(key)}`, value, 'EX', ttlSeconds);
          },
        },
      },
    );
    let catalogueCacheWarmRunning = false;
    const warmCatalogueCache = async () => {
      if (catalogueCacheWarmRunning || workerShutdownController.signal.aborted) return;
      catalogueCacheWarmRunning = true;
      try {
        const result = await recommendationDiscovery.warmSharedCatalogueCache();
        logger.info(result, 'Warmed shared Deezer catalogue provider cache');
      } catch (err) {
        logger.warn({ err }, 'Shared Deezer catalogue cache warming failed');
      } finally {
        catalogueCacheWarmRunning = false;
      }
    };
    void warmCatalogueCache();
    catalogueCacheWarmInterval = setInterval(() => {
      void warmCatalogueCache();
    }, 90 * 1000);

    recommendationWorker = new Worker(
      'yimsta-recommendations',
      async (job) => {
        if (!['refresh-user-artists', 'refresh-user-albums', 'refresh-user-songs'].includes(job.name)) throw new Error(`Unsupported recommendation job: ${job.name}`);
        const userId = Number(job.data.userId);
        if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('Invalid recommendation user id');
        const blockedRows = await catalogRepo.listBlockedArtists?.(userId) ?? [];
        const blockedArtists = new Set(blockedRows.map((row) => row.normalizedName));
        const kind = job.name.replace('refresh-user-', '');
        const result = kind === 'artists'
          ? await recommendationDiscovery.getRecommendedArtists(userId, { blockedArtists, limit: 48 })
          : kind === 'albums'
            ? await recommendationDiscovery.getRecommendedAlbums(userId, { blockedArtists, limit: 48 })
            : await recommendationDiscovery.getRecommendedSongs(userId, { blockedArtists, limit: 60 });
        const typedResult = result as { artists?: unknown[]; albums?: unknown[]; songs?: unknown[]; basedOn: number };
        const rows = typedResult.artists ?? typedResult.albums ?? typedResult.songs ?? [];
        await redis!.set(
          `yimzo:discovery:recommendations:v1:user:${userId}:${kind}`,
          JSON.stringify(result),
          'EX',
          24 * 60 * 60,
        );
        logger.info({ userId, kind, count: rows.length, basedOn: typedResult.basedOn }, 'Refreshed user recommendations');
        return { kind, count: rows.length, basedOn: typedResult.basedOn };
      },
      { connection: redis, concurrency: 2 },
    );
    recommendationWorker.on('error', (err) => {
      logger.warn({ err }, 'Recommendation worker error');
    });
    artistArtworkQueue = new Queue('yimsta-artist-artwork', { connection: redis });
    artistArtworkQueue.on('error', (err) => {
      logger.warn({ err }, 'Artist artwork queue error');
    });
    await runWithTimeout(
      (async () => {
        await artistArtworkQueue!.waitUntilReady();
        await artistArtworkQueue!.setGlobalConcurrency(1);
      })(),
      redisStartupTimeoutMs,
      'Artist artwork queue initialization',
    );
    const artistArtworkProviders = new ArtistArtworkProviders();
    artistArtworkWorker = new Worker(
      'yimsta-artist-artwork',
      async (job) => processArtistArtworkJob({
        artistId: Number(job.data.artistId),
        catalogRepo,
        providers: artistArtworkProviders,
      }),
      {
        connection: redis,
        concurrency: 1,
        // BullMQ applies this limiter globally across workers sharing the queue.
        // Global concurrency alone prevents overlap but does not enforce a 1 req/sec interval.
        limiter: { max: 1, duration: 1_100 },
      },
    );
    artistArtworkWorker.on('error', (err) => {
      logger.warn({ err }, 'Artist artwork worker error');
    });

    const enqueueStaleArtistArtwork = async () => {
      // Deezer search is keyless; schedule artist artwork for all catalogue artists.
      const artists = await catalogRepo.listArtists();
      const now = new Date();
      for (const artist of artists) {
        if (artist.songCount < 1) continue;
        const existingArtwork = await catalogService.resolveArtistArtworkFile(artist);
        if (!shouldEnqueueArtistArtwork(artist, Boolean(existingArtwork), now)) continue;
        await artistArtworkQueue!.add(
          'refresh-artist-artwork',
          { artistId: artist.id },
          {
            jobId: `artist-${artist.id}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5_000 },
            removeOnComplete: true,
            removeOnFail: true,
          },
        );
      }
    };
    await enqueueStaleArtistArtwork();
    artistArtworkRefreshInterval = setInterval(() => {
      void enqueueStaleArtistArtwork().catch((err) => {
        logger.warn({ err }, 'Artist artwork refresh scheduling failed');
      });
    }, 6 * 60 * 60 * 1000);
    const mediaStorage = new MediaAssetStorage(
      config.storage.mediaRoot,
      config.storage.stagingRoot,
      mediaRepo,
    );

    const recon = await mediaStorage.reconcileOnStartup();
    logger.info({ recon }, 'Media storage startup reconciliation complete');

    const lyricsService = new LyricsService(
      [
        new NetEaseProviderAdapter(),
        new QQMusicProviderAdapter(),
        new KugouProviderAdapter(),
        new MusixmatchProviderAdapter(config.storage.musixmatchTokenPath),
        new LrcLibProviderAdapter(),
      ],
      config.storage.musixmatchTokenPath,
    );
    const audioEngine = new AudioEngineClient(config.audioEngineUrl, config.audioEngineTimeoutMs);

    const libs = await catalogRepo.listLibraries();
    const defaultLibraryId = libs[0]?.id ?? 1;

    separationQueue = new Queue('yimsta-separation', { connection: redis });
    separationQueue.on('error', (err) => {
      logger.warn({ err }, 'Separation queue error');
    });
    separationQueueEvents = new QueueEvents('yimsta-separation', { connection: redis });
    separationQueueEvents.on('error', (err) => {
      logger.warn({ err }, 'Separation queue events error');
    });
    await runWithTimeout(
      (async () => {
        await separationQueue!.waitUntilReady();
        await separationQueue!.setGlobalConcurrency(config.separationWorkerConcurrency);
        await separationQueueEvents!.waitUntilReady();
      })(),
      redisStartupTimeoutMs,
      'Separation queue initialization',
    );

    const activeRedis = redis;
    const trackProcessor = new TrackPipelineProcessor({
      pipelineRepo,
      catalogRepo,
      catalogService,
      mediaStorage,
      lyricsService,
      audioEngine,
      executor: new YtDlpTrackExecutor(
        config.storage.ytdlpBinPath,
        config.previewMode,
        3,
        1200,
        [],
        1500,
        new YouTubeCookieStore(
          process.env.YOUTUBE_COOKIES_FILE ?? '/run/yimzo-secrets/youtube/cookies.txt',
          redis,
        ),
      ),
      downloadsDir: config.storage.downloadsDir,
      defaultLibraryId,
      logger,
      cacheDir: config.storage.cacheDir,
      fanartTvApiKey: config.fanartTvApiKey,
      fanartTvClientKey: config.fanartTvClientKey,
      audioDbApiKey: config.audioDbApiKey,
      previewMode: config.previewMode,
      requireEmbeddedArtwork: !config.previewMode,
      notifyOutbox: async (channel, eventId) => {
        await activeRedis.publish(channel, eventId);
      },
      withGpuLock: (fn, options) => withGlobalGpuLock(activeRedis, config.audioEngineTimeoutMs, fn, options),
      separationQueue: new BullMqSeparationQueue(separationQueue, separationQueueEvents),
    });

    const startupJobRecon = await trackProcessor.reconcileInterruptedJobsOnStartup();
    logger.info({ startupJobRecon }, 'Interrupted download/replacement job reconciliation complete');

    // Yimzo music-video processing is an optional capability in the shared worker
    // service. Its startup failure must not prevent Yimsta downloads or karaoke
    // processing from becoming healthy.
    try {
      musicVideoQueue = new Queue(YIMZO_MUSIC_VIDEO_QUEUE, { connection: redis });
      musicVideoQueue.on('error', (err) => {
        logger.warn({ err }, 'Yimzo music video queue error');
      });
      musicVideoWorker = createYimzoMusicVideoWorker({
        connection: redis,
        ytdlpPath: config.storage.ytdlpBinPath,
        cookiesFile: process.env.YOUTUBE_COOKIES_FILE ?? '/run/yimzo-secrets/youtube/cookies.txt',
        cacheDir: config.storage.cacheDir,
        catalogRepo,
        logger,
        concurrency: 1,
      });
    } catch (err) {
      logger.warn({ err }, 'Yimzo music video worker could not start; continuing with core worker services');
      await musicVideoQueue?.close().catch(() => {});
      musicVideoWorker = null;
      musicVideoQueue = null;
    }

    downloadQueue = new Queue('yimsta-download', { connection: redis });
    downloadQueue.on('error', (err) => {
      logger.warn({ err }, 'Download queue error');
    });
    await runWithTimeout(
      (async () => {
        await downloadQueue!.waitUntilReady();
        await downloadQueue!.setGlobalConcurrency(config.downloadWorkerConcurrency);
      })(),
      redisStartupTimeoutMs,
      'Download queue initialization',
    );
    if (musicVideoQueue && musicVideoWorker) {
      try {
        await runWithTimeout(
          (async () => {
            await musicVideoQueue!.waitUntilReady();
            await musicVideoQueue!.setGlobalConcurrency(1);
            await musicVideoWorker!.waitUntilReady();
          })(),
          redisStartupTimeoutMs,
          'Yimzo music video worker initialization',
        );
      } catch (err) {
        logger.warn({ err }, 'Yimzo music video worker is unavailable; core worker services will continue');
      }
    }
    await syncDownloadQueuePauseState({ pipelineRepo, downloadQueue, logger });
    await reEnqueueQueuedJobs({ pipelineRepo, downloadQueue, logger });
    await reEnqueuePendingSeparations({
      catalogRepo,
      mediaStorage,
      pipelineRepo,
      separationQueue,
      redis,
      logger,
    });

    let recoveryRunning = false;
    recoveryInterval = setInterval(async () => {
      if (recoveryRunning) return;
      recoveryRunning = true;
      try {
        await syncDownloadQueuePauseState({ pipelineRepo, downloadQueue: downloadQueue!, logger });
        await reEnqueueQueuedJobs({ pipelineRepo, downloadQueue: downloadQueue!, logger });
        await reEnqueuePendingSeparations({
          catalogRepo,
          mediaStorage,
          pipelineRepo,
          separationQueue: separationQueue!,
          redis: activeRedis,
          logger,
        });
      } catch (err) {
        logger.error({ err }, 'Periodic queued job live recovery error');
      } finally {
        recoveryRunning = false;
      }
    }, 15_000);

    // Strict BullMQ workers — sequential download/replacement processing (concurrency: 1)
    downloadWorker = new Worker(
      'yimsta-download',
      async (job, token) => {
        await dispatchDownloadWorkerJob(
          trackProcessor,
          {
            name: job.name,
            data: (job.data ?? {}) as Record<string, unknown>,
            attemptsMade: job.attemptsMade,
          },
          {
            signal: workerShutdownController.signal,
            pipelineRepo,
            delayPausedJob: async () => {
              await downloadQueue?.pause().catch(() => {});
              await job.moveToDelayed(Date.now() + 5_000, token);
              throw new DelayedError();
            },
          },
        );
      },
      { connection: redis, concurrency: config.downloadWorkerConcurrency },
    );
    downloadWorker.on('error', (err) => {
      logger.warn({ err }, 'Download worker error');
    });
    downloadWorker.on('completed', (job) => {
      const trackJobId = typeof job.data?.trackJobId === 'string' ? job.data.trackJobId : '';
      if (!trackJobId || !musicVideoQueue) return;
      void pipelineRepo.findDownloadTrackJob(trackJobId).then(async (found) => {
        const songId = found?.track.songId;
        const trackMetadata = found?.track.metadata;
        if (!trackMetadata || typeof trackMetadata !== 'object' || (trackMetadata as Record<string, unknown>).sourceApp !== 'yimzo') return;
        if (!songId || !Number.isSafeInteger(songId) || songId <= 0) return;
        const autoMatchJobId = `yimzo-auto-video-song-${songId}`;
        const previous = await musicVideoQueue!.getJob(autoMatchJobId);
        if (previous) {
          const previousState = await previous.getState().catch(() => null);
          if (previousState && ['waiting', 'active', 'delayed', 'prioritized'].includes(previousState)) return;
          await previous.remove().catch(() => {});
        }
        await musicVideoQueue!.add(
          'auto-match',
          { kind: 'auto-match', songId },
          {
            jobId: autoMatchJobId,
            attempts: 2,
            backoff: { type: 'exponential', delay: 15_000 },
            removeOnComplete: 500,
            removeOnFail: 500,
          },
        );
      }).catch((err) => logger.warn({ err, trackJobId }, 'Could not schedule automatic Yimzo music video match'));
    });

    separationWorker = new Worker(
      'yimsta-separation',
      async (job) => {
        return processSeparationWorkerJob({
          job: {
            id: job.id,
            name: job.name,
            data: (job.data ?? {}) as Record<string, unknown>,
            attemptsMade: job.attemptsMade,
            opts: job.opts,
          },
          audioEngine,
          withGpuLock: (fn, options) => withGlobalGpuLock(activeRedis, config.audioEngineTimeoutMs, fn, options),
          pipelineRepo,
          songSeparationHandler: (p) => trackProcessor.processSongSeparationJob(p),
          signal: workerShutdownController.signal,
          maxAttempts: typeof job.opts?.attempts === 'number' ? job.opts.attempts : 3,
        });
      },
      { connection: redis, concurrency: config.separationWorkerConcurrency },
    );
    separationWorker.on('error', (err) => {
      logger.warn({ err }, 'Separation worker error');
    });

    scanWorker = new Worker(
      'yimsta-library-scan',
      async (job) => {
        await catalogService.scanLibrary(Number(job.data.libraryId));
      },
      { connection: redis, concurrency: 1 },
    );
    scanWorker.on('error', (err) => {
      logger.warn({ err }, 'Library scan worker error');
    });

    await runWithTimeout(
      Promise.all([
        artistArtworkWorker.waitUntilReady(),
        downloadWorker.waitUntilReady(),
        separationWorker.waitUntilReady(),
        scanWorker.waitUntilReady(),
        recommendationWorker.waitUntilReady(),
      ]),
      redisStartupTimeoutMs,
      'BullMQ workers initialization',
    );

    watcher = new LibraryWatcher(catalogService, logger);
    watcher.start(async () => {
      const all = await catalogRepo.listLibraries();
      return all.map((l) => ({ id: l.id, path: l.path }));
    });

    let shuttingDown = false;
    const shutdown = async (exitCode = 0) => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info({ exitCode }, 'Shutting down Yimsta Worker...');
      readiness.stopAndClearSync();
      trackProcessor.abortAllActiveJobs();
      await cleanupResources();
      process.exit(exitCode);
    };

    const onFatalError = (label: string, err: unknown) => {
      logger.error({ err }, label);
      readiness.stopAndClearSync();
      void shutdown(1);
    };

    process.on('SIGINT', () => {
      void shutdown(0);
    });
    process.on('SIGTERM', () => {
      void shutdown(0);
    });
    process.on('uncaughtException', (err) => {
      onFatalError('Worker uncaught exception', err);
    });
    process.on('unhandledRejection', (reason) => {
      onFatalError('Worker unhandled rejection', reason);
    });

    readiness.markReady();
    logger.info({ readyFile: readiness.filePath }, 'Yimsta Worker service started');
  } catch (err) {
    await cleanupResources();
    throw err;
  }
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));

if (isEntrypoint) {
  bootstrap().catch((err) => {
    console.error('Worker bootstrap failed:', err);
    process.exit(1);
  });
}
