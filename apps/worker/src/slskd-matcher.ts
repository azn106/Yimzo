import type { SlskdSearchFile, SlskdSearchResponseGroup } from './slskd-client.js';

export type SlskdFormatProfile = 'default' | 'lossless_first' | 'lossy_only';

export interface SlskdCandidateOptions {
  formatProfile?: SlskdFormatProfile;
  allowedExtensions?: string[];
  minBitrateKbps?: number;
  maxBitrateKbps?: number;
  maxCandidates?: number;
  strictFormatPriority?: boolean;
  unknownBitrate?: 'allow' | 'reject';
  includeBusyPeers?: boolean;
  durationToleranceSeconds?: number;
}

export interface RankedSlskdCandidate {
  username: string;
  file: SlskdSearchFile;
  filename: string;
  extension: string;
  bitrateKbps: number;
  matchScore: number;
  durationSeconds: number;
  hasFreeUploadSlot: boolean;
}

const AUDIO_EXTENSIONS = new Set(['mp3', 'flac', 'm4a', 'ogg', 'opus']);
const LOSSY_EXTENSIONS = ['mp3', 'm4a', 'ogg', 'opus'];
const DEFAULT_EXTENSIONS = ['mp3', 'flac'];
const LOSSLESS_EXTENSIONS = ['flac', 'mp3'];
const VARIANT_TERMS = [
  'karaoke', 'instrumental', 'cover', 'tribute', 'remix', 'remixed',
  'live', 'acoustic', 'demo', 'mashup', 'bootleg', 'radio edit',
  'extended mix', 'vip mix', 'nightcore', 'slowed', 'sped up',
  '8d audio', 'reverb',
];

