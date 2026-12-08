export type ArtistArtworkProviderSource = 'deezer';

export interface ArtistArtworkCandidate {
  deezerArtistId: number;
  artistName: string;
  songTitle: string;
  imageUrl: string;
  source: ArtistArtworkProviderSource;
}

export interface ArtistArtworkProviderConfig {
  fetchImpl?: typeof fetch;
}

interface DeezerTrack {
  title?: string;
  artist?: {
    id?: number;
    name?: string;
    picture_xl?: string;
    picture_big?: string;
    picture_medium?: string;
  };
}

interface DeezerSearchResponse {
  data?: DeezerTrack[];
  error?: { message?: string };
}

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
    .trim()
    .replace(/\\s+/g, ' ');
}

export class ArtistArtworkProviders {
  private readonly fetchImpl: typeof fetch;

  constructor(config: ArtistArtworkProviderConfig = {}) {
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  /**
   * Search Deezer with the combined "Artist - Title" term. A result is accepted
   * only when both the returned artist and track title match exactly after
   * conservative Unicode/punctuation normalization.
   */
  async findPortraitForTrack(artistName: string, songTitle: string): Promise<ArtistArtworkCandidate | null> {
    const wantedArtist = normalizeMatchText(artistName);
    const wantedTitle = normalizeMatchText(songTitle);
    if (!wantedArtist || !wantedTitle || wantedArtist === 'unknown artist') return null;

    const term = `${artistName.trim()} - ${songTitle.trim()}`;
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(term)}`;
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });

    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Deezer artist artwork search returned HTTP ${response.status}`);
    }

    const payload = await response.json() as DeezerSearchResponse;
    if (payload.error) {
      throw new Error(`Deezer artist artwork search failed: ${payload.error.message ?? 'unknown API error'}`);
    }

    for (const track of payload.data ?? []) {
      const returnedArtist = track.artist?.name;
      const returnedTitle = track.title;
      const imageUrl = track.artist?.picture_xl ?? track.artist?.picture_big ?? track.artist?.picture_medium;
      const deezerArtistId = track.artist?.id;
      if (
        typeof returnedArtist !== 'string' ||
        typeof returnedTitle !== 'string' ||
        normalizeMatchText(returnedArtist) !== wantedArtist ||
        normalizeMatchText(returnedTitle) !== wantedTitle ||
        !Number.isSafeInteger(deezerArtistId) ||
        typeof imageUrl !== 'string'
      ) {
        continue;
      }

      let parsedImageUrl: URL;
      try {
        parsedImageUrl = new URL(imageUrl);
      } catch {
        continue;
      }
      if (parsedImageUrl.protocol !== 'https:') continue;

      return {
        deezerArtistId: deezerArtistId!,
        artistName: returnedArtist,
        songTitle: returnedTitle,
        imageUrl: parsedImageUrl.toString(),
        source: 'deezer',
      };
    }

    return null;
  }
}
