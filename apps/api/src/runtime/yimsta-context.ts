import fs from 'node:fs/promises';
import path from 'node:path';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import {
  assertPreviewModeSafety,
  createLogger,
  loadConfig,
  type YimstaConfig,
  type YimstaLogger,
} from '@yimsta/config';
import {
  DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
  DownloadSourcesSettingsSchema,
  DownloaderSettingsSchema,
  type DownloadSourcesSettings,
  type DownloaderSettings,
  type LyricProviderId,
} from '@yimsta/contracts';
import {
  createPgDbHandle,
  InMemoryYimstaStore,
  OutboxDispatcher,
  PgOutboxStore,
  runInitialSqlMigration,
  type DbHandle,
  type OutboxStorePort,
} from '@yimsta/db';
import {
  AuthService,
  CatalogService,
  CatalogueDiscoveryService,
  DefaultExternalResolver,
  InMemoryCatalogRepository,
  InMemoryMediaAssetRepository,
  InMemoryPipelineRepository,
  InMemorySessionRepository,
  InMemoryUserRepository,
  KugouProviderAdapter,
  LrcLibProviderAdapter,
  LyricsService,
  MediaAssetStorage,
  MusixmatchProviderAdapter,
  NetEaseProviderAdapter,
  PgCatalogRepository,
  PgMediaAssetRepository,
  PgPipelineRepository,
  PgSessionRepository,
  PgUserRepository,
  PipelineService,
  QQMusicProviderAdapter,
  ResilientRoomCoordinator,
  SessionCoordinatorService,
  SlidingWindowRateLimiter,
  type CatalogRepositoryPort,
  type ExternalResolverPort,
  type JobQueueEnqueuePort,
  type MediaAssetRepositoryPort,
  type PipelineRepositoryPort,
  type SessionRepositoryPort,
  type UserRepositoryPort,
} from '@yimsta/domain';

export const YIMSTA_CONTEXT = Symbol('YIMSTA_CONTEXT');

export interface YimstaSettingsStore {
  getAll(): Promise<Record<string, unknown>>;
  setMany(entries: Record<string, unknown>): Promise<Record<string, unknown>>;
  getDownloaderSettings(): Promise<DownloaderSettings>;
  setDownloaderSettings(input: unknown): Promise<DownloaderSettings>;
  getDownloadSourcesSettings(): Promise<DownloadSourcesSettings>;
  setDownloadSourcesSettings(input: unknown): Promise<DownloadSourcesSettings>;
  getLyricProviderSettings(): Promise<{
    providers: LyricProviderId[];
    hasMusixmatchToken: boolean;
    leadInMs: number;
  }>;
  setLyricProviderSettings(input: {
    providers: LyricProviderId[];
    musixmatchToken?: string | null;
    leadInMs: number;
  }): Promise<{ providers: LyricProviderId[]; hasMusixmatchToken: boolean; leadInMs: number }>;
  getKaraokeDefaults(): Promise<{ audioMode: 'instrumental' | 'original'; lyricsMode: 'elrc' | 'lrc' }>;
  setKaraokeDefaults(input: {
    audioMode: 'instrumental' | 'original';
    lyricsMode: 'elrc' | 'lrc';
  }): Promise<{ audioMode: 'instrumental' | 'original'; lyricsMode: 'elrc' | 'lrc' }>;
  getBackgroundMusicSettings(): Promise<{
    enabled: boolean;
    volume: number;
    playlistId: string | null;
    audioMode: 'instrumental' | 'original';
    crossfadeEnabled: boolean;
    crossfadeDuration: number;
  }>;
  setBackgroundMusicSettings(input: {
    enabled: boolean;
    volume: number;
    playlistId: string | null;
    audioMode: 'instrumental' | 'original';
    crossfadeEnabled: boolean;
    crossfadeDuration: number;
  }): Promise<{
    enabled: boolean;
    volume: number;
    playlistId: string | null;
    audioMode: 'instrumental' | 'original';
    crossfadeEnabled: boolean;
    crossfadeDuration: number;
  }>;
  getLyricsAppearance(): Promise<Record<string, unknown>>;
  setLyricsAppearance(settings: Record<string, unknown>): Promise<Record<string, unknown>>;
  getUserScopedSetting<T>(key: string, fallback: T): Promise<T>;
  setUserScopedSetting<T>(key: string, value: T): Promise<T>;
  updateUserScopedSetting<T>(
    key: string,
    fallback: T,
    updater: (current: T) => Promise<T> | T,
  ): Promise<T>;
  isDownloadQueuePaused(): Promise<boolean>;
  setDownloadQueuePaused(paused: boolean): Promise<boolean>;
}

