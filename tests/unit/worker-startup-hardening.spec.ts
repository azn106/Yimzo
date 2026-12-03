import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveAllowedHosts } from '../../apps/client/vite.config.js';
import {
  WorkerReadinessTracker,
  connectWorkerRedisWithTimeout,
  verifyWorkerReadinessFile,
} from '../../apps/worker/src/startup-health.js';

const tempDirs: string[] = [];
const activeTrackers: WorkerReadinessTracker[] = [];
const activeServers: net.Server[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (activeTrackers.length > 0) {
    activeTrackers.pop()?.stopAndClearSync();
  }
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Worker Redis bounded startup', () => {
  it('fails fast with a clear error when Redis refuses connections', async () => {
    // Bind and immediately close an ephemeral port so connections fail with ECONNREFUSED.
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()));
    const address = probe.address() as net.AddressInfo;
    await new Promise<void>((resolve) => probe.close(() => resolve()));

    const startedAt = Date.now();
    await expect(
      connectWorkerRedisWithTimeout({
        redisUrl: `redis://127.0.0.1:${address.port}`,
        startupTimeoutMs: 600,
        retryBaseDelayMs: 50,
        maxRetryDelayMs: 100,
        maxStartupAttempts: 3,
      }),
    ).rejects.toThrow(/ECONNREFUSED|timed out|Connection is closed/i);

    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeLessThan(2_500);
  });

  it('times out cleanly when a Redis socket accepts TCP but stalls without responding', async () => {
    const sockets = new Set<net.Socket>();
    const blackhole = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      // Intentionally ignore data and never respond to PING.
    });
    activeServers.push(blackhole);
    await new Promise<void>((resolve) => blackhole.listen(0, '127.0.0.1', () => resolve()));
    const address = blackhole.address() as net.AddressInfo;

    const startedAt = Date.now();
    await expect(
      connectWorkerRedisWithTimeout({
        redisUrl: `redis://127.0.0.1:${address.port}`,
        startupTimeoutMs: 350,
        retryBaseDelayMs: 50,
        maxRetryDelayMs: 100,
      }),
    ).rejects.toThrow(/timed out after 350ms/i);

    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeLessThan(2_000);
    for (const socket of sockets) socket.destroy();
  });

  it('preserves BullMQ maxRetriesPerRequest: null and tears down cleanly after PING succeeds', async () => {
    const sockets = new Set<net.Socket>();
    const minimalRedis = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      let buffer = '';
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        while (buffer.length > 0) {
          const lines = buffer.split('\r\n');
          if (!lines[0]?.startsWith('*')) {
            buffer = '';
            break;
          }
          const argCount = Number(lines[0].slice(1));
          const neededLines = 1 + argCount * 2;
          if (lines.length <= neededLines) break;
          const cmd = (lines[2] ?? '').toUpperCase();
          buffer = lines.slice(neededLines).join('\r\n');

          if (cmd === 'PING') {
            socket.write('+PONG\r\n');
          } else if (cmd === 'INFO') {
            socket.write('$0\r\n\r\n');
          } else if (cmd === 'QUIT') {
            socket.write('+OK\r\n');
            socket.end();
          } else {
            socket.write('+OK\r\n');
          }
        }
      });
    });
    activeServers.push(minimalRedis);
    await new Promise<void>((resolve) => minimalRedis.listen(0, '127.0.0.1', () => resolve()));
    const address = minimalRedis.address() as net.AddressInfo;

    const handle = await connectWorkerRedisWithTimeout({
      redisUrl: `redis://127.0.0.1:${address.port}`,
      startupTimeoutMs: 2_000,
    });
    expect(handle.redis.options.maxRetriesPerRequest).toBeNull();
    expect(handle.redis.status).toBe('ready');

    await handle.close();
    for (const socket of sockets) socket.destroy();
  });
});

