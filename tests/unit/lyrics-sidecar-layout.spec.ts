import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import { CatalogService, InMemoryCatalogRepository, parseLyricSidecarFilename, resolveSidecarStemPath } from '@yimsta/domain';

describe('canonical lyric sidecar layout', () => {
  it('recognizes standalone .elrc and .lrc files', () => {
    expect(parseLyricSidecarFilename('Song.elrc')).toEqual({ format: 'elrc', suffixLength: 5 });
    expect(parseLyricSidecarFilename('Song.lrc')).toEqual({ format: 'lrc', suffixLength: 4 });
  });

  it('continues to recognize legacy double-extension eLRC files', () => {
    expect(parseLyricSidecarFilename('Song.elrc.lrc')).toEqual({ format: 'elrc', suffixLength: 9 });
  });

  it('does not classify audio files as lyric sidecars', () => {
    expect(parseLyricSidecarFilename('Song.flac')).toBeNull();
  });


  it('imports separate .lrc and .elrc sidecars into the song record', async () => {
    const source = path.resolve(process.cwd(), 'sample', 'SZA', 'SZA - Snooze.mp3');
    await fs.access(source);
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-elrc-sidecar-'));
    try {
      const artistDir = path.join(temp, 'library', 'SZA');
      await fs.mkdir(artistDir, { recursive: true });
      await fs.copyFile(source, path.join(artistDir, 'Snooze.mp3'));
      await fs.writeFile(
        path.join(artistDir, 'Snooze.lrc'),
        '[00:01.00]First line\\n[00:03.00]Second line\\n[00:05.00]Third line',
        'utf8',
      );
      await fs.writeFile(
        path.join(artistDir, 'Snooze.elrc'),
        '[00:01.00]<00:01.20>First <00:01.60>line\\n[00:03.00]<00:03.20>Second <00:03.60>line\\n[00:05.00]<00:05.20>Third <00:05.60>line',
        'utf8',
      );

      const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
      const library = await repo.createLibrary('Lyrics sidecar test', path.join(temp, 'library'));
      const catalog = new CatalogService(repo, path.join(temp, 'artwork'));
      await catalog.scanLibrary(library.id);

      const songs = await repo.findSongsByLibrary(library.id);
      expect(songs).toHaveLength(1);
      const record = await repo.getLyricsBySongId(songs[0].id);
      expect(record?.lrcPath).toBe(path.join(artistDir, 'Snooze.lrc'));
      expect(record?.elrcPath).toBe(path.join(artistDir, 'Snooze.elrc'));
      const dto = await catalog.toSongDto(songs[0]);
      expect(dto.hasLrc).toBe(true);
      expect(dto.hasElrc).toBe(true);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  });

  it('uses the same sidecar stem for original and instrumental audio', () => {
    expect(resolveSidecarStemPath('/media/Artist/Song.flac')).toBe('/media/Artist/Song');
    expect(resolveSidecarStemPath('/media/Artist/Song - Instrumental.flac')).toBe('/media/Artist/Song');
  });
});
