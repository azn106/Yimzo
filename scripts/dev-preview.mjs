import { spawn } from 'node:child_process';

const apiPort = process.env.API_PORT || '3001';
const clientPort = process.env.PORT || '3000';
const apiBaseUrl = `http://127.0.0.1:${apiPort}`;

const pnpmCommand = process.platform === 'win32' ? 'corepack.cmd' : 'corepack';
const children = new Set();
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => {
    for (const child of children) {
      if (!child.killed) {
        child.kill('SIGKILL');
      }
    }
    process.exit(exitCode);
  }, 1500).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function waitForApiReady(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (shuttingDown) return;
    try {
      const response = await fetch(`${apiBaseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // Wait for NestJS preview API to bind
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for preview API at ${apiBaseUrl}/api/health`);
}

function spawnWorkspace(args, env) {
  const child = spawn(pnpmCommand, ['pnpm', ...args], {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  children.add(child);
  child.on('exit', (code, signal) => {
    children.delete(child);
    if (!shuttingDown) {
      console.error(`Preview child exited unexpectedly (code=${code}, signal=${signal})`);
      shutdown(code && code !== 0 ? code : 1);
    } else if (children.size === 0) {
      process.exit(0);
    }
  });
  return child;
}

spawnWorkspace(['--filter', '@yimsta/api', 'dev'], {
  NODE_ENV: process.env.NODE_ENV === 'production' ? 'development' : (process.env.NODE_ENV || 'development'),
  PREVIEW_MODE: 'true',
  PORT: apiPort,
  HOST: '127.0.0.1',
});

await waitForApiReady();

if (!shuttingDown) {
  spawnWorkspace(['--filter', '@yimzo/client', 'dev'], {
    PORT: clientPort,
    PREVIEW_MODE: 'true',
    VITE_API_URL: apiBaseUrl,
  });
}
