import type {
  CatalogueItemState,
  SongDto,
} from '@yimsta/contracts';
import type {
  DownloadTrackJobRecord,
  LibraryEntryRecord,
} from '@yimsta/db';
import { normalizeSearchText, parseArtists } from '@yimsta/shared';
import { cleanSongTitle } from './catalog-service.js';
import { detectTrackIntent } from './resolver.js';

export type VersionCategory =
  | 'standard'
  | 'remaster'
  | 'live'
  | 'remix'
  | 'acoustic'
  | 'instrumental'
  | 'karaoke'
  | 'cover'
  | 'sped_up'
  | 'slowed';

export interface VersionSignature {
  category: VersionCategory;
  tag: string | null;
  remasterYear: number | null;
}

export interface CanonicalMatchResult {
  matched: boolean;
  confidence: number;
  reason: string;
  songId: number;
  versionSignature: VersionSignature;
}

export function extractVersionSignature(title: string): VersionSignature {
  const raw = String(title || '').trim();
  const lower = raw.toLowerCase();

  if (/\b(karaoke|sing[\s-]*along)\b/i.test(lower)) {
    return { category: 'karaoke', tag: 'Karaoke', remasterYear: null };
  }
  if (/\b(cover|tribute|in the style of)\b/i.test(lower)) {
    return { category: 'cover', tag: 'Cover', remasterYear: null };
  }
  if (/\b(live(?:\s+at|\s+in|\s+from)?|in concert)\b/i.test(lower)) {
    return { category: 'live', tag: 'Live', remasterYear: null };
  }
  if (/\b(remix|remixed|club mix|extended mix|vip mix|dub mix|radio mix|bootleg)\b/i.test(lower)) {
    return { category: 'remix', tag: 'Remix', remasterYear: null };
  }
  if (/\b(acoustic|unplugged|stripped)\b/i.test(lower)) {
    return { category: 'acoustic', tag: 'Acoustic', remasterYear: null };
  }
  if (/\b(sped\s*up|nightcore)\b/i.test(lower)) {
    return { category: 'sped_up', tag: 'Sped Up', remasterYear: null };
  }
  if (/\b(slowed|slowed\s*\+\s*reverb)\b/i.test(lower)) {
    return { category: 'slowed', tag: 'Slowed', remasterYear: null };
  }
  if (/\b(instrumental|backing track)\b/i.test(lower)) {
    return { category: 'instrumental', tag: 'Instrumental', remasterYear: null };
  }

  const remasterMatch = lower.match(/\b((?:19|20)\d{2})?\s*remaster(?:ed)?(?:\s*((?:19|20)\d{2}))?\b/i);
  if (remasterMatch) {
    const yearRaw = remasterMatch[1] || remasterMatch[2];
    const remasterYear = yearRaw ? Number.parseInt(yearRaw, 10) : null;
    return {
      category: 'remaster',
      tag: remasterYear ? `${remasterYear} Remaster` : 'Remaster',
      remasterYear,
    };
  }

  return { category: 'standard', tag: null, remasterYear: null };
}

