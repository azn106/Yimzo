import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectYtDlpRuntime } from '../../apps/worker/src/ytdlp-diagnostics.js';

describe('yt-dlp runtime diagnostics', () => {
  let directory: string | null = null;

  afterEach(async () => {
    if (directory) await fs.rm(directory, { recursive: true, force: true });
    directory = null;
  });

  it.skipIf(process.platform === 'win32')('reports the version from the configured executable without exposing its path', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-diagnostics-'));
    const executable = path.join(directory, 'yt-dlp');
    await fs.writeFile(executable, '#!/bin/sh\nprintf "2026.12.06\\n"\n', { mode: 0o755 });
    await fs.chmod(executable, 0o755);

    const result = await inspectYtDlpRuntime(executable);

    expect(result).toMatchObject({
      state: 'available',
      version: '2026.12.06',
      error: null,
    });
    expect(result.checkedAt).toEqual(expect.any(String));
    expect(JSON.stringify(result)).not.toContain(directory);
  });
});
