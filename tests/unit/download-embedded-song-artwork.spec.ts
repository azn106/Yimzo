import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { readEmbeddedSongArtwork, verifyEmbeddedSongArtwork } from '../../apps/worker/src/download-processor.js';
import { readMp3Metadata, writeMp3Tags } from '@yimsta/domain';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-download-art-'));
  tempDirs.push(dir);
  return dir;
}

async function createAudioFile(dir: string, filename: string): Promise<string> {
  const audioPath = path.join(dir, filename);
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-codec:a', 'libmp3lame', '-q:a', '9', audioPath,
  ]);
  return audioPath;
}

async function createCover(dir: string): Promise<Buffer> {
  const coverPath = path.join(dir, 'cover.png');
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=magenta:s=64x64',
    '-frames:v', '1', coverPath,
  ]);
  return fs.readFile(coverPath);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('download pipeline embedded song artwork', () => {
  it('extracts the existing front cover from the downloaded MP3', async () => {
    const dir = await createTempDir();
    const audioPath = await createAudioFile(dir, 'download.mp3');
    const expected = await createCover(dir);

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
    await verifyEmbeddedSongArtwork(audioPath, { buffer: expected, mime: 'image/png' });
  });

  it('returns null when the downloaded MP3 has no embedded cover', async () => {
    const dir = await createTempDir();
    const audioPath = await createAudioFile(dir, 'no-cover.mp3');
    expect(await readEmbeddedSongArtwork(audioPath)).toBeNull();
    await expect(verifyEmbeddedSongArtwork(audioPath)).rejects.toThrow('MP3_ARTWORK_MISSING');
  });

  it('embeds and verifies the same correct cover in original and instrumental MP3s', async () => {
    const dir = await createTempDir();
    const source = await createAudioFile(dir, 'source.mp3');
    const expected = await createCover(dir);
    const originalPath = path.join(dir, 'original.mp3');
    const instrumentalPath = path.join(dir, 'instrumental.mp3');
    await fs.copyFile(source, originalPath);
    await fs.copyFile(source, instrumentalPath);

    const payload = {
      title: 'Artwork Parity Regression',
      artist: 'Test Artist',
      artworkBuffer: expected,
      artworkMime: 'image/png',
    };
    await writeMp3Tags(originalPath, { ...payload, variant: 'original' });
    await writeMp3Tags(instrumentalPath, { ...payload, variant: 'instrumental', lyricsText: null });

    await verifyEmbeddedSongArtwork(originalPath, { buffer: expected, mime: 'image/png' });
    await verifyEmbeddedSongArtwork(instrumentalPath, { buffer: expected, mime: 'image/png' });

    const original = await readMp3Metadata(originalPath);
    const instrumental = await readMp3Metadata(instrumentalPath);
    expect(original.frontCover?.data.equals(expected)).toBe(true);
    expect(instrumental.frontCover?.data.equals(expected)).toBe(true);
    expect(instrumental.frontCover?.data.equals(original.frontCover?.data ?? Buffer.alloc(0))).toBe(true);
  });
});
