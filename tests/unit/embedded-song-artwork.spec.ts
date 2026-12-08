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
  it('imports adjacent song.jpg and artist.jpg covers when embedded art is absent', async () => {
    const source = path.resolve(process.cwd(), 'sample', 'SZA', 'SZA - Snooze.mp3');
    await fs.access(source);

    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-sidecar-artwork-'));
    try {
      const artistDir = path.join(temp, 'library', 'SZA');
      await fs.mkdir(artistDir, { recursive: true });
      const audioPath = path.join(artistDir, 'Snooze.mp3');
      await execFileAsync('ffmpeg', [
        '-y', '-v', 'error', '-i', source,
        '-map_metadata', '-1', '-vn', '-codec:a', 'copy', audioPath,
      ]);

      const imagePath = path.join(temp, 'cover.jpg');
      await execFileAsync('ffmpeg', [
        '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=cyan:s=64x64',
        '-frames:v', '1', imagePath,
      ]);
      const imageBytes = await fs.readFile(imagePath);
      await fs.writeFile(path.join(artistDir, 'Snooze.jpg'), imageBytes);
      const artistImagePath = path.join(artistDir, 'artist.jpg');
      await fs.writeFile(artistImagePath, imageBytes);

      const repo = new InMemoryCatalogRepository(new InMemoryYimstaStore());
      const library = await repo.createLibrary('Sidecar artwork test', path.join(temp, 'library'));
      const catalog = new CatalogService(repo, path.join(temp, 'artwork'));
      await catalog.scanLibrary(library.id);

      const songs = await repo.findSongsByLibrary(library.id);
      expect(songs).toHaveLength(1);
      expect(songs[0].artworkPath).toMatch(/\.jpg$/);
      const artists = await repo.getSongArtists(songs[0].id);
      expect(artists).toHaveLength(1);
      expect(artists[0].artworkPath).toBe(path.join('SZA', 'artist.webp'));
      expect(artists[0].artworkLibraryId).toBe(library.id);
      await expect(catalog.resolveArtistArtworkFile(artists[0])).resolves.toBe(path.join(artistDir, 'artist.webp'));
      await expect(fs.access(artistImagePath)).rejects.toThrow();
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  });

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
