import { Injectable } from '@nestjs/common';
import { YimzoDatabase } from '../database/yimzo-database.service.js';
import { DiscoverRecommendationsService } from './discover-recommendations.service.js';

type Row = Record<string, unknown>;
type Album = { album_id: string; artist_id: string; name: string; year: string; cover_url: string; release_type: string; fans: number; url: string };
type Playlist = { playlist_id: string; name: string; owner: string; cover_url: string; url: string };
type CachePart<T> = { value: T; fetched_at: string };
const TTL = 7 * 24 * 60 * 60 * 1000;
const SUGGESTED = 12;
const SEEDS = 6;
const MORE_PER_SEED = 2;
const THROTTLED_WORKERS = 8;
function obj(value: unknown): Row { return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}; }
function str(value: unknown): string { return value == null ? '' : String(value).trim(); }
function num(value: unknown): number { const n = Number(value ?? 0); return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0; }
function artistKey(value: unknown): string {
  return str(value).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/^\.+|\.+$/g, '').replace(/\s+/g, ' ').toLowerCase();
}
function titleKey(value: unknown): string {
  let title = str(value);
  while (true) {
    const trimmed = title.replace(/\s*(?:[(\[].*?[)\]]|\s-\s.*)$/g, '').trim();
    if (!trimmed || trimmed === title) break;
    title = trimmed;
  }
  return artistKey(title);
}
function albumKey(artist: unknown, title: unknown): string { return artistKey(artist) + '|' + titleKey(title); }

@Injectable()
export class DiscoverDeezerCollectionsService {
  constructor(private readonly db: YimzoDatabase, private readonly recommendations: DiscoverRecommendationsService, private readonly fetcher: typeof fetch = fetch) {}

