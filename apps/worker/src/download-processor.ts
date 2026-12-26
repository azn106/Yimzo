import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { YimstaLogger } from '@yimsta/config';
import {
  DownloadTrackFailedPayload,
  DownloadTrackProcessingPayload,
  getEnabledDownloadSourceIds,
  MediaTrackReadyPayload,
  OUTBOX_REDIS_CHANNEL,
  type DownloadSourcesSettings,
  type SongSeparationUpdatedPayload,
} from '@yimsta/contracts';
import {
  DownloadTrackJobRecord,
  type MediaVariant,
  ReplacementJobRecord,
  type SeparationStatus,
  type SongRecord,
  createOutboxEnvelope,
} from '@yimsta/db';
import {
  type ActivatedMediaResult,
  CatalogRepositoryPort,
  CatalogService,
  LyricsService,
  MediaAssetStorage,
  type Mp3TagPayload,
  PipelineRepositoryPort,
  StaleReplacementError,
  detectValidatedImageFormat,
  extractPlainLyricsText,
  formatArtistsForTag,
  matchSpotifyTrackToYouTube,
  type YouTubeCandidate,
  normalizeArtistList,
  normalizeSongTitle,
  resolvePrimaryArtistName,
  resolveReplacementDownloadFormat,
  resolveReplacementTargetDir,
  resolveTrackLibraryPaths,
  readMp3Metadata,
  sanitizeMediaFilename,
  validateOriginalRecordingFile,
  verifyImageBufferDecodable,
  verifyValidMp3File,
  writeMp3Tags,
  YouTubeCookieStore,
  noteYouTubeYtDlpMessage,
} from '@yimsta/domain';
import { validateAndCanonicalizeYouTubeUrl, validateDownloadSourceUrl } from '@yimsta/shared';
import { validateArtworkImageBuffer } from './safe-artwork-fetch.js';
import { SongArtworkResolver, type ResolvedSongArtwork } from './song-artwork-resolver.js';
import { SlskdClient } from './slskd-client.js';
import { searchSlskdCandidates, type SlskdSearchSelection, type SlskdSearchSettings } from './slskd-search-orchestrator.js';
import { giveUpOnSlskdCandidate, waitForSlskdFile } from './slskd-transfer.js';
import { verifySlskdDownloadedAudioMetadata, type SlskdAudioMetadata } from './slskd-tag-verification.js';
import { parseSlskdAudioMetadataJson } from './slskd-audio-metadata.js';
import { AudioEngineClient, CancellationNotConfirmedError } from './audio-engine-client.js';

export interface ExplicitDownloadSource {
  provider: 'youtube_music' | 'youtube' | 'soundcloud' | 'soulseek' | 'deemix' | null;
  url: string | null;
}

/**
 * Resolve a persisted provider identity without ever treating one provider's
 * URL as another provider's input. YouTube and SoundCloud accept direct source URLs.
 * Soulseek is query-based and selected through provider order; Deemix remains fail-closed.
 */
export function resolveExplicitDownloadSource(
  track: Pick<DownloadTrackJobRecord, 'sourceUrl' | 'sourceProvider' | 'youtubeUrl'>,
): ExplicitDownloadSource {
  const hasSourceUrl = Boolean(track.sourceUrl?.trim());
  const hasSourceProvider = Boolean(track.sourceProvider);
  if (hasSourceUrl !== hasSourceProvider) {
    throw new Error('Persisted download source URL and provider must be supplied together');
  }

  if (!hasSourceUrl || !track.sourceProvider) {
    return { provider: null, url: track.youtubeUrl ?? null };
  }

  const supportedProviders = ['youtube_music', 'youtube', 'soundcloud', 'soulseek', 'deemix'] as const;
  if (!supportedProviders.includes(track.sourceProvider as (typeof supportedProviders)[number])) {
    throw new Error('Persisted download provider is not supported');
  }
  const provider = track.sourceProvider as (typeof supportedProviders)[number];
  const validation = validateDownloadSourceUrl(provider, track.sourceUrl!);
  if (!validation.valid || !validation.canonicalUrl) {
    throw new Error(validation.error ?? 'Persisted provider source URL is invalid');
  }

  if (provider === 'soulseek') {
    throw new Error('Soulseek is a query-based provider and does not accept direct source URLs; enable it in provider order');
  }
  if (provider === 'deemix') {
    throw new Error('Deemix downloads are not available yet: the provider-specific worker adapter is not implemented');
  }

  if ((provider === 'youtube' || provider === 'youtube_music') && track.youtubeUrl) {
    const legacyValidation = validateAndCanonicalizeYouTubeUrl(track.youtubeUrl, { allowPlaylist: false });
    if (!legacyValidation.valid || legacyValidation.canonicalUrl !== validation.canonicalUrl) {
      throw new Error('Conflicting YouTube source URLs were persisted for this download');
    }
  }

  return { provider, url: validation.canonicalUrl };
}

export function isYouTubeDownloadSource(
  source: 'youtube_music' | 'youtube' | 'soundcloud' | 'soulseek' | null | undefined,
): source is 'youtube_music' | 'youtube' {
  return source === 'youtube_music' || source === 'youtube';
}

export function getImplementedDownloadSourceOrder(
  settings: DownloadSourcesSettings,
  options: { soulseekConfigured?: boolean } = {},
): Array<'youtube_music' | 'youtube' | 'soundcloud' | 'soulseek'> {
  const implementedSources: readonly ('youtube_music' | 'youtube' | 'soundcloud' | 'soulseek')[] = options.soulseekConfigured
    ? ['youtube_music', 'youtube', 'soundcloud', 'soulseek']
    : ['youtube_music', 'youtube', 'soundcloud'];
  return getEnabledDownloadSourceIds(settings, implementedSources).filter(
    (source): source is (typeof implementedSources)[number] =>
      implementedSources.includes(source as (typeof implementedSources)[number]),
  );
}

function terminateSpawnedProcessGroup(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        detached: false,
      });
      killer.unref();
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Ignore already-exited process
      }
    }
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Ignore already-exited process
    }
  }
}

function forceKillSpawnedProcessGroup(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    terminateSpawnedProcessGroup(pid);
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Ignore already-exited process
    }
  }
}

function execProcessGroupCommand(
  bin: string,
  args: string[],
  opts: {
    timeoutMs: number;
    signal?: AbortSignal;
    sigtermGraceMs?: number;
  },
): Promise<{ stdout: string; stderr: string }> {
  if (opts.signal?.aborted) {
    return Promise.reject(new Error('Download aborted'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let aborted = false;
    let timedOut = false;
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (stdout.length < 256_000) {
        stdout += String(chunk);
      }
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < 256_000) {
        stderr += String(chunk);
      }
    });

    const initiateStop = () => {
      if (settled) return;
      terminateSpawnedProcessGroup(child.pid);
      if (!forceKillTimer) {
        forceKillTimer = setTimeout(() => {
          forceKillSpawnedProcessGroup(child.pid);
        }, opts.sigtermGraceMs ?? 1500);
      }
    };

    const onAbort = () => {
      aborted = true;
      initiateStop();
    };

    opts.signal?.addEventListener('abort', onAbort, { once: true });

    timeoutTimer = setTimeout(() => {
      timedOut = true;
      initiateStop();
    }, opts.timeoutMs);

    const cleanupListeners = () => {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      opts.signal?.removeEventListener('abort', onAbort);
    };

    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      reject(err);
    });

    child.once('close', (code, sig) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (aborted || opts.signal?.aborted) {
        reject(new Error('Download aborted'));
        return;
      }
      if (timedOut) {
        reject(Object.assign(new Error(`yt-dlp timed out after ${opts.timeoutMs}ms`), { stderr }));
        return;
      }
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const tail = stderr.trim() || stdout.trim() || `exit code ${code ?? 'null'} signal ${sig ?? 'none'}`;
      reject(Object.assign(new Error(`yt-dlp exited with ${code ?? sig ?? 'error'}: ${tail}`), { stderr }));
    });
  });
}

export interface InstrumentalSeparationParams {
  trackJobId?: string;
  replacementJobId?: string;
  inputPath: string;
  outputInstrumentalPath: string;
  outputVocalPath?: string;
  requestId?: string;
  title: string;
  artist: string;
  album?: string;
  albumArtist?: string;
  track?: string;
  disc?: string;
  date?: string;
  genre?: string;
  isrc?: string;
  artworkPath?: string;
  bitrate?: string;
  signal?: AbortSignal;
}

export interface AsyncSongSeparationParams {
  songId: number;
  trackJobId?: string | null;
  forceRegenerate?: boolean;
  requestId?: string;
}

export interface DualStemSeparationResult {
  instrumentalPath: string;
  vocalPath: string | null;
}

export interface SeparationQueuePort {
  separate(params: InstrumentalSeparationParams): Promise<string | null>;
  enqueueSongSeparation?(params: AsyncSongSeparationParams): Promise<string>;
}

export interface SoundCloudCandidate {
  url: string;
  title: string;
  artist: string;
  duration: number;
}

export interface SoundCloudTrackMetadata {
  title: string;
  artist: string;
  album: string;
  duration: number;
  year?: number;
  releaseDate?: string;
  genre?: string;
  artworkUrl?: string;
  url: string;
}

export function parseSoundCloudTrackMetadata(
  info: Record<string, unknown>,
  fallbackUrl: string,
): SoundCloudTrackMetadata | null {
  const title = typeof info.title === 'string' ? info.title.trim() : '';
  if (!title) return null;

  const artists = Array.isArray(info.artists) ? info.artists : [];
  const artist = [
    ...artists,
    info.artist,
    info.uploader,
    info.creator,
  ].find((value) => typeof value === 'string' && value.trim().length > 0) as string | undefined;

  const thumbnails = Array.isArray(info.thumbnails)
    ? info.thumbnails.filter((value): value is Record<string, unknown> =>
        Boolean(value) && typeof value === 'object' && !Array.isArray(value),
      )
    : [];
  const preferredThumbnail = thumbnails.find((thumbnail) => thumbnail.id === 't500x500');
  const lastThumbnail = thumbnails[thumbnails.length - 1];
  const artworkUrl = [
    preferredThumbnail?.url,
    info.thumbnail,
    lastThumbnail?.url,
  ].find((value): value is string => typeof value === 'string' && /^https:\/\//i.test(value));

  const timestamp = [info.release_timestamp, info.timestamp]
    .map((value) => Number(value))
    .find((value) => Number.isFinite(value) && value > 0);
  const releaseDate = timestamp ? new Date(timestamp * 1000).toISOString().slice(0, 10) : undefined;
  const durationValue = Number(info.duration);
  const duration = Number.isFinite(durationValue) && durationValue > 0 ? Math.round(durationValue) : 0;
  const genres = Array.isArray(info.genres) ? info.genres : [];
  const genre = genres.find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim();
  const pageUrl = typeof info.webpage_url === 'string' ? info.webpage_url : fallbackUrl;
  const validatedUrl = validateDownloadSourceUrl('soundcloud', pageUrl);
  const fallbackValidation = validateDownloadSourceUrl('soundcloud', fallbackUrl);
  const url = validatedUrl.canonicalUrl ?? fallbackValidation.canonicalUrl;
  if (!url) return null;

  return {
    title,
    artist: artist?.trim() ?? '',
    album: typeof info.album === 'string' && info.album.trim() ? info.album.trim() : title,
    duration,
    ...(releaseDate ? { year: Number(releaseDate.slice(0, 4)), releaseDate } : {}),
    ...(genre ? { genre } : {}),
    ...(artworkUrl ? { artworkUrl } : {}),
    url,
  };
}

export interface TrackDownloadExecutor {
  searchSoundCloudCandidates?(query: string, signal?: AbortSignal, timeoutMs?: number): Promise<SoundCloudCandidate[]>;
  resolveSoundCloudTrackMetadata?(url: string, signal?: AbortSignal, timeoutMs?: number): Promise<SoundCloudTrackMetadata | null>;
  searchCandidates?(
    query: string,
    source: 'youtube_music' | 'youtube',
    signal?: AbortSignal,
    timeoutMs?: number,
  ): Promise<YouTubeCandidate[]>;
  downloadAudio(params: {
    track: DownloadTrackJobRecord;
    targetAudioPath: string;
    signal?: AbortSignal;
    format?: string;
    bitrateKbps?: number;
    youtubeUrl?: string;
    sourceUrl?: string;
    sourceProvider?: 'youtube_music' | 'youtube' | 'soundcloud';
    timeoutMs?: number;
    maxAttempts?: number;
  }): Promise<void>;
}

function normalizeSoundCloudText(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function soundCloudTitleSimilarity(left: string, right: string): number {
  // Port of difflib.SequenceMatcher's matching-block ratio used by
  // Downtify: recursively collect longest contiguous matching blocks.
  const a = normalizeSoundCloudText(left);
  const b = normalizeSoundCloudText(right);
  if (!a || !b) return 0;

  const longestMatch = (
    aStart: number,
    aEnd: number,
    bStart: number,
    bEnd: number,
  ): { a: number; b: number; size: number } => {
    let bestA = aStart;
    let bestB = bStart;
    let bestSize = 0;
    let previous = new Map<number, number>();
    for (let i = aStart; i < aEnd; i++) {
      const current = new Map<number, number>();
      for (let j = bStart; j < bEnd; j++) {
        if (a[i] !== b[j]) continue;
        const size = (previous.get(j - 1) ?? 0) + 1;
        current.set(j, size);
        if (size > bestSize) {
          bestA = i - size + 1;
          bestB = j - size + 1;
          bestSize = size;
        }
      }
      previous = current;
    }
    return { a: bestA, b: bestB, size: bestSize };
  };

  const pending: Array<[number, number, number, number]> = [[0, a.length, 0, b.length]];
  let matchingCharacters = 0;
  while (pending.length > 0) {
    const [aStart, aEnd, bStart, bEnd] = pending.pop()!;
    const match = longestMatch(aStart, aEnd, bStart, bEnd);
    if (match.size === 0) continue;
    matchingCharacters += match.size;
    if (aStart < match.a && bStart < match.b) {
      pending.push([aStart, match.a, bStart, match.b]);
    }
    const aAfter = match.a + match.size;
    const bAfter = match.b + match.size;
    if (aAfter < aEnd && bAfter < bEnd) {
      pending.push([aAfter, aEnd, bAfter, bEnd]);
    }
  }
  return (2 * matchingCharacters) / (a.length + b.length);
}

export function scoreSoundCloudCandidate(
  title: string,
  artist: string,
  duration: number,
  candidate: SoundCloudCandidate,
): number | null {
  const wantedTitle = normalizeSoundCloudText(title);
  const foundTitle = normalizeSoundCloudText(candidate.title);
  const wantedArtist = normalizeSoundCloudText(artist);
  if (!wantedTitle || !foundTitle || !wantedArtist) return null;
  const wantedLower = title.toLocaleLowerCase();
  const foundLower = candidate.title.toLocaleLowerCase();
  // Match Downtify's two exclusion groups: common SoundCloud upload
  // variants use word boundaries; the shared negative-keyword list uses
  // the same substring rules as its YouTube candidate matcher.
  const negativeKeywords = [
    'karaoke', 'instrumental', 'cover ', 'cover)', 'tribute',
    'guitar lesson', 'sped up', 'slowed', 'reverb', 'nightcore',
    '8d audio', '1 hour', 'bass boosted',
  ];
  if (negativeKeywords.some((keyword) => foundLower.includes(keyword) && !wantedLower.includes(keyword))) {
    return null;
  }
  const soundCloudVariantWords = ['bootleg', 'cover', 'live', 'mashup', 'preview', 'remix', 'snippet'];
  const foundWords = new Set(foundLower.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const wantedWords = new Set(wantedLower.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  if (soundCloudVariantWords.some((word) => foundWords.has(word) && !wantedWords.has(word))) {
    return null;
  }
  const artistMatch = normalizeSoundCloudText(candidate.artist + ' ' + candidate.title).includes(wantedArtist);
  if (!artistMatch) return null;
  let titleScore = soundCloudTitleSimilarity(title, candidate.title);
  if (foundTitle.includes(wantedTitle)) titleScore = Math.max(titleScore, 0.9);
  if (titleScore < 0.72) return null;
  if (duration > 0 && candidate.duration > 0 && Math.abs(duration - candidate.duration) > Math.max(30, duration * 0.2)) return null;
  return titleScore;
}

function findMp3Recursive(dir: string, depth = 0): string[] {
  if (depth > 3) return [];
  const found: string[] = [];
  try {
    if (!fsSync.existsSync(dir)) return found;
    const entries = fsSync.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        found.push(...findMp3Recursive(fullPath, depth + 1));
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')) {
        found.push(fullPath);
      }
    }
  } catch {
    // Ignore unreadable directory
  }
  return found;
}

export async function readEmbeddedSongArtwork(
  audioPath: string,
): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
  if (path.extname(audioPath).toLowerCase() !== '.mp3') return null;
  try {
    const metadata = await readMp3Metadata(audioPath);
    const cover = metadata.frontCover;
    if (!cover?.data?.length) return null;
    const validated = await validateArtworkImageBuffer(Buffer.from(cover.data));
    if (!validated) return null;
    return { buffer: validated.buffer, mime: validated.mime };
  } catch {
    // Corrupt or unreadable embedded cover must be ignored so fallback providers can recover it.
    return null;
  }
}

export async function verifyEmbeddedSongArtwork(
  audioPath: string,
  expected?: { buffer: Buffer; mime?: string },
): Promise<void> {
  if (path.extname(audioPath).toLowerCase() !== '.mp3') {
    throw new Error(`MP3_ARTWORK_MISSING: expected MP3 file with embedded artwork (${path.basename(audioPath)})`);
  }
  const metadata = await readMp3Metadata(audioPath).catch(() => null);
  const cover = metadata?.frontCover;
  if (!cover?.data?.length) {
    throw new Error(`MP3_ARTWORK_MISSING: no front-cover artwork embedded in ${path.basename(audioPath)}`);
  }

  const validated = await verifyImageBufferDecodable(Buffer.from(cover.data));
  if (!validated) {
    throw new Error(
      `MP3_ARTWORK_INVALID: embedded front-cover artwork is corrupt or undecodable in ${path.basename(audioPath)}`,
    );
  }

  // PNG/JPEG covers are copied into the ID3 APIC frame without re-encoding.
  // Compare bytes where the output format is preserved; WebP is converted by
  // FFmpeg to an MP3-compatible JPEG image, so decodable presence is verified instead.
  if (expected?.buffer?.length) {
    const expectedFormat = detectValidatedImageFormat(expected.buffer);
    const expectedMime = (expectedFormat?.mime ?? expected.mime ?? '')
      .toLowerCase()
      .replace('image/jpg', 'image/jpeg');
    if (
      (expectedMime === 'image/png' || expectedMime === 'image/jpeg') &&
      validated.mime === expectedMime &&
      !Buffer.from(cover.data).equals(expected.buffer)
    ) {
      throw new Error(`MP3_ARTWORK_MISMATCH: embedded cover differs in ${path.basename(audioPath)}`);
    }
  }
}

function findSampleAudioFile(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'sample'),
    path.resolve(process.cwd(), '../sample'),
    path.resolve(process.cwd(), '../../sample'),
    path.resolve(process.cwd(), '../../../sample'),
  ];
  for (const dir of candidates) {
    const mp3s = findMp3Recursive(dir);
    if (mp3s.length > 0) {
      const nonInstrumental = mp3s.find((p) => !/\(instrumental\)/i.test(path.basename(p)));
      return nonInstrumental ?? mp3s[0] ?? null;
    }
  }
  return null;
}

export function normalizeYtDlpAudioFormat(format?: string | null): string {
  const normalized = (format || 'mp3').replace(/^\./, '').trim().toLowerCase();
  if (['mpeg', 'audio/mpeg', 'mpeg-1 audio layer iii', 'mpeg layer 3'].includes(normalized)) {
    return 'mp3';
  }
  if (normalized === 'oga') {
    return 'ogg';
  }
  return normalized || 'mp3';
}

export function resolveYtDlpBinPath(configuredPath?: string | null): string {
  const trimmed = configuredPath?.trim();
  if (trimmed && fsSync.existsSync(trimmed)) {
    return trimmed;
  }
  const candidates = [
    '/usr/local/bin/yt-dlp',
    '/usr/bin/yt-dlp',
    path.join(process.cwd(), 'yt-dlp'),
    './yt-dlp',
  ];
  for (const candidate of candidates) {
    if (fsSync.existsSync(candidate)) {
      return candidate;
    }
  }
  return 'yt-dlp';
}

function bitrateToYtDlpQuality(kbps?: number): string {
  if (!kbps) return '0';
  if (kbps <= 128) return '5';
  if (kbps <= 192) return '2';
  return '0';
}

