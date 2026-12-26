import path from 'node:path';
import { z } from 'zod';

const BooleanFlagSchema = z
  .union([z.boolean(), z.string()])
  .transform((value) => {
    if (typeof value === 'boolean') return value;
    const normalized = value.trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 'yes';
  });

const EnvInputSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default('0.0.0.0'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  YIMLY_URL: z.string().url().default('https://yimly.robinhort.link'),
  YIMZO_URL: z.string().url().default('https://yimzo.robinhort.link'),
  YIMSTA_URL: z.string().url().default('https://yimsta.robinhort.link'),
  TRUST_PROXY: BooleanFlagSchema.default(false),

  JWT_SECRET: z.string().optional(),
  GUEST_JWT_SECRET: z.string().optional(),
  JWT_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 7),
  GUEST_JWT_TTL_SECONDS: z.coerce.number().int().min(60).max(60 * 60 * 24).default(60 * 60 * 4),
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),

  DATABASE_URL: z.string().default('postgresql://yimsta:yimsta@localhost:5432/yimsta'),
  PREVIEW_DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  DATA_DIR: z.string().default('./storage'),
  PREVIEW_DATA_DIR: z.string().default('./storage-preview'),
  MEDIA_ROOT: z.string().optional(),
  STAGING_ROOT: z.string().optional(),
  FONTS_DIR: z.string().optional(),
  ARTWORK_DIR: z.string().optional(),
  BIN_DIR: z.string().optional(),
  CACHE_DIR: z.string().optional(),
  DOWNLOADS_DIR: z.string().optional(),
  YTDLP_BIN_PATH: z.string().optional(),
  MUSIXMATCH_TOKEN_PATH: z.string().optional(),
  FANART_TV_API_KEY: z.string().optional(),
  FANART_TV_CLIENT_KEY: z.string().optional(),
  AUDIODB_API_KEY: z.string().optional(),
  SLSKD_BASE_URL: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().url().refine((value) => /^https?:\\/\\//i.test(value), 'SLSKD_BASE_URL must use HTTP or HTTPS').optional()),
  SLSKD_API_KEY: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().optional()),
  SLSKD_DOWNLOAD_ROOTS: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().optional()),
  SLSKD_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(20_000),

  AUDIO_ENGINE_URL: z.string().default('http://localhost:8090'),
  AUDIO_ENGINE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(600_000),
  GPU_SEPARATION_ENABLED: BooleanFlagSchema.default(true),
  DOWNLOAD_MAX_TRACKS_PER_JOB: z.coerce.number().int().min(1).max(100).default(20),
  DOWNLOAD_MAX_ACTIVE_JOBS_PER_USER: z.coerce.number().int().min(1).max(100).default(3),
  DOWNLOAD_MAX_ACTIVE_TRACKS_PER_USER: z.coerce.number().int().min(1).max(500).default(25),
  DOWNLOAD_JOB_CREATIONS_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(10),
  DOWNLOAD_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(1),
  SEPARATION_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(1),

  PREVIEW_MODE: BooleanFlagSchema.default(false),
  AUTO_REGISTER_SAMPLE_LIBRARY: BooleanFlagSchema.default(false),
  LEGACY_SQLITE_ENABLED: BooleanFlagSchema.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HOST_HEARTBEAT_TIMEOUT_MS: z.coerce.number().int().min(5000).default(90_000),
  HOST_HEARTBEAT_SWEEP_INTERVAL_MS: z.coerce.number().int().min(1000).default(30_000),
  OUTBOX_DISPATCH_INTERVAL_MS: z.coerce.number().int().min(100).default(500),
  OUTBOX_MAX_RETRIES: z.coerce.number().int().min(1).max(50).default(8),
});

