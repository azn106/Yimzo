import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveSongLibraryVideo } from '../../apps/api/src/modules/library-video-files.js';

describe('registered-library music video resolution', () => {
  const temporaryDirectories: string[] = [];

  afterEach(async () => {
    while (temporaryDirectories.length) {
      await fs.rm(temporaryDirectories.pop()!, { recursive: true, force: true });
    }
  });

  it('resolves supported sibling video files without exposing arbitrary paths', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-library-video-'));
    temporaryDirectories.push(base);
    const artist = path.join(base, 'Artist');
    await fs.mkdir(artist);
    const audio = path.join(artist, 'Artist - Song.mp3');
    const video = path.join(artist, 'Artist - Song-video.mp4');
    await fs.writeFile(audio, 'audio');
    await fs.writeFile(video, 'video');

    await expect(resolveSongLibraryVideo(base, audio)).resolves.toMatchObject({
      fileName: 'Artist - Song-video.mp4',
      extension: '.mp4',
      sizeBytes: 5,
    });
  });

  it('rejects missing audio, paths outside the root, and symlink escapes', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-library-video-'));
    temporaryDirectories.push(base);
    const root = path.join(base, 'library');
    const outside = path.join(base, 'outside');
    await Promise.all([fs.mkdir(root), fs.mkdir(outside)]);
    const audio = path.join(root, 'Song.mp3');
    const externalVideo = path.join(outside, 'Song-video.mp4');
    await fs.writeFile(audio, 'audio');
    await fs.writeFile(externalVideo, 'video');
    await fs.symlink(externalVideo, path.join(root, 'Song-video.mp4'));

    expect(await resolveSongLibraryVideo(root, path.join(outside, 'other.mp3'))).toBeNull();
    expect(await resolveSongLibraryVideo(root, path.join(root, 'missing.mp3'))).toBeNull();
    expect(await resolveSongLibraryVideo(root, audio)).toBeNull();
  });

  it('parses normal, open-ended and suffix HTTP byte ranges safely', async () => {
    const { parseLibraryVideoRange } = await import('../../apps/api/src/modules/library-video-files.js');
    expect(parseLibraryVideoRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseLibraryVideoRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseLibraryVideoRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseLibraryVideoRange('bytes=0-999', 100)).toEqual({ start: 0, end: 99 });
    expect(parseLibraryVideoRange('bytes=100-', 100)).toBeNull();
    expect(parseLibraryVideoRange('bytes=20-10', 100)).toBeNull();
    expect(parseLibraryVideoRange('bytes=abc-def', 100)).toBeNull();
    expect(parseLibraryVideoRange('bytes=-0', 100)).toBeNull();
  });

  it('returns null when the song has no adjacent saved video', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-library-video-'));
    temporaryDirectories.push(base);
    const audio = path.join(base, 'Song.mp3');
    await fs.writeFile(audio, 'audio');
    expect(await resolveSongLibraryVideo(base, audio)).toBeNull();
  });
});
