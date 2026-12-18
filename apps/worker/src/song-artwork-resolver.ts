import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  cleanSongTitle,
  resolveSpotifyTrack,
} from '@yimsta/domain';
import {
  isValidArtworkUrl,
  parseArtists,
  validateAndCanonicalizeYouTubeUrl,
  validateSpotifyUrl,
} from '@yimsta/shared';
import { fetchArtworkSafely, validateArtworkImageBuffer } from './safe-artwork-fetch.js';

export const SONG_ARTWORK_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SongArtworkCandidateInput {
  title: string;
  artist: string;
  artists?: string[] | null;
  album?: string | null;
  spotifyUrl?: string | null;
  spotifyId?: string | null;
  youtubeUrl?: string | null;
  artworkUrl?: string | null;
}

export interface ResolvedSongArtwork {
  buffer: Buffer;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  source: string;
  sourceUrl?: string;
  fromCache?: boolean;
}

export interface SongArtworkResolverDeps {
  cacheDir?: string;
  cacheTtlMs?: number;
  now?: () => Date;
  fetchFn?: typeof fetch;
  fetchArtworkFn?: (url: string, signal?: AbortSignal) => Promise<{ buffer: Buffer; mime?: string } | null>;
  retryDelayMs?: number;
  fanartTvApiKey?: string;
  fanartTvClientKey?: string;
  audioDbApiKey?: string;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error('Artwork resolution aborted'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Artwork resolution aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isYouTubeThumbnailArtworkUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'i.ytimg.com' || host.endsWith('.ytimg.com') ||
      host === 'img.youtube.com' || host.endsWith('.img.youtube.com') ||
      host === 'yt3.ggpht.com' || host.endsWith('.yt3.ggpht.com');
  } catch {
    return false;
  }
}

const SIGNIFICANT_VERSION_TOKENS = [
  'remix',
  'acoustic',
  'live',
  'instrumental',
  'karaoke',
  'backing',
  'acapella',
  'acappella',
  'vocals',
  'vocal',
  'sped up',
  'slowed',
  'reverb',
  'cover',
  'tribute',
  'demo',
  'unplugged',
  'orchestral',
  'mashup',
  'nightcore',
  'mix',
] as const;

function foldUnicode(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035']/g, '')
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036"]/g, '');
}

function stripBenignTitleEditions(raw: string): string {
  let title = cleanSongTitle(raw || '');
  // Repeatedly strip trailing or parenthetical benign edition / featuring tags
  // while preserving substantive variants like Remix / Live / Acoustic / Karaoke.
  let prev = '';
  while (title !== prev) {
    prev = title;
    title = title
      .replace(/\s*[\(\[]\s*(?:feat(?:uring)?\.?|ft\.?|with)\s+[^\)\]]+[\)\]]/gi, ' ')
      .replace(
        /\s*[\(\[]\s*(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|deluxe(?:\s+edition)?|expanded(?:\s+edition)?|anniversary(?:\s+edition)?|extra\s+festive(?:\s+edition)?|festive(?:\s+edition)?|holiday\s+version|christmas\s+version|holiday(?:\s+edition)?|explicit|clean|album\s+version|single\s+version|radio\s+edit|original\s+mix|mono|stereo)\s*[\)\]]/gi,
        ' ',
      )
      .replace(
        /\s*[-–—]\s*(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|deluxe(?:\s+edition)?|expanded(?:\s+edition)?|extra\s+festive(?:\s+edition)?|festive(?:\s+edition)?|holiday\s+version|christmas\s+version|single\s+version|album\s+version|radio\s+edit|explicit|clean)\s*$/gi,
        '',
      )
      .replace(/\s+(?:feat(?:uring)?\.?|ft\.?)\s+[^()\[\]\-–—]+$/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return title;
}

function sanitizeCandidateTitle(title: string, artist?: string | null): string {
  let clean = stripBenignTitleEditions(title);
  if (artist) {
    const normArtist = artist.trim();
    if (normArtist) {
      const escaped = normArtist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const prefixRegex = new RegExp(`^${escaped}\\s*[-–—:]\\s*`, 'i');
      clean = clean.replace(prefixRegex, '');
    }
  }
  return clean.trim();
}

