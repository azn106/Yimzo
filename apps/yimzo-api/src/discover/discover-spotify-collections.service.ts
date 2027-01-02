import { Injectable } from '@nestjs/common';
import { YimzoDatabase } from '../database/yimzo-database.service.js';
import { DiscoverRecommendationsService } from './discover-recommendations.service.js';

type Row = Record<string, unknown>;
type SearchResults = { artists: Row[]; albums: Row[]; playlists: Row[] };
const TOKEN_ARTIST = '6XyY86QOPPrYVGvF9ch6wz';
const SEARCH_HASH = 'b50ebd72524415b132ddaca04158fd7aca529da28be322c9924643c0633df5bd';
const PARTNER_API = 'https://api-partner.spotify.com/pathfinder/v1/query';
const TTL = 7 * 24 * 60 * 60 * 1000;
const EMPTY: SearchResults = { artists: [], albums: [], playlists: [] };
async function mapLimit<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await work(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}
const obj = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const str = (v: unknown): string => v == null ? '' : String(v).trim();
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
function key(v: unknown): string { return str(v).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/^\.+|\.+$/g, '').replace(/\s+/g, ' ').toLowerCase(); }
function idFrom(uri: unknown): string { const value = str(uri); return value ? value.split(':').at(-1) ?? '' : ''; }
function largest(sources: unknown): string {
  const rows = arr(sources).map(obj).filter(row => str(row.url));
  rows.sort((a, b) => Number(b.width ?? b.maxWidth ?? 0) - Number(a.width ?? a.maxWidth ?? 0));
  let url = str(rows[0]?.url);
  for (const prefix of ['ab67616d00001e02', 'ab67616d00004851']) if (url.includes(prefix)) url = url.replace(prefix, 'ab67616d0000b273');
  return url;
}
function parseResults(items: unknown[]): SearchResults {
  const out: SearchResults = { artists: [], albums: [], playlists: [] };
  for (const raw of items) {
    const wrapper = obj(obj(raw).item); const data = obj(wrapper.data);
    const id = idFrom(data.uri); const kind = str(wrapper.__typename);
    if (!id) continue;
    if (kind === 'ArtistResponseWrapper') {
      const name = str(obj(data.profile).name);
      const image = obj(data.visuals).avatarImage;
      if (name) out.artists.push({ id, name, image_url: largest(obj(image).sources) });
    } else if (kind === 'AlbumResponseWrapper') {
      const name = str(data.name);
      const artists = arr(obj(data.artists).items).map(a => str(obj(obj(a).profile).name)).filter(Boolean);
      if (name) out.albums.push({ id, name, artists, year: str(obj(data.date).year),
        cover_url: largest(obj(data.coverArt).sources), type: str(data.type) });
    } else if (kind === 'PlaylistResponseWrapper') {
      const name = str(data.name); const owner = str(obj(obj(data.ownerV2).data).name);
      const images = arr(obj(data.images).items); const cover = images.length ? largest(obj(images[0]).sources) : '';
      if (name) out.playlists.push({ id, name, owner, cover_url: cover });
    }
  }
  return out;
}
function albumTitleKey(value: unknown): string {
  let title = str(value);
  while (true) {
    const trimmed = title.replace(/\s*(?:[(\[].*?[)\]]|\s-\s.*)$/g, '').trim();
    if (!trimmed || trimmed === title) break;
    title = trimmed;
  }
  return key(title);
}
function albumKey(artist: unknown, title: unknown): string { return key(artist) + '|' + albumTitleKey(title); }

@Injectable()
export class DiscoverSpotifyCollectionsService {
  private token?: { value: string; expires: number };
  constructor(private readonly db: YimzoDatabase, private readonly recommendations: DiscoverRecommendationsService, private readonly fetcher: typeof fetch = fetch) {}