function stripVersionDescriptors(title: string): string {
  return cleanSongTitle(title)
    .replace(/\s*[\(\[\{][^\)\]\}]*(?:remaster(?:ed)?|live|remix|acoustic|unplugged|stripped|deluxe|edition|version|explicit|clean|radio\s+edit|sped\s*up|slowed)[^\)\]\}]*[\)\]\}]/gi, ' ')
    .replace(/\s*-\s*(?:(?:\d{4}\s+)?remaster(?:ed)?|live.*|.*remix|acoustic|radio\s+edit|deluxe.*|sped\s*up|slowed.*)$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizedTokens(value: string): Set<string> {
  return new Set(
    normalizeSearchText(value)
      .split(' ')
      .map((token) => token.trim())
      .filter(Boolean),
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function normalizeIsrc(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(cleaned) ? cleaned : null;
}

export interface MatchCandidateInput {
  title: string;
  artist: string;
  artists?: string[];
  album?: string | null;
  duration?: number;
  isrc?: string | null;
  versionTag?: string | null;
}

export function areVersionsCompatible(a: VersionSignature, b: VersionSignature): boolean {
  if (a.category !== b.category) return false;
  if (a.category === 'remaster' && a.remasterYear && b.remasterYear && a.remasterYear !== b.remasterYear) {
    return false;
  }
  return true;
}

export function scoreCanonicalSongMatch(
  target: MatchCandidateInput,
  song: Pick<SongDto, 'id' | 'title' | 'artist' | 'artists' | 'album' | 'duration' | 'isrc'>,
): CanonicalMatchResult {
  const targetVer = extractVersionSignature(
    target.versionTag ? `${target.title} (${target.versionTag})` : target.title,
  );
  const songVer = extractVersionSignature(song.title);

  // Remasters, live versions, remixes, acoustic, karaoke, covers must remain distinct.
  if (!areVersionsCompatible(targetVer, songVer)) {
    return {
      matched: false,
      confidence: 0,
      reason: `Version mismatch (${targetVer.tag ?? targetVer.category} vs ${songVer.tag ?? songVer.category})`,
      songId: song.id,
      versionSignature: songVer,
    };
  }

  // ISRC exact match within compatible version signature
  const targetIsrc = normalizeIsrc(target.isrc);
  const songIsrc = normalizeIsrc(song.isrc);
  if (targetIsrc && songIsrc && targetIsrc === songIsrc) {
    return {
      matched: true,
      confidence: 100,
      reason: 'ISRC exact match',
      songId: song.id,
      versionSignature: songVer,
    };
  }

  const targetCore = normalizeSearchText(stripVersionDescriptors(target.title));
  const songCore = normalizeSearchText(stripVersionDescriptors(song.title));
  if (!targetCore || !songCore) {
    return {
      matched: false,
      confidence: 0,
      reason: 'Missing comparable title',
      songId: song.id,
      versionSignature: songVer,
    };
  }

  let titleScore = 0;
  if (targetCore === songCore) {
    titleScore = 50;
  } else {
    const sim = jaccardSimilarity(normalizedTokens(targetCore), normalizedTokens(songCore));
    if (sim >= 0.85) titleScore = 44;
    else if (sim >= 0.7) titleScore = 36;
    else if (
      (targetCore.includes(songCore) || songCore.includes(targetCore)) &&
      Math.min(targetCore.length, songCore.length) / Math.max(targetCore.length, songCore.length) >= 0.75
    ) {
      titleScore = 38;
    } else {
      return {
        matched: false,
        confidence: Math.round(sim * 40),
        reason: 'Title mismatch',
        songId: song.id,
        versionSignature: songVer,
      };
    }
  }

  const targetIntent = detectTrackIntent(target.title, target.artist);
  const songIntent = detectTrackIntent(song.title, song.artist);
  const targetArtists = new Set(
    [
      ...(target.artists ?? []),
      ...parseArtists(target.artist),
      targetIntent.mainArtist,
      ...targetIntent.featuredArtists,
    ]
      .map((name) => normalizeSearchText(name))
      .filter((name) => name && name !== 'unknown artist'),
  );
  const songArtists = new Set(
    [
      ...(song.artists?.map((entry) => entry.name) ?? []),
      ...parseArtists(song.artist),
      songIntent.mainArtist,
      ...songIntent.featuredArtists,
    ]
      .map((name) => normalizeSearchText(name))
      .filter((name) => name && name !== 'unknown artist'),
  );

  let artistOverlap = 0;
  for (const candidate of targetArtists) {
    for (const local of songArtists) {
      if (candidate === local || candidate.includes(local) || local.includes(candidate)) {
        artistOverlap++;
        break;
      }
    }
  }

  if (targetArtists.size > 0 && songArtists.size > 0 && artistOverlap === 0) {
    return {
      matched: false,
      confidence: Math.min(35, titleScore),
      reason: 'Artist mismatch',
      songId: song.id,
      versionSignature: songVer,
    };
  }

  const artistScore =
    targetArtists.size === 0 || songArtists.size === 0
      ? 15
      : artistOverlap >= Math.min(targetArtists.size, songArtists.size)
        ? 35
        : 26;

  let durationScore = 8;
  const targetDur = target.duration ?? 0;
  const songDur = song.duration ?? 0;
  if (targetDur > 0 && songDur > 0) {
    const diff = Math.abs(targetDur - songDur);
    if (diff > 25) {
      return {
        matched: false,
        confidence: Math.min(55, titleScore + artistScore - 20),
        reason: `Duration differs by ${diff}s`,
        songId: song.id,
        versionSignature: songVer,
      };
    }
    durationScore = diff <= 3 ? 15 : diff <= 8 ? 12 : diff <= 15 ? 8 : 3;
  }

  const confidence = Math.max(0, Math.min(100, titleScore + artistScore + durationScore));
  const matched = confidence >= 78;
  return {
    matched,
    confidence,
    reason: matched
      ? `Title + artist${targetDur > 0 && songDur > 0 ? ' + duration' : ''} canonical match`
      : 'Low confidence match',
    songId: song.id,
    versionSignature: songVer,
  };
}

export function findBestCanonicalSongMatch(
  target: MatchCandidateInput,
  localSongs: SongDto[],
  manualOverrideSongId?: number | null,
): CanonicalMatchResult | null {
  if (manualOverrideSongId) {
    const overridden = localSongs.find((song) => song.id === manualOverrideSongId);
    if (overridden) {
      return {
        matched: true,
        confidence: 100,
        reason: 'Manual user match correction',
        songId: overridden.id,
        versionSignature: extractVersionSignature(overridden.title),
      };
    }
  }

  let best: CanonicalMatchResult | null = null;
  for (const song of localSongs) {
    const scored = scoreCanonicalSongMatch(target, song);
    if (!scored.matched) continue;
    if (scored.confidence === 100) {
      // Confidence is capped at 100, so no later candidate can outrank this
      // one. Preserve the first-match tie behavior while avoiding a full
      // catalogue scan for exact ISRC / title + artist + duration matches.
      return scored;
    }
    if (!best || scored.confidence > best.confidence) {
      best = scored;
    }
  }
  return best;
}

export function resolveCatalogueItemState(params: {
  localSong?: Pick<SongDto, 'hasOriginal' | 'hasInstrumental' | 'hasVocal' | 'separationStatus'> | null;
  downloadTrack?: Pick<DownloadTrackJobRecord, 'status'> | null;
  libraryEntry?: Pick<LibraryEntryRecord, 'id'> | null;
}): CatalogueItemState {
  const { localSong, downloadTrack, libraryEntry } = params;

  if (downloadTrack) {
    if (downloadTrack.status === 'downloading') return 'downloading';
    if (downloadTrack.status === 'queued') return 'download_queued';
    if (downloadTrack.status === 'processing') return 'processing';
    if (downloadTrack.status === 'failed' && !(localSong && (localSong.hasOriginal || localSong.hasInstrumental))) {
      return 'download_failed';
    }
  }

  if (localSong) {
    const hasPlayableAudio = Boolean(localSong.hasOriginal || localSong.hasInstrumental);
    if (localSong.separationStatus === 'queued' || localSong.separationStatus === 'processing') {
      return 'processing';
    }
    if (hasPlayableAudio) {
      if (localSong.separationStatus === 'pending') return 'available_locally';
      return 'ready_for_playback';
    }
    if (localSong.hasVocal) {
      return 'available_locally';
    }
    return 'available_locally';
  }

  if (downloadTrack?.status === 'ready') {
    return 'available_locally';
  }

  if (libraryEntry) {
    return 'added_to_library';
  }

  return 'catalogue_only';
}

export function rankLocalSongCandidates(
  target: MatchCandidateInput,
  localSongs: SongDto[],
  limit = 15,
): Array<{ song: SongDto; confidence: number; reason: string }> {
  const targetTokens = normalizedTokens(stripVersionDescriptors(`${target.title} ${target.artist}`));
  const ranked = localSongs
    .map((song) => {
      const strict = scoreCanonicalSongMatch(target, song);
      if (strict.confidence > 0) {
        return { song, confidence: strict.confidence, reason: strict.reason };
      }
      const songTokens = normalizedTokens(`${song.title} ${song.artist}`);
      const sim = Math.round(jaccardSimilarity(targetTokens, songTokens) * 70);
      return {
        song,
        confidence: sim,
        reason: strict.reason || 'Fuzzy candidate',
      };
    })
    .filter((item) => item.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence || a.song.id - b.song.id);

  return ranked.slice(0, limit);
}