function normalized(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function alnum(value: string): string {
  return normalized(value).replace(/\s+/g, '');
}

function extensionOf(filename: string): string {
  const normalizedPath = filename.replace(/\\/g, '/');
  const basename = normalizedPath.slice(normalizedPath.lastIndexOf('/') + 1);
  const dot = basename.lastIndexOf('.');
  return dot < 0 ? '' : basename.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function durationOf(file: SlskdSearchFile): number {
  const raw = file.length ?? file.duration;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  if (typeof raw !== 'string') return 0;
  if (/^\\d+$/.test(raw.trim())) return Number(raw.trim());
  const parts = raw.trim().split(':').map(Number);
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function bitrateOf(file: SlskdSearchFile): number {
  const value = Number(file.bitRate ?? file.bitrate ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function hasVariantTerm(filename: string): boolean {
  const parts = filename.replace(/\\/g, '/').split('/');
  const haystacks = [parts.at(-1) ?? filename, parts.at(-2) ?? ''];
  return haystacks.some((part) => {
    const text = normalized(part);
    return VARIANT_TERMS.some((term) => {
      const needle = normalized(term);
      return ` ${text} `.includes(` ${needle} `);
    });
  });
}

function candidateScore(title: string, artist: string, filename: string): number | null {
  const wantedTitle = alnum(title);
  const wantedArtists = [...new Set(artist.split(/[,;&]|\\bfeat\\.?\\b/i).map(alnum).filter(Boolean))];
  if (!wantedTitle || wantedArtists.length === 0) return null;
  const parts = filename.replace(/\\/g, '/').split('/');
  const leaf = alnum(parts.at(-1) ?? '');
  const folders = parts.slice(0, -1).map(alnum);
  if (!leaf.includes(wantedTitle)) return null;
  const artistInLeaf = wantedArtists.find((wanted) => leaf.includes(wanted));
  const artistInFolder = wantedArtists.find((wanted) => folders.some((part) => part.includes(wanted)));
  const artist = artistInLeaf ?? artistInFolder;
  if (!artist) return null;
  let score = 0;
  if (leaf.startsWith(artist)) score += 3;
  else if (artistInLeaf) score += 2;
  else score += 1;
  score += 4;
  if (artistInLeaf && leaf.indexOf(artist) < leaf.indexOf(wantedTitle)) score += 2;
  if (folders.some((part) => part.includes(artist) && part.includes(wantedTitle))) score += 2;
  return score;
}

function extensionsFor(options: SlskdCandidateOptions): string[] {
  if (options.allowedExtensions?.length) {
    return [...new Set(options.allowedExtensions.map((value) => value.toLowerCase().replace(/^\./, '')))]
      .filter((value) => AUDIO_EXTENSIONS.has(value));
  }
  if (options.formatProfile === 'lossless_first') return [...LOSSLESS_EXTENSIONS];
  if (options.formatProfile === 'lossy_only') return [...LOSSY_EXTENSIONS];
  return [...DEFAULT_EXTENSIONS];
}

/** Rank peer-grouped slskd results. Only title/artist/duration-compatible audio files survive. */
export function rankSlskdCandidates(
  title: string,
  artist: string,
  targetDurationSeconds: number,
  responses: SlskdSearchResponseGroup[],
  options: SlskdCandidateOptions = {},
): RankedSlskdCandidate[] {
  const allowed = new Set(extensionsFor(options));
  const tolerance = Math.max(1, options.durationToleranceSeconds ?? 10);
  const ranked: RankedSlskdCandidate[] = [];

  for (const peer of responses) {
    const username = String(peer.username ?? peer.userName ?? '').trim();
    if (!username || !Array.isArray(peer.files)) continue;
    const hasFreeUploadSlot = peer.hasFreeUploadSlot === true;
    if (!hasFreeUploadSlot && !options.includeBusyPeers) continue;
    const lockedNames = new Set((peer.lockedFiles ?? []).map((file) =>
      String(file.filename ?? file.fileName ?? file.path ?? '').toLocaleLowerCase()));
    for (const file of peer.files) {
      if (file.isLocked === true || file.IsLocked === true) continue;
      const filename = String(file.filename ?? file.fileName ?? file.path ?? file.fullPath ?? '').trim();
      if (!filename || lockedNames.has(filename.toLocaleLowerCase())) continue;
      const extension = extensionOf(filename);
      if (!allowed.has(extension)) continue;
      if (hasVariantTerm(filename)) continue;
      const matchScore = candidateScore(title, artist, filename);
      if (matchScore === null) continue;
      const durationSeconds = durationOf(file);
      if (targetDurationSeconds > 0 && durationSeconds > 0 &&
          Math.abs(targetDurationSeconds - durationSeconds) > Math.max(tolerance, targetDurationSeconds * 0.05)) {
        continue;
      }
      ranked.push({
        username, file, filename, extension, bitrateKbps: bitrateOf(file),
        matchScore, durationSeconds, hasFreeUploadSlot,
      });
    }
  }

  return ranked.sort((left, right) =>
    right.matchScore - left.matchScore ||
    right.bitrateKbps - left.bitrateKbps ||
    left.filename.localeCompare(right.filename));
}

/** Apply Downtify-style format tiers and bitrate gates after matching. */
export function selectSlskdDownloadCandidates(
  ranked: RankedSlskdCandidate[],
  options: SlskdCandidateOptions = {},
): RankedSlskdCandidate[] {
  const extensions = extensionsFor(options);
  const minimum = Math.max(0, options.minBitrateKbps ?? 256);
  const maximum = Math.max(0, options.maxBitrateKbps ?? 0);
  const maxCandidates = Math.max(1, Math.min(5, options.maxCandidates ?? 5));
  const unknownBitrate = options.unknownBitrate ?? 'reject';
  const strict = options.strictFormatPriority ?? true;

  const accepted = ranked.filter((candidate) => {
    if (maximum > 0 && candidate.bitrateKbps > maximum) return false;
    if (candidate.extension === 'flac') return true;
    if (candidate.bitrateKbps === 0) return unknownBitrate === 'allow';
    if (candidate.file.isVariableBitRate === true) return candidate.bitrateKbps >= minimum * 0.85;
    return candidate.bitrateKbps >= minimum;
  });

  const byQuality = (left: RankedSlskdCandidate, right: RankedSlskdCandidate) =>
    right.matchScore - left.matchScore || right.bitrateKbps - left.bitrateKbps;

  if (!strict) {
    const preference = new Map(extensions.map((extension, index) => [extension, index]));
    return [...accepted].sort((left, right) =>
      byQuality(left, right) ||
      (preference.get(left.extension) ?? 99) - (preference.get(right.extension) ?? 99))
      .slice(0, maxCandidates);
  }

  const selected: RankedSlskdCandidate[] = [];
  for (const extension of extensions) {
    const tier = accepted.filter((candidate) => candidate.extension === extension).sort(byQuality);
    selected.push(...tier.slice(0, maxCandidates - selected.length));
    if (selected.length >= maxCandidates) break;
  }
  return selected;
}