export interface YimstaContext {
  mode: 'memory' | 'postgres';
  config: YimstaConfig;
  mediaLibraryRoot: string;
  logger: YimstaLogger;
  dbHandle: DbHandle | null;
  memoryStore: InMemoryYimstaStore | null;
  redis: Redis | null;
  redisSub: Redis | null;
  /** True only when distributed auth revocation is safe for realtime clients. */
  authRevocationReady: boolean;
  downloadQueue: Queue | null;
  separationQueue: Queue | null;
  coordination: ResilientRoomCoordinator;
  outboxStore: OutboxStorePort;
  outboxDispatcher: OutboxDispatcher;
  usersRepo: UserRepositoryPort;
  mediaRepo: MediaAssetRepositoryPort;
  sessionRepo: SessionRepositoryPort;
  catalogRepo: CatalogRepositoryPort;
  pipelineRepo: PipelineRepositoryPort;
  authService: AuthService;
  mediaStorage: MediaAssetStorage;
  sessionCoordinator: SessionCoordinatorService;
  catalogService: CatalogService;
  discoveryService: CatalogueDiscoveryService;
  lyricsService: LyricsService;
  pipelineService: PipelineService;
  settingsStore: YimstaSettingsStore;
  rateLimiter: SlidingWindowRateLimiter;
  scanQueue: Queue | null;
  recommendationQueue: Queue | null;
  onSessionStateChanged?: (sessionId: string) => Promise<void> | void;
  onUserSessionRevoked?: (event: { userId: number; tokenJti?: string }) => Promise<void> | void;
  onGuestControllerRevoked?: (sessionId: string, controllerId: string) => Promise<void> | void;
  close(): Promise<void>;
}

const DEFAULT_DOWNLOADER_SETTINGS: DownloaderSettings = {
  autoSeparateInstrumental: true,
  autoFetchLyrics: true,
  audioBitrateKbps: 320,
};

const DEFAULT_KARAOKE_DEFAULTS = {
  audioMode: 'instrumental' as const,
  lyricsMode: 'elrc' as const,
};

const DEFAULT_BGM_SETTINGS = {
  enabled: false,
  volume: 35,
  playlistId: null as string | null,
  audioMode: 'instrumental' as const,
  crossfadeEnabled: true,
  crossfadeDuration: 5,
};

const DEFAULT_LYRIC_PROVIDERS: LyricProviderId[] = [
  'netease',
  'qqmusic',
  'kugou',
  'musixmatch',
  'lrclib',
];

