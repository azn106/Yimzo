import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  discoverLocalPlaylistFiles,
  readLocalPlaylistFile,
  resolveLocalPlaylistAudioPath,
} from '../../apps/api/src/modules/local-playlist-files.js';

describe('registered-library M3U discovery', () => {
  const temporaryDirectories: string[] = [];

  afterEach(async () => {
    while (temporaryDirectories.length) {
      await fs.rm(temporaryDirectories.pop()!, { recursive: true, force: true });
    }
  });

  async function createSandbox(): Promise<{ root: string; outside: string }> {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-local-playlist-'));
    temporaryDirectories.push(base);
    const root = path.join(base, 'library');
    const outside = path.join(base, 'outside');
    await Promise.all([fs.mkdir(root, { recursive: true }), fs.mkdir(outside, { recursive: true })]);
    return { root, outside };
  }

  it('parses M3U metadata, preserves track order and derives generic playlist names from the folder', async () => {
    const { root } = await createSandbox();
    const folder = path.join(root, 'Road Trip');
    await fs.mkdir(folder);
    const playlist = path.join(folder, 'playlist.m3u8');
    await fs.writeFile(playlist, '#EXTM3U\n#PLAYLIST:Road Trip Mix\n#EXTINF:213,Artist - First Song\nfirst.mp3\n#EXTINF:-1,Second Song\nsecond.mp3\n');

    const parsed = await readLocalPlaylistFile(playlist);
    expect(parsed?.title).toBe('Road Trip Mix');
    expect(parsed?.entries).toEqual([
      { sourcePosition: 0, rawPath: 'first.mp3', title: 'Artist - First Song', duration: 213 },
      { sourcePosition: 1, rawPath: 'second.mp3', title: 'Second Song', duration: -1 },
    ]);

    const generic = path.join(folder, 'playlist.m3u');
    await fs.writeFile(generic, '#EXTM3U\n');
    expect((await readLocalPlaylistFile(generic))?.title).toBe('Road Trip');
  });

  it('matches only indexed audio and reports missing and repeated occurrences', async () => {
    const { root } = await createSandbox();
    const folder = path.join(root, 'Mix');
    await fs.mkdir(folder);
    const track = path.join(folder, 'track.mp3');
    await fs.writeFile(track, 'synthetic audio');
    await fs.writeFile(path.join(folder, 'mix.m3u8'), '#EXTM3U\ntrack.mp3\nmissing.mp3\ntrack.mp3\n');

    const realTrack = await fs.realpath(track);
    const found = await discoverLocalPlaylistFiles(
      [{ id: 4, name: 'Music', path: root }],
      new Map([[realTrack, 17]]),
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      libraryId: 4,
      relativePath: 'Mix/mix.m3u8',
      totalEntries: 3,
      matchedEntries: 2,
      missingEntries: 1,
      repeatedEntries: 1,
    });
    expect(found[0].entries.map((entry) => [entry.sourcePosition, entry.songId])).toEqual([
      [0, 17],
      [1, null],
      [2, 17],
    ]);
  });

  it('rejects URLs, traversal, files outside the registered root and symlink escapes', async () => {
    const { root, outside } = await createSandbox();
    const externalTrack = path.join(outside, 'outside.mp3');
    await fs.writeFile(externalTrack, 'outside');
    await fs.writeFile(path.join(root, 'inside.mp3'), 'inside');
    await fs.symlink(externalTrack, path.join(root, 'escape.mp3'));

    expect(await resolveLocalPlaylistAudioPath('https://example.com/track.mp3', root, root)).toBeNull();
    expect(await resolveLocalPlaylistAudioPath('../outside/outside.mp3', root, root)).toBeNull();
    expect(await resolveLocalPlaylistAudioPath(path.join(outside, 'outside.mp3'), root, root)).toBeNull();
    expect(await resolveLocalPlaylistAudioPath('escape.mp3', root, root)).toBeNull();
    expect(await resolveLocalPlaylistAudioPath('inside.mp3', root, root)).toBe(await fs.realpath(path.join(root, 'inside.mp3')));
  });

  it('ignores playlist symlinks and never walks symlinked directories', async () => {
    const { root, outside } = await createSandbox();
    await fs.writeFile(path.join(outside, 'outside.m3u'), '#EXTM3U\n');
    await fs.symlink(outside, path.join(root, 'linked-folder'));
    await fs.symlink(path.join(outside, 'outside.m3u'), path.join(root, 'linked-playlist.m3u'));

    const found = await discoverLocalPlaylistFiles([{ id: 1, name: 'Music', path: root }], new Map());
    expect(found).toEqual([]);
  });
});
