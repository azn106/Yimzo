import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Redis } from 'ioredis';

export const DEFAULT_WORKER_READY_FILE = '/tmp/yimsta-worker.ready';
export const DEFAULT_WORKER_REDIS_STARTUP_TIMEOUT_MS = 10_000;
export const DEFAULT_WORKER_READINESS_STALE_MS = 45_000;
export const DEFAULT_WORKER_HEARTBEAT_INTERVAL_MS = 10_000;
export const DEFAULT_WORKER_CMDLINE_SUBSTRING = 'apps/worker/dist/main.js';

export function resolvePositiveTimeoutMs(
  rawValue: string | undefined,
  fallbackMs: number,
  minMs = 100,
): number {
  if (!rawValue) return fallbackMs;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed < minMs) {
    return fallbackMs;
  }
  return Math.floor(parsed);
}

export async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
  onTimeout?: () => void,
): Promise<T> {
  // Prevent unhandled rejections if the underlying promise rejects after timeout settles.
  promise.catch(() => {});

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        try {
          onTimeout?.();
        } catch {
          // Best-effort cleanup on timeout.
        }
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      promise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

export interface CloseableWorkerRedis {
  status: string;
  quit(): Promise<'OK' | string>;
  disconnect(reconnect?: boolean): void;
}

export async function closeWorkerRedis(
  redis: CloseableWorkerRedis,
  quitTimeoutMs = 1_500,
): Promise<void> {
  if (redis.status === 'ready') {
    try {
      await runWithTimeout(redis.quit(), quitTimeoutMs, 'Worker Redis quit', () => {
        redis.disconnect(false);
      });
      return;
    } catch {
      redis.disconnect(false);
      return;
    }
  }
  redis.disconnect(false);
}

export interface WorkerRedisConnectionOptions {
  redisUrl: string;
  startupTimeoutMs?: number;
  retryBaseDelayMs?: number;
  maxRetryDelayMs?: number;
  maxStartupAttempts?: number;
  logger?: { warn: (obj: unknown, msg: string) => void };
  onError?: (err: Error) => void;
}

export interface WorkerRedisConnectionHandle {
  redis: Redis;
  markStopping: () => void;
  close: () => Promise<void>;
}

export async function connectWorkerRedisWithTimeout(
  options: WorkerRedisConnectionOptions,
): Promise<WorkerRedisConnectionHandle> {
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_WORKER_REDIS_STARTUP_TIMEOUT_MS;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 200;
  const maxRetryDelayMs = options.maxRetryDelayMs ?? 1_500;
  const maxStartupAttempts = options.maxStartupAttempts ?? 5;
  const deadlineMs = Date.now() + startupTimeoutMs;

  let stopping = false;
  let startupComplete = false;
  const lastErrorState: { current: Error | null } = { current: null };

  const redis = new Redis(options.redisUrl, {
    // BullMQ requires maxRetriesPerRequest: null on worker/queue connections.
    maxRetriesPerRequest: null,
    lazyConnect: true,
    connectTimeout: Math.min(startupTimeoutMs, 5_000),
    retryStrategy(times) {
      if (stopping) return null;
      if (!startupComplete) {
        const remainingMs = deadlineMs - Date.now();
        if (times > maxStartupAttempts || remainingMs <= 0) {
          return null;
        }
        return Math.min(times * retryBaseDelayMs, maxRetryDelayMs, Math.max(25, remainingMs));
      }
      return Math.min(times * 250, 5_000);
    },
  });

  redis.on('error', (err) => {
    const normalized = err instanceof Error ? err : new Error(String(err));
    lastErrorState.current = normalized;
    options.onError?.(normalized);
    options.logger?.warn({ err: normalized }, 'Worker Redis client error');
  });

  try {
    await runWithTimeout(
      (async () => {
        await redis.connect();
        await redis.ping();
      })(),
      startupTimeoutMs,
      'Worker Redis startup',
      () => {
        stopping = true;
        redis.disconnect(false);
      },
    );
    startupComplete = true;
    return {
      redis,
      markStopping() {
        stopping = true;
      },
      async close() {
        stopping = true;
        await closeWorkerRedis(redis);
      },
    };
  } catch (err) {
    stopping = true;
    await closeWorkerRedis(redis).catch(() => {});
    const primaryMessage = err instanceof Error ? err.message : String(err);
    const capturedError = lastErrorState.current;
    const causeDetail =
      capturedError && capturedError.message && !primaryMessage.includes(capturedError.message)
        ? ` (last Redis error: ${capturedError.message})`
        : '';
    throw new Error(`${primaryMessage}${causeDetail}`, {
      cause: capturedError ?? err,
    });
  }
}

export interface WorkerReadinessPayload {
  pid: number;
  status: 'ready';
  startedAt: number;
  heartbeatAt: number;
  bootId: string;
}

export interface WorkerReadinessTrackerOptions {
  filePath?: string;
  heartbeatIntervalMs?: number;
  checkDependencies?: () => Promise<boolean>;
  onUnhealthy?: (reason: string) => void;
  onRecovered?: () => void;
}

export class WorkerReadinessTracker {
  public readonly filePath: string;
  private readonly heartbeatIntervalMs: number;
  private readonly checkDependencies?: () => Promise<boolean>;
  private readonly onUnhealthy?: (reason: string) => void;
  private readonly onRecovered?: () => void;
  private readonly bootId: string;
  private startedAt: number | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatInFlight = false;
  private stopped = false;
  private currentlyHealthy = false;
  private hadMarkedReady = false;

  constructor(options: WorkerReadinessTrackerOptions = {}) {
    this.filePath =
      options.filePath ?? (process.env.WORKER_READY_FILE || DEFAULT_WORKER_READY_FILE);
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_WORKER_HEARTBEAT_INTERVAL_MS;
    this.checkDependencies = options.checkDependencies;
    this.onUnhealthy = options.onUnhealthy;
    this.onRecovered = options.onRecovered;
    this.bootId = crypto.randomUUID();
  }

  private get tempFilePath(): string {
    return `${this.filePath}.${process.pid}.tmp`;
  }

  clearSync(): void {
    this.currentlyHealthy = false;
    fs.rmSync(this.tempFilePath, { force: true });
    fs.rmSync(this.filePath, { force: true });
  }

  private writePayloadSync(nowMs = Date.now()): void {
    if (this.stopped) return;
    if (this.startedAt === null) {
      this.startedAt = nowMs;
    }
    const payload: WorkerReadinessPayload = {
      pid: process.pid,
      status: 'ready',
      startedAt: this.startedAt,
      heartbeatAt: nowMs,
      bootId: this.bootId,
    };
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.tempFilePath, `${JSON.stringify(payload)}\n`, {
      encoding: 'utf8',
      mode: 0o644,
    });
    fs.renameSync(this.tempFilePath, this.filePath);
    this.currentlyHealthy = true;
  }

  markReady(nowMs = Date.now()): void {
    if (this.stopped) return;
    this.startedAt = nowMs;
    this.hadMarkedReady = true;
    this.writePayloadSync(nowMs);
    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        void this.tickHeartbeat();
      }, this.heartbeatIntervalMs);
    }
  }

  async tickHeartbeat(): Promise<void> {
    if (this.stopped || this.heartbeatInFlight) return;
    this.heartbeatInFlight = true;
    try {
      if (this.checkDependencies) {
        let healthy = false;
        let failureReason = 'Worker dependency health check returned false';
        try {
          healthy = await this.checkDependencies();
        } catch (err) {
          healthy = false;
          failureReason = err instanceof Error ? err.message : String(err);
        }

        if (this.stopped) return;

        if (!healthy) {
          const wasHealthy = this.currentlyHealthy;
          this.clearSync();
          if (wasHealthy) {
            this.onUnhealthy?.(failureReason);
          }
          return;
        }
      }

      if (this.stopped) return;
      const wasUnhealthyAfterStart = this.hadMarkedReady && !this.currentlyHealthy;
      this.writePayloadSync(Date.now());
      if (wasUnhealthyAfterStart) {
        this.onRecovered?.();
      }
    } finally {
      this.heartbeatInFlight = false;
    }
  }

  stopAndClearSync(): void {
    this.stopped = true;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.clearSync();
  }
}