function createSettingsStore(
  mode: 'memory' | 'postgres',
  memoryStore: InMemoryYimstaStore | null,
  dbHandle: DbHandle | null,
  musixmatchTokenPath: string,
): YimstaSettingsStore {
  const readKey = async (key: string): Promise<unknown> => {
    if (mode === 'memory' && memoryStore) {
      return memoryStore.data.settings.get(key);
    }
    if (dbHandle) {
      const res = await dbHandle.query('SELECT value FROM settings WHERE key = $1 LIMIT 1', [key]);
      return res.rows[0]?.value;
    }
    return undefined;
  };

  const writeKey = async (key: string, value: unknown): Promise<void> => {
    // Strictly forbid retired downloader_concurrency anywhere in settings
    if (key === 'downloader_concurrency' || key === 'downloaderConcurrency') {
      return;
    }
    if (mode === 'memory' && memoryStore) {
      memoryStore.data.settings.set(key, structuredClone(value));
      return;
    }
    if (dbHandle) {
      await dbHandle.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, JSON.stringify(value)],
      );
    }
  };

  const scopedMutexes = new Map<string, Promise<unknown>>();
  const withKeyLock = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = scopedMutexes.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chain = prev.catch(() => {}).then(() => gate);
    scopedMutexes.set(key, chain);
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
      if (scopedMutexes.get(key) === chain) {
        scopedMutexes.delete(key);
      }
    }
  };

  const isHiddenInternalSettingKey = (key: string): boolean =>
    key === 'downloader_concurrency' ||
    key === 'downloaderConcurrency' ||
    key === 'app_urls' ||
    key === 'downloadQueuePaused' ||
    key.startsWith('discover:blocked:') ||
    key.startsWith('stats:listens:');

  return {
    async getAll() {
      if (mode === 'memory' && memoryStore) {
        const out: Record<string, unknown> = {};
        for (const [k, v] of memoryStore.data.settings.entries()) {
          if (!isHiddenInternalSettingKey(k)) out[k] = structuredClone(v);
        }
        out.downloader = await this.getDownloaderSettings();
        out.downloadSources = await this.getDownloadSourcesSettings();
        out.karaokeDefaults = await this.getKaraokeDefaults();
        out.backgroundMusic = await this.getBackgroundMusicSettings();
        return out;
      }
      const res = await dbHandle!.query('SELECT key, value FROM settings');
      const out: Record<string, unknown> = {};
      for (const r of res.rows) {
        if (!isHiddenInternalSettingKey(String(r.key))) out[r.key] = r.value;
      }
      out.downloader = await this.getDownloaderSettings();
      out.downloadSources = await this.getDownloadSourcesSettings();
      out.karaokeDefaults = await this.getKaraokeDefaults();
      out.backgroundMusic = await this.getBackgroundMusicSettings();
      return out;
    },

    async setMany(entries) {
      for (const [k, v] of Object.entries(entries)) {
        if (isHiddenInternalSettingKey(k)) continue;
        if (k === 'downloader' && typeof v === 'object' && v !== null) {
          await this.setDownloaderSettings(v);
        } else if (k === 'downloadSources') {
          await this.setDownloadSourcesSettings(v);
        } else {
          await writeKey(k, v);
        }
      }
      return this.getAll();
    },

    async getDownloadSourcesSettings() {
      const raw = await readKey('downloadSources');
      const parsed = DownloadSourcesSettingsSchema.safeParse(raw ?? {});
      return parsed.success ? parsed.data : structuredClone(DEFAULT_DOWNLOAD_SOURCES_SETTINGS);
    },

    async setDownloadSourcesSettings(input) {
      const parsed = DownloadSourcesSettingsSchema.parse(input);
      await writeKey('downloadSources', parsed);
      return parsed;
    },

    async getDownloaderSettings() {
      const raw = (await readKey('downloader')) as Record<string, unknown> | undefined;
      if (!raw || typeof raw !== 'object') return { ...DEFAULT_DOWNLOADER_SETTINGS };
      const parsed = DownloaderSettingsSchema.safeParse(raw);
      return parsed.success ? parsed.data : { ...DEFAULT_DOWNLOADER_SETTINGS };
    },

    async setDownloaderSettings(input) {
      const parsed = DownloaderSettingsSchema.parse(input);
      await writeKey('downloader', parsed);
      return parsed;
    },

    async getLyricProviderSettings() {
      const raw = (await readKey('lyricProviders')) as
        | { providers?: LyricProviderId[]; leadInMs?: number }
        | undefined;
      let hasToken = false;
      try {
        const txt = await fs.readFile(musixmatchTokenPath, 'utf8');
        hasToken = txt.trim().length > 0;
      } catch {
        hasToken = false;
      }
      return {
        providers: raw?.providers?.length ? raw.providers : DEFAULT_LYRIC_PROVIDERS,
        hasMusixmatchToken: hasToken,
        leadInMs: typeof raw?.leadInMs === 'number' ? raw.leadInMs : 500,
      };
    },

    async setLyricProviderSettings(input) {
      await writeKey('lyricProviders', { providers: input.providers, leadInMs: input.leadInMs });
      if (input.musixmatchToken !== undefined) {
        await fs.mkdir(path.dirname(musixmatchTokenPath), { recursive: true });
        if (input.musixmatchToken === null || input.musixmatchToken.trim() === '') {
          await fs.rm(musixmatchTokenPath, { force: true });
        } else {
          await fs.writeFile(musixmatchTokenPath, input.musixmatchToken.trim(), 'utf8');
        }
      }
      return this.getLyricProviderSettings();
    },

    async getKaraokeDefaults() {
      const raw = (await readKey('karaokeDefaults')) as typeof DEFAULT_KARAOKE_DEFAULTS | undefined;
      return raw ? { ...DEFAULT_KARAOKE_DEFAULTS, ...raw } : { ...DEFAULT_KARAOKE_DEFAULTS };
    },

    async setKaraokeDefaults(input) {
      await writeKey('karaokeDefaults', input);
      return input;
    },

    async getBackgroundMusicSettings() {
      const raw = (await readKey('backgroundMusic')) as typeof DEFAULT_BGM_SETTINGS | undefined;
      return raw ? { ...DEFAULT_BGM_SETTINGS, ...raw } : { ...DEFAULT_BGM_SETTINGS };
    },

    async setBackgroundMusicSettings(input) {
      await writeKey('backgroundMusic', input);
      return input;
    },

    async getLyricsAppearance() {
      const raw = (await readKey('lyricsAppearance')) as Record<string, unknown> | undefined;
      return raw ?? {};
    },

    async setLyricsAppearance(settings) {
      await writeKey('lyricsAppearance', settings);
      return settings;
    },

    async getUserScopedSetting<T>(key: string, fallback: T): Promise<T> {
      const raw = await readKey(key);
      return raw === undefined || raw === null ? structuredClone(fallback) : structuredClone(raw as T);
    },

    async setUserScopedSetting<T>(key: string, value: T): Promise<T> {
      return withKeyLock(key, async () => {
        await writeKey(key, value);
        return structuredClone(value);
      });
    },

    async updateUserScopedSetting<T>(
      key: string,
      fallback: T,
      updater: (current: T) => Promise<T> | T,
    ): Promise<T> {
      return withKeyLock(key, async () => {
        const raw = await readKey(key);
        const current =
          raw === undefined || raw === null ? structuredClone(fallback) : structuredClone(raw as T);
        const next = await updater(current);
        await writeKey(key, next);
        return structuredClone(next);
      });
    },

    async isDownloadQueuePaused() {
      const raw = await readKey('downloadQueuePaused');
      return raw === true;
    },

    async setDownloadQueuePaused(paused: boolean) {
      await writeKey('downloadQueuePaused', Boolean(paused));
      return Boolean(paused);
    },
  };
}

