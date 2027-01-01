import { Injectable, ServiceUnavailableException } from '@nestjs/common';

type DeezerRow = Record<string, unknown>;
type DeezerPage = { data?: DeezerRow[]; error?: { message?: string } };

export interface FinderSong {
  song_id: string;
  name: string;
  artists: string[];
  album_name: string;
  cover_url: string;
  duration: number;
  url: string;
  preview_url: string;
  explicit: boolean;
  year: string;
  release_date: string;
  source: 'deezer';
  deezer_artist_id: string;
  deezer_album_id: string;
}

export interface FinderRelease {
  album_id?: string;
  artist_id?: string;
  name: string;
  artist?: string;
  cover_url: string;
  year: string;
  release_date?: string;
  explicit?: boolean;
  url: string;
  source: 'deezer';
  release_type?: string;
  track_count?: number | null;
  fans?: number;
  album_count?: number;
}

export interface FinderSearchResult {
  songs: FinderSong[];
  albums: FinderRelease[];
  artists: FinderRelease[];
}

@Injectable()
export class FinderService {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async search(query: string, requestedLimit = 25): Promise<FinderSearchResult> {
    const text = query.trim();
    if (!text) return { songs: [], albums: [], artists: [] };
    const limit = Math.max(1, Math.min(Math.trunc(requestedLimit) || 25, 50));
    const base = 'https://api.deezer.com/search';
    const [songsPage, albumsPage, artistsPage] = await Promise.all([
      this.readPage(`${base}?q=${encodeURIComponent(text)}&limit=${limit}`, true),
      this.readPage(`${base}/album?q=${encodeURIComponent(text)}&limit=${limit}`, false),
      this.readPage(`${base}/artist?q=${encodeURIComponent(text)}&limit=${limit}`, false),
    ]);
    return {
      songs: (songsPage?.data ?? []).map(row => this.song(row)).filter((row): row is FinderSong => row !== null),
      albums: (albumsPage?.data ?? []).map(row => this.album(row)).filter((row): row is FinderRelease => row !== null),
      artists: (artistsPage?.data ?? []).map(row => this.artistRow(row)).filter((row): row is FinderRelease => row !== null),
    };
  }

  private async readPage(url: string, required: boolean): Promise<DeezerPage | null> {
    try {
      const response = await this.fetcher(url, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`Deezer returned HTTP ${response.status}`);
      const page = await response.json() as DeezerPage;
      if (page.error) throw new Error(page.error.message || 'Deezer search failed');
      return page;
    } catch (error) {
      if (!required) return null;
      const message = error instanceof Error ? error.message : 'Deezer search failed';
      throw new ServiceUnavailableException(message);
    }
  }

  private song(row: DeezerRow): FinderSong | null {
    const id = row.id;
    const name = String(row.title ?? row.title_short ?? '').trim();
    const artist = this.object(row.artist);
    const album = this.object(row.album);
    const artistName = String(artist.name ?? '').trim();
    if (id === undefined || !name || !artistName) return null;
    const releaseDate = String(album.release_date ?? row.release_date ?? '');
    return {
      song_id: `deezer-${String(id)}`,
      name,
      artists: [artistName],
      album_name: String(album.title ?? ''),
      cover_url: this.cover(album),
      duration: this.number(row.duration),
      url: String(row.link ?? ''),
      preview_url: String(row.preview ?? '').startsWith('https://') ? String(row.preview) : '',
      explicit: Boolean(row.explicit_lyrics),
      year: releaseDate.slice(0, 4),
      release_date: releaseDate,
      source: 'deezer',
      deezer_artist_id: String(artist.id ?? ''),
      deezer_album_id: String(album.id ?? ''),
    };
  }

  private album(row: DeezerRow): FinderRelease | null {
    if (row.id === undefined || !String(row.title ?? '').trim()) return null;
    const artist = this.object(row.artist);
    const releaseDate = String(row.release_date ?? '');
    return {
      album_id: String(row.id),
      artist_id: String(artist.id ?? ''),
      name: String(row.title),
      artist: String(artist.name ?? ''),
      cover_url: this.cover(row),
      year: releaseDate.slice(0, 4),
      release_date: releaseDate,
      explicit: Boolean(row.explicit_lyrics),
      url: String(row.link ?? ''),
      source: 'deezer',
      release_type: String(row.record_type ?? 'album').replace(/^./, c => c.toUpperCase()),
      track_count: row.nb_tracks === undefined ? null : this.number(row.nb_tracks),
      fans: this.number(row.fans),
    };
  }

  private artistRow(row: DeezerRow): FinderRelease | null {
    if (row.id === undefined || !String(row.name ?? '').trim()) return null;
    return {
      artist_id: String(row.id),
      name: String(row.name),
      cover_url: this.cover(row, 'picture'),
      year: '',
      url: String(row.link ?? ''),
      source: 'deezer',
      fans: this.number(row.nb_fan),
      album_count: this.number(row.nb_album),
    };
  }

  private object(value: unknown): DeezerRow {
    return value && typeof value === 'object' ? value as DeezerRow : {};
  }

  private number(value: unknown): number {
    const result = Number(value ?? 0);
    return Number.isFinite(result) ? result : 0;
  }

  private cover(row: DeezerRow, prefix = 'cover'): string {
    const large = row[`${prefix}_xl`] ?? row[`${prefix}_big`] ?? row[`${prefix}_medium`] ?? row[`${prefix}_small`];
    return typeof large === 'string' ? large : '';
  }
}