describe('Worker readiness tracker and verification', () => {
  it('clears stale readiness files before startup, reports ready only after markReady, and clears on shutdown', () => {
    const dir = makeTempDir('yimzo-worker-ready-');
    const readyFile = path.join(dir, 'worker.ready');
    const procRoot = path.join(dir, 'proc');
    const pidDir = path.join(procRoot, String(process.pid));
    fs.mkdirSync(pidDir, { recursive: true });
    fs.writeFileSync(path.join(pidDir, 'cmdline'), 'node\0apps/worker/dist/main.js\0', 'utf8');

    // Simulate stale file left behind by an earlier crash.
    fs.writeFileSync(
      readyFile,
      JSON.stringify({
        pid: process.pid,
        status: 'ready',
        startedAt: Date.now() - 10_000,
        heartbeatAt: Date.now(),
        bootId: 'stale-boot',
      }),
      'utf8',
    );

    const tracker = new WorkerReadinessTracker({
      filePath: readyFile,
      heartbeatIntervalMs: 60_000,
    });
    activeTrackers.push(tracker);

    tracker.clearSync();
    expect(fs.existsSync(readyFile)).toBe(false);
    expect(
      verifyWorkerReadinessFile({ filePath: readyFile, procRoot, checkProc: true }),
    ).toBe(false);

    const markTime = Date.now() + 100;
    tracker.markReady(markTime);
    expect(fs.existsSync(readyFile)).toBe(true);
    expect(
      verifyWorkerReadinessFile({
        filePath: readyFile,
        procRoot,
        nowMs: markTime + 500,
        checkProc: true,
      }),
    ).toBe(true);

    // Reject expired heartbeat.
    expect(
      verifyWorkerReadinessFile({
        filePath: readyFile,
        procRoot,
        nowMs: markTime + 60_000,
        maxStaleMs: 45_000,
        checkProc: true,
      }),
    ).toBe(false);

    tracker.stopAndClearSync();
    expect(fs.existsSync(readyFile)).toBe(false);
    expect(
      verifyWorkerReadinessFile({ filePath: readyFile, procRoot, checkProc: true }),
    ).toBe(false);
  });

  it('rejects readiness files whose startedAt predates the running process or whose cmdline mismatches', () => {
    const dir = makeTempDir('yimzo-worker-proc-');
    const readyFile = path.join(dir, 'worker.ready');
    const procRoot = path.join(dir, 'proc');
    const pidDir = path.join(procRoot, '1');
    fs.mkdirSync(pidDir, { recursive: true });
    const procStat = fs.statSync(pidDir);

    // Case 1: cmdline belongs to a different process.
    fs.writeFileSync(path.join(pidDir, 'cmdline'), 'node\0apps/api/dist/main.js\0', 'utf8');
    fs.writeFileSync(
      readyFile,
      JSON.stringify({
        pid: 1,
        status: 'ready',
        startedAt: procStat.ctimeMs + 500,
        heartbeatAt: Date.now(),
        bootId: 'boot-1',
      }),
      'utf8',
    );
    expect(
      verifyWorkerReadinessFile({ filePath: readyFile, procRoot, checkProc: true }),
    ).toBe(false);

    // Case 2: cmdline matches, but startedAt predates /proc/1 creation (stale crash file across PID reuse).
    fs.writeFileSync(path.join(pidDir, 'cmdline'), 'node\0apps/worker/dist/main.js\0', 'utf8');
    fs.writeFileSync(
      readyFile,
      JSON.stringify({
        pid: 1,
        status: 'ready',
        startedAt: procStat.ctimeMs - 10_000,
        heartbeatAt: Date.now(),
        bootId: 'boot-old',
      }),
      'utf8',
    );
    expect(
      verifyWorkerReadinessFile({ filePath: readyFile, procRoot, checkProc: true }),
    ).toBe(false);
  });

  it('transitions to unhealthy when dependency heartbeat fails and recovers when healthy again', async () => {
    const dir = makeTempDir('yimzo-worker-dep-');
    const readyFile = path.join(dir, 'worker.ready');
    let depsHealthy = true;
    let unhealthyCount = 0;
    let recoveredCount = 0;

    const tracker = new WorkerReadinessTracker({
      filePath: readyFile,
      heartbeatIntervalMs: 60_000,
      checkDependencies: async () => depsHealthy,
      onUnhealthy: () => {
        unhealthyCount += 1;
      },
      onRecovered: () => {
        recoveredCount += 1;
      },
    });
    activeTrackers.push(tracker);

    tracker.markReady();
    expect(verifyWorkerReadinessFile({ filePath: readyFile, checkProc: false })).toBe(true);

    depsHealthy = false;
    await tracker.tickHeartbeat();
    expect(verifyWorkerReadinessFile({ filePath: readyFile, checkProc: false })).toBe(false);
    expect(unhealthyCount).toBe(1);

    depsHealthy = true;
    await tracker.tickHeartbeat();
    expect(verifyWorkerReadinessFile({ filePath: readyFile, checkProc: false })).toBe(true);
    expect(recoveredCount).toBe(1);
  });
});

describe('Vite allowedHosts restriction', () => {
  it('allows only local dev hosts and configured Yimzo/Yimsta/Yimly domains by default', () => {
    const hosts = resolveAllowedHosts({});
    expect(hosts).toContain('localhost');
    expect(hosts).toContain('127.0.0.1');
    expect(hosts).toContain('yimly.robinhort.link');
    expect(hosts).toContain('yimsta.robinhort.link');
    expect(hosts).toContain('yimzo.robinhort.link');
    expect(hosts).not.toContain('.run.app');
    expect(hosts).not.toContain('.aistudio.google.com');
    expect(hosts).not.toContain('evil.example.com');
  });

  it('parses APP_ORIGIN hosts and permits preview domains only when PREVIEW_MODE=true', () => {
    const hosts = resolveAllowedHosts({
      APP_ORIGIN: 'https://studio.example.net:8443, http://192.168.1.50:3000',
      PREVIEW_MODE: 'true',
    });
    expect(hosts).toContain('studio.example.net');
    expect(hosts).toContain('192.168.1.50');
    expect(hosts).toContain('.run.app');
    expect(hosts).toContain('.aistudio.google.com');
  });
});

describe('Docker Compose worker dependencies and healthcheck', () => {
  it('depends only on postgres and redis and uses genuine worker readiness verification', () => {
    const composeText = fs.readFileSync(
      path.resolve(process.cwd(), 'docker-compose.yml'),
      'utf8',
    );
    const workerSectionMatch = composeText.match(
      /^  worker:\r?\n([\s\S]*?)^  web:/m,
    );
    expect(workerSectionMatch).toBeTruthy();
    const workerSection = workerSectionMatch![1];

    expect(workerSection).toContain('postgres:');
    expect(workerSection).toContain('redis:');
    expect(workerSection).not.toMatch(/^\s+api:\s*$/m);
    expect(workerSection).not.toMatch(/^\s+audio-engine:\s*$/m);
    expect(workerSection).toContain('verifyWorkerReadinessFile');
    expect(workerSection).not.toContain('grep -qa');
  });
});