  async collections(userId: string, library: unknown[], ownedAlbums: unknown[], ownedPlaylists: unknown[]) {
    const ranked = await this.recommendations.recommend(userId, library);
    const suggested = ranked.artists.slice(0, 12);
    const seeds = ranked.seeds.slice(0, 6);
    const names = [...new Set([...seeds, ...suggested.map(a => str(a.name))])];
    let searchFailed = false;
    const fetched = await mapLimit(names, 4, async name => {
      const cached = await this.db.query<{ payload: SearchResults; fetched_at: Date }>(
        `SELECT payload, fetched_at FROM ${this.db.table('discover_spotify_collection_cache')} WHERE artist_key = $1`, [key(name)]);
      const prior = cached.rows[0];
      if (prior && Date.now() - new Date(prior.fetched_at).getTime() < TTL) return [key(name), prior.payload] as const;
      try {
        const value = await this.search(name);
        await this.db.query(
          `INSERT INTO ${this.db.table('discover_spotify_collection_cache')} (artist_key, payload, fetched_at, expires_at)
           VALUES ($1, $2::jsonb, now(), now() + interval '7 days')
           ON CONFLICT (artist_key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at, expires_at = EXCLUDED.expires_at`,
          [key(name), JSON.stringify(value)]);
        return [key(name), value] as const;
      } catch { searchFailed = true; return [key(name), prior?.payload ?? EMPTY] as const; }
    });
    const searches = new Map(fetched);
    const owned = new Set(ownedAlbums.map(raw => { const row = obj(raw); return albumKey(row.artist, row.title ?? row.name); }));
    const ownedLists = new Set(ownedPlaylists.map(str).filter(Boolean));
    const seenAlbums = new Set(owned); const seenLists = new Set(ownedLists);
    const albums: Row[] = []; const moreAlbums: Row[] = []; const radios: Row[] = []; const thisIs: Row[] = [];
    const takeAlbum = (album: Row, artist: string, reason: string, because: string[], into: Row[]) => {
      const k = albumKey(artist, album.name); if (seenAlbums.has(k)) return false; seenAlbums.add(k);
      into.push({ name: str(album.name), artist, year: str(album.year), cover_url: str(album.cover_url),
        spotify_id: str(album.id), url: `https://open.spotify.com/album/${str(album.id)}`, reason, because }); return true;
    };
    const takePlaylist = (playlist: Row | undefined, artist: string, reason: string, into: Row[]) => {
      if (!playlist || seenLists.has(str(playlist.id))) return;
      seenLists.add(str(playlist.id)); into.push({ name: str(playlist.name), owner: str(playlist.owner), cover_url: str(playlist.cover_url),
        spotify_id: str(playlist.id), url: `https://open.spotify.com/playlist/${str(playlist.id)}`, reason, artist });
    };
    const ownAlbums = (name: string) => (searches.get(key(name))?.albums ?? [])
      .filter(a => arr(a.artists).length > 0 && key(arr(a.artists)[0]) === key(name))
      .sort((a, b) => Number(str(a.type).toUpperCase() !== 'ALBUM') - Number(str(b.type).toUpperCase() !== 'ALBUM'));
    const editorial = (name: string, radio: boolean) => (searches.get(key(name))?.playlists ?? []).find(p => {
      if (key(p.owner) !== 'spotify') return false;
      const title = key(p.name); if (!title.includes(key(name))) return false;
      const rest = title.replace(key(name), ' ');
      return radio ? rest.split(' ').includes('radio') : rest.includes('this is');
    });
    for (const seed of seeds) {
      let count = 0;
      for (const album of ownAlbums(seed)) { if (count >= 2) break; if (takeAlbum(album, seed, 'more_from', [seed], moreAlbums)) count++; }
      takePlaylist(editorial(seed, true), seed, 'radio', radios);
    }
    const artistUrls: Record<string, string> = {};
    for (const artist of suggested) {
      const name = str(artist.name); const result = searches.get(key(name)) ?? EMPTY;
      const exact = result.artists.find(a => key(a.name) === key(name));
      if (exact) artistUrls[name] = `https://open.spotify.com/artist/${str(exact.id)}`;
      for (const album of ownAlbums(name)) if (takeAlbum(album, name, 'similar', arr(artist.because).map(str), albums)) break;
      takePlaylist(editorial(name, false), name, 'this_is', thisIs);
    }
    return { albums, more_albums: moreAlbums, playlists: [...radios, ...thisIs], artist_urls: artistUrls, partial: ranked.partial || searchFailed };
  }


  async spotifyCollections(userId: string, library: unknown[], ownedAlbums: unknown[], ownedPlaylists: unknown[], shown: unknown[]) {
    const picked = await this.collections(userId, library, ownedAlbums, ownedPlaylists);
    const skip = new Set(shown.map(str).filter(Boolean));
    const jobs = (['albums', 'more_albums'] as const).flatMap(shelf =>
      (picked[shelf] as Row[]).filter(item => !skip.has(albumKey(item.artist, item.name))).map(item => ({ shelf, item })));
    let matchFailed = false;
    const results = await mapLimit(jobs, 8, async ({ shelf, item }) => {
      try {
        const match = await this.matchAlbum(item);
        if (match?.stale) matchFailed = true;
        return { shelf, item: this.matchedItem(item, match) };
      } catch {
        matchFailed = true;
        return { shelf, item: this.matchedItem(item, null) };
      }
    });
    return {
      albums: results.filter(row => row.shelf === 'albums').map(row => row.item),
      more_albums: results.filter(row => row.shelf === 'more_albums').map(row => row.item),
      playlists: (picked.playlists as Row[]).filter(row => row.reason === 'this_is').map(row => ({ ...row, source: 'spotify' })),
      partial: Boolean(picked.partial) || matchFailed,
    };
  }