  async collections(userId: string, library: unknown[], ownedAlbums: unknown[], ownedPlaylistNames: unknown[]) {
    const ranked = await this.recommendations.recommend(userId, library);
    const suggested = ranked.artists.slice(0, SUGGESTED);
    const seeds = ranked.seeds.slice(0, SEEDS);
    const ids = new Map<string, string>();
    for (const seed of seeds) {
      const key = artistKey(seed);
      const payload = await this.readArtistCache(key);
      ids.set(key, str(payload?.deezer_id));
    }
    for (const artist of suggested) {
      const key = artistKey(artist.name);
      ids.set(key, ids.get(key) || str(artist.deezer_id));
    }
    const albumJobs = [...ids.entries()].filter(([, id]) => Boolean(id));
    const playlistJobs = suggested.map(artist => [artistKey(artist.name), str(artist.name)] as const);
    const jobs = [
      ...albumJobs.map(([key, id]) => ({ key, part: 'albums' as const, run: () => this.cachedPart<Album[]>(key, 'albums', () => this.discography(id)) })),
      ...playlistJobs.map(([key, name]) => ({ key, part: 'playlist' as const, run: () => this.cachedPart<Playlist | null>(key, 'playlist', () => this.editorialPlaylist(name)) })),
    ];
    type AlbumJob = { key: string; part: 'albums'; run: () => Promise<{ value: Album[] | null; failed: boolean }> };
    type PlaylistJob = { key: string; part: 'playlist'; run: () => Promise<{ value: Playlist | null; failed: boolean }> };
    type CollectionJob = AlbumJob | PlaylistJob;
    type CompletedJob =
      | { key: string; part: 'albums'; result: { value: Album[] | null; failed: boolean } }
      | { key: string; part: 'playlist'; result: { value: Playlist | null; failed: boolean } };
    const typedJobs: CollectionJob[] = jobs;
    const fetched = await this.mapLimit<CollectionJob, CompletedJob>(
      typedJobs,
      THROTTLED_WORKERS,
      async job => {
        if (job.part === 'albums') return { key: job.key, part: 'albums', result: await job.run() };
        return { key: job.key, part: 'playlist', result: await job.run() };
      },
    );
    const discographies = fetched.filter((job): job is Extract<CompletedJob, { part: 'albums' }> => job.part === 'albums').map(job => [job.key, job.result] as const);
    const playlists = fetched.filter((job): job is Extract<CompletedJob, { part: 'playlist' }> => job.part === 'playlist').map(job => [job.key, job.result] as const);
    const albumMap = new Map(discographies.map(([key, result]) => [key, result.value ?? []]));
    const playlistMap = new Map(playlists.map(([key, result]) => [key, result.value ?? null]));
    const partial = ranked.partial || discographies.some(([, result]) => result.failed) || playlists.some(([, result]) => result.failed);
    const owned = new Set(ownedAlbums.map(raw => { const row = obj(raw); return albumKey(row.artist, row.title ?? row.name); }));
    const ownedLists = new Set(ownedPlaylistNames.map(artistKey));
    const seen = new Set(owned);
    const albums: Row[] = [];
    const moreAlbums: Row[] = [];
    const outPlaylists: Row[] = [];
    const take = (album: Album, artist: string, reason: 'similar' | 'more_from', because: string[], target: Row[]) => {
      const key = albumKey(artist, album.name);
      if (seen.has(key)) return false;
      seen.add(key);
      target.push({ name: album.name, artist, year: album.year, cover_url: album.cover_url, source: 'deezer',
        deezer_album_id: album.album_id, deezer_artist_id: album.artist_id,
        url: album.url || `https://www.deezer.com/album/${album.album_id}`, key, reason, because });
      return true;
    };
    for (const seed of seeds) {
      let taken = 0;
      for (const album of [...(albumMap.get(artistKey(seed)) ?? [])].sort((a, b) => this.releaseRank(a, b))) {
        if (taken >= MORE_PER_SEED) break;
        if (take(album, seed, 'more_from', [seed], moreAlbums)) taken += 1;
      }
    }
    for (const artist of suggested) {
      const name = str(artist.name);
      for (const album of [...(albumMap.get(artistKey(name)) ?? [])].sort((a, b) => this.releaseRank(a, b))) {
        if (take(album, name, 'similar', Array.isArray(artist.because) ? artist.because.map(str) : [], albums)) break;
      }
      const playlist = playlistMap.get(artistKey(name));
      if (playlist && !ownedLists.has(artistKey(playlist.name))) {
        outPlaylists.push({ name: playlist.name, owner: playlist.owner, cover_url: playlist.cover_url, source: 'deezer',
          deezer_playlist_id: playlist.playlist_id, url: playlist.url, reason: 'essentials', artist: name });
      }
    }
    return { albums, more_albums: moreAlbums, playlists: outPlaylists, partial };
  }

