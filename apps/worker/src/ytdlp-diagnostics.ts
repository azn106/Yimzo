import { spawn } from 'node:child_process';
import { resolveYtDlpBinPath } from './download-processor.js';

export interface YtDlpRuntimeDiagnostics {
  state: 'available' | 'unavailable';
  version: string | null;
  checkedAt: string;
  error: string | null;
}

export async function inspectYtDlpRuntime(
  configuredPath?: string | null,
  timeoutMs = 5_000,
): Promise<YtDlpRuntimeDiagnostics> {
  const checkedAt = new Date().toISOString();
  const binaryPath = resolveYtDlpBinPath(configuredPath);

  return new Promise((resolve) => {
    let settled = false;
    let output = '';
    const finish = (result: YtDlpRuntimeDiagnostics) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const child = spawn(binaryPath, ['--version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish({ state: 'unavailable', version: null, checkedAt, error: 'yt-dlp version check timed out' });
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { output += chunk; });
    child.on('error', () => {
      finish({ state: 'unavailable', version: null, checkedAt, error: 'yt-dlp executable could not be started' });
    });
    child.on('close', (code) => {
      const version = output.trim().split(/\\s+/)[0] ?? '';
      if (code === 0 && /^\\d{4}\\.\\d{2}\\.\\d{2}(?:\\.\\d+)?(?:[-+].*)?$/.test(version)) {
        finish({ state: 'available', version, checkedAt, error: null });
      } else {
        finish({ state: 'unavailable', version: null, checkedAt, error: 'yt-dlp returned an invalid version or exited unsuccessfully' });
      }
    });
  });
}
