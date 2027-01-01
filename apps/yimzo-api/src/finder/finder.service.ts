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

  async artist(artistId: string, lang = 'en'): Promise<Record<string, unknown>> {
    const id = this.validId(artistId);
    const base = `https://api.deezer.com/artist/${id}`;
    const [info, related, top] = await Promise.all([
      this.requiredPage(base),
      this.optionalRows(`${base}/related?limit=20`),
      this.optionalRows(`${base}/top?limit=10`),
    ]);
    const row = info;
    return {
      artist_id: id, name: String(row.name ?? id), cover_url: this.cover(row, 'picture'),
      fans: this.number(row.nb_fan), album_count: this.number(row.nb_album),
      url: String(row.link ?? ''), source: 'deezer', bio_html: '', bio: '',
      language: lang, social: {},
      related: related.map(item => this.artistRow(item)).filter((item): item is FinderRelease => item !== null),
      top_songs: top.map(item => this.song(item)).filter((item): item is FinderSong => item !== null),
    };
  }

  async artistSongs(artistId: string, name: string): Promise<FinderSong[]> {
    const id = this.validId(artistId);
    if (!name.trim()) return [];
    let url: string | null = `https://api.deezer.com/search?q=${encodeURIComponent(name.trim())}&limit=100`;
    const rows: DeezerRow[] = [];
    for (let page = 0; page < 3 && url; page += 1) {
      const result = await this.requiredPage(url);
      if (Array.isArray(result.data)) rows.push(...result.data);
      url = typeof result.next === 'string' ? result.next : null;
    }
    return rows.filter(row => String(this.object(row.artist).id ?? '') === id)
      .map(row => this.song(row)).filter((row): row is FinderSong => row !== null);
  }

  async artistAlbums(artistId: string): Promise<FinderRelease[]> {
    const id = this.validId(artistId);
    const rows = await this.paginatedRows(`https://api.deezer.com/artist/${id}/albums?limit=100`);
    return rows.map(row => this.album({ ...row, artist: { id, name: this.object(row.artist).name } }))
      .filter((row): row is FinderRelease => row !== null);
  }

  async albumTrackCounts(rawIds: string): Promise<Record<string, number>> {
    const ids = [...new Set(rawIds.split(',').map(value => value.trim()).filter(value => /^\\d+$/.test(value)))].slice(0, 50);
    const entries = await Promise.all(ids.map(async id => {
      try {
        const page = await this.requiredPage(`https://api.deezer.com/album/${id}/tracks?limit=1`);
        return typeof page.total === 'number' ? [id, page.total] as const : null;
      } catch { return null; }
    }));
    return Object.fromEntries(entries.filter((entry): entry is readonly [string, number] => entry !== null));
  }

  async albumDetails(albumId: string): Promise<Record<string, unknown>> {
    const id = this.validId(albumId);
    const payload = await this.requiredPage(`https://api.deezer.com/album/${id}`);
    const artist = this.object(payload.artist);
    const cover = this.cover(payload);
    const trackPage = await this.requiredPage(`https://api.deezer.com/album/${id}/tracks?limit=100`);
    const tracks = (Array.isArray(trackPage.data) ? trackPage.data : [])
      .map(raw => this.song({ ...raw, album: { id, title: payload.title, cover_xl: cover, release_date: payload.release_date } }))
      .filter((row): row is FinderSong => row !== null);
    const genres = this.object(payload.genres).data;
    const contributors = Array.isArray(payload.contributors) ? payload.contributors : [];
    const releaseDate = String(payload.release_date ?? '');
    return {
      album_id: id, name: String(payload.title ?? id), artist: String(artist.name ?? ''),
      artist_id: String(artist.id ?? ''), cover_url: cover, release_date: releaseDate,
      year: releaseDate.slice(0, 4), label: String(payload.label ?? ''),
      genres: Array.isArray(genres) ? genres.map(g => String(this.object(g).name ?? '')).filter(Boolean) : [],
      duration: this.number(payload.duration), track_count: this.number(payload.nb_tracks),
      fans: this.number(payload.fans), release_type: String(payload.record_type ?? 'album'),
      explicit: Boolean(payload.explicit_lyrics), upc: String(payload.upc ?? ''),
      url: String(payload.link ?? ''),
      contributors: contributors.map(person => {
        const item = this.object(person);
        return { artist_id: String(item.id ?? ''), name: String(item.name ?? ''), role: String(item.role ?? '') };
      }),
      source: 'deezer', tracks,
    };
  }

  private validId(value: string): string {
    if (!/^\\d+$/.test(value)) throw new ServiceUnavailableException('Invalid Deezer identifier');
    return value;
  }

  private async requiredPage(url: string): Promise<DeezerRow> {
    const response = await this.fetcher(url, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new ServiceUnavailableException(`Deezer returned HTTP ${response.status}`);
    const page = await response.json() as DeezerRow;
    if (page.error) throw new ServiceUnavailableException(String(this.object(page.error).message ?? 'Deezer request failed'));
    return page;
  }

  private async optionalRows(url: string): Promise<DeezerRow[]> {
    try {
      const page = await this.requiredPage(url);
      return Array.isArray(page.data) ? page.data : [];
    } catch { return []; }
  }

  private async paginatedRows(firstUrl: string): Promise<DeezerRow[]> {
    const rows: DeezerRow[] = [];
    let url: string | null = firstUrl;
    for (let page = 0; page < 100 && url; page += 1) {
      const result = await this.requiredPage(url);
      if (Array.isArray(result.data)) rows.push(...result.data);
      url = typeof result.next === 'string' ? result.next : null;
    }
    return rows;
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
