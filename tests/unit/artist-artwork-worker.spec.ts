import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogRepositoryPort } from '@yimsta/domain';
import { processArtistArtworkJob, shouldEnqueueArtistArtwork, shouldRefreshArtistArtwork } from '../../apps/worker/src/artist-artwork-worker.js';
import type { ArtistArtworkProviders } from '../../apps/worker/src/artist-artwork-providers.js';

const webp = Buffer.from('RIFFxxxxWEBP');

describe('processArtistArtworkJob', () => {
  let root: string | undefined;

  afterEach(async () => {
    if (root) await fs.rm(root, { recursive: true, force: true });
    root = undefined;
  });

  function makeRepo(artist: { id: number; name: string; songCount: number }, songs: Array<Record<string, unknown>>) {
    return {
      listArtists: vi.fn(async () => [artist]),
      listSongs: vi.fn(async () => songs),
      findLibraryById: vi.fn(async () => ({ id: 3, name: 'Music', path: root! })),
      updateArtistMetadata: vi.fn(async (_id: number, patch: Record<string, unknown>) => ({ ...artist, ...patch })),
    } as unknown as CatalogRepositoryPort;
  }

  it('saves a verified Deezer portrait into the artist folder', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-artist-art-'));
    const trackPath = path.join(root, 'Artist Name - Song.mp3');
    await fs.writeFile(trackPath, 'audio');
    const artist = { id: 7, name: 'Artist Name', songCount: 1 };
    const repo = makeRepo(artist, [{
      id: 9, title: 'Song', libraryId: 3, mainAudioPath: trackPath, instrumentalAudioPath: null,
    }]);
    const providers = {
      findPortraitForTrack: vi.fn(async () => ({
        deezerArtistId: 4044787, artistName: 'Artist Name', songTitle: 'Song',
        imageUrl: 'https://images.example/artist.jpg', source: 'deezer' as const,
      })),
    } as unknown as ArtistArtworkProviders;

    const result = await processArtistArtworkJob({
      artistId: 7, catalogRepo: repo, providers,
      fetchImage: vi.fn(async () => ({ buffer: webp, mime: 'image/webp' })),
      now: () => new Date('2026-11-30T00:00:00.000Z'),
    });

    expect(result).toMatchObject({
      status: 'saved', source: 'deezer', artworkPath: 'Artist Name/artist.webp', songsChecked: 1,
    });
    expect(await fs.readFile(path.join(root, 'Artist Name', 'artist.webp'))).toEqual(webp);
    expect(repo.updateArtistMetadata).toHaveBeenCalledWith(7, expect.objectContaining({
      artworkSource: 'deezer',
      artworkSourceUrl: 'https://images.example/artist.jpg',
      artworkVerified: true,
      artworkLibraryId: 3,
      artworkRefreshAfter: new Date('2026-12-30T00:00:00.000Z'),
    }));
  });

  it('tries the next song when the first artist-and-title search has no match', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-artist-art-'));
    const firstPath = path.join(root, 'Artist Name - First Song.mp3');
    const secondPath = path.join(root, 'Artist Name - Second Song.mp3');
    await fs.writeFile(firstPath, 'audio');
    await fs.writeFile(secondPath, 'audio');
    const artist = { id: 7, name: 'Artist Name', songCount: 2 };
    const repo = makeRepo(artist, [
      { id: 10, title: 'First Song', libraryId: 3, mainAudioPath: firstPath, instrumentalAudioPath: null },
      { id: 11, title: 'Second Song', libraryId: 3, mainAudioPath: secondPath, instrumentalAudioPath: null },
    ]);
    const providers = {
      findPortraitForTrack: vi.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          deezerArtistId: 4044787, artistName: 'Artist Name', songTitle: 'Second Song',
          imageUrl: 'https://images.example/artist.jpg', source: 'deezer' as const,
        }),
    } as unknown as ArtistArtworkProviders;

    const result = await processArtistArtworkJob({
      artistId: 7, catalogRepo: repo, providers,
      fetchImage: vi.fn(async () => ({ buffer: webp, mime: 'image/webp' })),
    });

    expect(result).toMatchObject({ status: 'saved', songsChecked: 2, source: 'deezer' });
    expect(providers.findPortraitForTrack).toHaveBeenNthCalledWith(1, 'Artist Name', 'First Song');
    expect(providers.findPortraitForTrack).toHaveBeenNthCalledWith(2, 'Artist Name', 'Second Song');
    expect(await fs.readFile(path.join(root, 'Artist Name', 'artist.webp'))).toEqual(webp);
  });

  it('tries the next song when a matching artist portrait URL cannot be fetched', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-artist-art-'));
    const firstPath = path.join(root, 'Artist Name - First Song.mp3');
    const secondPath = path.join(root, 'Artist Name - Second Song.mp3');
    await fs.writeFile(firstPath, 'audio');
    await fs.writeFile(secondPath, 'audio');
    const artist = { id: 7, name: 'Artist Name', songCount: 2 };
    const repo = makeRepo(artist, [
      { id: 10, title: 'First Song', libraryId: 3, mainAudioPath: firstPath, instrumentalAudioPath: null },
      { id: 11, title: 'Second Song', libraryId: 3, mainAudioPath: secondPath, instrumentalAudioPath: null },
    ]);
    const providers = {
      findPortraitForTrack: vi.fn()
        .mockResolvedValueOnce({
          deezerArtistId: 4044787, artistName: 'Artist Name', songTitle: 'First Song',
          imageUrl: 'https://images.example/broken.jpg', source: 'deezer' as const,
        })
        .mockResolvedValueOnce({
          deezerArtistId: 4044787, artistName: 'Artist Name', songTitle: 'Second Song',
          imageUrl: 'https://images.example/working.jpg', source: 'deezer' as const,
        }),
    } as unknown as ArtistArtworkProviders;
    const fetchImage = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ buffer: webp, mime: 'image/webp' });

    const result = await processArtistArtworkJob({
      artistId: 7, catalogRepo: repo, providers, fetchImage,
    });

    expect(result).toMatchObject({ status: 'saved', songsChecked: 2 });
    expect(fetchImage).toHaveBeenCalledTimes(2);
    expect(repo.updateArtistMetadata).toHaveBeenCalledWith(7, expect.objectContaining({
      artworkSourceUrl: 'https://images.example/working.jpg',
    }));
  });

  it('records a retry cooldown after all song searches fail', async () => {
    const artist = { id: 7, name: 'Artist Name', songCount: 2 };
    const repo = makeRepo(artist, [
      { id: 10, title: 'First Song', libraryId: 3, mainAudioPath: '/music/first.mp3' },
      { id: 11, title: 'Second Song', libraryId: 3, mainAudioPath: '/music/second.mp3' },
    ]);
    const providers = {
      findPortraitForTrack: vi.fn(async () => null),
    } as unknown as ArtistArtworkProviders;

    const result = await processArtistArtworkJob({
      artistId: 7, catalogRepo: repo, providers,
      now: () => new Date('2026-12-01T00:00:00.000Z'),
    });

    expect(result).toMatchObject({ status: 'no-match', songsChecked: 2 });
    expect(repo.updateArtistMetadata).toHaveBeenCalledWith(7, {
      artworkRefreshAfter: new Date('2026-12-02T00:00:00.000Z'),
    });
  });

  it('returns no-library when the artist has no catalogue songs', async () => {
    const artist = { id: 7, name: 'Artist Name', songCount: 0 };
    const repo = makeRepo(artist, []);
    const providers = { findPortraitForTrack: vi.fn() } as unknown as ArtistArtworkProviders;

    const result = await processArtistArtworkJob({ artistId: 7, catalogRepo: repo, providers });
    expect(result).toMatchObject({ status: 'no-library', songsChecked: 0 });
    expect(providers.findPortraitForTrack).not.toHaveBeenCalled();
  });
});