export interface CreateYimstaContextOptions {
  mode?: 'memory' | 'postgres';
  config?: YimstaConfig;
  envOverride?: NodeJS.ProcessEnv;
  memoryStore?: InMemoryYimstaStore;
  resolver?: ExternalResolverPort;
  queuePort?: JobQueueEnqueuePort;
  redisUnavailable?: boolean;
  pgUnavailable?: boolean;
  mediaLibraryRoot?: string;
}

export async function createYimstaContext(
  options: CreateYimstaContextOptions = {},
): Promise<YimstaContext> {
  const config = options.config ?? loadConfig(options.envOverride);
  assertPreviewModeSafety(config);
  const logger = createLogger({ service: 'yimsta-api', level: config.logLevel });
  let dbHandle: DbHandle | null = null;
  let memoryStore: InMemoryYimstaStore | null = options.memoryStore ?? null;
  let redis: Redis | null = null;
  let redisSub: Redis | null = null;
  let downloadQueue: Queue | null = null;
  let separationQueue: Queue | null = null;
  let scanQueue: Queue | null = null;
  let recommendationQueue: Queue | null = null;

  const explicitStorageMode = process.env.YIMSTA_STORAGE_MODE as 'memory' | 'postgres' | undefined;
  if (
    config.nodeEnv === 'production' &&
    (options.mode === 'memory' || explicitStorageMode === 'memory' || config.previewMode)
  ) {
    throw new Error('In-memory storage mode is forbidden when NODE_ENV=production');
  }

  const activeMode: 'memory' | 'postgres' =
    options.mode ?? (explicitStorageMode ? explicitStorageMode : (config.previewMode ? 'memory' : 'postgres'));

  if (activeMode === 'postgres') {
    try {
      dbHandle = createPgDbHandle(config.databaseUrl);
      await runInitialSqlMigration(dbHandle.pool);
    } catch (err) {
      const pgCode = (err as { code?: string } | null)?.code;
      logger.error(
        { err, pgCode },
        pgCode === '28P01'
          ? 'PostgreSQL password authentication failed (28P01). Ensure POSTGRES_PASSWORD in .env matches the password stored in the PostgreSQL pgdata volume (note: local/127.0.0.1 psql inside the postgres container uses trust auth and does not verify passwords).'
          : 'PostgreSQL connection or migration failed — refusing to start without PostgreSQL',
      );
      await dbHandle?.close().catch(() => {});
      dbHandle = null;
      throw err;
    }
  }

  if (activeMode === 'memory') {
    memoryStore = options.memoryStore ?? (memoryStore ?? new InMemoryYimstaStore());
  } else {
    if (!options.redisUnavailable) {
      redis = new Redis(config.redisUrl, {
        maxRetriesPerRequest: null,
        lazyConnect: true,
      });
      redisSub = redis.duplicate();

      redis.on('error', (err) => {
        logger.warn({ err }, 'API Redis client error');
      });
      redisSub.on('error', (err) => {
        logger.warn({ err }, 'API Redis subscriber error');
      });

      // Keep both clients alive when Redis is temporarily unavailable. ioredis
      // continues its configured reconnect cycle; create-app gates realtime
      // authentication until both clients are ready and the revocation channel
      // subscription has been confirmed.
      const initialConnections = await Promise.allSettled([
        redis.connect(),
        redisSub.connect(),
      ]);
      if (initialConnections.some((result) => result.status === 'rejected')) {
        logger.warn(
          { initialConnections },
          'Redis initial connection unavailable — keeping clients alive for automatic recovery',
        );
      }

      downloadQueue = new Queue('yimsta-download', { connection: redis });
      downloadQueue.on('error', (err) => {
        logger.warn({ err }, 'API download queue error');
      });
      separationQueue = new Queue('yimsta-separation', { connection: redis });
      separationQueue.on('error', (err) => {
        logger.warn({ err }, 'API separation queue error');
      });
      scanQueue = new Queue('yimsta-library-scan', { connection: redis });
      scanQueue.on('error', (err) => {
        logger.warn({ err }, 'API library scan queue error');
      });
      recommendationQueue = new Queue('yimsta-recommendations', { connection: redis });
      recommendationQueue.on('error', (err) => {
        logger.warn({ err }, 'API recommendation queue error');
      });
    }
  }

  const outboxStore: OutboxStorePort =
    activeMode === 'memory' ? memoryStore! : new PgOutboxStore(dbHandle!);

  const coordination = new ResilientRoomCoordinator({
    redis,
    dbHandle,
    inMemoryStore: memoryStore,
    redisUnavailable: options.redisUnavailable ?? !redis,
    pgUnavailable: options.pgUnavailable ?? false,
  });

  const usersRepo =
    activeMode === 'memory' ? new InMemoryUserRepository(memoryStore!) : new PgUserRepository(dbHandle!);
  const mediaRepo =
    activeMode === 'memory'
      ? new InMemoryMediaAssetRepository(memoryStore!)
      : new PgMediaAssetRepository(dbHandle!);
  const sessionRepo =
    activeMode === 'memory'
      ? new InMemorySessionRepository(memoryStore!)
      : new PgSessionRepository(dbHandle!);
  const catalogRepo =
    activeMode === 'memory'
      ? new InMemoryCatalogRepository(memoryStore!)
      : new PgCatalogRepository(dbHandle!);
  const pipelineRepo =
    activeMode === 'memory'
      ? new InMemoryPipelineRepository(memoryStore!)
      : new PgPipelineRepository(dbHandle!);

  const authService = new AuthService(
    usersRepo,
    config.jwtSecret,
    config.guestJwtSecret,
    config.jwtTtlSeconds,
    config.guestJwtTtlSeconds,
  );

  const mediaStorage = new MediaAssetStorage(
    config.storage.mediaRoot,
    config.storage.stagingRoot,
    mediaRepo,
  );

  if (activeMode === 'postgres') {
    const recon = await mediaStorage.reconcileOnStartup();
    logger.info({ recon }, 'API startup media asset reconciliation completed');
  }

  const sessionCoordinator = new SessionCoordinatorService(sessionRepo, coordination, authService, {
    audioMode: 'instrumental',
    lyricsMode: 'elrc',
    heartbeatTimeoutMs: config.hostHeartbeatTimeoutMs,
  });

  const catalogService = new CatalogService(catalogRepo, config.storage.artworkDir);

  // The AI Studio preview uses the isolated preview catalog. Register the
  // repository's existing sample folder only when PREVIEW_MODE=true and
  // AUTO_REGISTER_SAMPLE_LIBRARY=true in a non-production environment.
  if (
    config.previewMode &&
    config.nodeEnv !== 'production' &&
    (config.autoRegisterSampleLibrary || process.env.AUTO_REGISTER_SAMPLE_LIBRARY === 'true')
  ) {
    const sampleCandidates = [
      path.resolve(process.cwd(), 'sample'),
      path.resolve(process.cwd(), '../sample'),
      path.resolve(process.cwd(), '../../sample'),
    ];
    let sampleDir: string | null = null;
    for (const candidate of sampleCandidates) {
      try {
        await fs.access(candidate);
        sampleDir = candidate;
        break;
      } catch {
        // Try next candidate
      }
    }

    if (sampleDir) {
      try {
        let sampleLibrary = await catalogRepo.findLibraryByPath(sampleDir);

        if (!sampleLibrary) {
          sampleLibrary = await catalogRepo.createLibrary('Sample Library', sampleDir);
        }

        if (sampleLibrary) {
          const existingSongs = await catalogRepo.findSongsByLibrary(sampleLibrary.id);
          if (existingSongs.length === 0) {
            const scan = await catalogService.scanLibrary(sampleLibrary.id);
            logger.info(
              { libraryId: sampleLibrary.id, sampleDir, ...scan },
              'Preview sample library registration and scan completed',
            );
          }
        }
      } catch (err) {
        logger.error({ sampleDir, err }, 'Preview sample library registration failed');
      }
    } else {
      logger.warn({ sampleCandidates }, 'Preview sample library directory not found');
    }
  }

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

  const defaultQueuePort: JobQueueEnqueuePort | undefined =
    options.queuePort ??
    (downloadQueue
      ? {
          async enqueueDownloadTrack(trackJobId: string, priority = 1) {
            await downloadQueue!.add('process-track', { trackJobId }, { jobId: trackJobId, priority });
          },
          async hasDownloadTrackJob(trackJobId: string) {
            return Boolean(await downloadQueue!.getJob(trackJobId));
          },
          async removeDownloadTrackJob(trackJobId: string) {
            const job = await downloadQueue!.getJob(trackJobId);
            await job?.remove().catch(() => {});
          },
          async enqueueReplacement(replacementJobId: string, type = 'replace_audio') {
            const jobName =
              type === 'replace_instrumental' ? 'replace-instrumental' : 'replace-audio';
            await downloadQueue!.add(
              jobName,
              { replacementJobId },
              { jobId: replacementJobId, priority: 1 },
            );
          },
        }
      : undefined);

  const resolver = options.resolver ?? new DefaultExternalResolver();
  const pipelineService = new PipelineService(pipelineRepo, resolver, defaultQueuePort, {
    maxTracksPerJob: config.downloadMaxTracksPerJob,
    maxActiveJobsPerUser: config.downloadMaxActiveJobsPerUser,
    maxActiveTracksPerUser: config.downloadMaxActiveTracksPerUser,
    jobCreationsPerMinute: config.downloadJobCreationsPerMinute,
  });
  const discoveryService = new CatalogueDiscoveryService(
    catalogRepo,
    catalogService,
    pipelineRepo,
    pipelineService,
    redis
      ? {
          providerCache: {
            async get(key) {
              return redis!.get(`yimzo:discovery:provider:v1:${encodeURIComponent(key)}`);
            },
            async set(key, value, ttlSeconds) {
              await redis!.set(
                `yimzo:discovery:provider:v1:${encodeURIComponent(key)}`,
                value,
                'EX',
                ttlSeconds,
              );
            },
          },
        }
      : {},
  );
  const mode = activeMode;
  const settingsStore = createSettingsStore(
    mode,
    memoryStore,
    dbHandle,
    config.storage.musixmatchTokenPath,
  );
  if (downloadQueue) {
    const paused = await settingsStore.isDownloadQueuePaused().catch(() => false);
    if (paused) {
      await downloadQueue.pause().catch(() => {});
    }
  }
  const rateLimiter = new SlidingWindowRateLimiter(30, 60_000);

  const ctx: YimstaContext = {
    mode,
    config,
    mediaLibraryRoot: options.mediaLibraryRoot ?? '/media',
    logger,
    dbHandle,
    memoryStore,
    redis,
    redisSub,
    authRevocationReady: activeMode === 'memory',
    downloadQueue,
    separationQueue,
    coordination,
    outboxStore,
    outboxDispatcher: new OutboxDispatcher(
      outboxStore,
      'api-room-projector',
      config.outboxMaxRetries,
      async (event) => {
        if (ctx.redis) {
          await ctx.redis.publish('yimsta:domain-events', JSON.stringify(event)).catch(() => {});
        }
      },
    ),
    usersRepo,
    mediaRepo,
    sessionRepo,
    catalogRepo,
    pipelineRepo,
    authService,
    mediaStorage,
    sessionCoordinator,
    catalogService,
    discoveryService,
    lyricsService,
    pipelineService,
    settingsStore,
    rateLimiter,
    scanQueue,
    recommendationQueue,
    async close() {
      await downloadQueue?.close().catch(() => {});
      await separationQueue?.close().catch(() => {});
      await scanQueue?.close().catch(() => {});
      await recommendationQueue?.close().catch(() => {});
      await redisSub?.quit().catch(() => {});
      await redis?.quit().catch(() => {});
      await dbHandle?.close().catch(() => {});
    },
  };

  authService.setOnSessionRevoked(async (event) => {
    await ctx.onUserSessionRevoked?.(event);
  });
  sessionCoordinator.setOnGuestControllerRevoked(async (sessionId, controllerId) => {
    await ctx.onGuestControllerRevoked?.(sessionId, controllerId);
  });

  return ctx;
}