export function parseAppOrigins(configuredOrigins: string | undefined): Set<string> {
  const allowed = new Set<string>();
  if (!configuredOrigins) {
    allowed.add('http://localhost:5173');
    return allowed;
  }
  for (const rawEntry of configuredOrigins.split(',')) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    try {
      const parsed = new URL(entry);
      allowed.add(parsed.origin.toLowerCase());
      allowed.add(parsed.host.toLowerCase());
    } catch {
      try {
        const parsed = new URL(`http://${entry}`);
        allowed.add(parsed.origin.toLowerCase());
        allowed.add(parsed.host.toLowerCase());
      } catch {
        allowed.add(entry.toLowerCase());
      }
    }
  }
  return allowed;
}

export interface StoragePaths {
  dataDir: string;
  mediaRoot: string;
  stagingRoot: string;
  fontsDir: string;
  artworkDir: string;
  binDir: string;
  cacheDir: string;
  downloadsDir: string;
  ytdlpBinPath: string;
  musixmatchTokenPath: string;
}

export interface YimstaConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  host: string;
  appOrigin: string;
  appUrls: { yimly: string; yimzo: string; yimsta: string };
  trustProxy: boolean;
  jwtSecret: string;
  guestJwtSecret: string;
  jwtTtlSeconds: number;
  guestJwtTtlSeconds: number;
  cookieSecure: 'auto' | 'true' | 'false';
  databaseUrl: string;
  rawDatabaseUrl: string;
  redisUrl: string;
  audioEngineUrl: string;
  audioEngineTimeoutMs: number;
  gpuSeparationEnabled: boolean;
  downloadMaxTracksPerJob: number;
  downloadMaxActiveJobsPerUser: number;
  downloadMaxActiveTracksPerUser: number;
  downloadJobCreationsPerMinute: number;
  downloadWorkerConcurrency: number;
  separationWorkerConcurrency: number;
  previewMode: boolean;
  autoRegisterSampleLibrary: boolean;
  legacySqliteEnabled: boolean;
  prodDataDir: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  hostHeartbeatTimeoutMs: number;
  hostHeartbeatSweepIntervalMs: number;
  outboxDispatchIntervalMs: number;
  outboxMaxRetries: number;
  storage: StoragePaths;
  fanartTvApiKey?: string;
  fanartTvClientKey?: string;
  audioDbApiKey?: string;
  slskd?: { baseUrl: string; apiKey: string; downloadRoots: string[]; timeoutMs: number };
}

export function resolveStoragePaths(baseDataDir: string, overrides?: Partial<StoragePaths>): StoragePaths {
  const dataDir = path.resolve(baseDataDir);
  const binDir = path.resolve(overrides?.binDir ?? path.join(dataDir, 'bin'));
  const cacheDir = path.resolve(overrides?.cacheDir ?? path.join(dataDir, 'cache'));

  return {
    dataDir,
    mediaRoot: path.resolve(overrides?.mediaRoot ?? path.join(dataDir, 'media')),
    stagingRoot: path.resolve(overrides?.stagingRoot ?? path.join(dataDir, 'staging')),
    fontsDir: path.resolve(overrides?.fontsDir ?? path.join(dataDir, 'fonts')),
    artworkDir: path.resolve(overrides?.artworkDir ?? path.join(dataDir, 'artwork')),
    binDir,
    cacheDir,
    downloadsDir: path.resolve(overrides?.downloadsDir ?? path.join(dataDir, 'downloads')),
    ytdlpBinPath: path.resolve(overrides?.ytdlpBinPath ?? path.join(binDir, 'yt-dlp')),
    musixmatchTokenPath: path.resolve(overrides?.musixmatchTokenPath ?? path.join(cacheDir, '.musixmatch_token')),
  };
}

export type PreviewModeSafetyInput =
  | YimstaConfig
  | {
      nodeEnv: 'development' | 'test' | 'production';
      previewMode: boolean;
      autoRegisterSampleLibrary?: boolean;
      legacySqliteEnabled?: boolean;
      prodDataDir: string;
      previewDataDir: string;
      databaseUrl: string;
      effectiveDatabaseUrl: string;
    };