describe('artist artwork refresh scheduling', () => {
  it('honors the retry date for a negative lookup', () => {
    const artist = {
      id: 8, name: 'No Artwork Artist', artworkPath: null,
      artworkRefreshAfter: new Date('2026-12-07T00:00:00.000Z'),
    };
    expect(shouldRefreshArtistArtwork(artist as never, new Date('2026-12-01T00:00:00.000Z'))).toBe(false);
    expect(shouldRefreshArtistArtwork(artist as never, new Date('2026-12-07T00:00:00.000Z'))).toBe(true);
    expect(shouldEnqueueArtistArtwork(artist as never, false, new Date('2026-12-01T00:00:00.000Z'))).toBe(false);
    expect(shouldEnqueueArtistArtwork(artist as never, false, new Date('2026-12-07T00:00:00.000Z'))).toBe(true);
  });

  it('immediately requeues when saved artwork metadata points to a missing file', () => {
    const artist = {
      id: 9, name: 'Artwork File Missing', artworkPath: 'Artist/artist.webp',
      artworkRefreshAfter: new Date('2026-12-30T00:00:00.000Z'),
    };
    expect(shouldEnqueueArtistArtwork(artist as never, false, new Date('2026-12-01T00:00:00.000Z'))).toBe(true);
  });
});
