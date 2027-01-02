import { Injectable } from '@nestjs/common';
import { YimzoDatabase } from '../database/yimzo-database.service.js';

type Row = Record<string, unknown>;
type Seed = { key: string; name: string; weight: number };
type RelatedCache = { deezer_id: string; related: Row[] };

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SEEDS = 15;
const RELATED_PER_SEED = 20;
const RESULT_LIMIT = 48;
const DEEZER_WORKERS = 4;
const DEEZER_NO_PICTURE_HASH = 'd41d8cd98f00b204e9800998ecf8427e';

function text(value: unknown): string { return value == null ? '' : String(value).trim(); }
function object(value: unknown): Row { return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}; }
function artistKey(value: unknown): string {
  return text(value).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/^\.+|\.+$/g, '').replace(/\s+/g, ' ').toLowerCase();
}
async function mapLimit<T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await task(items[index]!, index);
    }
  }));
  return results;
}
function count(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

@Injectable()
export class DiscoverRecommendationsService {
  constructor(private readonly db: YimzoDatabase, private readonly fetcher: typeof fetch = fetch) {}

  async recommend(userId: string, libraryInput: unknown): Promise<{ artists: Row[]; seeds: string[]; partial: boolean }> {
    if (!Array.isArray(libraryInput)) throw new Error('library is required');
    const library = libraryInput.filter((item): item is Row => Boolean(item) && typeof item === 'object' && !Array.isArray(item));
    const listens = await this.db.query<{ name: string; plays: number; last_played: Date }>(
      `SELECT name, plays, last_played FROM ${this.db.table('discover_artist_listens')} WHERE user_id = $1`,
      [userId],
    );
    const now = Date.now();
    const plays = new Map<string, number>();
    for (const row of listens.rows) {
      const key = artistKey(row.name);
      const last = new Date(row.last_played).getTime();
      const ageDays = Number.isFinite(last) ? Math.max(0, (now - last) / 86_400_000) : 0;
      const faded = count(row.plays) * Math.pow(0.5, ageDays / 45);
      plays.set(key, (plays.get(key) ?? 0) + faded);
    }

    const weights = new Map<string, { name: string; weight: number }>();
    for (const item of library) {
      const name = text(item.name);
      const key = artistKey(name);
      if (!key) continue;
      const weight = Math.log1p(count(item.tracks)) +
        1.5 * Math.log1p(count(item.liked)) +
        2 * Math.log1p(plays.get(key) ?? 0);
      if (weight <= 0) continue;
      const old = weights.get(key);
      weights.set(key, { name: old?.name ?? name, weight: (old?.weight ?? 0) + weight });
    }
    const seeds: Seed[] = [...weights.entries()]
      .sort((a, b) => b[1].weight - a[1].weight || a[1].name.toLowerCase().localeCompare(b[1].name.toLowerCase()))
      .slice(0, MAX_SEEDS)
      .map(([key, value]) => ({ key, name: value.name, weight: value.weight }));
    if (!seeds.length) return { artists: [], seeds: [], partial: false };

    const blocked = await this.db.query<{ artist_key: string }>(
      `SELECT artist_key FROM ${this.db.table('discover_blocked_artists')} WHERE user_id = $1`,
      [userId],
    );
    const exclude = new Set([...library.map(item => artistKey(item.name)), ...blocked.rows.map(row => row.artist_key), ...seeds.map(seed => seed.key)]);
    exclude.delete('');

    const results = await mapLimit(seeds, DEEZER_WORKERS, seed => this.relatedFor(seed));
    const found = new Map<string, Row & { score: number; _by: Record<string, number> }>();
    let partial = false;
    for (let i = 0; i < seeds.length; i += 1) {
      const seed = seeds[i]!;
      const result = results[i]!;
      partial ||= result.failed;
      result.related.slice(0, RELATED_PER_SEED).forEach((artist, position) => {
        const key = artistKey(artist.name);
        if (!key || exclude.has(key)) return;
        const points = seed.weight / (1 + 0.15 * position);
        let entry = found.get(key);
        if (!entry) {
          entry = {
            name: text(artist.name),
            deezer_id: text(artist.deezer_id),
            picture_url: text(artist.picture_url),
            fans: count(artist.fans),
            score: 0,
            _by: {},
          };
          found.set(key, entry);
        }
        entry.score += points;
        entry._by[seed.name] = (entry._by[seed.name] ?? 0) + points;
      });
    }
    const artists = [...found.values()]
      .sort((a, b) => b.score - a.score || count(b.fans) - count(a.fans) || text(a.name).toLowerCase().localeCompare(text(b.name).toLowerCase()))
      .slice(0, RESULT_LIMIT)
      .map(({ _by, ...artist }) => ({
        ...artist,
        score: Math.round(artist.score * 1000) / 1000,
        because: Object.entries(_by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name),
      }));
    return { artists, seeds: seeds.map(seed => seed.name), partial };
  }

  private async relatedFor(seed: Seed): Promise<{ related: Row[]; failed: boolean }> {
    const cached = await this.db.query<{ payload: RelatedCache; fetched_at: Date }>(
      `SELECT payload, fetched_at FROM ${this.db.table('discover_deezer_artist_cache')} WHERE artist_key = $1`,
      [seed.key],
    );
    const prior = cached.rows[0];
    if (prior && Date.now() - new Date(prior.fetched_at).getTime() < TTL_MS) {
      return { related: Array.isArray(prior.payload.related) ? prior.payload.related : [], failed: false };
    }
    try {
      const search = await this.read(`https://api.deezer.com/search/artist?q=${encodeURIComponent(seed.name)}&limit=25`);
      const wanted = artistKey(seed.name);
      const exact = (Array.isArray(search.data) ? search.data : [])
        .map(raw => object(raw))
        .filter(row => artistKey(row.name) === wanted && row.id != null)
        .sort((a, b) => count(b.nb_fan) - count(a.nb_fan));
      const artist = exact[0];
      if (!artist || artist.id == null) {
        await this.saveCache(seed.key, { deezer_id: '', related: [] });
        return { related: [], failed: false };
      }
      const id = String(artist.id);
      const relatedPage = await this.read(`https://api.deezer.com/artist/${encodeURIComponent(id)}/related?limit=${RELATED_PER_SEED}`);
      const related = (Array.isArray(relatedPage.data) ? relatedPage.data : [])
        .map(raw => object(raw))
        .filter(row => row.id != null && text(row.name))
        .map(row => ({
          name: text(row.name), deezer_id: String(row.id),
          picture_url: [row.picture_big, row.picture_xl, row.picture_medium, row.picture_small].map(text).find(url => url && !url.includes(DEEZER_NO_PICTURE_HASH)) ?? '',
          fans: count(row.nb_fan),
        }));
      await this.saveCache(seed.key, { deezer_id: id, related });
      return { related, failed: false };
    } catch {
      return { related: prior && Array.isArray(prior.payload.related) ? prior.payload.related : [], failed: true };
    }
  }

  private async saveCache(key: string, payload: RelatedCache): Promise<void> {
    await this.db.query(
      `INSERT INTO ${this.db.table('discover_deezer_artist_cache')} (artist_key, payload, fetched_at, expires_at)
       VALUES ($1, $2::jsonb, now(), now() + interval '7 days')
       ON CONFLICT (artist_key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at, expires_at = EXCLUDED.expires_at`,
      [key, JSON.stringify(payload)],
    );
  }

  private async read(url: string): Promise<Row> {
    const response = await this.fetcher(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Deezer returned HTTP ${response.status}`);
    const body: unknown = await response.json();
    const payload = object(body);
    if (payload.error) throw new Error(text(object(payload.error).message) || 'Deezer request failed');
    return payload;
  }
}