export function assertPreviewModeSafety(params: PreviewModeSafetyInput): void {
  const isConfig = 'storage' in params;
  const previewMode = params.previewMode;
  const autoRegisterSampleLibrary = params.autoRegisterSampleLibrary ?? false;
  const legacySqliteEnabled = params.legacySqliteEnabled ?? false;

  if (!previewMode) {
    if (autoRegisterSampleLibrary && params.nodeEnv === 'production') {
      throw new Error('AUTO_REGISTER_SAMPLE_LIBRARY cannot be enabled when NODE_ENV=production');
    }
    return;
  }

  if (legacySqliteEnabled) {
    throw new Error('LEGACY_SQLITE_ENABLED cannot be enabled in PREVIEW_MODE');
  }

  if (params.nodeEnv === 'production') {
    throw new Error('PREVIEW_MODE cannot be enabled when NODE_ENV=production');
  }

  const prodDataDir = params.prodDataDir;
  const previewDataDir = isConfig ? params.storage.dataDir : params.previewDataDir;
  const resolvedProd = path.resolve(prodDataDir);
  const resolvedPreview = path.resolve(previewDataDir);
  if (
    resolvedProd === resolvedPreview ||
    resolvedPreview.startsWith(resolvedProd + path.sep) ||
    resolvedProd.startsWith(resolvedPreview + path.sep)
  ) {
    throw new Error(
      `PREVIEW_DATA_DIR (${resolvedPreview}) must be isolated outside DATA_DIR (${resolvedProd})`,
    );
  }

  const rawDb = isConfig ? params.rawDatabaseUrl : params.databaseUrl;
  const effectiveDb = isConfig ? params.databaseUrl : params.effectiveDatabaseUrl;
  if (rawDb === effectiveDb && (rawDb.includes('postgres') || effectiveDb.includes('postgres'))) {
    throw new Error('PREVIEW_MODE requires an isolated PREVIEW_DATABASE_URL distinct from DATABASE_URL');
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): YimstaConfig {
  const parsed = EnvInputSchema.parse(env);
  if (Boolean(parsed.SLSKD_BASE_URL) !== Boolean(parsed.SLSKD_API_KEY)) {
    throw new Error('SLSKD_BASE_URL and SLSKD_API_KEY must be configured together');
  }

  if (parsed.NODE_ENV === 'production') {
    if (!parsed.JWT_SECRET || parsed.JWT_SECRET.trim().length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters in production');
    }
    if (!parsed.GUEST_JWT_SECRET || parsed.GUEST_JWT_SECRET.trim().length < 32) {
      throw new Error('GUEST_JWT_SECRET must be at least 32 characters and distinct from JWT_SECRET in production');
    }
    if (parsed.JWT_SECRET === parsed.GUEST_JWT_SECRET) {
      throw new Error('GUEST_JWT_SECRET must be distinct from JWT_SECRET');
    }
  }

  const effectiveDbUrl = parsed.PREVIEW_MODE
    ? parsed.PREVIEW_DATABASE_URL ?? `${parsed.DATABASE_URL.replace(/\/[^/?]+(\?.*)?$/, '/yimsta_preview$1')}`
    : parsed.DATABASE_URL;

  const activeDataDir = parsed.PREVIEW_MODE ? parsed.PREVIEW_DATA_DIR : parsed.DATA_DIR;
  const storage = parsed.PREVIEW_MODE
    ? resolveStoragePaths(activeDataDir)
    : resolveStoragePaths(activeDataDir, {
        mediaRoot: parsed.MEDIA_ROOT,
        stagingRoot: parsed.STAGING_ROOT,
        fontsDir: parsed.FONTS_DIR,
        artworkDir: parsed.ARTWORK_DIR,
        binDir: parsed.BIN_DIR,
        cacheDir: parsed.CACHE_DIR,
        downloadsDir: parsed.DOWNLOADS_DIR,
        ytdlpBinPath: parsed.YTDLP_BIN_PATH,
        musixmatchTokenPath: parsed.MUSIXMATCH_TOKEN_PATH,
      });

  const devDefaultJwt = 'yimsta-dev-jwt-secret-change-in-production-32chars';
  const devDefaultGuestJwt = 'yimsta-dev-guest-jwt-secret-change-prod-32chars';

  const jwtSecret = parsed.JWT_SECRET?.trim() || devDefaultJwt;
  const guestJwtSecret = parsed.GUEST_JWT_SECRET?.trim() || devDefaultGuestJwt;

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    host: parsed.HOST,
    // Keep APP_ORIGIN for extra allowed origins. Include both active app URLs and
    // the legacy YIMLY_URL origin so older hostnames remain allowed.
    appOrigin: [
      parsed.APP_ORIGIN,
      new URL(parsed.YIMLY_URL).origin,
      new URL(parsed.YIMZO_URL).origin,
      new URL(parsed.YIMSTA_URL).origin,
    ]
      .filter((origin) => origin.trim().length > 0)
      .join(','),
    appUrls: {
      yimly: new URL(parsed.YIMLY_URL).origin,
      yimzo: new URL(parsed.YIMZO_URL).origin,
      yimsta: new URL(parsed.YIMSTA_URL).origin,
    },
    trustProxy: parsed.TRUST_PROXY,
    jwtSecret,
    guestJwtSecret,
    jwtTtlSeconds: parsed.JWT_TTL_SECONDS,
    guestJwtTtlSeconds: parsed.GUEST_JWT_TTL_SECONDS,
    cookieSecure: parsed.COOKIE_SECURE,
    databaseUrl: effectiveDbUrl,
    rawDatabaseUrl: parsed.DATABASE_URL,
    redisUrl: parsed.REDIS_URL,
    audioEngineUrl: parsed.AUDIO_ENGINE_URL,
    audioEngineTimeoutMs: parsed.AUDIO_ENGINE_TIMEOUT_MS,
    gpuSeparationEnabled: parsed.GPU_SEPARATION_ENABLED,
    downloadMaxTracksPerJob: parsed.DOWNLOAD_MAX_TRACKS_PER_JOB,
    downloadMaxActiveJobsPerUser: parsed.DOWNLOAD_MAX_ACTIVE_JOBS_PER_USER,
    downloadMaxActiveTracksPerUser: parsed.DOWNLOAD_MAX_ACTIVE_TRACKS_PER_USER,
    downloadJobCreationsPerMinute: parsed.DOWNLOAD_JOB_CREATIONS_PER_MINUTE,
    downloadWorkerConcurrency: parsed.DOWNLOAD_WORKER_CONCURRENCY,
    separationWorkerConcurrency: parsed.SEPARATION_WORKER_CONCURRENCY,
    previewMode: parsed.PREVIEW_MODE,
    autoRegisterSampleLibrary: parsed.AUTO_REGISTER_SAMPLE_LIBRARY,
    legacySqliteEnabled: parsed.LEGACY_SQLITE_ENABLED,
    prodDataDir: parsed.DATA_DIR,
    logLevel: parsed.LOG_LEVEL,
    hostHeartbeatTimeoutMs: parsed.HOST_HEARTBEAT_TIMEOUT_MS,
    hostHeartbeatSweepIntervalMs: parsed.HOST_HEARTBEAT_SWEEP_INTERVAL_MS,
    outboxDispatchIntervalMs: parsed.OUTBOX_DISPATCH_INTERVAL_MS,
    outboxMaxRetries: parsed.OUTBOX_MAX_RETRIES,
    storage,
    fanartTvApiKey: parsed.FANART_TV_API_KEY?.trim() || undefined,
    fanartTvClientKey: parsed.FANART_TV_CLIENT_KEY?.trim() || undefined,
    audioDbApiKey: parsed.AUDIODB_API_KEY?.trim() || undefined,
    slskd: parsed.SLSKD_BASE_URL && parsed.SLSKD_API_KEY
      ? {
          baseUrl: parsed.SLSKD_BASE_URL,
          apiKey: parsed.SLSKD_API_KEY.trim(),
          downloadRoots: (parsed.SLSKD_DOWNLOAD_ROOTS ?? '').split(',').map((root) => root.trim()).filter(Boolean).map((root) => path.resolve(root)),
          timeoutMs: parsed.SLSKD_REQUEST_TIMEOUT_MS,
        }
      : undefined,
  };
}
