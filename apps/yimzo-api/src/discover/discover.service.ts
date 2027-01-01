import { Injectable, ServiceUnavailableException } from '@nestjs/common';

type Row = Record<string, unknown>;
type Section = { data?: unknown[] };

@Injectable()
export class DiscoverService {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async chart(requestedLimit = 25): Promise<{ tracks: Row[]; albums: Row[]; artists: Row[]; playlists: Row[] }> {
    const limit = Math.max(1, Math.min(Math.trunc(requestedLimit) || 25, 50));
    let payload: Record<string, unknown>;
    try {
      const response = await this.fetcher(`https://api.deezer.com/chart?limit=${limit}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Deezer returned HTTP ${response.status}`);
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Deezer sent an unexpected answer');
      payload = body as Record<string, unknown>;
      if (payload.error) throw new Error('Deezer refused the chart request');
    } catch (error) {
      throw new ServiceUnavailableException(error instanceof Error ? error.message : 'Could not reach Deezer');
    }
    return {
      tracks: this.rows(payload.tracks).map(row => this.track(row)).filter((row): row is Row => row !== null),
      albums: this.rows(payload.albums).map(row => this.album(row)).filter((row): row is Row => row !== null),
      artists: this.rows(payload.artists).map(row => this.artist(row)).filter((row): row is Row => row !== null),
      playlists: this.rows(payload.playlists).map(row => this.playlist(row)).filter((row): row is Row => row !== null),
    };
  }

  private rows(value: unknown): Row[] {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const data = (value as Section).data;
    return Array.isArray(data) ? data.filter((row): row is Row => Boolean(row) && typeof row === 'object' && !Array.isArray(row)) : [];
  }

  private object(value: unknown): Row {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
  }

  private string(value: unknown): string { return value == null ? '' : String(value); }
  private cover(row: Row, prefix = 'cover'): string {
    // Downtify selects the smallest image meeting its configurable cover_resolution.
    // Until native Settings owns that preference, use the best available Deezer size.
    for (const size of ['xl', 'big', 'medium', 'small']) {
      const value = this.string(row[`${prefix}_${size}`]);
      if (value) return value;
    }
    return '';
  }

  private track(row: Row): Row | null {
    const id = row.id;
    const name = this.string(row.title || row.title_short).trim();
    const artist = this.object(row.artist);
    const album = this.object(row.album);
    const artists: string[] = [];
    const lead = this.string(artist.name).trim();
    if (lead) artists.push(lead);
    if (Array.isArray(row.contributors)) {
      for (const item of row.contributors) {
        const name = this.string(this.object(item).name).trim();
        if (name && !artists.includes(name)) artists.push(name);
      }
    }
    if (id == null || !name || !artists.length) return null;
    const preview = this.string(row.preview);
    return {
      song_id: `deezer-${id}`, name, artists,
      album_name: this.string(album.title).trim(), cover_url: this.cover(album),
      duration: Number(row.duration) || 0, url: this.string(row.link),
      preview_url: preview.startsWith('https://') ? preview : '',
      explicit: Boolean(row.explicit_lyrics), year: '', release_date: '', source: 'deezer',
    };
  }

  private album(row: Row): Row | null {
    if (row.id == null || !this.string(row.title).trim()) return null;
    return {
      album_id: String(row.id), name: this.string(row.title).trim(),
      artist: this.string(this.object(row.artist).name).trim(),
      cover_url: this.cover(row), url: this.string(row.link), source: 'deezer',
    };
  }

  private artist(row: Row): Row | null {
    if (row.id == null || !this.string(row.name).trim()) return null;
    const hasPicture = ['picture_xl', 'picture_big', 'picture_medium', 'picture_small']
      .some(key => this.string(row[key]).length > 0 && !this.string(row[key]).includes('d41d8cd98f00b204e9800998ecf8427e'));
    return {
      artist_id: String(row.id), name: this.string(row.name).trim(),
      cover_url: hasPicture ? this.cover(row, 'picture') : '',
      url: this.string(row.link), source: 'deezer',
    };
  }

  private playlist(row: Row): Row | null {
    if (row.id == null || !this.string(row.title).trim()) return null;
    return {
      playlist_id: String(row.id), name: this.string(row.title).trim(),
      owner: this.string(this.object(row.user).name).trim(),
      cover_url: this.cover(row, 'picture'), url: this.string(row.link), source: 'deezer',
    };
  }
}