export function sanitizeYtDlpError(err: unknown, url?: string): string {
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const rawStderr =
    err && typeof err === 'object' && 'stderr' in err && typeof (err as { stderr?: unknown }).stderr === 'string'
      ? (err as { stderr: string }).stderr
      : '';

  const combined = [rawStderr.trim(), rawMsg.trim()].filter(Boolean).join('\n');
  const lines = combined
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const errorLine = lines.find((line) => /^ERROR:\s*/i.test(line));
  let chosen: string;
  if (errorLine) {
    chosen = errorLine.replace(/^ERROR:\s*/i, '').trim();
  } else {
    const informative = lines.find(
      (line) =>
        !/^Error:\s*Command failed:/i.test(line) &&
        !/^Command failed:/i.test(line) &&
        !/^yt-dlp exited with /i.test(line),
    );
    chosen =
      informative ||
      lines[0]?.replace(/^yt-dlp exited with [^:]+:\s*/i, '').trim() ||
      'yt-dlp execution failed';
  }

  const urls: string[] = [];
  const withPlaceholders = chosen.replace(/https?:\/\/[^\s"'<>]+/gi, (matchedUrl) => {
    urls.push(matchedUrl);
    return `__URL_TOKEN_${urls.length - 1}__`;
  });

  const scrubbedCookies = withPlaceholders
    .replace(/--cookies(?:=|\s+)(?:"[^"]*"|'[^']*'|\S+)/gi, '--cookies [redacted]')
    .replace(/\b(?:cookie|set-cookie)\s*:\s*[^\n]+/gi, 'cookie: [redacted]');

  const cleanedPaths = scrubbedCookies
    .replace(/(^|[\s"'`(=])\/(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  let restored = cleanedPaths
    .replace(/__URL_TOKEN_(\d+)__/g, (_, idx) => urls[Number(idx)] || '')
    .trim();

  if (!restored) {
    restored = 'yt-dlp execution failed';
  }
  if (restored.length > 260) {
    restored = `${restored.slice(0, 260)}...`;
  }
  if (url && !restored.includes(url)) {
    return `${restored} (${url})`;
  }
  return restored;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new Error('Aborted'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function removeYtDlpArtifacts(targetAudioPath: string): Promise<void> {
  const directory = path.dirname(targetAudioPath);
  const prefix = `${path.parse(targetAudioPath).name}.`;
  let entries: string[];
  try {
    entries = await fs.readdir(directory);
  } catch {
    return;
  }
  await Promise.all(
    entries
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => fs.rm(path.join(directory, entry), { recursive: true, force: true })),
  );
}

export function getYtDlpPoTokenArgs(): string[] {
  const pluginDir = process.env.YTDLP_PLUGIN_DIR?.trim() || '/opt/yt-dlp-plugins';
  const providerUrl = process.env.YTDLP_POT_PROVIDER_URL?.trim();
  const pluginFile = path.join(
    pluginDir,
    'yt_dlp_plugins',
    'extractor',
    'getpot_bgutil.py',
  );
  const hasBgutilPlugin = fsSync.existsSync(pluginFile) && fsSync.statSync(pluginFile).isFile();

  if (providerUrl && !hasBgutilPlugin) {
    throw new Error(
      `yt-dlp PO Token provider is configured but the plugin package is missing from ${pluginDir}`,
    );
  }

  const args = hasBgutilPlugin ? ['--plugin-dirs', pluginDir] : [];
  if (!providerUrl) return args;

  let parsedProviderUrl: URL;
  try {
    parsedProviderUrl = new URL(providerUrl);
  } catch {
    throw new Error('YTDLP_POT_PROVIDER_URL must be a valid HTTP(S) URL');
  }
  if (
    (parsedProviderUrl.protocol !== 'http:' && parsedProviderUrl.protocol !== 'https:') ||
    parsedProviderUrl.username ||
    parsedProviderUrl.password ||
    parsedProviderUrl.pathname !== '/' ||
    parsedProviderUrl.search ||
    parsedProviderUrl.hash
  ) {
    throw new Error('YTDLP_POT_PROVIDER_URL must be an HTTP(S) origin without credentials, path, query or fragment');
  }

  args.push(
    '--extractor-args',
    `youtubepot-bgutilhttp:base_url=${parsedProviderUrl.origin}`,
  );
  return args;
}

/**
 * Pin YouTube extraction to the Samsung TV player profile. Keep this in the
 * same extractor-args value as the optional PO Token provider: yt-dlp accepts
 * multiple extractor namespaces separated by semicolons, while repeating the
 * CLI option can cause one value to override the other.
 */
export function getYtDlpYouTubeExtractorArgs(): string[] {
  const args = getYtDlpPoTokenArgs();
  const extractorArgsIndex = args.indexOf('--extractor-args');
  if (extractorArgsIndex >= 0) {
    args[extractorArgsIndex + 1] = `youtube:player_client=tv_samsung;${args[extractorArgsIndex + 1]}`;
  } else {
    args.push('--extractor-args', 'youtube:player_client=tv_samsung');
  }
  return args;
}

export function buildYtDlpAudioDownloadArgs(params: {
  url: string;
  outputTemplate: string;
  format?: string;
  bitrateKbps?: number;
  cookiesPath?: string | null;
  prefixArgs?: string[];
  useTvSamsungClient?: boolean;
  includeRemoteEjs?: boolean;
  formatSelector?: string;
  skipYouTubeExtractorArgs?: boolean;
}): string[] {
  const format = normalizeYtDlpAudioFormat(params.format);
  const quality = bitrateToYtDlpQuality(params.bitrateKbps);
  const useTvSamsung = params.useTvSamsungClient !== false;
  const includeRemoteEjs = params.includeRemoteEjs ?? true;
  const extractorArgs = params.skipYouTubeExtractorArgs
    ? []
    : useTvSamsung
      ? getYtDlpYouTubeExtractorArgs()
      : getYtDlpPoTokenArgs();

  return [
    ...(params.prefixArgs ?? []),
    ...extractorArgs,
    ...(params.cookiesPath ? ['--cookies', params.cookiesPath] : []),
    '--no-playlist',
    '--max-filesize',
    '100M',
    '--js-runtimes',
    'node',
    ...(includeRemoteEjs ? ['--remote-components', 'ejs:github'] : []),
    '--extract-audio',
    '--audio-format',
    format,
    '--audio-quality',
    quality,
    ...(params.formatSelector ? ['-f', params.formatSelector] : []),
    '-o',
    params.outputTemplate,
    params.url,
  ];
}

function isYtDlpClientOrExtractionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const stderr =
    err && typeof err === 'object' && 'stderr' in err && typeof (err as { stderr?: unknown }).stderr === 'string'
      ? (err as { stderr: string }).stderr
      : '';
  const combined = `${msg}\n${stderr}`;
  return /login_required|sign in to confirm|not a bot|requested format is not available|no video formats|player response|unable to extract|tv_samsung|http error 403|forbidden|unsupported url/i.test(
    combined,
  );
}

export class YtDlpTrackExecutor implements TrackDownloadExecutor {
  constructor(
    private readonly ytdlpBinPath: string,
    private readonly previewMode = false,
    private readonly maxAttempts = 3,
    private readonly retryBaseDelayMs = 1200,
    private readonly executablePrefixArgs: string[] = [],
    private readonly sigtermGraceMs = 1500,
    private readonly cookieStore?: YouTubeCookieStore,
  ) {}

  async searchCandidates(
    query: string,
    source: 'youtube_music' | 'youtube',
    signal?: AbortSignal,
    timeoutMs = 45_000,
  ): Promise<YouTubeCandidate[]> {
    const bin = resolveYtDlpBinPath(this.ytdlpBinPath);
    const sourceArg = source === 'youtube_music'
      ? `https://music.youtube.com/search?q=${encodeURIComponent(query)}#songs`
      : `ytsearch5:${query} audio`;
    let privateCookiePath: string | null = null;
    try {
      privateCookiePath = (await this.cookieStore?.createPrivateCopy().catch(() => null)) ?? null;
      const { stdout } = await execProcessGroupCommand(
        bin,
        [
          ...this.executablePrefixArgs,
          ...getYtDlpYouTubeExtractorArgs(),
          ...(privateCookiePath ? ['--cookies', privateCookiePath] : []),
          '--js-runtimes',
          'node',
          '--remote-components',
          'ejs:github',
          '--dump-single-json',
          '--skip-download',
          '--ignore-errors',
          '--no-warnings',
          '--no-progress',
          '--playlist-end',
          '5',
          sourceArg,
        ],
        { timeoutMs, signal, sigtermGraceMs: this.sigtermGraceMs },
      );
      const trimmedStdout = stdout.trim();
      if (!trimmedStdout) return [];
      const info = JSON.parse(trimmedStdout) as {
        entries?: Array<Record<string, unknown> | null>;
        id?: unknown;
      } & Record<string, unknown>;
      const entries = Array.isArray(info.entries) ? info.entries : [info];
      const candidates: YouTubeCandidate[] = [];
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const id = typeof entry.id === 'string' ? entry.id.trim() : '';
        const title = typeof entry.title === 'string' ? entry.title.trim() : '';
        if (!id || !title) continue;
        const channel = [
          typeof entry.channel === 'string' ? entry.channel : '',
          typeof entry.uploader === 'string' ? entry.uploader : '',
        ].find(Boolean) ?? '';
        const artist = typeof entry.artist === 'string'
          ? entry.artist
          : Array.isArray(entry.artists)
            ? entry.artists.filter((value): value is string => typeof value === 'string').join(', ')
            : channel;
        const thumbnails = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
        const lastThumbnail = thumbnails[thumbnails.length - 1] as { url?: unknown } | undefined;
        const thumbnailUrl = typeof entry.thumbnail === 'string'
          ? entry.thumbnail
          : typeof lastThumbnail?.url === 'string'
            ? lastThumbnail.url
            : undefined;
        const isTopic = /\btopic\b/i.test(channel);
        candidates.push({
          id,
          url: `${source === 'youtube_music' ? 'https://music.youtube.com' : 'https://www.youtube.com'}/watch?v=${id}`,
          title,
          artist,
          album: typeof entry.album === 'string' ? entry.album : undefined,
          duration: typeof entry.duration === 'number' ? entry.duration : 0,
          durationText: typeof entry.duration_string === 'string' ? entry.duration_string : undefined,
          isTopic,
          isOfficial: isTopic || entry.channel_is_verified === true || /\b(official|vevo)\b/i.test(channel),
          hasOfficialAudioBadge: /official (audio|video)/i.test(title),
          thumbnailUrl,
          source,
        });
      }
      return candidates;
    } catch (error) {
      if (privateCookiePath && this.cookieStore) {
        await noteYouTubeYtDlpMessage(
          this.cookieStore,
          error instanceof Error ? error.message : String(error),
        ).catch(() => undefined);
      }
      throw error;
    } finally {
      if (privateCookiePath && this.cookieStore) {
        await this.cookieStore.mergePrivateCopy(privateCookiePath).catch(() => undefined);
        await this.cookieStore.disposePrivateCopy(privateCookiePath).catch(() => undefined);
      }
    }
  }

  async searchSoundCloudCandidates(
    query: string,
    signal?: AbortSignal,
    timeoutMs = 45_000,
  ): Promise<SoundCloudCandidate[]> {
    const bin = resolveYtDlpBinPath(this.ytdlpBinPath);
    const { stdout } = await execProcessGroupCommand(
      bin,
      [
        ...this.executablePrefixArgs,
        '--dump-single-json',
        '--flat-playlist',
        '--skip-download',
        '--no-warnings',
        '--no-progress',
        '--playlist-end',
        '10',
        `scsearch10:${query}`,
      ],
      { timeoutMs, signal, sigtermGraceMs: this.sigtermGraceMs },
    );
    const raw = stdout.trim();
    if (!raw) return [];
    const info = JSON.parse(raw) as { entries?: Array<Record<string, unknown> | null> };
    const entries = Array.isArray(info.entries) ? info.entries : [];
    const candidates: SoundCloudCandidate[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const title = typeof entry.title === 'string' ? entry.title.trim() : '';
      const rawUrl = typeof entry.webpage_url === 'string'
        ? entry.webpage_url
        : typeof entry.url === 'string' && /^https?:\/\//i.test(entry.url)
          ? entry.url
          : '';
      const validation = rawUrl ? validateDownloadSourceUrl('soundcloud', rawUrl) : null;
      if (!title || !validation?.valid || !validation.canonicalUrl) continue;
      const artist = [
        ...(Array.isArray(entry.artists) ? entry.artists : []),
        entry.artist,
        entry.uploader,
        entry.creator,
      ].find((value) => typeof value === 'string' && value.trim().length > 0) as string | undefined;
      const duration = typeof entry.duration === 'number' ? entry.duration : 0;
      candidates.push({ url: validation.canonicalUrl, title, artist: artist?.trim() ?? '', duration });
    }
    return candidates;
  }

  async resolveSoundCloudTrackMetadata(
    url: string,
    signal?: AbortSignal,
    timeoutMs = 30_000,
  ): Promise<SoundCloudTrackMetadata | null> {
    const validation = validateDownloadSourceUrl('soundcloud', url);
    if (!validation.valid || !validation.canonicalUrl) return null;
    const bin = resolveYtDlpBinPath(this.ytdlpBinPath);
    const { stdout } = await execProcessGroupCommand(
      bin,
      [
        ...this.executablePrefixArgs,
        '--dump-single-json',
        '--skip-download',
        '--no-warnings',
        '--no-progress',
        '--no-playlist',
        validation.canonicalUrl,
      ],
      { timeoutMs, signal, sigtermGraceMs: this.sigtermGraceMs },
    );
    const raw = stdout.trim();
    if (!raw) return null;
    return parseSoundCloudTrackMetadata(JSON.parse(raw) as Record<string, unknown>, validation.canonicalUrl);
  }

  async downloadAudio(params: {
    track: DownloadTrackJobRecord;
    targetAudioPath: string;
    signal?: AbortSignal;
    format?: string;
    bitrateKbps?: number;
    youtubeUrl?: string;
    sourceUrl?: string;
    sourceProvider?: 'youtube_music' | 'youtube' | 'soundcloud';
    timeoutMs?: number;
    maxAttempts?: number;
  }): Promise<void> {
    await fs.mkdir(path.dirname(params.targetAudioPath), { recursive: true });

    if (this.previewMode) {
      const sampleFile = findSampleAudioFile();
      if (!sampleFile) {
        throw new Error('Preview mode sample audio file not found');
      }
      await fs.copyFile(sampleFile, params.targetAudioPath);
      return;
    }

    const selectedProvider = params.sourceProvider ?? 'youtube';
    const effectiveUrl = params.sourceUrl || params.youtubeUrl || params.track.youtubeUrl;
    if (!effectiveUrl) {
      throw new Error('No validated download source URL is available for this track');
    }
    const soundcloud = selectedProvider === 'soundcloud';
    const sourceValidation = soundcloud
      ? validateDownloadSourceUrl('soundcloud', effectiveUrl)
      : validateAndCanonicalizeYouTubeUrl(effectiveUrl, { allowPlaylist: false });
    if (!sourceValidation.valid || !sourceValidation.canonicalUrl) {
      throw new Error(sourceValidation.error ?? 'Blocked download source URL');
    }
    const check = soundcloud ? null : validateAndCanonicalizeYouTubeUrl(effectiveUrl, { allowPlaylist: false });
    const sourceHost = new URL(effectiveUrl).hostname.toLowerCase();
    const canonicalSourceUrl = sourceValidation.canonicalUrl;
    if (!canonicalSourceUrl) throw new Error(sourceValidation.error ?? 'Blocked download source URL');
    const initialSourceArg = soundcloud
      ? canonicalSourceUrl
      : sourceHost === 'music.youtube.com' && check?.videoId
        ? `https://music.youtube.com/watch?v=${check.videoId}`
        : canonicalSourceUrl;

    const bin = resolveYtDlpBinPath(this.ytdlpBinPath);
    const format = normalizeYtDlpAudioFormat(params.format);
    const parsedTarget = path.parse(params.targetAudioPath);
    const outputTemplate = path.join(parsedTarget.dir, `${parsedTarget.name}.%(ext)s`);
    const expectedConvertedPath = path.join(parsedTarget.dir, `${parsedTarget.name}.${format}`);

    const maxAttempts = Math.max(1, Math.min(5, params.maxAttempts ?? this.maxAttempts));
    const attemptConfigs: Array<{
      url: string;
      useTvSamsungClient: boolean;
      includeRemoteEjs: boolean;
    }> = [
      { url: initialSourceArg, useTvSamsungClient: !soundcloud, includeRemoteEjs: !soundcloud },
    ];
    if (maxAttempts > 1) {
      if (!soundcloud && check && initialSourceArg !== check.canonicalUrl) {
        attemptConfigs.push({
          url: canonicalSourceUrl,
          useTvSamsungClient: true,
          includeRemoteEjs: true,
        });
      }
      if (!soundcloud && check) attemptConfigs.push({
        url: canonicalSourceUrl,
        useTvSamsungClient: false,
        includeRemoteEjs: true,
      });
    }

    let lastError: unknown = null;
    let strategyIndex = 0;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (params.signal?.aborted) {
        throw new Error('Download aborted');
      }
      const strategy = attemptConfigs[Math.min(strategyIndex, attemptConfigs.length - 1)]!;
      let privateCookiePath: string | null = null;
      try {
        privateCookiePath = soundcloud ? null : (await this.cookieStore?.createPrivateCopy().catch(() => null)) ?? null;
        const dlArgs = buildYtDlpAudioDownloadArgs({
          url: strategy.url,
          outputTemplate,
          format,
          bitrateKbps: params.bitrateKbps,
          cookiesPath: privateCookiePath,
          prefixArgs: this.executablePrefixArgs,
          useTvSamsungClient: strategy.useTvSamsungClient,
          includeRemoteEjs: strategy.includeRemoteEjs,
          formatSelector: soundcloud ? 'bestaudio[format_id!*=preview]/best[format_id!*=preview]' : undefined,
          skipYouTubeExtractorArgs: soundcloud,
        });
        await execProcessGroupCommand(bin, dlArgs, {
          timeoutMs: params.timeoutMs ?? 180_000,
          signal: params.signal,
          sigtermGraceMs: this.sigtermGraceMs,
        });

        if (!fsSync.existsSync(params.targetAudioPath)) {
          if (fsSync.existsSync(expectedConvertedPath)) {
            await fs.rename(expectedConvertedPath, params.targetAudioPath);
          } else {
            const dirFiles = await fs.readdir(parsedTarget.dir);
            const produced = dirFiles.find((f) => f.startsWith(`${parsedTarget.name}.`));
            if (produced) {
              await fs.rename(path.join(parsedTarget.dir, produced), params.targetAudioPath);
            }
          }
        }

        if (
          !fsSync.existsSync(params.targetAudioPath) ||
          fsSync.statSync(params.targetAudioPath).size <= 0
        ) {
          throw new Error(`yt-dlp did not produce expected audio file at ${params.targetAudioPath}`);
        }
        return;
      } catch (err) {
        lastError = err;
        await removeYtDlpArtifacts(params.targetAudioPath).catch(() => undefined);
        if (!soundcloud && privateCookiePath && this.cookieStore) {
          await noteYouTubeYtDlpMessage(
            this.cookieStore,
            err instanceof Error ? err.message : String(err),
          ).catch(() => undefined);
        }
        if (params.signal?.aborted) {
          throw new Error('Download aborted');
        }
        if (
          strategyIndex < attemptConfigs.length - 1 &&
          (isYtDlpClientOrExtractionError(err) || attempt + 1 === maxAttempts - 1)
        ) {
          strategyIndex++;
        }
        if (attempt + 1 < maxAttempts) {
          await sleepAbortable(this.retryBaseDelayMs * (attempt + 1), params.signal);
        }
      } finally {
        if (privateCookiePath && this.cookieStore) {
          await this.cookieStore.mergePrivateCopy(privateCookiePath).catch(() => undefined);
          await this.cookieStore.disposePrivateCopy(privateCookiePath).catch(() => undefined);
        }
      }
    }

    if (soundcloud && /requested format is not available|no video formats|no formats found/i.test(
      lastError instanceof Error ? lastError.message : String(lastError ?? ''),
    )) {
      throw new Error(`\"${params.track.title}\" only streams a 30-second preview on SoundCloud (a SoundCloud Go+ track).`);
    }
    throw new Error(sanitizeYtDlpError(lastError, effectiveUrl ?? undefined));
  }
}

export class JobCancelledError extends Error {
  constructor(id: string) {
    super(`Job ${id} was cancelled`);
    this.name = 'JobCancelledError';
  }
}

class TrackTransitionConflictError extends Error {
  constructor(
    public readonly trackJobId: string,
    public readonly requestedStatus: DownloadTrackJobRecord['status'],
    public readonly rejectionReason: 'missing' | 'conflict',
    public readonly persistedJobStatus: string | null,
    public readonly persistedTrackStatus: string | null,
  ) {
    super(
      `Track ${trackJobId} transition to '${requestedStatus}' rejected (${rejectionReason}): persisted job=${persistedJobStatus ?? 'null'}, track=${persistedTrackStatus ?? 'null'}`,
    );
    this.name = 'TrackTransitionConflictError';
  }
}

type TrackEventEmitResult =
  | { emitted: true }
  | {
      emitted: false;
      reason: 'cancelled' | 'missing' | 'conflict';
      persistedJobStatus: string | null;
      persistedTrackStatus: string | null;
    };

interface FileBackupEntry {
  originalPath: string;
  backupPath: string | null;
  existed: boolean;
}

async function createFileBackups(
  paths: Array<string | null | undefined>,
  backupDir: string,
): Promise<FileBackupEntry[]> {
  const uniquePaths = Array.from(new Set(paths.filter((p): p is string => Boolean(p))));
  await fs.mkdir(backupDir, { recursive: true });
  const backups: FileBackupEntry[] = [];

  for (let i = 0; i < uniquePaths.length; i++) {
    const originalPath = uniquePaths[i];
    if (fsSync.existsSync(originalPath)) {
      const backupPath = path.join(backupDir, `bak_${i}_${path.basename(originalPath)}`);
      await fs.copyFile(originalPath, backupPath);
      backups.push({ originalPath, backupPath, existed: true });
    } else {
      backups.push({ originalPath, backupPath: null, existed: false });
    }
  }
  return backups;
}

async function restoreFileBackups(backups: FileBackupEntry[]): Promise<string[]> {
  const errors: string[] = [];
  for (const entry of backups) {
    try {
      if (entry.existed && entry.backupPath && fsSync.existsSync(entry.backupPath)) {
        await fs.mkdir(path.dirname(entry.originalPath), { recursive: true });
        const tmpRestore = `${entry.originalPath}.restore.${Date.now()}`;
        await fs.copyFile(entry.backupPath, tmpRestore);
        await fs.rename(tmpRestore, entry.originalPath);
      } else if (!entry.existed && fsSync.existsSync(entry.originalPath)) {
        await fs.rm(entry.originalPath, { force: true });
      }
    } catch (err) {
      errors.push(
        `Failed to restore ${entry.originalPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return errors;
}

async function applyReplacementMp3Tags(params: {
  audioPath: string;
  title: string;
  artist: string;
  artists: string[];
  album?: string | null;
  albumArtist?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
  year?: number | null;
  releaseDate?: string | null;
  genre?: string | null;
  isrc?: string | null;
  provenance?: string | null;
  artworkBuffer?: Buffer | null;
  artworkMime?: string | null;
  artworkPath?: string | null;
  artworkResolver?: (artworkPath: string) => Promise<string | null>;
  variant: MediaVariant;
}): Promise<void> {
  if (path.extname(params.audioPath).toLowerCase() !== '.mp3') return;

  let artworkBuffer: Buffer | undefined = params.artworkBuffer ?? undefined;
  let artworkMime: string | undefined = params.artworkMime ?? undefined;
  if (!artworkBuffer?.length && params.artworkPath && params.artworkResolver) {
    const resolvedArtworkPath = await params.artworkResolver(params.artworkPath);
    if (resolvedArtworkPath) {
      const candidateBuf = await fs.readFile(resolvedArtworkPath);
      const validated = await validateArtworkImageBuffer(candidateBuf);
      if (validated) {
        artworkBuffer = validated.buffer;
        artworkMime = validated.mime;
      }
    }
  }

  await writeMp3Tags(params.audioPath, {
    title: params.title,
    artist: params.artist,
    artists: params.artists,
    album: params.album,
    albumArtist: params.albumArtist,
    trackNumber: params.trackNumber,
    discNumber: params.discNumber,
    year: params.year,
    releaseDate: params.releaseDate,
    genre: params.genre,
    isrc: params.isrc,
    provenance: params.provenance,
    artworkBuffer,
    artworkMime,
    variant: params.variant,
    lyricsText: null,
  });
}

async function atomicInstallFile(stagedPath: string, destinationPath: string): Promise<void> {
  const destDir = path.dirname(destinationPath);
  await fs.mkdir(destDir, { recursive: true });
  const tmpDest = path.join(
    destDir,
    `.${path.basename(destinationPath)}.tmp.${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
  );
  try {
    await fs.copyFile(stagedPath, tmpDest);
    await fs.rename(tmpDest, destinationPath);
  } catch (err) {
    await fs.rm(tmpDest, { force: true }).catch(() => {});
    throw err;
  }
}

async function readSlskdAudioMetadata(
  filePath: string,
  signal?: AbortSignal,
): Promise<SlskdAudioMetadata> {
  const { stdout } = await execProcessGroupCommand(
    'ffprobe',
    [
      '-v', 'error',
      '-show_entries', 'format=duration:format_tags=title,artist,album_artist,albumartist:stream=codec_type,duration:stream_tags=title,artist,album_artist,albumartist',
      '-of', 'json',
      filePath,
    ],
    { timeoutMs: 30_000, signal },
  );
  return parseSlskdAudioMetadataJson(stdout);
}

async function stageSlskdAudioAsMp3(params: {
  sourcePath: string;
  targetPath: string;
  bitrateKbps: number;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<void> {
  if (path.extname(params.sourcePath).toLocaleLowerCase() === '.mp3') {
    await fs.copyFile(params.sourcePath, params.targetPath);
    return;
  }
  await fs.rm(params.targetPath, { force: true });
  await execProcessGroupCommand(
    'ffmpeg',
    [
      '-nostdin',
      '-v', 'error',
      '-i', params.sourcePath,
      '-map', '0:a:0',
      '-vn',
      '-codec:a', 'libmp3lame',
      '-b:a', `${Math.max(64, Math.min(320, Math.trunc(params.bitrateKbps || 320)))}k`,
      '-map_metadata', '0',
      '-y',
      params.targetPath,
    ],
    { timeoutMs: Math.max(30_000, params.timeoutMs), signal: params.signal },
  );
}

/**
 * Worker track and replacement pipeline processor:
 * Downloads audio, invokes audio-engine stem separation, runs dual-format lyrics cascade,
 * stores immutable versioned assets, and emits transactional outbox events ONLY.
 * NEVER directly mutates room queue or session tables.
 */
export class DownloadQueuePausedError extends Error {
  constructor(public readonly trackJobId: string) {
    super(`Download queue is paused; deferring track job ${trackJobId}`);
    this.name = 'DownloadQueuePausedError';
  }
}

export class TrackPipelineProcessor {
  private readonly activeAbortControllers = new Set<AbortController>();
  private readonly artworkResolver: SongArtworkResolver;

  constructor(
    private readonly deps: {
      pipelineRepo: PipelineRepositoryPort;
      catalogRepo: CatalogRepositoryPort;
      catalogService: CatalogService;
      mediaStorage: MediaAssetStorage;
      lyricsService: LyricsService;
      audioEngine: AudioEngineClient;
      executor: TrackDownloadExecutor;
      downloadsDir: string;
      defaultLibraryId: number;
      logger: YimstaLogger;
      cacheDir?: string;
      cacheTtlMs?: number;
      now?: () => Date;
      fanartTvApiKey?: string;
      fanartTvClientKey?: string;
      audioDbApiKey?: string;
      notifyOutbox?: (channel: string, eventId: string) => Promise<void>;
      notifyReplacement?: (job: ReplacementJobRecord) => Promise<void> | void;
      withGpuLock?: <T>(fn: (signal: AbortSignal) => Promise<T>, options?: { signal?: AbortSignal }) => Promise<T>;
      separationQueue?: SeparationQueuePort;
      previewMode?: boolean;
      fetchFn?: typeof fetch;
      /** Explicit artwork transport override for isolated tests; production defaults to the SSRF-safe transport. */
      fetchArtworkFn?: (url: string) => Promise<{ buffer: Buffer; mime?: string } | null>;
      /** Legacy compatibility flag; artwork is now best-effort and never blocks a valid audio asset. */
      requireEmbeddedArtwork?: boolean;
      sampleAudioPath?: string;
      isQueuePaused?: () => Promise<boolean>;
      slskd?: { baseUrl: string; apiKey: string; downloadRoots: string[] };
    },
  ) {
    this.artworkResolver = new SongArtworkResolver({
      cacheDir: deps.cacheDir,
      cacheTtlMs: deps.cacheTtlMs,
      now: deps.now,
      fetchFn: deps.fetchFn,
      fetchArtworkFn: deps.fetchArtworkFn,
      fanartTvApiKey: deps.fanartTvApiKey,
      fanartTvClientKey: deps.fanartTvClientKey,
      audioDbApiKey: deps.audioDbApiKey,
    });
  }

  abortAllActiveJobs(): void {
    for (const ctrl of this.activeAbortControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore individual abort errors
      }
    }
  }

  private linkExternalAbort(controller: AbortController, external?: AbortSignal): () => void {
    this.activeAbortControllers.add(controller);
    if (!external) {
      return () => {
        this.activeAbortControllers.delete(controller);
      };
    }
    if (external.aborted) {
      controller.abort();
    }
    const onExternalAbort = () => controller.abort();
    external.addEventListener('abort', onExternalAbort, { once: true });
    return () => {
      external.removeEventListener('abort', onExternalAbort);
      this.activeAbortControllers.delete(controller);
    };
  }

  private async findTrackWithJob(trackJobId: string): Promise<{
    track: DownloadTrackJobRecord;
    jobStatus: string;
    libraryId: number;
  } | null> {
    if (typeof this.deps.pipelineRepo.findDownloadTrackJob === 'function') {
      const direct = await this.deps.pipelineRepo.findDownloadTrackJob(trackJobId);
      if (!direct) return null;
      return {
        track: direct.track,
        jobStatus: direct.job.status,
        libraryId: direct.job.libraryId ?? this.deps.defaultLibraryId,
      };
    }

    const jobs = await this.deps.pipelineRepo.listDownloadJobs();
    for (const entry of jobs) {
      const found = entry.tracks.find((t) => t.id === trackJobId);
      if (found) {
        return {
          track: found,
          jobStatus: entry.job.status,
          libraryId: entry.job.libraryId ?? this.deps.defaultLibraryId,
        };
      }
    }
    return null;
  }

  private async isTrackCancelled(trackJobId: string, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return true;
    const found = await this.findTrackWithJob(trackJobId);
    return (
      !found ||
      found.track.status === 'cancelled' ||
      found.track.status === 'cancelling' ||
      found.jobStatus === 'cancelled' ||
      found.jobStatus === 'cancelling'
    );
  }

  private async assertNotCancelled(trackJobId: string, signal?: AbortSignal): Promise<void> {
    if (await this.isTrackCancelled(trackJobId, signal)) {
      throw new JobCancelledError(trackJobId);
    }
  }

  private async isReplacementCancelled(replacementJobId: string): Promise<boolean> {
    const found = await this.deps.pipelineRepo.findReplacementJob(replacementJobId);
    return !found || found.status === 'cancelled' || found.status === 'cancelling';
  }

  private async assertReplacementNotCancelled(
    replacementJobId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) {
      throw new JobCancelledError(replacementJobId);
    }
    if (await this.isReplacementCancelled(replacementJobId)) {
      throw new JobCancelledError(replacementJobId);
    }
  }

  private async readCatalogArtworkBuffer(
    artworkPath?: string | null,
  ): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
    if (!artworkPath) return null;
    try {
      const resolvedPath = await this.deps.catalogService.resolveArtworkFile(artworkPath);
      if (!resolvedPath) return null;
      const bytes = await fs.readFile(resolvedPath);
      return await validateArtworkImageBuffer(bytes);
    } catch {
      return null;
    }
  }

  private async writeTempArtworkFile(
    dir: string,
    filenamePrefix: string,
    artwork: { buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' },
  ): Promise<string> {
    const ext = artwork.mime === 'image/png' ? 'png' : artwork.mime === 'image/webp' ? 'webp' : 'jpg';
    const filePath = path.join(dir, `${filenamePrefix}.${ext}`);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, artwork.buffer);
    return filePath;
  }

  private async resolveTrackArtwork(params: {
    audioPath: string;
    artworkUrl?: string | null;
    spotifyUrl?: string | null;
    spotifyId?: string | null;
    youtubeUrl?: string | null;
    title: string;
    artist: string;
    artists?: string[] | null;
    album?: string | null;
    existingArtworkPaths?: Array<string | null | undefined>;
    signal?: AbortSignal;
  }): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
    if (params.artworkUrl) {
      const supplied = await this.artworkResolver.resolve(
        {
          title: params.title,
          artist: params.artist,
          artists: params.artists,
          album: params.album,
          spotifyUrl: params.spotifyUrl,
          spotifyId: params.spotifyId,
          youtubeUrl: params.youtubeUrl,
          artworkUrl: params.artworkUrl,
        },
        { signal: params.signal, bypassCache: true },
      );
      if (supplied) {
        return { buffer: supplied.buffer, mime: supplied.mime };
      }
    }

    const embedded = await readEmbeddedSongArtwork(params.audioPath);
    const skipUnmockedRemoteInTest =
      process.env.NODE_ENV === 'test' &&
      !this.deps.requireEmbeddedArtwork &&
      !this.deps.fetchFn &&
      !this.deps.fetchArtworkFn;

    let resolved: ResolvedSongArtwork | null = null;
    if (!skipUnmockedRemoteInTest) {
      resolved = await this.artworkResolver.resolve(
        {
          title: params.title,
          artist: params.artist,
          artists: params.artists,
          album: params.album,
          spotifyUrl: params.spotifyUrl,
          spotifyId: params.spotifyId,
          youtubeUrl: params.youtubeUrl,
          artworkUrl: params.artworkUrl,
        },
        { signal: params.signal },
      );
      // A canonical provider match takes priority over whatever thumbnail
      // yt-dlp happened to embed in the downloaded audio.
      if (resolved && !resolved.source.startsWith('youtube')) {
        return { buffer: resolved.buffer, mime: resolved.mime };
      }
    }

    // Prefer a previously verified catalogue cover over unverified embedded
    // audio art. This also preserves the correct cover when replacing a file.
    for (const candidatePath of params.existingArtworkPaths ?? []) {
      const existing = await this.readCatalogArtworkBuffer(candidatePath);
      if (existing) return existing;
    }

    if (embedded) return embedded;
    // Video thumbnails are a last resort when no canonical or catalogue art
    // exists; they must never override a real song/album cover.
    return resolved ? { buffer: resolved.buffer, mime: resolved.mime } : null;
  }

  private async resolveReplacementArtwork(params: {
    audioPath?: string | null;
    title: string;
    artist: string;
    artists?: string[] | null;
    album?: string | null;
    youtubeUrl?: string | null;
    songArtworkPath?: string | null;
    albumArtworkPath?: string | null;
    signal?: AbortSignal;
  }): Promise<{
    artwork: { buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null;
    songArtworkValidOnDisk: boolean;
  }> {
    const songCatalogArt = await this.readCatalogArtworkBuffer(params.songArtworkPath);
    if (songCatalogArt) {
      return { artwork: songCatalogArt, songArtworkValidOnDisk: true };
    }
    const albumCatalogArt = await this.readCatalogArtworkBuffer(params.albumArtworkPath);
    if (albumCatalogArt) {
      return { artwork: albumCatalogArt, songArtworkValidOnDisk: false };
    }
    const embedded = params.audioPath ? await readEmbeddedSongArtwork(params.audioPath) : null;

    const skipUnmockedRemoteInTest =
      process.env.NODE_ENV === 'test' &&
      !this.deps.requireEmbeddedArtwork &&
      !this.deps.fetchFn &&
      !this.deps.fetchArtworkFn;

    const resolved = skipUnmockedRemoteInTest
      ? null
      : await this.artworkResolver.resolve(
          {
            title: params.title,
            artist: params.artist,
            artists: params.artists,
            album: params.album,
            youtubeUrl: params.youtubeUrl,
          },
          { signal: params.signal },
        );
    if (resolved && !resolved.source.startsWith('youtube')) {
      return { artwork: { buffer: resolved.buffer, mime: resolved.mime }, songArtworkValidOnDisk: false };
    }
    if (embedded) {
      return { artwork: embedded, songArtworkValidOnDisk: false };
    }
    return {
      artwork: resolved ? { buffer: resolved.buffer, mime: resolved.mime } : null,
      songArtworkValidOnDisk: false,
    };
  }

  private async runInstrumentalSeparation(params: InstrumentalSeparationParams): Promise<string | null> {
    if (params.signal?.aborted) {
      throw new JobCancelledError(params.requestId ?? 'separation');
    }

    if (this.deps.previewMode) {
      const sampleSrc = this.deps.sampleAudioPath ?? findSampleAudioFile();
      if (!sampleSrc || !fsSync.existsSync(sampleSrc)) {
        throw new Error('Preview mode sample audio not available for instrumental simulation');
      }
      await fs.mkdir(path.dirname(params.outputInstrumentalPath), { recursive: true });
      await fs.copyFile(sampleSrc, params.outputInstrumentalPath);
      if (params.outputVocalPath) {
        await fs.mkdir(path.dirname(params.outputVocalPath), { recursive: true });
        await fs.copyFile(sampleSrc, params.outputVocalPath);
      }
      if (params.signal?.aborted) {
        throw new JobCancelledError(params.requestId ?? 'separation');
      }
      await verifyValidMp3File(params.outputInstrumentalPath);
      if (params.outputVocalPath) {
        await verifyValidMp3File(params.outputVocalPath);
      }
      return params.outputInstrumentalPath;
    }

    if (this.deps.separationQueue) {
      const separatedPath = await this.deps.separationQueue.separate(params);
      if (params.signal?.aborted || !separatedPath) {
        throw new JobCancelledError(params.requestId ?? 'separation');
      }
      await verifyValidMp3File(separatedPath);
      return separatedPath;
    }

    // Inline execution is retained only for isolated unit tests. Production must use the dedicated BullMQ worker.
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Dedicated separation queue is not configured; refusing inline production separation');
    }

    const engineHealth = await this.deps.audioEngine.health();
    if (params.signal?.aborted) {
      throw new JobCancelledError(params.requestId ?? 'separation');
    }
    if (!engineHealth.ok || !engineHealth.cudaAvailable) {
      throw new Error(
        'Audio engine GPU separation unavailable; CPU fallback is disabled by policy',
      );
    }

    const runGpu = this.deps.withGpuLock ?? ((fn) => fn(new AbortController().signal));
    const sep = await runGpu((lockSignal) =>
      this.deps.audioEngine.separateInstrumental({
        inputPath: params.inputPath,
        outputInstrumentalPath: params.outputInstrumentalPath,
        outputVocalPath: params.outputVocalPath,
        requestId: params.requestId,
        title: params.title,
        artist: params.artist,
        album: params.album,
        albumArtist: params.albumArtist,
        track: params.track,
        disc: params.disc,
        date: params.date,
        genre: params.genre,
        isrc: params.isrc,
        artworkPath: params.artworkPath,
        bitrate: params.bitrate,
        signal: params.signal ? AbortSignal.any([params.signal, lockSignal]) : lockSignal,
      }),
      { signal: params.signal },
    );

    if (sep.cancelled || sep.code === 'OPERATION_CANCELLED' || params.signal?.aborted) {
      throw new JobCancelledError(params.requestId ?? 'separation');
    }

    if (!sep.ok || !sep.instrumental_mp3_path) {
      throw new Error(sep.error || sep.code || 'Audio engine rejected instrumental separation');
    }

    await verifyValidMp3File(sep.instrumental_mp3_path);
    return sep.instrumental_mp3_path;
  }

  private async emitSongSeparationUpdate(params: {
    song: SongRecord;
    status: SeparationStatus;
    error?: string | null;
    traceId?: string;
  }): Promise<void> {
    if (!this.deps.pipelineRepo.appendSongSeparationOutboxEvent) return;
    const hasInstrumental =
      Boolean(params.song.instrumentalAudioPath && fsSync.existsSync(params.song.instrumentalAudioPath)) ||
      Boolean(this.deps.mediaStorage.resolveActivePath(params.song.id, 'instrumental'));
    const hasVocal =
      Boolean(params.song.vocalAudioPath && fsSync.existsSync(params.song.vocalAudioPath)) ||
      Boolean(this.deps.mediaStorage.resolveActivePath(params.song.id, 'vocal'));

    const payload: SongSeparationUpdatedPayload = {
      songId: params.song.id,
      status: params.status,
      hasInstrumental,
      hasVocal,
      error: params.error ?? null,
    };
    try {
      const envelope = await this.deps.pipelineRepo.appendSongSeparationOutboxEvent(
        payload,
        params.traceId,
      );
      if (this.deps.notifyOutbox) {
        await this.deps.notifyOutbox(OUTBOX_REDIS_CHANNEL, envelope.eventId).catch((err) => {
          this.deps.logger.warn(
            { songId: params.song.id, eventId: envelope.eventId, err },
            'Outbox notification failed after song separation update',
          );
        });
      }
    } catch (err) {
      this.deps.logger.warn(
        { songId: params.song.id, status: params.status, err },
        'Failed to append song separation outbox event',
      );
    }
  }

  private async fetchDualLyrics(params: {
    title: string;
    artist: string;
    album?: string;
    durationSec?: number;
    providers?: Array<'netease' | 'qqmusic' | 'kugou' | 'musixmatch' | 'lrclib'>;
    leadInMs?: number;
  }): Promise<Awaited<ReturnType<LyricsService['runProviderCascade']>>> {
    return this.deps.lyricsService.runProviderCascade(
      {
        title: params.title,
        artist: params.artist,
        album: params.album,
        durationSec: params.durationSec || undefined,
      },
      params.providers,
      { leadInMs: params.leadInMs },
    );
  }

  private async saveDualLyrics(params: {
    songId: number;
    audioFilePath: string;
    result: Awaited<ReturnType<LyricsService['runProviderCascade']>>;
  }): Promise<void> {
    const lrcResult = params.result;
    if (!lrcResult.success) return;

    let savedLrcPath: string | undefined;
    let savedElrcPath: string | undefined;

    if (lrcResult.elrcContent) {
      savedElrcPath = await this.deps.lyricsService.writeSidecarLyric({
        audioFilePath: params.audioFilePath,
        format: 'elrc',
        content: lrcResult.elrcContent,
      });
    }
    if (lrcResult.lrcContent) {
      savedLrcPath = await this.deps.lyricsService.writeSidecarLyric({
        audioFilePath: params.audioFilePath,
        format: 'lrc',
        content: lrcResult.lrcContent,
      });
    } else if (!lrcResult.elrcContent && lrcResult.content && lrcResult.format) {
      const saved = await this.deps.lyricsService.writeSidecarLyric({
        audioFilePath: params.audioFilePath,
        format: lrcResult.format,
        content: lrcResult.content,
      });
      if (lrcResult.format === 'elrc') savedElrcPath = saved;
      else savedLrcPath = saved;
    }

    if (savedLrcPath || savedElrcPath) {
      await this.deps.catalogRepo.upsertLyricsPaths({
        songId: params.songId,
        lrcPath: savedLrcPath,
        elrcPath: savedElrcPath ?? null,
        source: lrcResult.elrcProvider ?? lrcResult.lrcProvider ?? lrcResult.provider ?? null,
      });
    }
  }

  private async fetchAndSaveDualLyrics(params: {
    songId: number;
    audioFilePath: string;
    title: string;
    artist: string;
    album?: string;
    durationSec?: number;
    providers?: Array<'netease' | 'qqmusic' | 'kugou' | 'musixmatch' | 'lrclib'>;
    leadInMs?: number;
  }): Promise<void> {
    const lrcResult = await this.deps.lyricsService.runProviderCascade(
      {
        title: params.title,
        artist: params.artist,
        album: params.album,
        durationSec: params.durationSec || undefined,
      },
      params.providers,
      { leadInMs: params.leadInMs },
    );

    if (!lrcResult.success) return;

    let savedLrcPath: string | undefined;
    let savedElrcPath: string | undefined;

    if (lrcResult.elrcContent) {
      savedElrcPath = await this.deps.lyricsService.writeSidecarLyric({
        audioFilePath: params.audioFilePath,
        format: 'elrc',
        content: lrcResult.elrcContent,
      });
    }
    if (lrcResult.lrcContent) {
      savedLrcPath = await this.deps.lyricsService.writeSidecarLyric({
        audioFilePath: params.audioFilePath,
        format: 'lrc',
        content: lrcResult.lrcContent,
      });
    } else if (!lrcResult.elrcContent && lrcResult.content && lrcResult.format) {
      const saved = await this.deps.lyricsService.writeSidecarLyric({
        audioFilePath: params.audioFilePath,
        format: lrcResult.format,
        content: lrcResult.content,
      });
      if (lrcResult.format === 'elrc') savedElrcPath = saved;
      else savedLrcPath = saved;
    }

    if (savedLrcPath || savedElrcPath) {
      await this.deps.catalogRepo.upsertLyricsPaths({
        songId: params.songId,
        lrcPath: savedLrcPath,
        elrcPath: savedElrcPath ?? null,
        source: lrcResult.elrcProvider ?? lrcResult.lrcProvider ?? lrcResult.provider ?? null,
      });
    }
  }

  async reconcileInterruptedJobsOnStartup(): Promise<{
    reconciledTracks: number;
    cleanedTempFiles: number;
    reconciledReplacements: number;
  }> {
    let reconciledTracks = 0;
    let cleanedTempFiles = 0;
    let reconciledReplacements = 0;

    // Reconcile media activation journals, active.json pointers, and stranded assets FIRST
    await this.deps.mediaStorage.reconcileOnStartup();

    const jobs = await this.deps.pipelineRepo.listDownloadJobs();
    for (const entry of jobs) {
      if (entry.job.status === 'cancelled') continue;
      for (const track of entry.tracks) {
        if (entry.job.status === 'cancelling' || track.status === 'cancelling') {
          await this.deps.pipelineRepo.finalizeCancelledDownloadTrack(track.id);
          continue;
        }
        if (track.status === 'downloading' || track.status === 'processing') {
          const reason = 'Worker restarted while track pipeline was in progress';
          const emitted = await this.emitTrackEvent(
            track,
            'download.track.failed',
            'failed',
            track.aggregateVersion + 1,
            {
              downloadJobId: track.downloadJobId,
              trackJobId: track.id,
              reason,
              sessionId: track.sessionId,
              queueItemId: track.queueItemId,
            } satisfies DownloadTrackFailedPayload,
            null,
            reason,
          );
          if (emitted.emitted) {
            reconciledTracks++;
          } else if (emitted.reason === 'cancelled') {
            await this.deps.pipelineRepo.finalizeCancelledDownloadTrack(track.id);
          }
        }
      }
    }

    const interruptedReplacements =
      await this.deps.pipelineRepo.listInterruptedReplacementJobs();
    for (const rep of interruptedReplacements) {
      const recovery = await this.deps.mediaStorage.getReplacementJobRecoveryState(rep.id);
      if (recovery.hasJournals && recovery.allPgCommitted) {
        await this.deps.pipelineRepo.updateReplacementJob(rep.id, {
          status: 'completed',
          progress: 100,
          message: 'Replacement completed prior to worker restart.',
          error: null,
          postCommitError: 'Worker restarted before replacement job status was finalised',
        });
      } else if (rep.status === 'cancelling') {
        const rbErr = recovery.anyRollbackFailed
          ? recovery.unresolvedErrors.join('; ') || 'Unresolved activation recovery'
          : rep.rollbackError ?? null;
        await this.deps.pipelineRepo.updateReplacementJob(rep.id, {
          status: recovery.anyRollbackFailed ? 'failed' : 'cancelled',
          progress: 0,
          message: recovery.anyRollbackFailed
            ? 'Replacement cancellation rollback failed during restart recovery'
            : 'Replacement cancelled prior to worker restart.',
          error: recovery.anyRollbackFailed ? rbErr : null,
          rollbackError: rbErr,
        });
      } else {
        const reason = 'Worker restarted while replacement job was in progress';
        await this.deps.pipelineRepo.updateReplacementJob(rep.id, {
          status: 'failed',
          progress: 0,
          message: reason,
          error: reason,
          rollbackError: recovery.anyRollbackFailed
            ? recovery.unresolvedErrors.join('; ') || 'Unresolved activation recovery'
            : rep.rollbackError ?? null,
        });
      }
      reconciledReplacements++;
    }

    const hasUnresolvedRecovery = await this.deps.mediaStorage
      .hasUnresolvedJournals()
      .catch(() => false);

    try {
      const entries = await fs.readdir(this.deps.downloadsDir, { withFileTypes: true });
      for (const entry of entries) {
        const target = path.join(this.deps.downloadsDir, entry.name);
        if (entry.isFile()) {
          await fs.rm(target, { force: true });
          cleanedTempFiles++;
        } else if (entry.isDirectory() && entry.name.startsWith('tmp_')) {
          if (
            hasUnresolvedRecovery &&
            (entry.name.startsWith('tmp_bak_') || entry.name.startsWith('tmp_inst_bak_'))
          ) {
            continue;
          }
          await fs.rm(target, { recursive: true, force: true });
          cleanedTempFiles++;
        }
      }
    } catch {
      // downloadsDir may not exist yet
    }

    return { reconciledTracks, cleanedTempFiles, reconciledReplacements };
  }

  async processTrackJob(
    trackJobId: string,
    opts?: { signal?: AbortSignal; attemptNumber?: number; throwOnQueuePaused?: boolean },
  ): Promise<void> {
    const initial = await this.findTrackWithJob(trackJobId);
    if (!initial) return;
    if (initial.jobStatus === 'cancelling' || initial.track.status === 'cancelling') {
      await this.deps.pipelineRepo.finalizeCancelledDownloadTrack(initial.track.id);
      return;
    }
    if (initial.jobStatus === 'cancelled' || initial.track.status !== 'queued') {
      return;
    }

    const paused =
      (await this.deps.isQueuePaused?.().catch(() => false)) ||
      (await this.deps.pipelineRepo.isDownloadQueuePaused?.().catch(() => false));
    if (paused) {
      this.deps.logger.info(
        { trackJobId: initial.track.id, downloadJobId: initial.track.downloadJobId },
        'Download queue is paused; leaving track queued without processing',
      );
      if (opts?.throwOnQueuePaused) {
        throw new DownloadQueuePausedError(initial.track.id);
      }
      return;
    }

    const { track, libraryId } = initial;
    let matchedSoulseekSelection: SlskdSearchSelection | null = null;
    const lib = await this.deps.catalogRepo.findLibraryById(libraryId);
    const libraryRoot = lib?.path ?? this.deps.downloadsDir;
    let nextVersion = track.aggregateVersion + 1;

    const targetNormTitle = normalizeSongTitle(track.title);
    const targetPrimaryArtist = resolvePrimaryArtistName(
      track.artist,
      track.metadata?.artists,
      track.metadata?.albumArtist,
    );
    const titleMatches = (await this.deps.catalogRepo.findSongsByLibrary(libraryId)).filter(
      (s) => s.normalizedTitle === targetNormTitle,
    );
    let existingSong = null;
    for (const cand of titleMatches) {
      const candArtists = await this.deps.catalogRepo.getSongArtists(cand.id);
      const candPrimary = candArtists[0]?.name?.trim().toLocaleLowerCase();
      if (candPrimary === targetPrimaryArtist.toLocaleLowerCase()) {
        existingSong = cand;
        break;
      }
    }

    const resolvedPaths = await resolveTrackLibraryPaths({
      libraryRoot,
      title: track.title,
      artist: track.artist,
      artists: track.metadata?.artists,
      albumArtist: track.metadata?.albumArtist,
      existingSong,
      extension: 'mp3',
    });

    const safeTitle = resolvedPaths.trackStem;
    const rawDownloadPath = path.join(this.deps.downloadsDir, `${track.id}-${safeTitle}.mp3`);
    const finalOriginalPath = resolvedPaths.originalPath;
    const instOut = resolvedPaths.instrumentalPath;
    const vocOut = resolvedPaths.vocalPath;
    const abortController = new AbortController();
    const unlinkAbort = this.linkExternalAbort(abortController, opts?.signal);
    const cancelWatch = setInterval(() => {
      void this.findTrackWithJob(track.id)
        .then((res) => {
          if (
            !res ||
            res.track.status === 'cancelled' ||
            res.track.status === 'cancelling' ||
            res.jobStatus === 'cancelled' ||
            res.jobStatus === 'cancelling'
          ) {
            abortController.abort();
          }
        })
        .catch(() => {});
    }, 500);

    let tempArtworkFile: string | null = null;
    let terminalEventEmitted = false;
    let finalizeCancelledOnExit = false;

    try {
      const runtimeSettings = await this.deps.pipelineRepo.getRuntimePipelineSettings();

      // Fetch lyrics alongside the original download so instrumental failures cannot skip them.
      const lyricsPromise = runtimeSettings.downloader.autoFetchLyrics
        ? this.fetchDualLyrics({
            title: track.title,
            artist: track.artist,
            album: track.album ?? undefined,
            durationSec: track.duration || undefined,
            providers: runtimeSettings.lyricProviders.providers,
            leadInMs: runtimeSettings.lyricProviders.leadInMs,
          }).catch((lrcErr) => {
            this.deps.logger.warn({ trackJobId, err: lrcErr }, 'Lyrics fetch failed cleanly');
            return null;
          })
        : null;

      // 1. Downloading state -> Outbox
      const downloadingRes = await this.emitTrackEvent(
        track,
        'download.track.downloading',
        'downloading',
        nextVersion,
        {
          downloadJobId: track.downloadJobId,
          trackJobId: track.id,
          sessionId: track.sessionId,
          queueItemId: track.queueItemId,
          status: 'downloading',
        } satisfies DownloadTrackProcessingPayload,
      );
      if (!downloadingRes.emitted) {
        if (downloadingRes.reason === 'cancelled') {
          throw new JobCancelledError(track.id);
        }
        throw new TrackTransitionConflictError(
          track.id,
          'downloading',
          downloadingRes.reason,
          downloadingRes.persistedJobStatus,
          downloadingRes.persistedTrackStatus,
        );
      }
      nextVersion++;

      await this.assertNotCancelled(track.id, abortController.signal);

      // Resolve candidates in the administrator-configured source order.
      // Only adapters that are actually implemented can be selected by the worker.
      const soulseekRoots = (this.deps.slskd?.downloadRoots ?? []).filter((root) => {
        try { return fsSync.statSync(root).isDirectory(); } catch { return false; }
      });
      const soulseekConfigured = Boolean(this.deps.slskd?.baseUrl && this.deps.slskd.apiKey && soulseekRoots.length > 0);
      const enabledSources = getImplementedDownloadSourceOrder(runtimeSettings.downloadSources, { soulseekConfigured });
      if (runtimeSettings.downloadSources.providers.some((provider) => provider.id === 'soulseek' && provider.enabled) && !soulseekConfigured) {
        this.deps.logger.warn(
          { trackJobId, configured: Boolean(this.deps.slskd), mountedRoots: soulseekRoots.length },
          'Soulseek is enabled in provider settings but its API credentials or local shared download mount are unavailable; keeping it fail-closed',
        );
      }
      const soulseekProviderConfig = runtimeSettings.downloadSources.providers.find((provider) => provider.id === 'soulseek');
      const slskdClient = soulseekConfigured && this.deps.slskd
        ? new SlskdClient({
            baseUrl: this.deps.slskd.baseUrl,
            apiKey: this.deps.slskd.apiKey,
            timeoutMs: Math.min(
              runtimeSettings.downloadSources.soulseek.timeoutSeconds * 1_000,
              soulseekProviderConfig?.timeoutMs ?? runtimeSettings.downloadSources.soulseek.timeoutSeconds * 1_000,
            ),
          })
        : null;
      const soulseekSettings: SlskdSearchSettings = {
        search_retries: runtimeSettings.downloadSources.soulseek.searchRetries,
        search_poll_seconds: runtimeSettings.downloadSources.soulseek.searchPollSeconds,
        download_timeout_seconds: runtimeSettings.downloadSources.soulseek.downloadTimeoutSeconds,
        queued_timeout_seconds: runtimeSettings.downloadSources.soulseek.queuedTimeoutSeconds,
        max_parallel_downloads: runtimeSettings.downloadSources.soulseek.maxParallelDownloads,
        poll_interval_seconds: runtimeSettings.downloadSources.soulseek.pollIntervalSeconds,
        poll_max_attempts: runtimeSettings.downloadSources.soulseek.pollMaxAttempts,
        match_min_score: runtimeSettings.downloadSources.soulseek.matchMinScore,
        duration_tolerance_seconds: runtimeSettings.downloadSources.soulseek.durationToleranceSeconds,
        duration_tolerance_percent: runtimeSettings.downloadSources.soulseek.durationTolerancePercent,
        mix_duration_tolerance_percent: runtimeSettings.downloadSources.soulseek.mixDurationTolerancePercent,
        extensions: runtimeSettings.downloadSources.soulseek.extensions,
        avoid_formats: runtimeSettings.downloadSources.soulseek.avoidFormats,
        extensions_whitelist: runtimeSettings.downloadSources.soulseek.extensionsWhitelist,
        min_bitrate: runtimeSettings.downloadSources.soulseek.minBitrate,
        max_bitrate: runtimeSettings.downloadSources.soulseek.maxBitrate,
        strict_format_priority: runtimeSettings.downloadSources.soulseek.strictFormatPriority,
        download_attempts: runtimeSettings.downloadSources.soulseek.downloadAttempts,
        advanced: runtimeSettings.downloadSources.soulseek.advanced,
        unknown_bitrate: runtimeSettings.downloadSources.soulseek.unknownBitrate,
        format_min_bitrate: runtimeSettings.downloadSources.soulseek.formatMinBitrate,
        prefer_bitrate: runtimeSettings.downloadSources.soulseek.preferBitrate,
      };
      let slskdConnectionChecked = false;
      let soulseekRemoteRoots: string[] = [];
      const resolveMatchedSoulseek = async () => {
        if (!slskdClient) throw new Error('Soulseek is not configured with a reachable local download mount');
        if (!slskdConnectionChecked) {
          const status = await slskdClient.testConnection(abortController.signal);
          await this.assertNotCancelled(track.id, abortController.signal);
          if (!status.reachable || status.connected !== true || status.loggedIn !== true) {
            throw new Error(status.message || 'slskd is not logged in and connected to Soulseek');
          }
          soulseekRemoteRoots = await slskdClient.remoteDownloadDirectories(abortController.signal);
          await this.assertNotCancelled(track.id, abortController.signal);
          slskdConnectionChecked = true;
        }
        return searchSlskdCandidates({
          client: slskdClient,
          song: {
            name: track.title,
            artists: track.metadata?.artists?.length ? track.metadata.artists : [track.artist],
            album_name: track.album ?? undefined,
            duration: track.duration || undefined,
          },
          settings: soulseekSettings,
          signal: abortController.signal,
          onProgress: (percent, message) => {
            this.deps.logger.debug(
              { trackJobId, percent, message, progressSource: 'slskd-search' },
              'Soulseek search progress',
            );
          },
        });
      };

      const resolveMatchedYouTube = async (source: 'youtube_music' | 'youtube') => {
        const trackMeta = {
          title: track.title,
          artist: track.artist,
          album: track.album ?? undefined,
          duration: track.duration || undefined,
        };
        const preferExecutorFirstInIsolatedTest =
          process.env.NODE_ENV === 'test' &&
          !this.deps.fetchFn &&
          Boolean(this.deps.executor.searchCandidates);

        if (!preferExecutorFirstInIsolatedTest) {
          const innerTubeMatch = await matchSpotifyTrackToYouTube(trackMeta, {
            source,
            fetchFn: this.deps.fetchFn,
            signal: abortController.signal,
          }).catch((innerErr) => {
            if (abortController.signal.aborted) throw innerErr;
            return null;
          });
          if (innerTubeMatch?.candidate?.url && innerTubeMatch.score >= 40) {
            return innerTubeMatch;
          }
        }

        if (this.deps.executor.searchCandidates) {
          const executorMatch = await matchSpotifyTrackToYouTube(trackMeta, {
            source,
            fetchFn: this.deps.fetchFn,
            searchCandidatesFn: (query, candidateSource) => {
              const providerConfig = runtimeSettings.downloadSources.providers.find(
                (provider) => provider.id === candidateSource,
              );
              return this.deps.executor.searchCandidates!(
                query,
                candidateSource,
                abortController.signal,
                providerConfig?.timeoutMs,
              );
            },
            signal: abortController.signal,
          });
          if (executorMatch?.candidate?.url && executorMatch.score >= 40) {
            return executorMatch;
          }
        }
        return null;
      };

      const resolveMatchedSoundCloud = async () => {
        if (!this.deps.executor.searchSoundCloudCandidates) return null;
        const providerConfig = runtimeSettings.downloadSources.providers.find((provider) => provider.id === 'soundcloud');
        const query = `${track.artist} ${track.title}`.trim();
        const candidates = await this.deps.executor.searchSoundCloudCandidates(
          query,
          abortController.signal,
          providerConfig?.timeoutMs,
        );
        const ranked = candidates
          .map((candidate) => ({ candidate, score: scoreSoundCloudCandidate(track.title, track.artist, track.duration || 0, candidate) }))
          .filter((item): item is { candidate: SoundCloudCandidate; score: number } => item.score !== null)
          .sort((a, b) => b.score - a.score);
        const best = ranked[0];
        return best ? { candidate: best.candidate, score: Math.round(best.score * 100), isLowConfidence: false } : null;
      };

      const explicitSource = resolveExplicitDownloadSource(track);
      if (explicitSource.provider) {
        const configuredProvider = runtimeSettings.downloadSources.providers.find(
          (provider) => provider.id === explicitSource.provider,
        );
        if (!configuredProvider?.enabled) {
          throw new Error(`The explicitly selected download provider ${explicitSource.provider} is disabled`);
        }
      }
      const hasExplicitYoutubeUrl = Boolean(track.youtubeUrl || explicitSource.url);
      const explicitSoundCloudUrl = explicitSource.provider === 'soundcloud' ? explicitSource.url : null;
      const searchBeforeExplicitSoundCloud = Boolean(explicitSoundCloudUrl && runtimeSettings.downloadSources.fallbackEnabled);
      let effectiveYoutubeUrl = searchBeforeExplicitSoundCloud ? null : explicitSource.url;
      let matchedSource: 'youtube_music' | 'youtube' | 'soundcloud' | 'soulseek' | null =
        searchBeforeExplicitSoundCloud
          ? null
          : explicitSource.provider === 'youtube_music' || explicitSource.provider === 'youtube' || explicitSource.provider === 'soundcloud'
            ? explicitSource.provider
            : null;
      if (!effectiveYoutubeUrl) {
        if (enabledSources.length === 0) {
          throw new Error('No enabled, implemented download sources are configured');
        }
        const soundCloudIndex = enabledSources.indexOf('soundcloud');
        const sourceOrder = searchBeforeExplicitSoundCloud
          ? enabledSources.slice(0, soundCloudIndex)
          : runtimeSettings.downloadSources.fallbackEnabled
            ? enabledSources
            : enabledSources.slice(0, 1);
        let lastSourceMatchError: unknown = null;
        for (const source of sourceOrder) {
          try {
            if (source === 'soulseek') {
              const soulseekMatch = await resolveMatchedSoulseek();
              if (soulseekMatch.status === 'selected') {
                matchedSoulseekSelection = soulseekMatch;
                matchedSource = 'soulseek';
                break;
              }
              lastSourceMatchError = new Error(`Soulseek ${soulseekMatch.reason}: ${soulseekMatch.detail}`);
              this.deps.logger.warn(
                { trackJobId, reason: soulseekMatch.reason, detail: soulseekMatch.detail },
                'Soulseek search did not find a downloadable match',
              );
              if (!runtimeSettings.downloadSources.fallbackEnabled) break;
              continue;
            }
            const matched = source === 'soundcloud' ? await resolveMatchedSoundCloud() : await resolveMatchedYouTube(source);
            if (matched?.candidate?.url && matched.score >= 40) {
              effectiveYoutubeUrl = matched.candidate.url;
              matchedSource = source;
              if (matched.isLowConfidence) {
                this.deps.logger.warn(
                  { trackJobId, score: matched.score, source },
                  'Accepted marginal-confidence source match (score >= 40)',
                );
              }
              break;
            }
          } catch (matchErr) {
            if (abortController.signal.aborted) throw new JobCancelledError(track.id);
            lastSourceMatchError = matchErr;
            this.deps.logger.warn(
              { trackJobId, source, err: matchErr },
              'Download source candidate matching failed',
            );
            if (!runtimeSettings.downloadSources.fallbackEnabled) break;
          }
        }
        if (
          !effectiveYoutubeUrl &&
          !matchedSource &&
          sourceOrder.length === 1 &&
          sourceOrder[0] === 'soulseek' &&
          lastSourceMatchError
        ) {
          throw lastSourceMatchError;
        }
        if (!effectiveYoutubeUrl && !matchedSource && explicitSoundCloudUrl) {
          effectiveYoutubeUrl = explicitSoundCloudUrl;
          matchedSource = 'soundcloud';
        }
        // Keep executor-level metadata resolution as a compatibility path for
        // integrations that can resolve a track without a prevalidated URL.
        // The production yt-dlp executor still rejects missing URLs safely.
      } else if (!explicitSource.provider) {
        try {
          const parsedHost = new URL(effectiveYoutubeUrl).hostname.toLowerCase();
          if (parsedHost === 'music.youtube.com') {
            matchedSource = 'youtube_music';
          } else if (parsedHost === 'youtube.com' || parsedHost.endsWith('.youtube.com') || parsedHost === 'youtu.be') {
            matchedSource = 'youtube';
          }
        } catch {
          // Validation handled by executor.downloadAudio
        }
      }
      await this.assertNotCancelled(track.id, abortController.signal);

      // Duplicate download guard: reuse already validated library file if intact
      let reuseExistingOriginal = false;
      if (fsSync.existsSync(finalOriginalPath)) {
        try {
          await validateOriginalRecordingFile(finalOriginalPath);
          reuseExistingOriginal = true;
        } catch {
          reuseExistingOriginal = false;
        }
      }

      if (reuseExistingOriginal && matchedSoulseekSelection) {
        await matchedSoulseekSelection.dispose();
        matchedSoulseekSelection = null;
      }

      if (!reuseExistingOriginal) {
        const matchedSourceIndex = matchedSource ? enabledSources.indexOf(matchedSource) : -1;
        const fallbackSources = runtimeSettings.downloadSources.fallbackEnabled
          ? explicitSoundCloudUrl
            ? enabledSources.slice(matchedSourceIndex + 1)
            : hasExplicitYoutubeUrl
              ? enabledSources.filter((source) => source !== matchedSource)
              : matchedSource
                ? enabledSources.slice(matchedSourceIndex + 1)
                : []
          : [];
        const attemptSources: Array<'youtube_music' | 'youtube' | 'soundcloud' | 'soulseek' | null> = [
          matchedSource,
          ...fallbackSources,
        ];
        if (attemptSources.length === 0) attemptSources.push(null);

        let downloaded = false;
        let lastDownloadError: unknown = null;
        for (const source of attemptSources) {
          if (source === 'soulseek') {
            let selection = matchedSoulseekSelection;
            matchedSoulseekSelection = null;
            if (!selection) {
              try {
                const result = await resolveMatchedSoulseek();
                if (result.status !== 'selected') {
                  lastDownloadError = new Error(`Soulseek ${result.reason}: ${result.detail}`);
                  if (!runtimeSettings.downloadSources.fallbackEnabled) break;
                  continue;
                }
                selection = result;
              } catch (searchErr) {
                if (abortController.signal.aborted) throw new JobCancelledError(track.id);
                lastDownloadError = searchErr;
                this.deps.logger.warn({ trackJobId, source, err: searchErr }, 'Soulseek fallback search failed');
                if (!runtimeSettings.downloadSources.fallbackEnabled) break;
                continue;
              }
            }

            try {
              if (!slskdClient) throw new Error('Soulseek client is not configured');
              for (const candidate of selection.selected) {
                await this.assertNotCancelled(track.id, abortController.signal);
                try {
                  await slskdClient.enqueueDownload(candidate.username, candidate, abortController.signal);
                  const localFile = await waitForSlskdFile({
                    client: slskdClient,
                    roots: soulseekRoots,
                    remoteRoots: soulseekRemoteRoots,
                    songTitle: track.title,
                    soulseekFilename: candidate.filename,
                    username: candidate.username,
                    expectedSize: Number(candidate.size ?? 0),
                    extensions: soulseekSettings.extensions_whitelist ? soulseekSettings.extensions : undefined,
                    settings: {
                      poll_interval_seconds: soulseekSettings.poll_interval_seconds,
                      poll_max_attempts: soulseekSettings.poll_max_attempts,
                      queued_timeout_seconds: soulseekSettings.queued_timeout_seconds,
                    },
                    deadline: selection.deadline,
                    signal: abortController.signal,
                    onProgress: (percent, message, progressSource) => {
                      this.deps.logger.debug(
                        { trackJobId, percent, message, progressSource },
                        'Soulseek transfer progress',
                      );
                    },
                  });
                  if (!localFile) {
                    await giveUpOnSlskdCandidate({
                      client: slskdClient,
                      username: candidate.username,
                      filename: candidate.filename,
                      signal: abortController.signal,
                    });
                    lastDownloadError = new Error('Soulseek transfer failed or timed out before a complete local file was found');
                    continue;
                  }

                  const actualMetadata = await readSlskdAudioMetadata(localFile, abortController.signal);
                  await this.assertNotCancelled(track.id, abortController.signal);
                  const expectedArtists = track.metadata?.artists?.length ? track.metadata.artists : [track.artist];
                  const verification = verifySlskdDownloadedAudioMetadata({
                    expected: {
                      name: track.title,
                      artists: expectedArtists,
                      album_name: track.album ?? undefined,
                      duration: track.duration || undefined,
                      spotify_name: track.title,
                      spotify_artists: expectedArtists,
                    },
                    actual: actualMetadata,
                    fileName: localFile,
                    toleranceSeconds: soulseekSettings.duration_tolerance_seconds,
                    tolerancePercent: soulseekSettings.duration_tolerance_percent,
                    mixTolerancePercent: soulseekSettings.mix_duration_tolerance_percent,
                  });
                  if (!verification.matches) {
                    this.deps.logger.warn(
                      { trackJobId, candidate: candidate.filename, reason: verification.reason, label: verification.label },
                      'Soulseek candidate failed downloaded-audio metadata verification',
                    );
                    await giveUpOnSlskdCandidate({
                      client: slskdClient,
                      username: candidate.username,
                      filename: candidate.filename,
                      signal: abortController.signal,
                    });
                    lastDownloadError = new Error(verification.label ?? verification.reason ?? 'Soulseek downloaded audio did not match the requested track');
                    continue;
                  }

                  await stageSlskdAudioAsMp3({
                    sourcePath: localFile,
                    targetPath: rawDownloadPath,
                    bitrateKbps: runtimeSettings.downloader.audioBitrateKbps,
                    timeoutMs: (soulseekSettings.download_timeout_seconds ?? 600) * 1_000,
                    signal: abortController.signal,
                  });
                  await this.assertNotCancelled(track.id, abortController.signal);
                  await validateOriginalRecordingFile(rawDownloadPath);
                  effectiveYoutubeUrl = null;
                  matchedSource = 'soulseek';
                  downloaded = true;
                  break;
                } catch (candidateErr) {
                  if (abortController.signal.aborted) throw new JobCancelledError(track.id);
                  await removeYtDlpArtifacts(rawDownloadPath);
                  await giveUpOnSlskdCandidate({
                    client: slskdClient,
                    username: candidate.username,
                    filename: candidate.filename,
                  });
                  lastDownloadError = candidateErr;
                  this.deps.logger.warn(
                    { trackJobId, candidate: candidate.filename, err: candidateErr },
                    'Soulseek candidate failed; trying the next ranked peer/file',
                  );
                }
              }
            } finally {
              await selection.dispose();
            }
            if (downloaded) break;
            if (!runtimeSettings.downloadSources.fallbackEnabled) break;
            continue;
          }

          let sourceUrl: string | null = effectiveYoutubeUrl;
          if (source && source !== matchedSource) {
            if (source === 'soundcloud' && explicitSoundCloudUrl) {
              sourceUrl = explicitSoundCloudUrl;
            } else {
              try {
                const fallbackMatch = source === 'soundcloud' ? await resolveMatchedSoundCloud() : await resolveMatchedYouTube(source);
                if (!fallbackMatch?.candidate?.url || fallbackMatch.score < 40) continue;
                sourceUrl = fallbackMatch.candidate.url;
              } catch (fallbackSearchErr) {
                if (abortController.signal.aborted) throw new JobCancelledError(track.id);
                this.deps.logger.warn(
                  { trackJobId, source, err: fallbackSearchErr },
                  'Fallback source search failed',
                );
                continue;
              }
            }
          }

          try {
            await this.deps.executor.downloadAudio({
              track: { ...track, youtubeUrl: sourceUrl },
              targetAudioPath: rawDownloadPath,
              signal: abortController.signal,
              format: 'mp3',
              bitrateKbps: runtimeSettings.downloader.audioBitrateKbps,
              youtubeUrl: source === 'soundcloud' ? undefined : sourceUrl ?? undefined,
              sourceUrl: sourceUrl ?? undefined,
              sourceProvider: source ?? undefined,
              timeoutMs: source
                ? runtimeSettings.downloadSources.providers.find((provider) => provider.id === source)?.timeoutMs
                : undefined,
              maxAttempts: source
                ? runtimeSettings.downloadSources.providers.find((provider) => provider.id === source)?.maxAttempts
                : undefined,
            });
            await this.assertNotCancelled(track.id, abortController.signal);
            await validateOriginalRecordingFile(rawDownloadPath);
            effectiveYoutubeUrl = sourceUrl;
            matchedSource = source;
            downloaded = true;
            break;
          } catch (downloadErr) {
            await removeYtDlpArtifacts(rawDownloadPath);
            if (abortController.signal.aborted) throw new JobCancelledError(track.id);
            lastDownloadError = downloadErr;
            this.deps.logger.warn(
              { trackJobId, source, youtubeUrl: sourceUrl, err: downloadErr },
              'Download source failed; checking the next configured provider',
            );
          }
        }
        if (!downloaded) {
          throw lastDownloadError ?? new Error('All enabled download sources failed');
        }
      } else {
        await this.assertNotCancelled(track.id, abortController.signal);
      }

      // 2. Processing state -> Outbox
      const processingRes = await this.emitTrackEvent(
        track,
        'download.track.processing',
        'processing',
        nextVersion,
        {
          downloadJobId: track.downloadJobId,
          trackJobId: track.id,
          sessionId: track.sessionId,
          queueItemId: track.queueItemId,
          status: 'processing',
        } satisfies DownloadTrackProcessingPayload,
      );
      if (!processingRes.emitted) {
        if (processingRes.reason === 'cancelled') {
          throw new JobCancelledError(track.id);
        }
        throw new TrackTransitionConflictError(
          track.id,
          'processing',
          processingRes.reason,
          processingRes.persistedJobStatus,
          processingRes.persistedTrackStatus,
        );
      }
      nextVersion++;

      await this.assertNotCancelled(track.id, abortController.signal);

      // The downloaded recording is authoritative: keep its validated embedded front cover
      // whenever present. Provider artwork is a fallback (Spotify -> YouTube -> Deezer -> iTunes
      // -> MusicBrainz/CoverArtArchive/Fanart.tv -> TheAudioDB + 30-day cache), followed by
      // any pre-existing catalog cover, and is embedded into both MP3s before catalogue import.
      const downloadedAudioPath = reuseExistingOriginal ? finalOriginalPath : rawDownloadPath;
      const existingAlbum = existingSong?.albumId
        ? await this.deps.catalogRepo.getAlbumById(existingSong.albumId)
        : null;
      let soundCloudMetadata: SoundCloudTrackMetadata | null = null;
      if (matchedSource === 'soundcloud' && effectiveYoutubeUrl && this.deps.executor.resolveSoundCloudTrackMetadata) {
        try {
          const soundCloudConfig = runtimeSettings.downloadSources.providers.find((provider) => provider.id === 'soundcloud');
          soundCloudMetadata = await this.deps.executor.resolveSoundCloudTrackMetadata(
            effectiveYoutubeUrl,
            abortController.signal,
            soundCloudConfig?.timeoutMs,
          );
        } catch (metadataError) {
          if (abortController.signal.aborted) throw new JobCancelledError(track.id);
          this.deps.logger.warn(
            { trackJobId, err: metadataError },
            'SoundCloud metadata lookup failed; continuing with supplied track metadata',
          );
        }
      }
      const resolvedTrackTitle = track.title?.trim() || soundCloudMetadata?.title || track.title;
      const resolvedTrackArtist = track.artist?.trim() || soundCloudMetadata?.artist || track.artist;
      const resolvedTrackAlbum = track.album?.trim() || soundCloudMetadata?.album || track.album;
      const resolvedTrackDuration = track.duration || soundCloudMetadata?.duration || 0;
      const resolvedArtists = track.metadata?.artists?.length
        ? track.metadata.artists
        : soundCloudMetadata?.artist
          ? [soundCloudMetadata.artist]
          : track.metadata?.artists;
      const resolvedReleaseYear = track.metadata?.releaseYear ?? soundCloudMetadata?.year;
      const resolvedReleaseDate = track.metadata?.releaseDate ?? soundCloudMetadata?.releaseDate;
      const resolvedGenre = track.metadata?.genre ?? soundCloudMetadata?.genre;
      const artworkData = await this.resolveTrackArtwork({
        audioPath: downloadedAudioPath,
        artworkUrl: soundCloudMetadata?.artworkUrl ?? track.artworkUrl,
        spotifyUrl: track.spotifyUrl,
        spotifyId: track.metadata?.spotifyId,
        youtubeUrl: isYouTubeDownloadSource(matchedSource) ? effectiveYoutubeUrl : null,
        title: resolvedTrackTitle,
        artist: resolvedTrackArtist,
        artists: resolvedArtists,
        album: resolvedTrackAlbum,
        existingArtworkPaths: [existingSong?.artworkPath, existingAlbum?.artworkPath],
        signal: abortController.signal,
      });
      // Artwork is best-effort: keep the audio pipeline moving when no verified cover is available.
      if (artworkData?.buffer) {
        tempArtworkFile = await this.writeTempArtworkFile(
          this.deps.downloadsDir,
          `tmp_art_${track.id}`,
          artworkData,
        );
      }

      const artistsList = normalizeArtistList(resolvedTrackArtist, resolvedArtists);
      const displayArtists = formatArtistsForTag(resolvedTrackArtist, artistsList);
      const trackYear =
        resolvedReleaseYear ??
        (resolvedReleaseDate
          ? Number.parseInt(resolvedReleaseDate.slice(0, 4), 10) || undefined
          : undefined);

      const baseTagPayload: Omit<Mp3TagPayload, 'variant' | 'lyricsText'> = {
        title: resolvedTrackTitle,
        artist: displayArtists,
        artists: artistsList,
        album: resolvedTrackAlbum ?? undefined,
        albumArtist: track.metadata?.albumArtist ?? artistsList[0],
        trackNumber: track.metadata?.trackNumber ?? undefined,
        totalTracks: track.metadata?.totalTracks ?? undefined,
        discNumber: track.metadata?.discNumber ?? undefined,
        year: trackYear,
        releaseDate: resolvedReleaseDate ?? undefined,
        genre: resolvedGenre ?? undefined,
        isrc: track.metadata?.isrc ?? undefined,
        spotifyId: track.metadata?.spotifyId ?? undefined,
        provenance: track.metadata?.provenance ?? undefined,
        sourceUrl: effectiveYoutubeUrl ?? track.spotifyUrl ?? undefined,
      };

      const lyricsResult = lyricsPromise ? await lyricsPromise : null;
      await this.assertNotCancelled(track.id, abortController.signal);
      const plainLyrics = lyricsResult?.success
        ? extractPlainLyricsText(
            lyricsResult.lrcContent ?? lyricsResult.elrcContent ?? lyricsResult.content,
          )
        : null;

      const originalTagTarget = reuseExistingOriginal ? finalOriginalPath : rawDownloadPath;
      if (path.extname(originalTagTarget).toLowerCase() === '.mp3') {
        await writeMp3Tags(originalTagTarget, {
          ...baseTagPayload,
          variant: 'original',
          artworkBuffer: artworkData?.buffer,
          artworkMime: artworkData?.mime,
          lyricsText: plainLyrics,
        });
        if (artworkData?.buffer?.length) {
          await verifyEmbeddedSongArtwork(originalTagTarget, artworkData ?? undefined);
        }
      }
      if (!reuseExistingOriginal) {
        await atomicInstallFile(rawDownloadPath, finalOriginalPath);
      }

      const song = await this.deps.catalogService.importAudioFile(libraryId, finalOriginalPath, {
        title: resolvedTrackTitle,
        artist: displayArtists,
        artists: artistsList,
        album: resolvedTrackAlbum ?? undefined,
        albumArtist: baseTagPayload.albumArtist,
        duration: resolvedTrackDuration,
        trackNumber: baseTagPayload.trackNumber,
        discNumber: baseTagPayload.discNumber,
        genre: baseTagPayload.genre,
        year: trackYear,
        releaseDate: baseTagPayload.releaseDate,
        isrc: baseTagPayload.isrc,
        provenance: baseTagPayload.provenance,
        artworkBuffer: artworkData?.buffer,
        artworkMime: artworkData?.mime,
      });

      const activatedOrig = await this.deps.mediaStorage.stageAndActivate({
        songId: song.id,
        variant: 'original',
        sourceFilePath: finalOriginalPath,
      });

      if (effectiveYoutubeUrl && isYouTubeDownloadSource(matchedSource)) {
        const ytCheck = validateAndCanonicalizeYouTubeUrl(effectiveYoutubeUrl, {
          allowPlaylist: false,
        });
        await this.deps.pipelineRepo
          .upsertSongVerifiedSource({
            songId: song.id,
            youtubeUrl: ytCheck.canonicalUrl ?? effectiveYoutubeUrl,
            videoId: ytCheck.videoId ?? null,
            sourceTitle: track.title,
            sourceArtist: track.artist,
          })
          .catch(() => {});
      }

      await this.assertNotCancelled(track.id, abortController.signal);

      // Persist lyrics after the original is installed and catalogued, before instrumental work.
      if (lyricsResult) {
        try {
          await this.saveDualLyrics({
            songId: song.id,
            audioFilePath: finalOriginalPath,
            result: lyricsResult,
          });
        } catch (lrcErr) {
          this.deps.logger.warn({ trackJobId, err: lrcErr }, 'Lyrics save failed cleanly');
        }
      }

      // Non-blocking Demucs scheduling: original recording is registered and marked ready IMMEDIATELY.
      // Existing valid instrumental + vocals stems are reused and activated right away without invoking Demucs.
      let separationScheduledAsync = false;
      if (!runtimeSettings.downloader.autoSeparateInstrumental) {
        const skippedSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
          separationStatus: 'skipped',
          separationError: null,
        });
        if (skippedSong) {
          await this.emitSongSeparationUpdate({
            song: skippedSong,
            status: 'skipped',
            traceId: track.downloadJobId,
          });
        }
      } else {
        let existingInstValid = false;
        let existingVocValid = false;
        if (fsSync.existsSync(instOut)) {
          try {
            await verifyValidMp3File(instOut);
            existingInstValid = true;
          } catch {
            existingInstValid = false;
            await fs.rm(instOut, { force: true }).catch(() => {});
          }
        }
        if (fsSync.existsSync(vocOut)) {
          try {
            await verifyValidMp3File(vocOut);
            existingVocValid = true;
          } catch {
            existingVocValid = false;
            await fs.rm(vocOut, { force: true }).catch(() => {});
          }
        }

        if (existingInstValid && existingVocValid) {
          try {
            if (path.extname(instOut).toLowerCase() === '.mp3') {
              await writeMp3Tags(instOut, {
                ...baseTagPayload,
                variant: 'instrumental',
                artworkBuffer: artworkData?.buffer,
                artworkMime: artworkData?.mime,
                lyricsText: null,
              });
              if (artworkData?.buffer?.length) {
                await verifyEmbeddedSongArtwork(instOut, artworkData ?? undefined);
              }
            }
            if (path.extname(vocOut).toLowerCase() === '.mp3') {
              await writeMp3Tags(vocOut, {
                ...baseTagPayload,
                variant: 'vocal',
                artworkBuffer: artworkData?.buffer,
                artworkMime: artworkData?.mime,
                lyricsText: null,
              });
              if (artworkData?.buffer?.length) {
                await verifyEmbeddedSongArtwork(vocOut, artworkData ?? undefined);
              }
            }

            const activatedInst = await this.deps.mediaStorage.stageAndActivate({
              songId: song.id,
              variant: 'instrumental',
              sourceFilePath: instOut,
            });
            const activatedVoc = await this.deps.mediaStorage.stageAndActivate({
              songId: song.id,
              variant: 'vocal',
              sourceFilePath: vocOut,
            });
            if (
              !activatedInst?.activePath ||
              !this.deps.mediaStorage.resolveActivePath(song.id, 'instrumental') ||
              !activatedVoc?.activePath ||
              !this.deps.mediaStorage.resolveActivePath(song.id, 'vocal')
            ) {
              throw new Error(`Stem asset activation failed for song ${song.id}`);
            }
            const readyStemSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
              instrumentalAudioPath: instOut,
              vocalAudioPath: vocOut,
              separationStatus: 'ready',
              separationError: null,
              separationCompletedAt: new Date(),
            });
            if (readyStemSong) {
              await this.emitSongSeparationUpdate({
                song: readyStemSong,
                status: 'ready',
                traceId: track.downloadJobId,
              });
            }
          } catch (reuseErr) {
            this.deps.logger.warn(
              { trackJobId: track.id, songId: song.id, err: reuseErr },
              'Reusing existing stems failed; queuing fresh background Demucs separation',
            );
            separationScheduledAsync = true;
          }
        } else {
          separationScheduledAsync = true;
        }

        if (separationScheduledAsync) {
          const requestedAt = new Date();
          const sepJobId = `sep-song-${song.id}`;
          const queuedSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
            separationStatus: 'queued',
            separationJobId: sepJobId,
            separationError: null,
            separationRequestedAt: requestedAt,
          });
          if (queuedSong) {
            await this.emitSongSeparationUpdate({
              song: queuedSong,
              status: 'queued',
              traceId: track.downloadJobId,
            });
          }

          if (typeof this.deps.separationQueue?.enqueueSongSeparation === 'function') {
            try {
              await this.deps.separationQueue.enqueueSongSeparation({
                songId: song.id,
                trackJobId: track.id,
                requestId: sepJobId,
              });
            } catch (enqueueErr) {
              const enqueueMsg =
                enqueueErr instanceof Error ? enqueueErr.message : String(enqueueErr);
              this.deps.logger.warn(
                { trackJobId: track.id, songId: song.id, err: enqueueErr },
                'Failed to enqueue async Demucs job; original recording remains ready and playable',
              );
              const failedSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
                separationStatus: 'failed',
                separationError: enqueueMsg,
              });
              if (failedSong) {
                await this.emitSongSeparationUpdate({
                  song: failedSong,
                  status: 'failed',
                  error: enqueueMsg,
                  traceId: track.downloadJobId,
                });
              }
            }
          }
        }
      }

      await this.assertNotCancelled(track.id, abortController.signal);

      // 3. Emit ready outbox event atomically with track ready status
      const readyRes = await this.emitTrackEvent(
        track,
        'media.track.ready',
        'ready',
        nextVersion,
        {
          downloadJobId: track.downloadJobId,
          trackJobId: track.id,
          songId: song.id,
          assetId: activatedOrig.asset.id,
          assetVersion: activatedOrig.asset.version,
          sha256: activatedOrig.asset.sha256,
          byteSize: activatedOrig.asset.byteSize,
          sessionId: track.sessionId,
          queueItemId: track.queueItemId,
        } satisfies MediaTrackReadyPayload,
        song.id,
      );
      if (!readyRes.emitted) {
        if (readyRes.reason === 'cancelled') {
          throw new JobCancelledError(track.id);
        }
        throw new TrackTransitionConflictError(
          track.id,
          'ready',
          readyRes.reason,
          readyRes.persistedJobStatus,
          readyRes.persistedTrackStatus,
        );
      }
      nextVersion++;
      terminalEventEmitted = true;
    } catch (err) {
      if (err instanceof CancellationNotConfirmedError) {
        this.deps.logger.error(
          { trackJobId: track.id, err },
          'Audio engine cancellation not confirmed; leaving track in cancelling state',
        );
        throw err;
      }
      if (err instanceof TrackTransitionConflictError) {
        throw err;
      }
      if (
        err instanceof JobCancelledError ||
        (await this.isTrackCancelled(track.id, abortController.signal).catch(() => false))
      ) {
        finalizeCancelledOnExit = true;
        this.deps.logger.info({ trackJobId: track.id }, 'Cancelled track pipeline stopped cleanly');
        return;
      }
      if (!terminalEventEmitted) {
        const reason = err instanceof Error ? err.message : String(err);
        const failedRes = await this.emitTrackEvent(
          track,
          'download.track.failed',
          'failed',
          nextVersion,
          {
            downloadJobId: track.downloadJobId,
            trackJobId: track.id,
            reason,
            sessionId: track.sessionId,
            queueItemId: track.queueItemId,
          } satisfies DownloadTrackFailedPayload,
          null,
          reason,
        );
        if (failedRes.emitted) {
          nextVersion++;
          terminalEventEmitted = true;
        } else if (failedRes.reason === 'cancelled') {
          finalizeCancelledOnExit = true;
          this.deps.logger.info({ trackJobId: track.id }, 'Cancelled track pipeline stopped cleanly');
          return;
        } else {
          throw new TrackTransitionConflictError(
            track.id,
            'failed',
            failedRes.reason,
            failedRes.persistedJobStatus,
            failedRes.persistedTrackStatus,
          );
        }
      }
    } finally {
      await matchedSoulseekSelection?.dispose();
      matchedSoulseekSelection = null;
      clearInterval(cancelWatch);
      unlinkAbort();
      await fs.rm(rawDownloadPath, { force: true }).catch(() => {});
      if (tempArtworkFile) {
        await fs.rm(tempArtworkFile, { force: true }).catch(() => {});
      }
      if (finalizeCancelledOnExit) {
        await this.deps.pipelineRepo.finalizeCancelledDownloadTrack(track.id).catch((finErr) => {
          this.deps.logger.warn(
            { trackJobId: track.id, err: finErr },
            'Failed to finalise cancelled download track status',
          );
        });
      }
    }
  }

  /**
   * Independent background GPU Demucs worker handler:
   * Runs single-pass `--two-stems=vocals` separation from the already-registered
   * original recording, produces and verifies both `(Instrumental).mp3` and `(Vocals).mp3`,
   * activates both immutable assets, and updates ONLY separation status on `songs`.
   * A failure here NEVER marks the original download failed or alters `'original'`.
   */
  async processSongSeparationJob(params: {
    songId: number;
    forceRegenerate?: boolean;
    requestId?: string;
    signal?: AbortSignal;
    attemptNumber?: number;
    maxAttempts?: number;
  }): Promise<DualStemSeparationResult | null> {
    const loadedSong = await this.deps.catalogRepo.findSongById(params.songId);
    if (!loadedSong || loadedSong.isHidden) {
      return null;
    }
    const song = { ...loadedSong };

    const artists = await this.deps.catalogRepo.getSongArtists(song.id);
    const primaryArtist = artists[0]?.name || 'Unknown Artist';
    const artistNames = artists.map((a) => a.name);
    const displayArtists = formatArtistsForTag(primaryArtist, artistNames);
    const album = song.albumId ? await this.deps.catalogRepo.getAlbumById(song.albumId) : null;
    const lib = await this.deps.catalogRepo.findLibraryById(song.libraryId);

    const resolvedPaths = await resolveTrackLibraryPaths({
      libraryRoot: lib?.path ?? this.deps.downloadsDir,
      title: song.title,
      artist: primaryArtist,
      artists: artistNames,
      albumArtist: song.albumArtist ?? primaryArtist,
      existingSong: song,
      extension: 'mp3',
    });

    const finalInstPath = resolvedPaths.instrumentalPath;
    const finalVocPath = resolvedPaths.vocalPath;

    const sourceOriginalPath =
      (song.mainAudioPath && fsSync.existsSync(song.mainAudioPath) ? song.mainAudioPath : null) ??
      this.deps.mediaStorage.resolveActivePath(song.id, 'original');

    if (!sourceOriginalPath) {
      const missingErr = `Original audio file missing for song ${song.id}; cannot run Demucs separation`;
      const failedSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
        separationStatus: 'failed',
        separationError: missingErr,
      });
      if (failedSong) {
        await this.emitSongSeparationUpdate({
          song: failedSong,
          status: 'failed',
          error: missingErr,
        });
      }
      return null;
    }

    // Idempotency guard: avoid re-running GPU separation when both stems already exist and pass validation
    if (!params.forceRegenerate) {
      let instOk = false;
      let vocOk = false;
      if (fsSync.existsSync(finalInstPath)) {
        try {
          await verifyValidMp3File(finalInstPath);
          instOk = true;
        } catch {
          instOk = false;
        }
      }
      if (fsSync.existsSync(finalVocPath)) {
        try {
          await verifyValidMp3File(finalVocPath);
          vocOk = true;
        } catch {
          vocOk = false;
        }
      }
      if (instOk && vocOk) {
        let activeInst = this.deps.mediaStorage.resolveActivePath(song.id, 'instrumental');
        let activeVoc = this.deps.mediaStorage.resolveActivePath(song.id, 'vocal');
        if (!activeInst || !fsSync.existsSync(activeInst)) {
          const res = await this.deps.mediaStorage.stageAndActivate({
            songId: song.id,
            variant: 'instrumental',
            sourceFilePath: finalInstPath,
          });
          activeInst = res.activePath;
        }
        if (!activeVoc || !fsSync.existsSync(activeVoc)) {
          const res = await this.deps.mediaStorage.stageAndActivate({
            songId: song.id,
            variant: 'vocal',
            sourceFilePath: finalVocPath,
          });
          activeVoc = res.activePath;
        }
        if (
          song.separationStatus !== 'ready' ||
          song.instrumentalAudioPath !== finalInstPath ||
          song.vocalAudioPath !== finalVocPath
        ) {
          const updated = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
            instrumentalAudioPath: finalInstPath,
            vocalAudioPath: finalVocPath,
            separationStatus: 'ready',
            separationError: null,
            separationCompletedAt: song.separationCompletedAt ?? new Date(),
          });
          if (updated) {
            await this.emitSongSeparationUpdate({
              song: updated,
              status: 'ready',
            });
          }
        }
        return { instrumentalPath: finalInstPath, vocalPath: finalVocPath };
      }
    }

    const stagingDir = path.join(
      this.deps.downloadsDir,
      `tmp_sep_song_${song.id}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    );
    const backupDir = path.join(
      this.deps.downloadsDir,
      `tmp_sep_bak_${song.id}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    );

    const abortController = new AbortController();
    const unlinkAbort = this.linkExternalAbort(abortController, params.signal);

    let backups: FileBackupEntry[] = [];
    let catalogPreUpdated = false;
    let pgCommitted = false;
    let rollbackFailed = false;
    let activatedInst: ActivatedMediaResult | null = null;
    let activatedVoc: ActivatedMediaResult | null = null;
    const previousSongActiveVersion = song.activeAssetVersion;

    try {
      await validateOriginalRecordingFile(sourceOriginalPath);
      await fs.mkdir(stagingDir, { recursive: true });
      const runtimeSettings = await this.deps.pipelineRepo.getRuntimePipelineSettings();

      const processingSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
        separationStatus: 'processing',
        separationJobId: song.separationJobId ?? `sep-song-${song.id}`,
        separationError: null,
        separationAttempts: (song.separationAttempts ?? 0) + 1,
        separationRequestedAt: song.separationRequestedAt ?? new Date(),
      });
      if (processingSong) {
        await this.emitSongSeparationUpdate({
          song: processingSong,
          status: 'processing',
        });
      }

      const originalAudioMeta = await readMp3Metadata(sourceOriginalPath).catch(() => null);
      const totalTracks = originalAudioMeta?.totalTracks;

      const artworkData =
        (await this.readCatalogArtworkBuffer(song.artworkPath)) ??
        (await this.readCatalogArtworkBuffer(album?.artworkPath)) ??
        (await readEmbeddedSongArtwork(sourceOriginalPath));

      // Artwork is best-effort: keep the audio pipeline moving when no verified cover is available.

      const tempArtworkFile = artworkData
        ? await this.writeTempArtworkFile(stagingDir, 'cover', artworkData)
        : null;

      const stagedInstPath = path.join(stagingDir, `${resolvedPaths.trackStem} (Instrumental).mp3`);
      const stagedVocPath = path.join(stagingDir, `${resolvedPaths.trackStem} (Vocals).mp3`);
      const verifiedSource = await this.deps.pipelineRepo
        .getSongVerifiedSource(song.id)
        .catch(() => null);

      const attemptNum = params.attemptNumber ?? 1;
      const requestId =
        params.requestId?.trim() || `sep-song-${song.id}-att-${attemptNum}`;

      if (this.deps.previewMode) {
        const sampleSrc = this.deps.sampleAudioPath ?? findSampleAudioFile();
        if (!sampleSrc || !fsSync.existsSync(sampleSrc)) {
          throw new Error('Preview mode sample audio not available for dual-stem simulation');
        }
        await fs.copyFile(sampleSrc, stagedInstPath);
        await fs.copyFile(sampleSrc, stagedVocPath);
        await verifyValidMp3File(stagedInstPath);
        await verifyValidMp3File(stagedVocPath);
      } else {
        const engineHealth = await this.deps.audioEngine.health();
        if (abortController.signal.aborted) {
          throw new JobCancelledError(requestId);
        }
        if (!engineHealth.ok || !engineHealth.cudaAvailable) {
          throw new Error(
            'Audio engine GPU separation unavailable; CPU fallback is disabled by policy',
          );
        }

        const runGpu = this.deps.withGpuLock ?? ((fn) => fn(new AbortController().signal));
        const sep = await runGpu(
          (lockSignal) =>
            this.deps.audioEngine.separateInstrumental({
              inputPath: sourceOriginalPath,
              outputInstrumentalPath: stagedInstPath,
              outputVocalPath: stagedVocPath,
              requestId,
              title: song.title,
              artist: displayArtists,
              album: album?.title ?? undefined,
              albumArtist: song.albumArtist ?? primaryArtist,
              track:
                song.trackNumber && song.trackNumber > 0
                  ? totalTracks && totalTracks > 0
                    ? `${song.trackNumber}/${totalTracks}`
                    : String(song.trackNumber)
                  : undefined,
              disc:
                song.discNumber && song.discNumber > 0
                  ? String(song.discNumber)
                  : undefined,
              date:
                song.releaseDate?.trim() ||
                (song.year ? String(song.year) : undefined),
              genre: song.genre ?? undefined,
              isrc: song.isrc ?? undefined,
              artworkPath: tempArtworkFile ?? undefined,
              bitrate: `${runtimeSettings.downloader.audioBitrateKbps || 320}k`,
              signal: AbortSignal.any([abortController.signal, lockSignal]),
            }),
          { signal: abortController.signal },
        );

        if (sep.cancelled || sep.code === 'OPERATION_CANCELLED' || abortController.signal.aborted) {
          throw new JobCancelledError(requestId);
        }

        if (!sep.ok || !sep.instrumental_mp3_path) {
          throw new Error(sep.error || sep.code || 'Audio engine rejected dual-stem separation');
        }
        const producedVocPath = sep.vocal_mp3_path ?? stagedVocPath;
        if (!producedVocPath || !fsSync.existsSync(producedVocPath)) {
          throw new Error('Audio engine did not produce a vocal stem MP3 file');
        }
        await verifyValidMp3File(stagedInstPath);
        await verifyValidMp3File(producedVocPath);
      }

      if (abortController.signal.aborted) {
        throw new JobCancelledError(requestId);
      }

      const tagBase = {
        title: song.title,
        artist: displayArtists,
        artists: artistNames,
        album: album?.title ?? undefined,
        albumArtist: song.albumArtist ?? primaryArtist,
        trackNumber: song.trackNumber ?? undefined,
        totalTracks,
        discNumber: song.discNumber ?? undefined,
        year: song.year ?? undefined,
        releaseDate: song.releaseDate ?? undefined,
        genre: song.genre ?? undefined,
        isrc: song.isrc ?? undefined,
        provenance: song.metadataProvenance ?? undefined,
        sourceUrl: verifiedSource?.youtubeUrl ?? undefined,
        artworkBuffer: artworkData?.buffer,
        artworkMime: artworkData?.mime,
        lyricsText: null,
      };

      await writeMp3Tags(stagedInstPath, { ...tagBase, variant: 'instrumental' });
      await writeMp3Tags(stagedVocPath, { ...tagBase, variant: 'vocal' });
      if (artworkData?.buffer?.length) {
        await verifyEmbeddedSongArtwork(stagedInstPath, artworkData ?? undefined);
        await verifyEmbeddedSongArtwork(stagedVocPath, artworkData ?? undefined);
      }
      await verifyValidMp3File(stagedInstPath);
      await verifyValidMp3File(stagedVocPath);

      backups = await createFileBackups(
        [finalInstPath, song.instrumentalAudioPath, finalVocPath, song.vocalAudioPath],
        backupDir,
      );

      await atomicInstallFile(stagedInstPath, finalInstPath);
      await atomicInstallFile(stagedVocPath, finalVocPath);
      await verifyValidMp3File(finalInstPath);
      await verifyValidMp3File(finalVocPath);

      activatedInst = await this.deps.mediaStorage.stageAndActivate({
        songId: song.id,
        variant: 'instrumental',
        sourceFilePath: finalInstPath,
        deferPgCommit: true,
      });
      activatedVoc = await this.deps.mediaStorage.stageAndActivate({
        songId: song.id,
        variant: 'vocal',
        sourceFilePath: finalVocPath,
        deferPgCommit: true,
      });

      const preCommitResult = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
        instrumentalAudioPath: finalInstPath,
        vocalAudioPath: finalVocPath,
      });
      if (!preCommitResult) {
        throw new Error(`Song ${song.id} not found during stem catalogue update`);
      }
      catalogPreUpdated = true;

      await this.deps.mediaStorage.commitActivation({
        songId: song.id,
        activations: [activatedInst, activatedVoc],
        expectedPreviousVersion: previousSongActiveVersion,
        songUpdate: {
          instrumentalAudioPath: finalInstPath,
          vocalAudioPath: finalVocPath,
          activeAssetVersion: activatedVoc.asset.version,
        },
      });
      pgCommitted = true;

      const completedSong = await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
        instrumentalAudioPath: finalInstPath,
        vocalAudioPath: finalVocPath,
        separationStatus: 'ready',
        separationError: null,
        separationCompletedAt: new Date(),
      });
      if (completedSong) {
        await this.emitSongSeparationUpdate({
          song: completedSong,
          status: 'ready',
        });
      }

      return { instrumentalPath: finalInstPath, vocalPath: finalVocPath };
    } catch (err) {
      if (pgCommitted) {
        this.deps.logger.error(
          { songId: song.id, err },
          'Post-commit error during song stem separation; committed stems preserved',
        );
        return { instrumentalPath: finalInstPath, vocalPath: finalVocPath };
      }

      const reason = err instanceof Error ? err.message : String(err);
      const rollbackErrors: string[] = [];

      if (catalogPreUpdated) {
        await this.deps.catalogRepo
          .updateSongPathsAndVersion(song.id, {
            instrumentalAudioPath: song.instrumentalAudioPath,
            vocalAudioPath: song.vocalAudioPath,
            activeAssetVersion: song.activeAssetVersion,
          })
          .catch((catErr) => {
            rollbackErrors.push(
              `catalog-restore: ${catErr instanceof Error ? catErr.message : String(catErr)}`,
            );
          });
      }

      if (activatedInst) {
        await this.deps.mediaStorage
          .rollbackActivation(activatedInst, {
            previousSongActiveVersion,
            failureReason: reason,
            allowCatalogPreCommitRevert: true,
          })
          .catch((rbErr) => {
            rollbackErrors.push(
              `inst-rollback: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`,
            );
          });
      }

      if (activatedVoc) {
        await this.deps.mediaStorage
          .rollbackActivation(activatedVoc, {
            previousSongActiveVersion,
            failureReason: reason,
            allowCatalogPreCommitRevert: true,
          })
          .catch((rbErr) => {
            rollbackErrors.push(
              `vocal-rollback: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`,
            );
          });
      }

      if (backups.length > 0 && rollbackErrors.length === 0) {
        const restoreErrs = await restoreFileBackups(backups);
        rollbackErrors.push(...restoreErrs);
      }
      rollbackFailed = rollbackErrors.length > 0;

      const isWorkerShutdownAbort =
        Boolean(params.signal?.aborted) || err instanceof JobCancelledError;
      const willRetry =
        typeof params.maxAttempts === 'number' &&
        (params.attemptNumber ?? 1) < params.maxAttempts;

      const nextStatus: SeparationStatus = isWorkerShutdownAbort || willRetry ? 'queued' : 'failed';
      const nextErrMsg = isWorkerShutdownAbort ? null : reason;

      const updatedSong = await this.deps.catalogRepo
        .updateSongPathsAndVersion(song.id, {
          separationStatus: nextStatus,
          separationError: nextErrMsg,
        })
        .catch(() => null);

      if (updatedSong) {
        await this.emitSongSeparationUpdate({
          song: updatedSong,
          status: nextStatus,
          error: nextErrMsg,
        });
      }

      this.deps.logger.warn(
        { songId: song.id, status: nextStatus, err },
        'Demucs dual-stem separation failed cleanly; original recording remains ready and playable',
      );
      throw err;
    } finally {
      unlinkAbort();
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      if (!rollbackFailed) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  /**
   * Stage 4: Replace song recording source from verified YouTube URL with atomic rollback.
   */
  async processReplaceAudioJob(
    replacementJobId: string,
    opts?: { signal?: AbortSignal; attemptNumber?: number },
  ): Promise<void> {
    const job = await this.deps.pipelineRepo.findReplacementJob(replacementJobId);
    if (!job) return;
    if (job.status === 'cancelling') {
      await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'cancelled',
        progress: 0,
        message: 'Replacement cancelled',
        error: null,
      });
      return;
    }
    if (job.status === 'cancelled') return;

    const loadedSong = await this.deps.catalogRepo.findSongById(job.songId);
    if (!loadedSong) {
      await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'failed',
        progress: 0,
        message: `Song ${job.songId} not found`,
        error: `Song ${job.songId} not found`,
      });
      return;
    }
    const song = { ...loadedSong };

    // A PostgreSQL session advisory lock fences this song across every worker
    // process. A duplicate BullMQ delivery is a no-op, not a failed replacement.
    const lockSignal = await this.deps.pipelineRepo.acquireReplacementSongLock(song.id);
    if (!lockSignal) return;
    let latestJob: ReplacementJobRecord | null;
    try {
      latestJob = await this.deps.pipelineRepo.findReplacementJob(job.id);
    } catch (error) {
      await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
      throw error;
    }
    if (!latestJob || ['ready', 'completed', 'failed', 'cancelled'].includes(latestJob.status)) {
      await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
      return;
    }
    if (latestJob.status === 'cancelling') {
      try {
        await this.deps.pipelineRepo.updateReplacementJob(job.id, {
          status: 'cancelled',
          progress: 0,
          message: 'Replacement cancelled',
          error: null,
        });
      } finally {
        await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
      }
      return;
    }

    const stagingDir = path.join(
      this.deps.downloadsDir,
      `tmp_replace_${song.id}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    );
    const backupDir = path.join(
      this.deps.downloadsDir,
      `tmp_bak_${song.id}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    );

    const abortController = new AbortController();
    const unlinkAbort = this.linkExternalAbort(abortController, opts?.signal);
    // Losing the PostgreSQL session lock aborts this worker before media activation.
    const unlinkLockAbort = this.linkExternalAbort(abortController, lockSignal);
    const attemptNum = opts?.attemptNumber ?? 1;
    let separationSeq = 0;
    const cancelWatch = setInterval(() => {
      void this.deps.pipelineRepo
        .findReplacementJob(job.id)
        .then((res) => {
          if (!res || res.status === 'cancelled' || res.status === 'cancelling') {
            abortController.abort();
          }
        })
        .catch(() => {});
    }, 500);

    let backups: FileBackupEntry[] = [];
    let catalogPreUpdated = false;
    let pgCommitted = false;
    let rollbackFailed = false;
    let activatedOrig: ActivatedMediaResult | null = null;
    let activatedInst: ActivatedMediaResult | null = null;
    let activatedVoc: ActivatedMediaResult | null = null;
    const previousSongActiveVersion = song.activeAssetVersion;

    try {
      await fs.mkdir(stagingDir, { recursive: true });
      const runtimeSettings = await this.deps.pipelineRepo.getRuntimePipelineSettings();

      const ytCheck = validateAndCanonicalizeYouTubeUrl(job.youtubeUrl || '', {
        allowPlaylist: false,
      });
      if (!ytCheck.valid || !ytCheck.canonicalUrl) {
        throw new Error(ytCheck.error || 'Missing or invalid YouTube URL for audio replacement');
      }

      const artists = await this.deps.catalogRepo.getSongArtists(song.id);
      const primaryArtist = artists[0]?.name || 'Unknown Artist';
      const album = song.albumId ? await this.deps.catalogRepo.getAlbumById(song.albumId) : null;
      const lib = await this.deps.catalogRepo.findLibraryById(song.libraryId);

      const safeArtist = sanitizeMediaFilename(primaryArtist);
      const safeTitle = sanitizeMediaFilename(song.title || 'Unknown Title');
      const baseFilename = `${safeArtist} - ${safeTitle}`;
      const formatExt = resolveReplacementDownloadFormat(song.format, song.mainAudioPath);

      const dlUpdated = await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'downloading',
        progress: 25,
        message: `Downloading replacement audio for "${song.title}"...`,
      });
      if (!dlUpdated) {
        throw new JobCancelledError(job.id);
      }
      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      const stagedMainPath = path.join(stagingDir, `${baseFilename}.${formatExt}`);
      const syntheticTrack: DownloadTrackJobRecord = {
        id: job.id,
        downloadJobId: job.id,
        title: song.title,
        artist: primaryArtist,
        album: album?.title ?? null,
        duration: song.duration,
        spotifyUrl: null,
        youtubeUrl: ytCheck.canonicalUrl,
        artworkUrl: null,
        status: 'downloading',
        songId: song.id,
        sessionId: null,
        queueItemId: null,
        error: null,
        aggregateVersion: 1,
        createdAt: job.createdAt,
        updatedAt: new Date(),
      };

      await this.deps.executor.downloadAudio({
        track: syntheticTrack,
        targetAudioPath: stagedMainPath,
        signal: abortController.signal,
        format: formatExt,
        bitrateKbps: runtimeSettings.downloader.audioBitrateKbps,
        youtubeUrl: ytCheck.canonicalUrl,
      });

      await this.assertReplacementNotCancelled(job.id, abortController.signal);
      const audioMeta = await validateOriginalRecordingFile(stagedMainPath);
      const artistNames = artists.map((a) => a.name);
      const displayArtists = formatArtistsForTag(primaryArtist, artistNames);
      const { artwork: artworkData, songArtworkValidOnDisk } =
        await this.resolveReplacementArtwork({
          audioPath: stagedMainPath,
          title: song.title,
          artist: primaryArtist,
          artists: artistNames,
          album: album?.title,
          youtubeUrl: ytCheck.canonicalUrl,
          songArtworkPath: song.artworkPath,
          albumArtworkPath: album?.artworkPath,
          signal: abortController.signal,
        });
      // Artwork is best-effort: keep the audio pipeline moving when no verified cover is available.

      const persistedArtworkPath =
        artworkData && !songArtworkValidOnDisk
          ? await this.deps.catalogService.saveArtworkBuffer(artworkData.buffer, artworkData.mime)
          : song.artworkPath;
      const tempReplacementArtworkFile = artworkData
        ? await this.writeTempArtworkFile(stagingDir, 'cover', artworkData)
        : null;

      await applyReplacementMp3Tags({
        audioPath: stagedMainPath,
        title: song.title,
        artist: displayArtists,
        artists: artistNames,
        album: album?.title,
        albumArtist: song.albumArtist ?? primaryArtist,
        trackNumber: song.trackNumber,
        discNumber: song.discNumber,
        year: song.year,
        releaseDate: song.releaseDate,
        genre: song.genre,
        isrc: song.isrc,
        provenance: song.metadataProvenance,
        artworkBuffer: artworkData?.buffer,
        artworkMime: artworkData?.mime,
        variant: 'original',
      });
      if (
        path.extname(stagedMainPath).toLowerCase() === '.mp3' &&
        (artworkData?.buffer?.length)
      ) {
        await verifyEmbeddedSongArtwork(stagedMainPath, artworkData ?? undefined);
      }

      const targetDir = await resolveReplacementTargetDir({
        libraryRoot: lib?.path ?? this.deps.downloadsDir,
        primaryArtist,
        existingMainPath: song.mainAudioPath,
        existingInstrumentalPath: song.instrumentalAudioPath,
        existingVocalPath: song.vocalAudioPath,
      });
      const finalMainPath = path.join(targetDir, `${baseFilename}.${formatExt}`);
      const finalInstrumentalPath = path.join(targetDir, `${baseFilename} (Instrumental).mp3`);
      const finalVocalPath = path.join(targetDir, `${baseFilename} (Vocals).mp3`);

      let stagedInstrumentalPath: string | null = null;
      let stagedVocalPath: string | null = null;
      if (job.reSeparateInstrumental) {
        const sepUpdated = await this.deps.pipelineRepo.updateReplacementJob(job.id, {
          status: 'separating',
          progress: 55,
          message: `Separating instrumental & vocals for "${song.title}"...`,
        });
        if (!sepUpdated) {
          throw new JobCancelledError(job.id);
        }
        await this.assertReplacementNotCancelled(job.id, abortController.signal);

        stagedInstrumentalPath = path.join(stagingDir, `${baseFilename} (Instrumental).mp3`);
        const candidateVocalPath = path.join(stagingDir, `${baseFilename} (Vocals).mp3`);
        await this.runInstrumentalSeparation({
          replacementJobId: job.id,
          inputPath: stagedMainPath,
          outputInstrumentalPath: stagedInstrumentalPath,
          outputVocalPath: candidateVocalPath,
          requestId: `rep-audio-${job.id}-att-${attemptNum}-${++separationSeq}`,
          title: song.title,
          artist: displayArtists,
          album: album?.title,
          albumArtist: song.albumArtist ?? primaryArtist,
          track: song.trackNumber && song.trackNumber > 0 ? String(song.trackNumber) : undefined,
          disc: song.discNumber && song.discNumber > 0 ? String(song.discNumber) : undefined,
          date: song.releaseDate?.trim() || (song.year ? String(song.year) : undefined),
          genre: song.genre ?? undefined,
          isrc: song.isrc ?? undefined,
          artworkPath: tempReplacementArtworkFile ?? undefined,
          bitrate: `${runtimeSettings.downloader.audioBitrateKbps || 320}k`,
          signal: abortController.signal,
        });
        await applyReplacementMp3Tags({
          audioPath: stagedInstrumentalPath,
          title: song.title,
          artist: displayArtists,
          artists: artistNames,
          album: album?.title,
          albumArtist: song.albumArtist ?? primaryArtist,
          trackNumber: song.trackNumber,
          discNumber: song.discNumber,
          year: song.year,
          releaseDate: song.releaseDate,
          genre: song.genre,
          isrc: song.isrc,
          provenance: song.metadataProvenance,
          artworkBuffer: artworkData?.buffer,
          artworkMime: artworkData?.mime,
          variant: 'instrumental',
        });
        if (artworkData?.buffer?.length) {
          await verifyEmbeddedSongArtwork(stagedInstrumentalPath, artworkData ?? undefined);
        }
        await verifyValidMp3File(stagedInstrumentalPath);

        if (fsSync.existsSync(candidateVocalPath)) {
          stagedVocalPath = candidateVocalPath;
          await applyReplacementMp3Tags({
            audioPath: stagedVocalPath,
            title: song.title,
            artist: displayArtists,
            artists: artistNames,
            album: album?.title,
            albumArtist: song.albumArtist ?? primaryArtist,
            trackNumber: song.trackNumber,
            discNumber: song.discNumber,
            year: song.year,
            releaseDate: song.releaseDate,
            genre: song.genre,
            isrc: song.isrc,
            provenance: song.metadataProvenance,
            artworkBuffer: artworkData?.buffer,
            artworkMime: artworkData?.mime,
            variant: 'vocal',
          });
          if (artworkData?.buffer?.length) {
            await verifyEmbeddedSongArtwork(stagedVocalPath, artworkData ?? undefined);
          }
          await verifyValidMp3File(stagedVocalPath);
        }
      }

      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      const finUpdated = await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'finalising',
        progress: 85,
        message: `Finalising replacement assets for "${song.title}"...`,
      });
      if (!finUpdated) {
        throw new JobCancelledError(job.id);
      }
      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      backups = await createFileBackups(
        [
          finalMainPath,
          song.mainAudioPath,
          stagedInstrumentalPath ? finalInstrumentalPath : null,
          stagedInstrumentalPath ? song.instrumentalAudioPath : null,
          stagedVocalPath ? finalVocalPath : null,
          stagedVocalPath ? song.vocalAudioPath : null,
        ],
        backupDir,
      );

      await atomicInstallFile(stagedMainPath, finalMainPath);
      await validateOriginalRecordingFile(finalMainPath);

      if (stagedInstrumentalPath) {
        await atomicInstallFile(stagedInstrumentalPath, finalInstrumentalPath);
        await verifyValidMp3File(finalInstrumentalPath);
      }
      if (stagedVocalPath) {
        await atomicInstallFile(stagedVocalPath, finalVocalPath);
        await verifyValidMp3File(finalVocalPath);
      }

      activatedOrig = await this.deps.mediaStorage.stageAndActivate({
        songId: song.id,
        variant: 'original',
        sourceFilePath: finalMainPath,
        replacementJobId: job.id,
        previousAudioPath: song.mainAudioPath ?? null,
        deferPgCommit: true,
      });

      if (stagedInstrumentalPath) {
        activatedInst = await this.deps.mediaStorage.stageAndActivate({
          songId: song.id,
          variant: 'instrumental',
          sourceFilePath: finalInstrumentalPath,
          replacementJobId: job.id,
          previousAudioPath: song.instrumentalAudioPath ?? null,
          deferPgCommit: true,
        });
      }

      if (stagedVocalPath) {
        activatedVoc = await this.deps.mediaStorage.stageAndActivate({
          songId: song.id,
          variant: 'vocal',
          sourceFilePath: finalVocalPath,
          replacementJobId: job.id,
          previousAudioPath: song.vocalAudioPath ?? null,
          deferPgCommit: true,
        });
      }

      const latestSong = await this.deps.catalogRepo.findSongById(song.id);
      if (latestSong && latestSong.activeAssetVersion > previousSongActiveVersion) {
        throw new StaleReplacementError(
          'Stale replacement: a newer version has already been committed',
        );
      }

      const mainStat = await fs.stat(finalMainPath);
      const updatedDuration =
        audioMeta.format.duration && audioMeta.format.duration > 0
          ? Math.round(audioMeta.format.duration)
          : song.duration;

      const updatedInstPath = stagedInstrumentalPath
        ? finalInstrumentalPath
        : song.instrumentalAudioPath;
      const updatedVocPath = stagedVocalPath
        ? finalVocalPath
        : song.vocalAudioPath ?? null;

      const preCommitCatalogResult = await this.deps.catalogRepo.updateSongPathsAndVersion(
        song.id,
        {
          mainAudioPath: finalMainPath,
          instrumentalAudioPath: updatedInstPath,
          vocalAudioPath: updatedVocPath,
          artworkPath: persistedArtworkPath,
          duration: updatedDuration,
          fileSize: mainStat.size,
          format: formatExt,
          variant: 'original',
        },
      );
      if (!preCommitCatalogResult) {
        throw new Error(`Song ${song.id} not found during replacement catalogue update`);
      }
      catalogPreUpdated = true;

      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      const activationsToCommit = [
        activatedOrig,
        ...(activatedInst ? [activatedInst] : []),
        ...(activatedVoc ? [activatedVoc] : []),
      ];
      const latestCommittedVersion =
        activationsToCommit[activationsToCommit.length - 1]!.asset.version;
      await this.deps.mediaStorage.commitActivation({
        songId: song.id,
        activations: activationsToCommit,
        expectedPreviousVersion: previousSongActiveVersion,
        songUpdate: {
          mainAudioPath: finalMainPath,
          instrumentalAudioPath: updatedInstPath,
          vocalAudioPath: updatedVocPath,
          artworkPath: persistedArtworkPath,
          duration: updatedDuration,
          fileSize: mainStat.size,
          format: formatExt,
          variant: 'original',
          activeAssetVersion: latestCommittedVersion,
        },
      });
      pgCommitted = true;

      if (stagedInstrumentalPath) {
        const sepSynced = await this.deps.catalogRepo
          .updateSongPathsAndVersion(song.id, {
            separationStatus: 'ready',
            separationError: null,
            separationCompletedAt: new Date(),
          })
          .catch(() => null);
        if (sepSynced) {
          await this.emitSongSeparationUpdate({ song: sepSynced, status: 'ready' });
        }
      }

      // POST-COMMIT BOUNDARY: Any failure below must NEVER roll back committed media.
      const postCommitErrors: string[] = [];

      try {
        await this.deps.pipelineRepo.upsertSongVerifiedSource({
          songId: song.id,
          youtubeUrl: ytCheck.canonicalUrl,
          videoId: ytCheck.videoId ?? null,
          sourceTitle: song.title,
          sourceArtist: primaryArtist,
        });
      } catch (vsErr) {
        postCommitErrors.push(
          `verified-source: ${vsErr instanceof Error ? vsErr.message : String(vsErr)}`,
        );
      }

      if (job.refetchLyrics) {
        try {
          await this.fetchAndSaveDualLyrics({
            songId: song.id,
            audioFilePath: finalMainPath,
            title: song.title,
            artist: primaryArtist,
            album: album?.title,
            durationSec: updatedDuration || undefined,
            providers: runtimeSettings.lyricProviders.providers,
            leadInMs: runtimeSettings.lyricProviders.leadInMs,
          });
        } catch (lrcErr) {
          postCommitErrors.push(
            `lyrics: ${lrcErr instanceof Error ? lrcErr.message : String(lrcErr)}`,
          );
        }
      }

      if (
        song.mainAudioPath &&
        song.mainAudioPath !== finalMainPath &&
        fsSync.existsSync(song.mainAudioPath)
      ) {
        await fs.rm(song.mainAudioPath, { force: true }).catch((clErr) => {
          postCommitErrors.push(
            `cleanup-main: ${clErr instanceof Error ? clErr.message : String(clErr)}`,
          );
        });
      }
      if (
        stagedInstrumentalPath &&
        song.instrumentalAudioPath &&
        song.instrumentalAudioPath !== finalInstrumentalPath &&
        fsSync.existsSync(song.instrumentalAudioPath)
      ) {
        await fs.rm(song.instrumentalAudioPath, { force: true }).catch((clErr) => {
          postCommitErrors.push(
            `cleanup-inst: ${clErr instanceof Error ? clErr.message : String(clErr)}`,
          );
        });
      }

      if (this.deps.notifyReplacement) {
        try {
          const snapshot = (await this.deps.pipelineRepo.findReplacementJob(job.id)) ?? job;
          await this.deps.notifyReplacement(snapshot);
        } catch (notifyErr) {
          postCommitErrors.push(
            `notify: ${notifyErr instanceof Error ? notifyErr.message : String(notifyErr)}`,
          );
        }
      }

      const initialPostCommitText =
        postCommitErrors.length > 0 ? postCommitErrors.join('; ') : null;

      try {
        await this.deps.pipelineRepo.updateReplacementJob(job.id, {
          status: 'completed',
          progress: 100,
          message: initialPostCommitText
            ? 'Replacement committed with non-fatal post-commit warnings.'
            : 'Replacement completed successfully.',
          error: null,
          postCommitError: initialPostCommitText,
        });
      } catch (jobUpdErr) {
        postCommitErrors.push(
          `job-completion: ${jobUpdErr instanceof Error ? jobUpdErr.message : String(jobUpdErr)}`,
        );
        this.deps.logger.error(
          { songId: song.id, jobId: job.id, err: jobUpdErr },
          'Post-commit job completion update failed; committed media preserved',
        );
      }

      if (postCommitErrors.length > 0) {
        const combinedPostErr = postCommitErrors.join('; ');
        this.deps.logger.warn(
          { songId: song.id, jobId: job.id, postCommitError: combinedPostErr },
          'Post-commit operation encountered error (media remains committed)',
        );
        await this.deps.mediaStorage
          .markJournalsPostCommitError(job.id, combinedPostErr)
          .catch(() => {});
      }
    } catch (err) {
      if (pgCommitted) {
        const postErr = err instanceof Error ? err.message : String(err);
        this.deps.logger.error(
          { songId: song.id, jobId: job.id, err },
          'Unexpected post-commit error; committed media preserved',
        );
        await this.deps.mediaStorage.markJournalsPostCommitError(job.id, postErr).catch(() => {});
        return;
      }

      const originalMessage = err instanceof Error ? err.message : String(err);
      const rollbackErrors: string[] = [];

      if (catalogPreUpdated) {
        try {
          await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
            mainAudioPath: song.mainAudioPath,
            instrumentalAudioPath: song.instrumentalAudioPath,
            vocalAudioPath: song.vocalAudioPath,
            artworkPath: song.artworkPath,
            duration: song.duration,
            fileSize: song.fileSize,
            format: song.format,
            variant: song.variant,
            activeAssetVersion: song.activeAssetVersion,
          });
        } catch (catErr) {
          rollbackErrors.push(
            `catalog-restore: ${catErr instanceof Error ? catErr.message : String(catErr)}`,
          );
        }
      }

      if (activatedOrig) {
        try {
          await this.deps.mediaStorage.rollbackActivation(activatedOrig, {
            previousSongActiveVersion,
            failureReason: originalMessage,
          });
        } catch (rbErr) {
          const msg = rbErr instanceof Error ? rbErr.message : String(rbErr);
          rollbackErrors.push(`orig-rollback: ${msg}`);
          this.deps.logger.error(
            { songId: song.id, err: rbErr },
            'Failed to roll back replacement original activation',
          );
        }
      }

      if (activatedInst) {
        try {
          await this.deps.mediaStorage.rollbackActivation(activatedInst, {
            previousSongActiveVersion,
            failureReason: originalMessage,
          });
        } catch (rbErr) {
          const msg = rbErr instanceof Error ? rbErr.message : String(rbErr);
          rollbackErrors.push(`inst-rollback: ${msg}`);
          this.deps.logger.error(
            { songId: song.id, err: rbErr },
            'Failed to roll back replacement instrumental activation',
          );
        }
      }

      if (activatedVoc) {
        try {
          await this.deps.mediaStorage.rollbackActivation(activatedVoc, {
            previousSongActiveVersion,
            failureReason: originalMessage,
          });
        } catch (rbErr) {
          const msg = rbErr instanceof Error ? rbErr.message : String(rbErr);
          rollbackErrors.push(`vocal-rollback: ${msg}`);
          this.deps.logger.error(
            { songId: song.id, err: rbErr },
            'Failed to roll back replacement vocal activation',
          );
        }
      }

      if (backups.length > 0 && rollbackErrors.length === 0) {
        const restoreErrs = await restoreFileBackups(backups);
        if (restoreErrs.length > 0) {
          rollbackErrors.push(...restoreErrs);
        }
      }

      rollbackFailed = rollbackErrors.length > 0;
      const rollbackErrorText = rollbackFailed ? rollbackErrors.join('; ') : null;

      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      if (!rollbackFailed) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
      }

      if (err instanceof CancellationNotConfirmedError) {
        this.deps.logger.error(
          { songId: song.id, jobId: job.id, err },
          'Audio engine cancellation not confirmed during audio replacement; keeping cancelling status',
        );
        throw err;
      }

      const cancelledNow =
        err instanceof JobCancelledError ||
        abortController.signal.aborted ||
        (await this.isReplacementCancelled(job.id).catch(() => false));

      if (cancelledNow) {
        await this.deps.pipelineRepo
          .updateReplacementJob(job.id, {
            status: rollbackFailed ? 'failed' : 'cancelled',
            progress: 0,
            message: rollbackFailed ? originalMessage : 'Replacement cancelled',
            error: rollbackFailed ? originalMessage : null,
            rollbackError: rollbackErrorText,
          })
          .catch(() => {});
      } else {
        await this.deps.pipelineRepo
          .updateReplacementJob(job.id, {
            status: 'failed',
            progress: 0,
            message: originalMessage,
            error: originalMessage,
            rollbackError: rollbackErrorText,
          })
          .catch(() => {});
      }
    } finally {
      clearInterval(cancelWatch);
      unlinkAbort();
      unlinkLockAbort();
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      if (!rollbackFailed) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
      }
      await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
    }
  }

  /**
   * Stage 5: Regenerate instrumental stem from the existing original recording ONLY.
   * Never downloads from YouTube and never modifies the original audio file or path.
   */
  async processReplaceInstrumentalJob(
    replacementJobId: string,
    opts?: { signal?: AbortSignal; attemptNumber?: number },
  ): Promise<void> {
    const job = await this.deps.pipelineRepo.findReplacementJob(replacementJobId);
    if (!job) return;
    if (job.status === 'cancelling') {
      await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'cancelled',
        progress: 0,
        message: 'Instrumental regeneration cancelled',
        error: null,
      });
      return;
    }
    if (job.status === 'cancelled') return;

    const loadedSong = await this.deps.catalogRepo.findSongById(job.songId);
    if (!loadedSong) {
      await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'failed',
        progress: 0,
        message: `Song ${job.songId} not found`,
        error: `Song ${job.songId} not found`,
      });
      return;
    }
    const song = { ...loadedSong };

    // A PostgreSQL session advisory lock fences this song across every worker
    // process. A duplicate BullMQ delivery is a no-op, not a failed replacement.
    const lockSignal = await this.deps.pipelineRepo.acquireReplacementSongLock(song.id);
    if (!lockSignal) return;
    let latestJob: ReplacementJobRecord | null;
    try {
      latestJob = await this.deps.pipelineRepo.findReplacementJob(job.id);
    } catch (error) {
      await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
      throw error;
    }
    if (!latestJob || ['ready', 'completed', 'failed', 'cancelled'].includes(latestJob.status)) {
      await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
      return;
    }
    if (latestJob.status === 'cancelling') {
      try {
        await this.deps.pipelineRepo.updateReplacementJob(job.id, {
          status: 'cancelled',
          progress: 0,
          message: 'Instrumental regeneration cancelled',
          error: null,
        });
      } finally {
        await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
      }
      return;
    }

    const stagingDir = path.join(
      this.deps.downloadsDir,
      `tmp_inst_${song.id}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    );
    const backupDir = path.join(
      this.deps.downloadsDir,
      `tmp_inst_bak_${song.id}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    );

    const abortController = new AbortController();
    const unlinkAbort = this.linkExternalAbort(abortController, opts?.signal);
    // Losing the PostgreSQL session lock aborts this worker before media activation.
    const unlinkLockAbort = this.linkExternalAbort(abortController, lockSignal);
    const attemptNum = opts?.attemptNumber ?? 1;
    let separationSeq = 0;
    const cancelWatch = setInterval(() => {
      void this.deps.pipelineRepo
        .findReplacementJob(job.id)
        .then((res) => {
          if (!res || res.status === 'cancelled' || res.status === 'cancelling') {
            abortController.abort();
          }
        })
        .catch(() => {});
    }, 500);

    let backups: FileBackupEntry[] = [];
    let catalogPreUpdated = false;
    let pgCommitted = false;
    let rollbackFailed = false;
    let activatedInst: ActivatedMediaResult | null = null;
    let activatedVoc: ActivatedMediaResult | null = null;
    const previousSongActiveVersion = song.activeAssetVersion;

    try {
      const sourceOriginalPath =
        (song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)
          ? song.mainAudioPath
          : null) ?? this.deps.mediaStorage.resolveActivePath(song.id, 'original');

      if (!sourceOriginalPath) {
        throw new Error(
          `Original audio file missing for song ${song.id}; cannot regenerate instrumental`,
        );
      }
      await validateOriginalRecordingFile(sourceOriginalPath);

      await fs.mkdir(stagingDir, { recursive: true });
      const runtimeSettings = await this.deps.pipelineRepo.getRuntimePipelineSettings();

      const artists = await this.deps.catalogRepo.getSongArtists(song.id);
      const primaryArtist = artists[0]?.name || 'Unknown Artist';
      const album = song.albumId ? await this.deps.catalogRepo.getAlbumById(song.albumId) : null;
      const lib = await this.deps.catalogRepo.findLibraryById(song.libraryId);

      const safeArtist = sanitizeMediaFilename(primaryArtist);
      const safeTitle = sanitizeMediaFilename(song.title || 'Unknown Title');
      const baseFilename = `${safeArtist} - ${safeTitle}`;
      const targetDir = await resolveReplacementTargetDir({
        libraryRoot: lib?.path ?? this.deps.downloadsDir,
        primaryArtist,
        existingMainPath: song.mainAudioPath,
        existingInstrumentalPath: song.instrumentalAudioPath,
        existingVocalPath: song.vocalAudioPath,
      });
      const finalInstrumentalPath = path.join(targetDir, `${baseFilename} (Instrumental).mp3`);
      const stagedInstrumentalPath = path.join(stagingDir, `${baseFilename} (Instrumental).mp3`);
      const finalVocalPath = path.join(targetDir, `${baseFilename} (Vocals).mp3`);
      const candidateVocalPath = path.join(stagingDir, `${baseFilename} (Vocals).mp3`);
      let stagedVocalPath: string | null = null;

      const artistNames = artists.map((a) => a.name);
      const displayArtists = formatArtistsForTag(primaryArtist, artistNames);
      const verifiedSource = await this.deps.pipelineRepo
        .getSongVerifiedSource(song.id)
        .catch(() => null);
      const { artwork: artworkData, songArtworkValidOnDisk } =
        await this.resolveReplacementArtwork({
          audioPath: sourceOriginalPath,
          title: song.title,
          artist: primaryArtist,
          artists: artistNames,
          album: album?.title,
          youtubeUrl: verifiedSource?.youtubeUrl ?? null,
          songArtworkPath: song.artworkPath,
          albumArtworkPath: album?.artworkPath,
          signal: abortController.signal,
        });
      // Artwork is best-effort: keep the audio pipeline moving when no verified cover is available.

      const persistedArtworkPath =
        artworkData && !songArtworkValidOnDisk
          ? await this.deps.catalogService.saveArtworkBuffer(artworkData.buffer, artworkData.mime)
          : song.artworkPath;
      const tempInstArtworkFile = artworkData
        ? await this.writeTempArtworkFile(stagingDir, 'cover', artworkData)
        : null;

      const sepUpdated = await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'separating',
        progress: 25,
        message: `Regenerating instrumental & vocal stems for "${song.title}"...`,
      });
      if (!sepUpdated) {
        throw new JobCancelledError(job.id);
      }
      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      await this.runInstrumentalSeparation({
        replacementJobId: job.id,
        inputPath: sourceOriginalPath,
        outputInstrumentalPath: stagedInstrumentalPath,
        outputVocalPath: candidateVocalPath,
        requestId: `rep-inst-${job.id}-att-${attemptNum}-${++separationSeq}`,
        title: song.title,
        artist: displayArtists,
        album: album?.title,
        albumArtist: song.albumArtist ?? primaryArtist,
        track: song.trackNumber && song.trackNumber > 0 ? String(song.trackNumber) : undefined,
        disc: song.discNumber && song.discNumber > 0 ? String(song.discNumber) : undefined,
        date: song.releaseDate?.trim() || (song.year ? String(song.year) : undefined),
        genre: song.genre ?? undefined,
        isrc: song.isrc ?? undefined,
        artworkPath: tempInstArtworkFile ?? undefined,
        bitrate: `${runtimeSettings.downloader.audioBitrateKbps || 320}k`,
        signal: abortController.signal,
      });
      await applyReplacementMp3Tags({
        audioPath: stagedInstrumentalPath,
        title: song.title,
        artist: displayArtists,
        artists: artistNames,
        album: album?.title,
        albumArtist: song.albumArtist ?? primaryArtist,
        trackNumber: song.trackNumber,
        discNumber: song.discNumber,
        year: song.year,
        releaseDate: song.releaseDate,
        genre: song.genre,
        isrc: song.isrc,
        provenance: song.metadataProvenance,
        artworkBuffer: artworkData?.buffer,
        artworkMime: artworkData?.mime,
        variant: 'instrumental',
      });
      if (artworkData?.buffer?.length) {
        await verifyEmbeddedSongArtwork(stagedInstrumentalPath, artworkData ?? undefined);
      }
      await verifyValidMp3File(stagedInstrumentalPath);

      if (fsSync.existsSync(candidateVocalPath)) {
        stagedVocalPath = candidateVocalPath;
        await applyReplacementMp3Tags({
          audioPath: stagedVocalPath,
          title: song.title,
          artist: displayArtists,
          artists: artistNames,
          album: album?.title,
          albumArtist: song.albumArtist ?? primaryArtist,
          trackNumber: song.trackNumber,
          discNumber: song.discNumber,
          year: song.year,
          releaseDate: song.releaseDate,
          genre: song.genre,
          isrc: song.isrc,
          provenance: song.metadataProvenance,
          artworkBuffer: artworkData?.buffer,
          artworkMime: artworkData?.mime,
          variant: 'vocal',
        });
        if (artworkData?.buffer?.length) {
          await verifyEmbeddedSongArtwork(stagedVocalPath, artworkData ?? undefined);
        }
        await verifyValidMp3File(stagedVocalPath);
      }

      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      const finUpdated = await this.deps.pipelineRepo.updateReplacementJob(job.id, {
        status: 'finalising',
        progress: 85,
        message: `Finalising stem files for "${song.title}"...`,
      });
      if (!finUpdated) {
        throw new JobCancelledError(job.id);
      }
      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      backups = await createFileBackups(
        [
          finalInstrumentalPath,
          song.instrumentalAudioPath,
          stagedVocalPath ? finalVocalPath : null,
          stagedVocalPath ? song.vocalAudioPath : null,
        ],
        backupDir,
      );

      await atomicInstallFile(stagedInstrumentalPath, finalInstrumentalPath);
      await verifyValidMp3File(finalInstrumentalPath);

      if (stagedVocalPath) {
        await atomicInstallFile(stagedVocalPath, finalVocalPath);
        await verifyValidMp3File(finalVocalPath);
      }

      activatedInst = await this.deps.mediaStorage.stageAndActivate({
        songId: song.id,
        variant: 'instrumental',
        sourceFilePath: finalInstrumentalPath,
        replacementJobId: job.id,
        previousAudioPath: song.instrumentalAudioPath ?? null,
        deferPgCommit: true,
      });

      if (stagedVocalPath) {
        activatedVoc = await this.deps.mediaStorage.stageAndActivate({
          songId: song.id,
          variant: 'vocal',
          sourceFilePath: finalVocalPath,
          replacementJobId: job.id,
          previousAudioPath: song.vocalAudioPath ?? null,
          deferPgCommit: true,
        });
      }

      const latestSong = await this.deps.catalogRepo.findSongById(song.id);
      if (latestSong && latestSong.activeAssetVersion > previousSongActiveVersion) {
        throw new StaleReplacementError(
          'Stale replacement: a newer version has already been committed',
        );
      }

      const updatedVocPath = stagedVocalPath ? finalVocalPath : song.vocalAudioPath ?? null;

      // Strictly update ONLY instrumental/vocal paths (+ recovered artworkPath); original audio path & activeAssetVersion wait for atomic commit
      const preCommitCatalogResult = await this.deps.catalogRepo.updateSongPathsAndVersion(
        song.id,
        {
          instrumentalAudioPath: finalInstrumentalPath,
          vocalAudioPath: updatedVocPath,
          artworkPath: persistedArtworkPath,
        },
      );
      if (!preCommitCatalogResult) {
        throw new Error(`Song ${song.id} not found during instrumental catalogue update`);
      }
      catalogPreUpdated = true;

      await this.assertReplacementNotCancelled(job.id, abortController.signal);

      const activationsToCommit = activatedVoc ? [activatedInst, activatedVoc] : [activatedInst];
      const latestVersion = activationsToCommit[activationsToCommit.length - 1]!.asset.version;

      await this.deps.mediaStorage.commitActivation({
        songId: song.id,
        activations: activationsToCommit,
        expectedPreviousVersion: previousSongActiveVersion,
        songUpdate: {
          instrumentalAudioPath: finalInstrumentalPath,
          vocalAudioPath: updatedVocPath,
          artworkPath: persistedArtworkPath,
          activeAssetVersion: latestVersion,
        },
      });
      pgCommitted = true;

      const sepSynced = await this.deps.catalogRepo
        .updateSongPathsAndVersion(song.id, {
          separationStatus: 'ready',
          separationError: null,
          separationCompletedAt: new Date(),
        })
        .catch(() => null);
      if (sepSynced) {
        await this.emitSongSeparationUpdate({ song: sepSynced, status: 'ready' });
      }

      // POST-COMMIT BOUNDARY: Any failure below must NEVER roll back committed media.
      const postCommitErrors: string[] = [];

      if (job.refetchLyrics) {
        try {
          await this.fetchAndSaveDualLyrics({
            songId: song.id,
            audioFilePath: sourceOriginalPath,
            title: song.title,
            artist: primaryArtist,
            album: album?.title,
            durationSec: song.duration || undefined,
            providers: runtimeSettings.lyricProviders.providers,
            leadInMs: runtimeSettings.lyricProviders.leadInMs,
          });
        } catch (lrcErr) {
          postCommitErrors.push(
            `lyrics: ${lrcErr instanceof Error ? lrcErr.message : String(lrcErr)}`,
          );
        }
      }

      if (
        song.instrumentalAudioPath &&
        song.instrumentalAudioPath !== finalInstrumentalPath &&
        fsSync.existsSync(song.instrumentalAudioPath)
      ) {
        await fs.rm(song.instrumentalAudioPath, { force: true }).catch((clErr) => {
          postCommitErrors.push(
            `cleanup-inst: ${clErr instanceof Error ? clErr.message : String(clErr)}`,
          );
        });
      }

      if (this.deps.notifyReplacement) {
        try {
          const snapshot = (await this.deps.pipelineRepo.findReplacementJob(job.id)) ?? job;
          await this.deps.notifyReplacement(snapshot);
        } catch (notifyErr) {
          postCommitErrors.push(
            `notify: ${notifyErr instanceof Error ? notifyErr.message : String(notifyErr)}`,
          );
        }
      }

      const initialPostCommitText =
        postCommitErrors.length > 0 ? postCommitErrors.join('; ') : null;

      try {
        await this.deps.pipelineRepo.updateReplacementJob(job.id, {
          status: 'completed',
          progress: 100,
          message: initialPostCommitText
            ? 'Instrumental committed with non-fatal post-commit warnings.'
            : 'Instrumental regenerated successfully.',
          error: null,
          postCommitError: initialPostCommitText,
        });
      } catch (jobUpdErr) {
        postCommitErrors.push(
          `job-completion: ${jobUpdErr instanceof Error ? jobUpdErr.message : String(jobUpdErr)}`,
        );
        this.deps.logger.error(
          { songId: song.id, jobId: job.id, err: jobUpdErr },
          'Post-commit instrumental job completion update failed; committed media preserved',
        );
      }

      if (postCommitErrors.length > 0) {
        const combinedPostErr = postCommitErrors.join('; ');
        this.deps.logger.warn(
          { songId: song.id, jobId: job.id, postCommitError: combinedPostErr },
          'Post-commit operation encountered error (media remains committed)',
        );
        await this.deps.mediaStorage
          .markJournalsPostCommitError(job.id, combinedPostErr)
          .catch(() => {});
      }
    } catch (err) {
      if (pgCommitted) {
        const postErr = err instanceof Error ? err.message : String(err);
        this.deps.logger.error(
          { songId: song.id, jobId: job.id, err },
          'Unexpected post-commit error; committed media preserved',
        );
        await this.deps.mediaStorage.markJournalsPostCommitError(job.id, postErr).catch(() => {});
        return;
      }

      const originalMessage = err instanceof Error ? err.message : String(err);
      const rollbackErrors: string[] = [];

      if (catalogPreUpdated) {
        try {
          await this.deps.catalogRepo.updateSongPathsAndVersion(song.id, {
            instrumentalAudioPath: song.instrumentalAudioPath,
            vocalAudioPath: song.vocalAudioPath,
            artworkPath: song.artworkPath,
            activeAssetVersion: song.activeAssetVersion,
          });
        } catch (catErr) {
          rollbackErrors.push(
            `catalog-restore: ${catErr instanceof Error ? catErr.message : String(catErr)}`,
          );
        }
      }

      if (activatedInst) {
        try {
          await this.deps.mediaStorage.rollbackActivation(activatedInst, {
            previousSongActiveVersion,
            failureReason: originalMessage,
          });
        } catch (rbErr) {
          const msg = rbErr instanceof Error ? rbErr.message : String(rbErr);
          rollbackErrors.push(`inst-rollback: ${msg}`);
          this.deps.logger.error(
            { songId: song.id, err: rbErr },
            'Failed to roll back replacement instrumental activation',
          );
        }
      }

      if (activatedVoc) {
        try {
          await this.deps.mediaStorage.rollbackActivation(activatedVoc, {
            previousSongActiveVersion,
            failureReason: originalMessage,
          });
        } catch (rbErr) {
          const msg = rbErr instanceof Error ? rbErr.message : String(rbErr);
          rollbackErrors.push(`vocal-rollback: ${msg}`);
          this.deps.logger.error(
            { songId: song.id, err: rbErr },
            'Failed to roll back replacement vocal activation',
          );
        }
      }

      if (backups.length > 0 && rollbackErrors.length === 0) {
        const restoreErrs = await restoreFileBackups(backups);
        if (restoreErrs.length > 0) {
          rollbackErrors.push(...restoreErrs);
        }
      }

      rollbackFailed = rollbackErrors.length > 0;
      const rollbackErrorText = rollbackFailed ? rollbackErrors.join('; ') : null;

      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      if (!rollbackFailed) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
      }

      if (err instanceof CancellationNotConfirmedError) {
        this.deps.logger.error(
          { songId: song.id, jobId: job.id, err },
          'Audio engine cancellation not confirmed during instrumental replacement; keeping cancelling status',
        );
        throw err;
      }

      const cancelledNow =
        err instanceof JobCancelledError ||
        abortController.signal.aborted ||
        (await this.isReplacementCancelled(job.id).catch(() => false));

      if (cancelledNow) {
        await this.deps.pipelineRepo
          .updateReplacementJob(job.id, {
            status: rollbackFailed ? 'failed' : 'cancelled',
            progress: 0,
            message: rollbackFailed ? originalMessage : 'Instrumental regeneration cancelled',
            error: rollbackFailed ? originalMessage : null,
            rollbackError: rollbackErrorText,
          })
          .catch(() => {});
      } else {
        await this.deps.pipelineRepo
          .updateReplacementJob(job.id, {
            status: 'failed',
            progress: 0,
            message: originalMessage,
            error: originalMessage,
            rollbackError: rollbackErrorText,
          })
          .catch(() => {});
      }
    } finally {
      clearInterval(cancelWatch);
      unlinkAbort();
      unlinkLockAbort();
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      if (!rollbackFailed) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
      }
      await this.deps.pipelineRepo.releaseReplacementSongLock(song.id);
    }
  }

  private async emitTrackEvent(
    track: DownloadTrackJobRecord,
    eventType:
      | 'download.track.downloading'
      | 'download.track.processing'
      | 'media.track.ready'
      | 'download.track.failed',
    status: DownloadTrackJobRecord['status'],
    aggregateVersion: number,
    payload: Record<string, unknown>,
    songId?: number | null,
    error?: string | null,
  ): Promise<TrackEventEmitResult> {
    const envelope = createOutboxEnvelope({
      eventId: crypto.randomUUID(),
      eventType,
      aggregateType: 'download_track',
      aggregateId: track.id,
      aggregateVersion,
      traceId: track.downloadJobId,
      payload,
    });

    const updated = await this.deps.pipelineRepo.updateDownloadTrackStatusWithOutbox({
      trackJobId: track.id,
      status,
      songId,
      error,
      outboxEvent: envelope,
    });
    if (!updated) {
      const latest = await this.deps.pipelineRepo
        .findDownloadJob(track.downloadJobId)
        .catch(() => null);
      const latestTrack = latest?.tracks.find((t) => t.id === track.id) ?? null;
      const persistedJobStatus = latest?.job.status ?? null;
      const persistedTrackStatus = latestTrack?.status ?? null;

      if (
        persistedJobStatus === 'cancelled' ||
        persistedJobStatus === 'cancelling' ||
        persistedTrackStatus === 'cancelled' ||
        persistedTrackStatus === 'cancelling'
      ) {
        return {
          emitted: false,
          reason: 'cancelled',
          persistedJobStatus,
          persistedTrackStatus,
        };
      }

      const rejectionReason: 'missing' | 'conflict' =
        !latest || !latestTrack ? 'missing' : 'conflict';
      this.deps.logger.error(
        {
          trackJobId: track.id,
          downloadJobId: track.downloadJobId,
          requestedStatus: status,
          eventType,
          persistedJobStatus,
          persistedTrackStatus,
          rejectionReason,
          postMediaActivation: status === 'ready',
        },
        'Download track status transition rejected for non-cancellation reason',
      );
      return {
        emitted: false,
        reason: rejectionReason,
        persistedJobStatus,
        persistedTrackStatus,
      };
    }

    if (status === 'ready' && songId) {
      const latestTrackState = this.deps.pipelineRepo.findDownloadTrackJob
        ? await this.deps.pipelineRepo.findDownloadTrackJob(track.id).catch(() => null)
        : null;
      const trackMetadata = latestTrackState?.track.metadata ?? track.metadata;
      const targetPlaylistId = trackMetadata && typeof trackMetadata === 'object'
        ? Number((trackMetadata as Record<string, unknown>).targetPlaylistId)
        : 0;
      if (Number.isInteger(targetPlaylistId) && targetPlaylistId > 0) {
        const download = latestTrackState ?? await this.deps.pipelineRepo.findDownloadJob(track.downloadJobId).then(
          (job) => job ? { job: job.job } : null,
        ).catch(() => null);
        const userId = download?.job.userId;
        if (userId) {
          try {
            // addSongsToPlaylist is idempotent for an existing playlist/song pair,
            // so duplicate ready notifications cannot create duplicate entries.
            await this.deps.catalogRepo.addSongsToPlaylist(targetPlaylistId, userId, [songId]);
          } catch (playlistErr) {
            this.deps.logger.error(
              { trackJobId: track.id, targetPlaylistId, songId, err: playlistErr },
              'Downloaded song is ready but could not be attached to its requested playlist',
            );
          }
        }
      }
    }

    if (this.deps.notifyOutbox) {
      try {
        await this.deps.notifyOutbox(OUTBOX_REDIS_CHANNEL, envelope.eventId);
      } catch (notifyErr) {
        this.deps.logger.warn(
          { trackJobId: track.id, eventType, eventId: envelope.eventId, err: notifyErr },
          'Outbox notification failed after durable persistence',
        );
      }
    }
    return { emitted: true };
  }
}
