import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { readEmbeddedSongArtwork } from '../../apps/worker/src/download-processor.js';
import { readMp3Metadata, writeMp3Tags } from '@yimsta/domain';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-download-art-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('download pipeline embedded song artwork', () => {
  it('extracts the embedded front cover from the downloaded MP3 before provider fallback', async () => {
    const dir = await createTempDir();
    const candidates = [
      path.resolve(process.cwd(), 'sample/SZA/SZA - Snooze.mp3'),
      path.resolve(process.cwd(), '../sample/SZA/SZA - Snooze.mp3'),
    ];
    let source: string | undefined;
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        source = candidate;
        break;
      } catch {
        // Try the workspace-relative sample path.
      }
    }
    expect(source).toBeDefined();

    const audioPath = path.join(dir, 'download.mp3');
    await fs.copyFile(source!, audioPath);
    const coverPath = path.join(dir, 'embedded.png');
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=magenta:s=64x64',
      '-frames:v', '1', coverPath,
    ]);
    const expected = await fs.readFile(coverPath);

    await writeMp3Tags(audioPath, {
      title: 'Embedded Artwork Regression',
      artist: 'Test Artist',
      artworkBuffer: expected,
      artworkMime: 'image/png',
      variant: 'original',
    });

    const extracted = await readEmbeddedSongArtwork(audioPath);
    expect(extracted).not.toBeNull();
    expect(extracted?.mime).toBe('image/png');
    expect(extracted?.buffer.equals(expected)).toBe(true);

    const parsed = await readMp3Metadata(audioPath);
    expect(parsed.frontCover?.data.equals(expected)).toBe(true);
  });

  it('returns null when the downloaded audio has no embedded cover', async () => {
    const dir = await createTempDir();
    const candidates = [
      path.resolve(process.cwd(), 'sample/SZA/SZA - Snooze.mp3'),
      path.resolve(process.cwd(), '../sample/SZA/SZA - Snooze.mp3'),
    ];
    let source: string | undefined;
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        source = candidate;
        break;
      } catch {
        // Try the workspace-relative sample path.
      }
    }
    expect(source).toBeDefined();

    const audioPath = path.join(dir, 'no-cover.mp3');
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-i', source!, '-map_metadata', '-1',
      '-vn', '-codec:a', 'copy', audioPath,
    ]);
    expect(await readEmbeddedSongArtwork(audioPath)).toBeNull();
  });
});
