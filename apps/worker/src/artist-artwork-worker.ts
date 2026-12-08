import path from 'node:path';
import type { ArtistRecord } from '@yimsta/db';
import type { CatalogRepositoryPort } from '@yimsta/domain';
import { isPathWithinRoot, saveArtistArtworkAtomic } from '@yimsta/domain';
import { fetchArtworkSafely } from './safe-artwork-fetch.js';
import { ArtistArtworkProviders } from './artist-artwork-providers.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ArtistArtworkJobResult {
  artistId: number;
  status: 'saved' | 'no-match' | 'no-image' | 'no-library' | 'missing-artist';
  source?: string;
  artworkPath?: string;
  songsChecked?: number;
}

export async function processArtistArtworkJob(params: {
  artistId: number;
  catalogRepo: CatalogRepositoryPort;
  providers: ArtistArtworkProviders;
  fetchImage?: typeof fetchArtworkSafely;
  now?: () => Date;
}): Promise<ArtistArtworkJobResult> {
  const now = params.now ?? (() => new Date());
  const artist = (await params.catalogRepo.listArtists()).find((item) => item.id === params.artistId);
  if (!artist) return { artistId: params.artistId, status: 'missing-artist' };

  const songs = await params.catalogRepo.listSongs({ artistId: artist.id });
  const eligibleSongs = songs
    .filter((song) => typeof song.title === 'string' && song.title.trim() &&
      (song.mainAudioPath || song.instrumentalAudioPath))
    .sort((a, b) => {
      const aPath = a.mainAudioPath || a.instrumentalAudioPath || '';
      const bPath = b.mainAudioPath || b.instrumentalAudioPath || '';
      return aPath.localeCompare(bPath) || a.title.localeCompare(b.title);
    });

  if (eligibleSongs.length === 0) {
    await params.catalogRepo.updateArtistMetadata(artist.id, {
      artworkRefreshAfter: new Date(now().getTime() + 7 * DAY_MS),
    });
    return { artistId: artist.id, status: 'no-library', songsChecked: 0 };
  }

  const fetchImage = params.fetchImage ?? fetchArtworkSafely;
  let songsChecked = 0;
  let hadExactMatch = false;

  // Try one track at a time. A failed exact artist+title match advances to the
  // next catalogue song; the first verified artist portrait ends the search.
  for (const song of eligibleSongs) {
    songsChecked++;
    const candidate = await params.providers.findPortraitForTrack(artist.name, song.title);
    if (!candidate) continue;
    hadExactMatch = true;

    const fetched = await fetchImage(candidate.imageUrl);
    if (!fetched) continue;

    const audioPath = song.mainAudioPath || song.instrumentalAudioPath!;
    const library = await params.catalogRepo.findLibraryById(song.libraryId);
    if (!library || !(await isPathWithinRoot(audioPath, library.path))) continue;

    const saved = await saveArtistArtworkAtomic({
      libraryRoot: path.resolve(library.path),
      artistName: artist.name,
      data: fetched.buffer,
    });
    const fetchedAt = now();
    await params.catalogRepo.updateArtistMetadata(artist.id, {
      artworkPath: saved.relativePath,
      artworkSource: candidate.source,
      artworkSourceUrl: candidate.imageUrl,
      artworkVerified: true,
      artworkFetchedAt: fetchedAt,
      artworkRefreshAfter: new Date(fetchedAt.getTime() + 30 * DAY_MS),
      artworkLibraryId: library.id,
    });

    return {
      artistId: artist.id,
      status: 'saved',
      source: candidate.source,
      artworkPath: saved.relativePath,
      songsChecked,
    };
  }

  await params.catalogRepo.updateArtistMetadata(artist.id, {
    artworkRefreshAfter: new Date(now().getTime() + (hadExactMatch ? 7 : 1) * DAY_MS),
  });
  return {
    artistId: artist.id,
    status: hadExactMatch ? 'no-image' : 'no-match',
    songsChecked,
  };
}

export function shouldRefreshArtistArtwork(artist: ArtistRecord, now = new Date()): boolean {
  if (!artist.artworkRefreshAfter) return true;
  return artist.artworkRefreshAfter.getTime() <= now.getTime();
}

export function shouldEnqueueArtistArtwork(
  artist: ArtistRecord,
  artworkFileExists: boolean,
  now = new Date(),
): boolean {
  if (artworkFileExists) return shouldRefreshArtistArtwork(artist, now);
  // Honor the negative-result cooldown only when no artwork has ever been saved.
  // If metadata points to a missing file, enqueue immediately to repair it.
  if (!artist.artworkPath && artist.artworkRefreshAfter) {
    return shouldRefreshArtistArtwork(artist, now);
  }
  return true;
}