function prepareInput(input: SongArtworkCandidateInput): SongArtworkCandidateInput {
  const sanitized = sanitizeCandidateTitle(input.title, input.artist);
  return {
    ...input,
    title: sanitized || input.title,
  };
}

function extractSignificantVariants(raw: string): string[] {
  const folded = foldUnicode(raw).replace(/[^\p{L}\p{N}\s]+/gu, ' ');
  const found = new Set<string>();
  for (const token of SIGNIFICANT_VERSION_TOKENS) {
    const escaped = token.replace(/\s+/g, '\\s+');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(folded)) {
      // Avoid confusing "(Original Mix)" or "Mixtape" — mix only counts as standalone word
      if (token === 'mix' && /\boriginal\s+mix\b/i.test(folded)) continue;
      found.add(token);
    }
  }
  return [...found].sort();
}

function extractFeaturedArtistsFromTitle(raw: string): string[] {
  const featured: string[] = [];
  const regex = /(?:[\(\[]|\s)(?:feat(?:uring)?\.?|ft\.?|with)\s+([^\)\]\-–—]+)/gi;
  for (const match of raw.matchAll(regex)) {
    const segment = match[1]?.trim();
    if (segment) {
      featured.push(...parseArtists(segment));
    }
  }
  return featured;
}

export function normalizeSongArtworkTitle(raw: string): string {
  const stripped = stripBenignTitleEditions(raw);
  return foldUnicode(stripped)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeArtistName(raw: string): string {
  return foldUnicode(raw)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildArtistList(rawArtist?: string | null, rawArtists?: string[] | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (value?: string | null) => {
    if (!value) return;
    const norm = normalizeArtistName(value);
    if (!norm || norm === 'unknown artist' || seen.has(norm)) return;
    seen.add(norm);
    out.push(norm);
  };
  if (Array.isArray(rawArtists)) {
    for (const a of rawArtists) add(a);
  }
  add(rawArtist);
  for (const n of parseArtists(rawArtist, rawArtists)) add(n);
  return out;
}

function getSearchPrimaryArtist(rawArtist?: string | null, rawArtists?: string[] | null): string {
  const explicit = rawArtists?.find(
    (name) => typeof name === 'string' && name.trim().length > 0 && name.trim().toLocaleLowerCase() !== 'unknown artist',
  )?.trim();
  if (explicit) return explicit;
  const parsed = parseArtists(rawArtist, rawArtists).find(
    (name) => name.trim().length > 0 && name.trim().toLocaleLowerCase() !== 'unknown artist',
  );
  return parsed?.trim() || rawArtist?.trim() || '';
}

/**
 * Strictly validates that a provider result corresponds to the requested song
 * and artist, while handling benign edition suffixes and multi-artist credits.
 */
export function isMatchingTrackCandidate(
  expected: { title: string; artist: string; artists?: string[] | null },
  candidate: { title?: string | null; artist?: string | null; artists?: string[] | null },
): boolean {
  if (!expected.title || !candidate.title) return false;
  const expectedTitle = normalizeSongArtworkTitle(expected.title);
  const candidateTitle = normalizeSongArtworkTitle(candidate.title);
  if (!expectedTitle || !candidateTitle || expectedTitle !== candidateTitle) {
    return false;
  }

  const expectedVariants = extractSignificantVariants(expected.title);
  const candidateVariants = extractSignificantVariants(candidate.title);
  if (
    expectedVariants.length !== candidateVariants.length ||
    expectedVariants.some((v, idx) => candidateVariants[idx] !== v)
  ) {
    return false;
  }

  const expectedArtists = [
    ...buildArtistList(expected.artist, expected.artists),
    ...extractFeaturedArtistsFromTitle(expected.title).map(normalizeArtistName),
  ].filter(Boolean);
  const candidateArtists = [
    ...buildArtistList(candidate.artist, candidate.artists),
    ...extractFeaturedArtistsFromTitle(candidate.title).map(normalizeArtistName),
  ].filter(Boolean);

  if (expectedArtists.length === 0 || candidateArtists.length === 0) {
    return false;
  }

  const expectedSet = new Set(expectedArtists);
  const candidatePrimary = candidateArtists[0];
  const expectedPrimary = expectedArtists[0];

  if (!expectedSet.has(candidatePrimary)) {
    return false;
  }

  const candidateSet = new Set(candidateArtists);
  if (!candidateSet.has(expectedPrimary)) {
    return expectedArtists.some((a) => candidateSet.has(a));
  }

  return true;
}

interface CacheEntryMetadata {
  key: string;
  title: string;
  artist: string;
  album?: string | null;
  source: string;
  sourceUrl?: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  imageFilename: string;
  cachedAt: string;
}

export class SongArtworkResolver {
  private readonly cacheTtlMs: number;
  private readonly now: () => Date;
  private readonly fetchFn: typeof fetch;
  private readonly retryDelayMs: number;

  constructor(private readonly deps: SongArtworkResolverDeps = {}) {
    this.cacheTtlMs = deps.cacheTtlMs ?? SONG_ARTWORK_CACHE_TTL_MS;
    this.now = deps.now ?? (() => new Date());
    this.fetchFn = deps.fetchFn ?? fetch;
    this.retryDelayMs = deps.retryDelayMs ?? (process.env.NODE_ENV === 'test' ? 10 : 250);
  }

  private get cacheBaseDir(): string | null {
    return this.deps.cacheDir ? path.join(this.deps.cacheDir, 'song-artwork') : null;
  }

  private computeCacheKey(rawInput: SongArtworkCandidateInput): string {
    const input = prepareInput(rawInput);
    const normTitle = normalizeSongArtworkTitle(input.title);
    const variants = extractSignificantVariants(input.title).join(',');
    const primaryArtist = buildArtistList(input.artist, input.artists)[0] || normalizeArtistName(input.artist);
    const normAlbum = normalizeSongArtworkTitle(input.album ?? '');
    const canonical = `${primaryArtist}::${normTitle}::${variants}::${normAlbum}`;
    return crypto.createHash('sha256').update(canonical).digest('hex');
  }

  private async readCachedArtwork(
    rawInput: SongArtworkCandidateInput,
  ): Promise<ResolvedSongArtwork | null> {
    const baseDir = this.cacheBaseDir;
    if (!baseDir) return null;

    const input = prepareInput(rawInput);
    const key = this.computeCacheKey(input);
    const metaPath = path.join(baseDir, `${key}.json`);
    try {
      const rawMeta = await fs.readFile(metaPath, 'utf8');
      const meta = JSON.parse(rawMeta) as CacheEntryMetadata;
      const cachedAtMs = Date.parse(meta.cachedAt);
      if (!Number.isFinite(cachedAtMs)) return null;
      if (this.now().getTime() - cachedAtMs >= this.cacheTtlMs) {
        return null;
      }
      if (!isMatchingTrackCandidate(input, { title: meta.title, artist: meta.artist })) {
        return null;
      }
      const expectedAlbum = normalizeSongArtworkTitle(input.album ?? '');
      const cachedAlbum = normalizeSongArtworkTitle(meta.album ?? '');
      if (expectedAlbum && expectedAlbum !== cachedAlbum) return null;

      const imagePath = path.join(baseDir, path.basename(meta.imageFilename));
      if (!fsSync.existsSync(imagePath)) return null;
      const rawImage = await fs.readFile(imagePath);
      const validated = await validateArtworkImageBuffer(rawImage);
      if (!validated) return null;

      return {
        buffer: validated.buffer,
        mime: validated.mime,
        source: isYouTubeThumbnailArtworkUrl(meta.sourceUrl)
          ? `youtube-cached-${meta.source || 'artwork'}`
          : meta.source || 'cache',
        sourceUrl: meta.sourceUrl,
        fromCache: true,
      };
    } catch {
      return null;
    }
  }

  private async writeCachedArtwork(
    rawInput: SongArtworkCandidateInput,
    resolved: ResolvedSongArtwork,
  ): Promise<void> {
    const baseDir = this.cacheBaseDir;
    if (!baseDir) return;

    const input = prepareInput(rawInput);
    const key = this.computeCacheKey(input);
    const ext = resolved.mime === 'image/png' ? 'png' : resolved.mime === 'image/webp' ? 'webp' : 'jpg';
    const imageFilename = `${key}.${ext}`;
    const imagePath = path.join(baseDir, imageFilename);
    const metaPath = path.join(baseDir, `${key}.json`);
    const token = crypto.randomUUID().slice(0, 8);
    const tmpImagePath = path.join(baseDir, `.tmp_${key}_${token}.${ext}`);
    const tmpMetaPath = path.join(baseDir, `.tmp_${key}_${token}.json`);

    try {
      await fs.mkdir(baseDir, { recursive: true });
      await fs.writeFile(tmpImagePath, resolved.buffer);
      await fs.rename(tmpImagePath, imagePath);

      const meta: CacheEntryMetadata = {
        key,
        title: input.title,
        artist: input.artist,
        album: input.album ?? null,
        source: resolved.source,
        sourceUrl: resolved.sourceUrl,
        mime: resolved.mime,
        imageFilename,
        cachedAt: this.now().toISOString(),
      };
      await fs.writeFile(tmpMetaPath, JSON.stringify(meta), 'utf8');
      await fs.rename(tmpMetaPath, metaPath);
    } catch {
      await fs.rm(tmpImagePath, { force: true }).catch(() => {});
      await fs.rm(tmpMetaPath, { force: true }).catch(() => {});
    }
  }

  private async fetchJsonWithRetry<T>(
    url: string,
    init: RequestInit = {},
    signal?: AbortSignal,
    maxAttempts = 3,
  ): Promise<T | null> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal?.aborted) return null;
      try {
        const timeoutSignal = AbortSignal.timeout(8_000);
        const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
        const response = await this.fetchFn(url, {
          ...init,
          headers: {
            accept: 'application/json',
            'user-agent': 'Yimzo/1.0 (https://github.com/azn106/Yimzo)',
            ...(init.headers ?? {}),
          },
          signal: combinedSignal,
        });

        if (response.status === 404 || response.status === 400 || response.status === 401 || response.status === 403) {
          return null;
        }
        if (!response.ok) {
          if (attempt + 1 < maxAttempts) {
            await sleepWithSignal(this.retryDelayMs * (attempt + 1), signal);
            continue;
          }
          return null;
        }
        return (await response.json()) as T;
      } catch {
        if (attempt + 1 < maxAttempts && !signal?.aborted) {
          await new Promise((r) => setTimeout(r, this.retryDelayMs * (attempt + 1)));
          continue;
        }
        return null;
      }
    }
    return null;
  }

  private async fetchValidatedImageFromUrl(
    artworkUrl?: string | null,
    signal?: AbortSignal,
  ): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
    if (!artworkUrl || !isValidArtworkUrl(artworkUrl)) return null;
    if (signal?.aborted) throw new Error('Artwork resolution aborted');
    const raw = this.deps.fetchArtworkFn
      ? await this.deps.fetchArtworkFn(artworkUrl, signal)
      : await fetchArtworkSafely(artworkUrl, { retryDelayMs: this.retryDelayMs, signal });
    if (!raw?.buffer?.length) return null;
    return validateArtworkImageBuffer(raw.buffer);
  }

  private async tryUrl(
    url: string | null | undefined,
    source: string,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    if (!url) return null;
    const img = await this.fetchValidatedImageFromUrl(url, signal);
    if (!img) return null;
    return {
      buffer: img.buffer,
      mime: img.mime,
      source,
      sourceUrl: url,
    };
  }

  private async trySpotifyLookup(
    input: SongArtworkCandidateInput,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    let spotifyId = input.spotifyId?.trim() || undefined;
    let canonicalUrl: string | undefined;

    if (input.spotifyUrl) {
      const checked = validateSpotifyUrl(input.spotifyUrl);
      if (checked.valid && checked.type === 'track' && checked.id) {
        spotifyId = spotifyId || checked.id;
        canonicalUrl = checked.canonicalUrl;
      }
    }
    if (!canonicalUrl && spotifyId) {
      canonicalUrl = `https://open.spotify.com/track/${spotifyId}`;
    }
    if (!spotifyId && !canonicalUrl) return null;

    if (canonicalUrl) {
      const oembed = await this.fetchJsonWithRetry<{ thumbnail_url?: unknown }>(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
        {},
        signal,
        2,
      );
      if (typeof oembed?.thumbnail_url === 'string') {
        const hit = await this.tryUrl(oembed.thumbnail_url, 'spotify-oembed', signal);
        if (hit) return hit;
      }
    }

    if (spotifyId) {
      try {
        const entity = await resolveSpotifyTrack(spotifyId, this.fetchFn);
        const candidateArt = entity.tracks[0]?.artworkUrl ?? entity.artworkUrl;
        if (candidateArt) {
          const hit = await this.tryUrl(candidateArt, 'spotify-embed', signal);
          if (hit) return hit;
        }
      } catch {
        // Continue to next provider
      }
    }

    return null;
  }

  private async tryYouTubeThumbnails(
    youtubeUrl?: string | null,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    if (!youtubeUrl) return null;
    const youtube = validateAndCanonicalizeYouTubeUrl(youtubeUrl, { allowPlaylist: false });
    if (!youtube.valid || !youtube.videoId || !youtube.canonicalUrl) return null;

    const oembed = await this.fetchJsonWithRetry<{ thumbnail_url?: unknown }>(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(youtube.canonicalUrl)}&format=json`,
      {},
      signal,
      2,
    );
    if (typeof oembed?.thumbnail_url === 'string') {
      const hit = await this.tryUrl(oembed.thumbnail_url, 'youtube-oembed', signal);
      if (hit) return hit;
    }

    for (const quality of ['maxresdefault', 'sddefault', 'hqdefault', 'mqdefault']) {
      const candidateUrl = `https://i.ytimg.com/vi/${youtube.videoId}/${quality}.jpg`;
      const hit = await this.tryUrl(candidateUrl, `youtube-${quality}`, signal);
      if (hit) return hit;
    }

    return null;
  }

  private async tryDeezer(
    input: SongArtworkCandidateInput,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    const primaryArtist = getSearchPrimaryArtist(input.artist, input.artists);
    const terms = Array.from(
      new Set([
        `${primaryArtist} ${input.title}`.trim(),
        `${input.artist} ${input.title}`.trim(),
      ]),
    ).filter(Boolean);

    for (const term of terms) {
      const payload = await this.fetchJsonWithRetry<{
        data?: Array<{
          title?: string;
          artist?: { name?: string };
          contributors?: Array<{ name?: string }>;
          album?: {
            cover_xl?: string;
            cover_big?: string;
            cover_medium?: string;
          };
        }>;
      }>(
        `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=10`,
        {},
        signal,
      );

      for (const item of payload?.data ?? []) {
        const candArtists = [
          item.artist?.name,
          ...(item.contributors?.map((c) => c.name) ?? []),
        ].filter((n): n is string => typeof n === 'string' && n.trim().length > 0);
        if (
          !isMatchingTrackCandidate(input, {
            title: item.title,
            artist: item.artist?.name,
            artists: candArtists,
          })
        ) {
          continue;
        }
        const coverUrls = [
          item.album?.cover_xl,
          item.album?.cover_big,
          item.album?.cover_medium,
        ].filter((u): u is string => typeof u === 'string' && u.length > 0);
        for (const coverUrl of coverUrls) {
          const hit = await this.tryUrl(coverUrl, 'deezer', signal);
          if (hit) return hit;
        }
      }
    }

    return null;
  }

  private async tryItunes(
    input: SongArtworkCandidateInput,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    const primaryArtist = getSearchPrimaryArtist(input.artist, input.artists);
    const queries = Array.from(
      new Set([
        `${primaryArtist} ${stripBenignTitleEditions(input.title)}`.trim(),
        `${input.artist} ${input.title}`.trim(),
      ]),
    ).filter(Boolean);

    for (const term of queries) {
      const payload = await this.fetchJsonWithRetry<{
        results?: Array<{
          trackName?: string;
          artistName?: string;
          artworkUrl100?: string;
        }>;
      }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=15`,
        {},
        signal,
      );

      for (const item of payload?.results ?? []) {
        if (
          !isMatchingTrackCandidate(input, {
            title: item.trackName,
            artist: item.artistName,
          })
        ) {
          continue;
        }
        if (typeof item.artworkUrl100 !== 'string' || !item.artworkUrl100.trim()) continue;
        const hiResUrl = item.artworkUrl100.replace(/\d+x\d+bb(?=\.)/i, '600x600bb');
        const hiHit = await this.tryUrl(hiResUrl, 'itunes', signal);
        if (hiHit) return hiHit;
        if (hiResUrl !== item.artworkUrl100) {
          const baseHit = await this.tryUrl(item.artworkUrl100, 'itunes', signal);
          if (baseHit) return baseHit;
        }
      }
    }

    return null;
  }

  private async tryMusicBrainzAndCoverArt(
    input: SongArtworkCandidateInput,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    const primaryArtist = getSearchPrimaryArtist(input.artist, input.artists);
    const cleanTitle = stripBenignTitleEditions(input.title).replace(/"/g, '');
    const cleanArtist = primaryArtist.replace(/"/g, '');
    if (!cleanTitle || !cleanArtist) return null;

    const query = `recording:"${cleanTitle}" AND artist:"${cleanArtist}"`;
    const payload = await this.fetchJsonWithRetry<{
      recordings?: Array<{
        title?: string;
        'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
        releases?: Array<{
          id?: string;
          'release-group'?: { id?: string };
        }>;
      }>;
    }>(
      `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(query)}&fmt=json&limit=5`,
      {},
      signal,
    );

    const releaseGroupIds = new Set<string>();
    for (const rec of payload?.recordings ?? []) {
      const creditNames = (rec['artist-credit'] ?? [])
        .map((c) => c.name || c.artist?.name)
        .filter((n): n is string => Boolean(n && n.trim()));
      if (
        !isMatchingTrackCandidate(input, {
          title: rec.title,
          artist: creditNames[0],
          artists: creditNames,
        })
      ) {
        continue;
      }

      for (const rel of rec.releases ?? []) {
        if (rel['release-group']?.id) {
          releaseGroupIds.add(rel['release-group'].id);
        }
        if (rel.id) {
          for (const variant of ['front-500', 'front']) {
            const caaUrl = `https://coverartarchive.org/release/${encodeURIComponent(rel.id)}/${variant}`;
            const hit = await this.tryUrl(caaUrl, 'coverartarchive', signal);
            if (hit) return hit;
          }
        }
      }
    }

    for (const rgId of releaseGroupIds) {
      const rgUrl = `https://coverartarchive.org/release-group/${encodeURIComponent(rgId)}/front-500`;
      const hit = await this.tryUrl(rgUrl, 'coverartarchive-group', signal);
      if (hit) return hit;

      if (this.deps.fanartTvApiKey) {
        const headers: Record<string, string> = {};
        if (this.deps.fanartTvClientKey) {
          headers['client-key'] = this.deps.fanartTvClientKey;
        }
        const fanartUrl = `https://webservice.fanart.tv/v3/music/albums/${encodeURIComponent(rgId)}?api_key=${encodeURIComponent(this.deps.fanartTvApiKey)}`;
        const fanart = await this.fetchJsonWithRetry<{
          albums?: Record<string, { albumcover?: Array<{ url?: string }> }>;
        }>(fanartUrl, { headers }, signal);
        const covers = fanart?.albums?.[rgId]?.albumcover ?? [];
        for (const cover of covers) {
          const fanartHit = await this.tryUrl(cover.url, 'fanarttv', signal);
          if (fanartHit) return fanartHit;
        }
      }
    }

    return null;
  }

  private async tryAudioDb(
    input: SongArtworkCandidateInput,
    signal?: AbortSignal,
  ): Promise<ResolvedSongArtwork | null> {
    const apiKey = this.deps.audioDbApiKey?.trim();
    if (!apiKey) return null;

    const primaryArtist = getSearchPrimaryArtist(input.artist, input.artists);
    const cleanTitle = stripBenignTitleEditions(input.title);
    const payload = await this.fetchJsonWithRetry<{
      track?: Array<{
        strTrack?: string;
        strArtist?: string;
        strTrackThumb?: string;
      }> | null;
    }>(
      `https://www.theaudiodb.com/api/v1/json/${encodeURIComponent(apiKey)}/searchtrack.php?s=${encodeURIComponent(primaryArtist)}&t=${encodeURIComponent(cleanTitle)}`,
      {},
      signal,
    );

    for (const item of payload?.track ?? []) {
      if (
        !isMatchingTrackCandidate(input, {
          title: item.strTrack,
          artist: item.strArtist,
        })
      ) {
        continue;
      }
      const hit = await this.tryUrl(item.strTrackThumb, 'theaudiodb', signal);
      if (hit) return hit;
    }

    return null;
  }

  async resolve(
    rawInput: SongArtworkCandidateInput,
    options?: {
      signal?: AbortSignal;
      bypassCache?: boolean;
    },
  ): Promise<ResolvedSongArtwork | null> {
    const input = prepareInput(rawInput);
    let cachedYouTubeFallback: ResolvedSongArtwork | null = null;
    if (!options?.bypassCache) {
      const cached = await this.readCachedArtwork(input);
      if (cached && !cached.source.startsWith('youtube')) return cached;
      cachedYouTubeFallback = cached;
    }

    const suppliedArtworkIsYouTube = isYouTubeThumbnailArtworkUrl(input.artworkUrl);
    const canonicalProviders: Array<() => Promise<ResolvedSongArtwork | null>> = [
      () => this.tryUrl(suppliedArtworkIsYouTube ? null : input.artworkUrl, 'supplied-url', options?.signal),
      () => this.trySpotifyLookup(input, options?.signal),
      () => this.tryItunes(input, options?.signal),
      () => this.tryMusicBrainzAndCoverArt(input, options?.signal),
      () => this.tryAudioDb(input, options?.signal),
      // Deezer is a metadata fallback: prefer supplied/Spotify/other canonical artwork first.
      () => this.tryDeezer(input, options?.signal),
    ];
    const videoProviders: Array<() => Promise<ResolvedSongArtwork | null>> = [
      () => this.tryUrl(suppliedArtworkIsYouTube ? input.artworkUrl : null, 'youtube-supplied-url', options?.signal),
      () => this.tryYouTubeThumbnails(input.youtubeUrl, options?.signal),
    ];

    for (const provider of canonicalProviders) {
      if (options?.signal?.aborted) throw new Error('Artwork resolution aborted');
      try {
        const result = await provider();
        if (options?.signal?.aborted) throw new Error('Artwork resolution aborted');
        if (result) {
          await this.writeCachedArtwork(input, result);
          return result;
        }
      } catch {
        if (options?.signal?.aborted) throw new Error('Artwork resolution aborted');
        // Continue through canonical metadata providers.
      }
    }

    if (cachedYouTubeFallback) return cachedYouTubeFallback;

    for (const provider of videoProviders) {
      if (options?.signal?.aborted) throw new Error('Artwork resolution aborted');
      try {
        const result = await provider();
        if (options?.signal?.aborted) throw new Error('Artwork resolution aborted');
        if (result) {
          await this.writeCachedArtwork(input, result);
          return result;
        }
      } catch {
        if (options?.signal?.aborted) throw new Error('Artwork resolution aborted');
        // Video thumbnails are the final artwork fallback.
      }
    }
    return null;
  }
}