  private async matchAlbum(item: Row): Promise<Row | null> {
    const spotifyId = str(item.spotify_id);
    const cached = await this.db.query<{ deezer_album_id: string | null; deezer_artist_id: string | null; cover_url: string | null; fetched_at: Date }>(
      'SELECT deezer_album_id, deezer_artist_id, cover_url, fetched_at FROM ' + this.db.table('discover_spotify_album_matches') + ' WHERE spotify_id = $1', [spotifyId]);
    const prior = cached.rows[0];
    const age = prior ? Date.now() - new Date(prior.fetched_at).getTime() : Number.POSITIVE_INFINITY;
    if (prior && age < (prior.deezer_album_id ? 30 : 7) * 24 * 60 * 60 * 1000) {
      return prior.deezer_album_id ? { deezer_album_id: prior.deezer_album_id, deezer_artist_id: prior.deezer_artist_id ?? '', cover_url: prior.cover_url ?? '' } : null;
    }
    const artist = str(item.artist); const title = str(item.name);
    const queries = ['artist:"' + artist + '" album:"' + title + '"', artist + ' ' + title];
    let rows: Row[] = [];
    try {
      for (const query of queries) {
        const payload = await this.readDeezer('https://api.deezer.com/search/album?' + new URLSearchParams({ q: query, limit: '10' }));
        rows = arr(payload.data).map(obj).map(row => {
          const a = obj(row.artist);
          return { artist: str(a.name), artist_id: str(a.id), album_id: str(row.id), name: str(row.title),
            cover_url: str(row.cover_xl || row.cover_big || row.cover_medium || row.cover_small) };
        }).filter(row => row.album_id && row.name);
        if (rows.some(row => key(row.artist) === key(artist))) break;
      }
    } catch (error) {
      if (prior?.deezer_album_id) {
        return { deezer_album_id: prior.deezer_album_id, deezer_artist_id: prior.deezer_artist_id ?? '', cover_url: prior.cover_url ?? '', stale: true };
      }
      throw error;
    }
    const exact = rows.find(row => albumKey(row.artist, row.name) === albumKey(artist, title));
    await this.db.query(
      'INSERT INTO ' + this.db.table('discover_spotify_album_matches') +
      ' (spotify_id, deezer_album_id, deezer_artist_id, cover_url, fetched_at) VALUES ($1, $2, $3, $4, now()) ON CONFLICT (spotify_id) DO UPDATE SET deezer_album_id = EXCLUDED.deezer_album_id, deezer_artist_id = EXCLUDED.deezer_artist_id, cover_url = EXCLUDED.cover_url, fetched_at = EXCLUDED.fetched_at',
      [spotifyId, exact?.album_id ?? null, exact?.artist_id ?? null, exact?.cover_url ?? null]);
    return exact ? { deezer_album_id: exact.album_id, deezer_artist_id: exact.artist_id, cover_url: exact.cover_url } : null;
  }

  private matchedItem(item: Row, match: Row | null): Row {
    const keyValue = albumKey(item.artist, item.name);
    if (!match) return { ...item, source: 'spotify', key: keyValue };
    const id = str(match.deezer_album_id);
    return { name: item.name, artist: item.artist, year: item.year || '', cover_url: match.cover_url || item.cover_url || '',
      source: 'deezer', deezer_album_id: id, deezer_artist_id: match.deezer_artist_id || '',
      url: 'https://www.deezer.com/album/' + id, key: keyValue, reason: item.reason, because: item.because };
  }

  private async readDeezer(url: string): Promise<Row> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.deezer.com') throw new Error('Unexpected Deezer URL');
    const response = await this.fetcher(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error('Deezer returned HTTP ' + response.status);
    const payload = obj(await response.json());
    if (payload.error) throw new Error(str(obj(payload.error).message) || 'Deezer request failed');
    return payload;
  }

  private async search(query: string): Promise<SearchResults> {
    const token = await this.anonymousToken();
    const response = await this.fetcher(PARTNER_API + '?' + new URLSearchParams({
      operationName: 'searchSuggestions',
      variables: JSON.stringify({ query, limit: 20, numberOfTopResults: 20, offset: 0, includeAuthors: false }),
      extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: SEARCH_HASH } }),
    }), { headers: { authorization: `Bearer ${token}`, 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36', 'app-platform': 'WebPlayer' }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Spotify search returned HTTP ${response.status}`);
    const body = obj(await response.json());
    if (arr(body.errors).length) throw new Error('Spotify search GraphQL error');
    const searchV2 = obj(obj(body.data).searchV2);
    const topResults = obj(searchV2.topResultsV2);
    const items = arr(topResults.itemsV2);
    return parseResults(items);
  }

  private async anonymousToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expires) return this.token.value;
    const response = await this.fetcher(`https://open.spotify.com/embed/artist/${TOKEN_ARTIST}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36', 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Spotify token page returned HTTP ${response.status}`);
    const html = await response.text();
    const match = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) throw new Error('Spotify anonymous token payload was not found');
    const payload = obj(JSON.parse(match[1]!));
    const session = obj(obj(obj(obj(obj(payload.props).pageProps).state).settings).session);
    const token = str(session.accessToken);
    if (!token) throw new Error('Spotify anonymous token was missing');
    const expiry = Number(session.accessTokenExpirationTimestampMs);
    this.token = { value: token, expires: Number.isFinite(expiry) ? expiry - 60_000 : Date.now() + 300_000 };
    return token;
  }
}