export interface VerifyWorkerReadinessOptions {
  filePath?: string;
  maxStaleMs?: number;
  nowMs?: number;
  procRoot?: string;
  expectedCmdlineSubstring?: string;
  checkProc?: boolean;
}

export function verifyWorkerReadinessFile(options: VerifyWorkerReadinessOptions = {}): boolean {
  const filePath =
    options.filePath ?? (process.env.WORKER_READY_FILE || DEFAULT_WORKER_READY_FILE);
  const maxStaleMs = options.maxStaleMs ?? DEFAULT_WORKER_READINESS_STALE_MS;
  const nowMs = options.nowMs ?? Date.now();
  const procRoot = options.procRoot ?? '/proc';
  const expectedCmdlineSubstring =
    options.expectedCmdlineSubstring ?? DEFAULT_WORKER_CMDLINE_SUBSTRING;
  const checkProc = options.checkProc ?? process.platform === 'linux';

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WorkerReadinessPayload> | null;
    if (!parsed || typeof parsed !== 'object') {
      return false;
    }
    if (parsed.status !== 'ready') {
      return false;
    }
    if (!Number.isInteger(parsed.pid) || (parsed.pid ?? 0) <= 0) {
      return false;
    }
    if (typeof parsed.startedAt !== 'number' || !Number.isFinite(parsed.startedAt)) {
      return false;
    }
    if (typeof parsed.heartbeatAt !== 'number' || !Number.isFinite(parsed.heartbeatAt)) {
      return false;
    }

    const heartbeatAgeMs = nowMs - parsed.heartbeatAt;
    if (heartbeatAgeMs < -5_000 || heartbeatAgeMs > maxStaleMs) {
      return false;
    }

    if (checkProc) {
      const procPidDir = path.join(procRoot, String(parsed.pid));
      const procStat = fs.statSync(procPidDir);
      // Reject leftover readiness files written before the current process at this PID started.
      if (parsed.startedAt + 2_000 < procStat.ctimeMs) {
        return false;
      }
      if (expectedCmdlineSubstring) {
        const cmdline = fs
          .readFileSync(path.join(procPidDir, 'cmdline'), 'utf8')
          .replace(/\0/g, ' ');
        if (!cmdline.includes(expectedCmdlineSubstring)) {
          return false;
        }
      }
    }

    return true;
  } catch {
    return false;
  }
}