  private async mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        results[index] = await task(items[index]!);
      }
    }));
    return results;
  }

  private releaseRank(a: Album, b: Album): number {
    return (a.release_type.toLowerCase() === 'album' ? 0 : 1) - (b.release_type.toLowerCase() === 'album' ? 0 : 1) || b.fans - a.fans;
  }
  private async readArtistCache(key: string): Promise<Row | null> {
    const result = await this.db.query<{ payload: Row }>(`SELECT payload FROM ${this.db.table('discover_deezer_artist_cache')} WHERE artist_key = $1`, [key]);
    return result.rows[0]?.payload ?? null;
  }
  private async cachedPart<T>(key: string, part: string, load: () => Promise<T>): Promise<{ value: T | null; failed: boolean }> {
    const cached = await this.db.query<{ payload: T; fetched_at: Date }>(
      `SELECT payload, fetched_at FROM ${this.db.table('discover_deezer_collection_cache')} WHERE artist_key = $1 AND part = $2`, [key, part],
    );
    const current = cached.rows[0] ? { value: cached.rows[0].payload, fetched_at: cached.rows[0].fetched_at.toISOString() } as CachePart<T> : {} as CachePart<T>;
    const stamp = Date.parse(current.fetched_at ?? '');
    if (current.value !== undefined && Number.isFinite(stamp) && Date.now() - stamp < TTL) return { value: current.value, failed: false };
    try {
      const value = await load();
      await this.db.query(
        `INSERT INTO ${this.db.table('discover_deezer_collection_cache')} (artist_key, part, payload, fetched_at)
         VALUES ($1, $2, $3::jsonb, now())
         ON CONFLICT (artist_key, part) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at`,
        [key, part, JSON.stringify(value)],
      );
      return { value, failed: false };
    } catch {
      return { value: current.value ?? null, failed: true };
    }
  }
  private async discography(artistId: string): Promise<Album[]> {
    let url: string | null = `https://api.deezer.com/artist/${encodeURIComponent(artistId)}/albums?limit=100`;
    const rows: Album[] = [];
    const visited = new Set<string>();
    while (url) {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.deezer.com') throw new Error('Unexpected Deezer pagination URL');
      if (visited.has(parsed.href)) throw new Error('Deezer pagination cycle detected');
      visited.add(parsed.href);
      const page = await this.read(parsed.href);
      for (const raw of Array.isArray(page.data) ? page.data : []) {
        const row = obj(raw);
        if (row.id == null || !str(row.title)) continue;
        const artist = obj(row.artist);
        rows.push({ album_id: String(row.id), artist_id: str(artist.id || artistId), name: str(row.title),
          year: str(row.release_date).slice(0, 4), cover_url: this.cover(row), release_type: str(row.record_type || 'album'),
          fans: num(row.fans), url: str(row.link) || `https://www.deezer.com/album/${row.id}` });
      }
      url = str(page.next) || null;
    }
    return rows;
  }
  private async editorialPlaylist(name: string): Promise<Playlist | null> {
    const page = await this.read(`https://api.deezer.com/search/playlist?q=${encodeURIComponent('100% ' + name)}&limit=10`);
    for (const raw of Array.isArray(page.data) ? page.data : []) {
      const row = obj(raw); const owner = obj(row.user); const title = str(row.title);
      const remainder = title.startsWith('100%') ? title.slice(4).trim() : '';
      if (str(owner.name) !== 'Deezer Artist Editor' || !remainder || artistKey(remainder) !== artistKey(name) || row.id == null) continue;
      return { playlist_id: String(row.id), name: title, owner: str(owner.name), cover_url: this.cover(row, 'picture'),
        url: str(row.link) || `https://www.deezer.com/playlist/${row.id}` };
    }
    return null;
  }
  private readonly requestTimes: number[] = [];

  // Match Downtify's shared Deezer REST budget: at most 40 requests in 5 seconds.
  // This is applied at the transport boundary so pagination and every collection
  // lookup share one process-wide (Nest singleton) budget.
  private async throttle(): Promise<void> {
    while (true) {
      const now = Date.now();
      while (this.requestTimes.length && now - this.requestTimes[0]! >= 5_000) this.requestTimes.shift();
      if (this.requestTimes.length < 40) {
        this.requestTimes.push(now);
        return;
      }
      const wait = Math.max(50, 5_000 - (now - this.requestTimes[0]!));
      await new Promise<void>(resolve => setTimeout(resolve, wait));
    }
  }

  private async read(url: string): Promise<Row> {
    await this.throttle();
    const response = await this.fetcher(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Deezer returned HTTP ${response.status}`);
    const payload = obj(await response.json());
    if (payload.error) throw new Error(str(obj(payload.error).message) || 'Deezer request failed');
    return payload;
  }
  private cover(row: Row, prefix = 'cover'): string {
    for (const size of ['xl', 'big', 'medium', 'small']) {
      const value = str(row[`${prefix}_${size}`]);
      if (value && !value.includes('d41d8cd98f00b204e9800998ecf8427e')) return value;
    }
    return '';
  }
}
