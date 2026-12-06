import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import {
  CatalogService,
  InMemoryCatalogRepository,
  writeMp3Tags,
} from '@yimsta/domain';

const execFileAsync = promisify(execFile);

describe('Embedded song artwork catalogue import', () => {
  it('extracts embedded MP3 front-cover art, persists it, and exposes an artwork API route', async () => {
    const source = path.resolve(process.cwd(), 'sample', 'SZA', 'SZA - Snooze.mp3');
    await fs.access(source);

    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-embedded-artwork-'));
    try {
      const libraryRoot = path.join(temp, 'library', 'Test Artist');
      await fs.mkdir(libraryRoot, { recursive: true });
      const audioPath = path.join(libraryRoot, 'Embedded Cover Test.mp3');
      await fs.copyFile(source, audioPath);

      const imagePath = path.join(temp, 'embedded-cover.png');
      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=magenta:s=64x64',
        '-frames:v',
        '1',
        imagePath,
      ]);
      const embeddedImage = await fs.readFile(imagePath);

      await writeMp3Tags(audioPath, {
        title: 'Embedded Cover Test',
        artist: 'Test Artist',
        album: 'Artwork Import Test',
        variant: 'original',
        artworkBuffer: embeddedImage,
        artworkMime: 'image/png',
      });

      const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
      const library = await repo.createLibrary('Artwork test', path.join(temp, 'library'));
      const artworkDir = path.join(temp, 'artwork');
      const catalog = new CatalogService(repo, artworkDir);

      const scan = await catalog.scanLibrary(library.id);
      expect(scan.importedSongs).toBe(1);

      const songs = await repo.findSongsByLibrary(library.id);
      expect(songs).toHaveLength(1);
      expect(songs[0].artworkPath).toMatch(/\.png$/);

      const savedArtwork = await fs.readFile(path.join(artworkDir, songs[0].artworkPath!));
      expect(savedArtwork.equals(embeddedImage)).toBe(true);

      const dto = await catalog.toSongDto(songs[0]);
      expect(dto.artworkUrl).toBe(`/api/songs/${songs[0].id}/artwork`);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  });
});
