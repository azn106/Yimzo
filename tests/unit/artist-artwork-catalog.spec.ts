import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import { CatalogService, InMemoryCatalogRepository, resolveArtistArtworkUrl, type CatalogRepositoryPort } from '@yimsta/domain';
import { resolveArtistArtworkSrc } from '../../apps/client/src/lib/catalogue-state.ts';

describe('CatalogService artist artwork resolution & DTO delivery', () => {
  let root: string | undefined;

  afterEach(async () => {
    if (root) await fs.rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it('serves the artist-relative path only from its registered library root', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-artist-api-'));
    const artwork = path.join(root, 'Artist Name', 'artist.webp');
    await fs.mkdir(path.dirname(artwork), { recursive: true });
    await fs.writeFile(artwork, Buffer.from('image'));

    const repo = {
      findLibraryById: vi.fn(async () => ({ id: 4, name: 'Music', path: root! })),
    } as unknown as CatalogRepositoryPort;
    const service = new CatalogService(repo, path.join(root, 'shared-artwork'));

    await expect(service.resolveArtistArtworkFile({
      id: 7,
      name: 'Artist Name',
      artworkPath: 'Artist Name/artist.webp',
      artworkLibraryId: 4,
    })).resolves.toBe(artwork);

    await expect(service.resolveArtistArtworkFile({
      id: 7,
      name: 'Artist Name',
      artworkPath: '../outside.jpg',
      artworkLibraryId: 4,
    })).resolves.toBeNull();
  });

  it('retains resolution for legacy shared artwork paths', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-artist-api-'));
    const shared = path.join(root, 'shared-artwork');
    await fs.mkdir(shared, { recursive: true });
    await fs.writeFile(path.join(shared, 'legacy.jpg'), Buffer.from('image'));

    const repo = {} as CatalogRepositoryPort;
    const service = new CatalogService(repo, shared);
    await expect(service.resolveArtistArtworkFile({
      id: 7,
      name: 'Legacy Artist',
      artworkPath: 'legacy.jpg',
    })).resolves.toBe(path.join(shared, 'legacy.jpg'));
  });

  it('includes artistArtworkUrl only when artwork is verified and returns null otherwise across listing, detail, album fallback, and instant search', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-artist-dto-'));
    const store = new InMemoryYimstaStore();
    const repo = new InMemoryCatalogRepository(store);
    const service = new CatalogService(repo, path.join(root, 'shared-artwork'));

    const libPath = path.join(root, 'Music');
    const audioDir = path.join(libPath, 'Verified Artist', 'First Album');
    await fs.mkdir(audioDir, { recursive: true });
    const audioFile = path.join(audioDir, 'Track One.mp3');
    await fs.writeFile(audioFile, Buffer.from('audio'));

    const unverifiedAudioDir = path.join(libPath, 'Unverified Artist', 'No Art Album');
    await fs.mkdir(unverifiedAudioDir, { recursive: true });
    const unverifiedAudioFile = path.join(unverifiedAudioDir, 'Track Two.mp3');
    await fs.writeFile(unverifiedAudioFile, Buffer.from('audio'));

    const lib = await repo.createLibrary('Music', libPath);
    const verifiedArtist = await repo.getOrCreateArtist('Verified Artist');
    await repo.updateArtistMetadata(verifiedArtist.id, {
      artworkPath: 'Verified Artist/artist.webp',
      artworkVerified: true,
      artworkLibraryId: lib.id,
      artworkSource: 'fanart',
    });

    const unverifiedArtist = await repo.getOrCreateArtist('Unverified Artist');
    await repo.updateArtistMetadata(unverifiedArtist.id, {
      artworkPath: 'Unverified Artist/artist.webp',
      artworkVerified: false,
      artworkLibraryId: lib.id,
    });

    const missingArtist = await repo.getOrCreateArtist('Missing Art Artist');

    const verifiedAlbum = await repo.getOrCreateAlbum({
      artistId: verifiedArtist.id,
      title: 'First Album',
    });
    const unverifiedAlbum = await repo.getOrCreateAlbum({
      artistId: unverifiedArtist.id,
      title: 'No Art Album',
    });

    await repo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: verifiedArtist.id,
      artistIds: [verifiedArtist.id],
      albumId: verifiedAlbum.id,
      title: 'Verified Track',
      normalizedTitle: 'verified track',
      audioPath: audioFile,
      duration: 210,
      fileSize: 1024,
      format: 'mp3',
    });

    await repo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: unverifiedArtist.id,
      artistIds: [unverifiedArtist.id],
      albumId: unverifiedAlbum.id,
      title: 'Unverified Track',
      normalizedTitle: 'unverified track',
      audioPath: unverifiedAudioFile,
      duration: 185,
      fileSize: 1024,
      format: 'mp3',
    });

    // Helper checks
    expect(resolveArtistArtworkUrl({ id: 99, artworkPath: 'a/artist.webp', artworkVerified: true }))
      .toBe('/api/artists/99/artwork');
    expect(resolveArtistArtworkUrl({ id: 99, artworkPath: 'a/artist.webp', artworkVerified: false }))
      .toBeNull();
    expect(resolveArtistArtworkUrl({ id: 99, artworkPath: null, artworkVerified: true }))
      .toBeNull();

    // Listing DTO serialization
    const listedArtists = (await repo.listArtists()).map((a) => service.toArtistDto(a));
    const dtoVerified = listedArtists.find((a) => a.id === verifiedArtist.id)!;
    const dtoUnverified = listedArtists.find((a) => a.id === unverifiedArtist.id)!;
    const dtoMissing = listedArtists.find((a) => a.id === missingArtist.id)!;

    expect(dtoVerified.artistArtworkUrl).toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    expect(dtoVerified.artworkUrl).toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    expect(dtoVerified.name).toBe('Verified Artist');
    expect(dtoVerified.songCount).toBe(1);

    expect(dtoUnverified.artistArtworkUrl).toBeNull();
    expect(dtoUnverified.artworkUrl).toBeNull();
    expect(dtoMissing.artistArtworkUrl).toBeNull();
    expect(dtoMissing.artworkUrl).toBeNull();

    // Paginated listing matches full listing contract
    const paged = await repo.listArtistsPage({ limit: 10 });
    const pagedVerified = service.toArtistDto(paged.rows.find((a) => a.id === verifiedArtist.id)!);
    expect(pagedVerified.artistArtworkUrl).toBe(`/api/artists/${verifiedArtist.id}/artwork`);

    // Artist detail DTOs
    const detailVerified = await service.getArtistDetail(verifiedArtist.id);
    expect(detailVerified?.artist.artistArtworkUrl).toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    expect(detailVerified?.artist.artworkUrl).toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    expect(detailVerified?.songs[0]?.artistArtworkUrl).toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    expect(detailVerified?.albums[0]?.artworkUrl).toBe(`/api/albums/${verifiedAlbum.id}/artwork`);

    const detailUnverified = await service.getArtistDetail(unverifiedArtist.id);
    expect(detailUnverified?.artist.artistArtworkUrl).toBeNull();
    expect(detailUnverified?.artist.artworkUrl).toBeNull();
    expect(detailUnverified?.songs[0]?.artistArtworkUrl).toBeNull();
    expect(detailUnverified?.albums[0]?.artworkUrl).toBeNull();

    // Instant search respects verified artwork rule
    const searchVerified = await repo.searchInstant('Verified', 8);
    expect(searchVerified.find((r) => r.type === 'artist')?.artworkUrl)
      .toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    const searchUnverified = await repo.searchInstant('Unverified', 8);
    expect(searchUnverified.find((r) => r.type === 'artist')?.artworkUrl).toBeNull();

    // Frontend consumer helper preserves proxy-relative URL without hardcoded hostnames and avoids unverified probes
    expect(resolveArtistArtworkSrc(dtoVerified)).toBe(`/api/artists/${verifiedArtist.id}/artwork`);
    expect(resolveArtistArtworkSrc(dtoVerified, 2)).toBe(`/api/artists/${verifiedArtist.id}/artwork?v=2`);
    expect(resolveArtistArtworkSrc(dtoUnverified)).toBeNull();
    expect(resolveArtistArtworkSrc(dtoMissing)).toBeNull();
    expect(resolveArtistArtworkSrc({ id: 5 })).toBeNull();
  });
});
