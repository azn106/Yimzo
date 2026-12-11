import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as mm from 'music-metadata';
import type { MediaVariant } from '@yimsta/db';
import { parseArtists } from '@yimsta/shared';
import { validateOriginalRecordingFile, verifyValidMp3File } from './audio-validation.js';

const execFileAsync = promisify(execFile);

export interface CanonicalTrackMetadata {
  title: string;
  artist: string;
  artists?: string[];
  featuredArtists?: string[];
  album?: string | null;
  albumArtist?: string | null;
  trackNumber?: number | null;
  totalTracks?: number | null;
  discNumber?: number | null;
  year?: number | null;
  releaseDate?: string | null;
  genre?: string | null;
  isrc?: string | null;
  spotifyId?: string | null;
  provenance?: string | null;
  sourceUrl?: string | null;
}

export interface Mp3TagPayload extends CanonicalTrackMetadata {
  variant?: MediaVariant;
  artworkBuffer?: Buffer | null;
  artworkMime?: string | null;
  artworkPath?: string | null;
  lyricsText?: string | null;
}

export interface ParsedFrontCover {
  data: Buffer;
  mime: string;
  type?: string;
  description?: string;
}

export interface ParsedMp3Metadata {
  title?: string;
  artist?: string;
  artists: string[];
  featuredArtists: string[];
  album?: string;
  albumArtist?: string;
  trackNumber?: number;
  totalTracks?: number;
  discNumber?: number;
  year?: number;
  releaseDate?: string;
  genre?: string;
  isrc?: string;
  spotifyId?: string;
  provenance?: string;
  duration?: number;
  lyricsText?: string;
  frontCover?: ParsedFrontCover;
}

export function normalizeArtistList(
  rawArtist?: string | null,
  rawArtists?: Array<string | null | undefined> | null,
  featuredArtists?: Array<string | null | undefined> | null,
): string[] {
  const combined: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const key = trimmed.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(trimmed);
    }
  };

  if (Array.isArray(rawArtists) && rawArtists.length > 0) {
    for (const a of parseArtists(undefined, rawArtists)) {
      pushUnique(a);
    }
  } else if (rawArtist) {
    for (const a of parseArtists(rawArtist)) {
      pushUnique(a);
    }
  }

  if (Array.isArray(featuredArtists) && featuredArtists.length > 0) {
    for (const f of parseArtists(undefined, featuredArtists)) {
      pushUnique(f);
    }
  }

  return combined.length > 0 ? combined : ['Unknown Artist'];
}

export function formatArtistsForTag(
  rawArtist?: string | null,
  rawArtists?: Array<string | null | undefined> | null,
  featuredArtists?: Array<string | null | undefined> | null,
): string {
  return normalizeArtistList(rawArtist, rawArtists, featuredArtists).join(', ');
}

export function formatTaggedTitle(title: string, variant: MediaVariant): string {
  const trimmed = (title || 'Untitled').trim();
  if (variant === 'instrumental') {
    if (/\(instrumental\)\s*$/i.test(trimmed)) return trimmed;
    return `${trimmed} (Instrumental)`;
  }
  if (variant === 'vocal') {
    if (/\(vocals?\)\s*$/i.test(trimmed)) return trimmed;
    return `${trimmed} (Vocals)`;
  }
  return trimmed;
}

/**
 * Strips synced LRC/eLRC timestamps and metadata headers cleanly for USLT plain-lyrics embedding.
 */
export function extractPlainLyricsText(rawLyrics?: string | null): string | null {
  if (!rawLyrics || !rawLyrics.trim()) return null;
  const cleanedLines: string[] = [];
  for (const rawLine of rawLyrics.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    // Skip LRC metadata tags like [ar:...], [ti:...], [al:...], [by:...], [offset:...]
    if (/^\[(ar|ti|al|au|by|length|offset|re|ve):.*\]$/i.test(trimmed)) {
      continue;
    }
    const stripped = trimmed
      // Leading or inline line timestamps [mm:ss.xx] or [mm:ss:xx]
      .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
      // Enhanced LRC word timestamps <mm:ss.xx>
      .replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped) {
      cleanedLines.push(stripped);
    }
  }
  const text = cleanedLines.join('\n').trim();
  return text || null;
}

export function pickFrontCoverPicture(
  pictures?: mm.IPicture[],
): ParsedFrontCover | undefined {
  if (!pictures || pictures.length === 0) return undefined;
  const front =
    pictures.find((pic) => {
      const t = (pic.type || '').toLowerCase();
      return t === 'cover (front)' || t === 'front cover' || t === '3';
    }) ?? pictures[0];
  if (!front || !front.data || front.data.length === 0) return undefined;
  return {
    data: Buffer.from(front.data),
    mime: front.format || 'image/jpeg',
    type: front.type,
    description: front.description,
  };
}

export interface ValidatedImageFormat {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  isId3NativeImage: boolean;
}

export function detectValidatedImageFormat(data: Buffer): ValidatedImageFormat | null {
  if (!Buffer.isBuffer(data) || data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg', isId3NativeImage: true };
  }
  if (
    data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { ext: 'png', mime: 'image/png', isId3NativeImage: true };
  }
  if (
    data.subarray(0, 4).toString('ascii') === 'RIFF' &&
    data.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp', isId3NativeImage: false };
  }
  return null;
}

export async function verifyImageBufferDecodable(
  data: Buffer,
): Promise<(ValidatedImageFormat & { width: number; height: number }) | null> {
  const detected = detectValidatedImageFormat(data);
  if (!detected) return null;

  const tmpFile = path.join(
    os.tmpdir(),
    `yimsta_img_probe_${crypto.randomUUID().slice(0, 8)}.${detected.ext}`,
  );
  try {
    await fs.writeFile(tmpFile, data);
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height',
        '-of',
        'json',
        tmpFile,
      ],
      { timeout: 10_000 },
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number }>;
    };
    const stream = parsed.streams?.[0];
    const width = Number(stream?.width ?? 0);
    const height = Number(stream?.height ?? 0);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return null;
    }

    // Also run a fast frame decode to catch truncated/corrupt payloads that still carry headers.
    await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-i', tmpFile, '-frames:v', '1', '-f', 'null', '-'],
      { timeout: 10_000 },
    );

    return {
      ...detected,
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    await fs.rm(tmpFile, { force: true }).catch(() => {});
  }
}

function detectImageExtension(data: Buffer, mime?: string | null): string | null {
  const detected = detectValidatedImageFormat(data);
  if (detected) return detected.ext;
  const m = (mime || '').toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  return null;
}

function normalizeCoverArtFormat(data: Buffer, mime?: string | null): { ext: string; isId3NativeImage: boolean } | null {
  const detected = detectValidatedImageFormat(data);
  if (detected) {
    return { ext: detected.ext, isId3NativeImage: detected.isId3NativeImage };
  }
  const fallbackExt = detectImageExtension(data, mime);
  if (!fallbackExt) return null;
  return {
    ext: fallbackExt,
    isId3NativeImage: fallbackExt === 'jpg' || fallbackExt === 'png',
  };
}

function parseReleaseYear(year?: number | null, releaseDate?: string | null): number | undefined {
  if (typeof year === 'number' && Number.isFinite(year) && year >= 1900 && year <= 2100) {
    return Math.trunc(year);
  }
  if (releaseDate) {
    const match = releaseDate.match(/^(\d{4})/);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed >= 1900 && parsed <= 2100) return parsed;
    }
  }
  return undefined;
}

function buildFfmpegMetadataArgs(
  payload: Mp3TagPayload,
  variant: MediaVariant,
  artistsList: string[],
): string[] {
  const args: string[] = [];
  const pushMeta = (key: string, value: string | undefined | null) => {
    if (value !== undefined && value !== null && value.trim() !== '') {
      args.push('-metadata', `${key}=${value}`);
    }
  };

  pushMeta('title', formatTaggedTitle(payload.title, variant));
  pushMeta('artist', artistsList.join(', '));
  pushMeta('album', payload.album ?? undefined);
  pushMeta('album_artist', payload.albumArtist ?? artistsList[0]);

  if (payload.trackNumber && payload.trackNumber > 0) {
    const trck =
      payload.totalTracks && payload.totalTracks >= payload.trackNumber
        ? `${payload.trackNumber}/${payload.totalTracks}`
        : String(payload.trackNumber);
    pushMeta('track', trck);
  }
  if (payload.discNumber && payload.discNumber > 0) {
    pushMeta('disc', String(payload.discNumber));
  }

  const parsedYear = parseReleaseYear(payload.year, payload.releaseDate);
  if (payload.releaseDate && /^\d{4}-\d{2}-\d{2}/.test(payload.releaseDate.trim())) {
    pushMeta('date', payload.releaseDate.trim().slice(0, 10));
  } else if (parsedYear) {
    pushMeta('date', String(parsedYear));
  }
  if (payload.releaseDate && payload.releaseDate.trim()) {
    pushMeta('YIMSTA_RELEASE_DATE', payload.releaseDate.trim());
  }

  pushMeta('genre', payload.genre ?? undefined);
  pushMeta('TSRC', payload.isrc ?? undefined);
  pushMeta('YIMSTA_VARIANT', variant);

  if (artistsList.length > 0) {
    pushMeta('YIMSTA_ARTISTS', JSON.stringify(artistsList));
  }
  if (payload.spotifyId) {
    pushMeta('SPOTIFY_ID', payload.spotifyId);
  }
  if (payload.provenance) {
    pushMeta('YIMSTA_PROVENANCE', payload.provenance);
  }
  if (payload.sourceUrl) {
    pushMeta('YIMSTA_SOURCE_URL', payload.sourceUrl);
  }

  // Note: vocal USLT lyrics are injected as a genuine ID3v2.3 USLT frame post-ffmpeg
  // strictly for original recordings (never for instrumentals).
  return args;
}

function encodeSynchsafeInt(value: number): Buffer {
  return Buffer.from([
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ]);
}

function decodeSynchsafeInt(b0: number, b1: number, b2: number, b3: number): number {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function buildId3v23UsltFrame(plainLyrics: string, language = 'eng'): Buffer {
  const langBytes = Buffer.from((language || 'eng').slice(0, 3).padEnd(3, 'x'), 'ascii');
  const bom = Buffer.from([0xff, 0xfe]);
  const emptyDescriptorNull = Buffer.from([0x00, 0x00]); // empty UTF-16 null-terminated content descriptor
  const textUtf16Le = Buffer.from(plainLyrics, 'utf16le');

  const payload = Buffer.concat([
    Buffer.from([0x01]), // UTF-16 with BOM encoding (ID3v2.3 standard)
    langBytes,
    bom,
    emptyDescriptorNull,
    bom,
    textUtf16Le,
  ]);

  const frameHeader = Buffer.alloc(10);
  frameHeader.write('USLT', 0, 4, 'ascii');
  frameHeader.writeUInt32BE(payload.length, 4);
  frameHeader[8] = 0;
  frameHeader[9] = 0;

  return Buffer.concat([frameHeader, payload]);
}

async function injectId3v23UsltIntoFile(mp3Path: string, plainLyrics: string): Promise<void> {
  const raw = await fs.readFile(mp3Path);
  if (raw.length < 10 || raw.subarray(0, 3).toString('ascii') !== 'ID3' || raw[3] !== 3) {
    throw new Error(`Expected ID3v2.3 header in ${mp3Path} before injecting USLT`);
  }
  const hasExtendedHeader = (raw[5] & 0x40) !== 0;
  if (hasExtendedHeader) {
    throw new Error(`Unexpected ID3v2.3 extended header in ${mp3Path}`);
  }

  const currentTagSize = decodeSynchsafeInt(raw[6], raw[7], raw[8], raw[9]);
  const usltFrame = buildId3v23UsltFrame(plainLyrics);
  const newTagSize = currentTagSize + usltFrame.length;

  const updatedHeader = Buffer.from(raw.subarray(0, 10));
  encodeSynchsafeInt(newTagSize).copy(updatedHeader, 6);

  const updatedFile = Buffer.concat([updatedHeader, usltFrame, raw.subarray(10)]);
  await fs.writeFile(mp3Path, updatedFile);
}

/**
 * Atomically writes canonical ID3v2.3 metadata, front cover APIC artwork,
 * and (for original recordings only) USLT lyrics onto an MP3 file without re-encoding audio.
 */
export async function writeMp3Tags(
  targetMp3Path: string,
  payload: Mp3TagPayload,
): Promise<void> {
  if (!targetMp3Path || !fsSync.existsSync(targetMp3Path)) {
    throw new Error(`Target MP3 file does not exist for tagging: ${targetMp3Path}`);
  }

  const variant: MediaVariant = payload.variant ?? 'original';
  const artistsList = normalizeArtistList(
    payload.artist,
    payload.artists,
    payload.featuredArtists,
  );

  const dir = path.dirname(targetMp3Path);
  const tagToken = crypto.randomUUID().slice(0, 8);
  const tmpOutputPath = path.join(dir, `.tmp_tag_${tagToken}_${path.basename(targetMp3Path)}`);
  let tempArtFile: string | null = null;

  try {
    let artworkInputPath: string | null = null;
    let artworkIsNativeId3 = true;

    if (payload.artworkBuffer && payload.artworkBuffer.length > 0) {
      const detected = await verifyImageBufferDecodable(payload.artworkBuffer);
      if (!detected) {
        throw new Error('INVALID_ARTWORK_IMAGE: cover buffer is not a valid decodable JPEG, PNG, or WebP image');
      }
      artworkIsNativeId3 = detected.isId3NativeImage;
      tempArtFile = path.join(os.tmpdir(), `yimsta_art_${tagToken}.${detected.ext}`);
      await fs.writeFile(tempArtFile, payload.artworkBuffer);
      artworkInputPath = tempArtFile;
    } else if (payload.artworkPath && fsSync.existsSync(payload.artworkPath)) {
      const artBuf = await fs.readFile(payload.artworkPath);
      if (artBuf.length > 0) {
        const detected = await verifyImageBufferDecodable(artBuf);
        if (!detected) {
          throw new Error('INVALID_ARTWORK_IMAGE: cover file is not a valid decodable JPEG, PNG, or WebP image');
        }
        const info = normalizeCoverArtFormat(artBuf, payload.artworkMime);
        artworkIsNativeId3 = detected.isId3NativeImage ?? info?.isId3NativeImage ?? true;
        artworkInputPath = payload.artworkPath;
      }
    }

    const args: string[] = ['-y', '-v', 'error', '-i', targetMp3Path];
    if (artworkInputPath) {
      args.push('-i', artworkInputPath);
      args.push(
        '-map',
        '0:a:0',
        '-map',
        '1:v:0',
        '-c:a',
        'copy',
        '-c:v',
        artworkIsNativeId3 ? 'copy' : 'mjpeg',
        '-disposition:v:0',
        'attached_pic',
        '-metadata:s:v',
        'title=Album cover',
        '-metadata:s:v',
        'comment=Cover (front)',
      );
    } else {
      args.push('-map', '0:a:0', '-c:a', 'copy');
    }

    // Clear all inherited metadata first so instrumental files never retain vocal USLT frames
    args.push('-map_metadata', '-1', '-write_id3v2', '1', '-id3v2_version', '3');
    args.push(...buildFfmpegMetadataArgs(payload, variant, artistsList));
    args.push(tmpOutputPath);

    await execFileAsync('ffmpeg', args, { timeout: 60_000 });

    if (variant === 'original') {
      const plainLyrics = extractPlainLyricsText(payload.lyricsText);
      if (plainLyrics) {
        await injectId3v23UsltIntoFile(tmpOutputPath, plainLyrics);
      }
    }

    if (variant === 'instrumental' || variant === 'vocal') {
      await verifyValidMp3File(tmpOutputPath);
    } else {
      await validateOriginalRecordingFile(tmpOutputPath);
    }

    await fs.rename(tmpOutputPath, targetMp3Path);
  } finally {
    await fs.rm(tmpOutputPath, { force: true }).catch(() => {});
    if (tempArtFile) {
      await fs.rm(tempArtFile, { force: true }).catch(() => {});
    }
  }
}

function readNativeTagValue(
  native: mm.IAudioMetadata['native'] | undefined,
  ids: string[],
): string | undefined {
  if (!native) return undefined;
  for (const tagType of Object.keys(native)) {
    const list = native[tagType];
    if (!Array.isArray(list)) continue;
    for (const tag of list) {
      if (ids.includes(tag.id)) {
        if (typeof tag.value === 'string' && tag.value.trim()) {
          return tag.value.trim();
        }
        if (tag.value && typeof tag.value === 'object' && 'text' in (tag.value as any)) {
          const textVal = String((tag.value as any).text || '').trim();
          if (textVal) return textVal;
        }
      }
      if (tag.id.startsWith('TXXX:') && tag.value && typeof tag.value === 'object') {
        const desc = (tag.value as any).description;
        const val = (tag.value as any).text ?? (tag.value as any).value;
        if (desc && ids.includes(`TXXX:${desc}`) && typeof val === 'string' && val.trim()) {
          return val.trim();
        }
      }
    }
  }
  return undefined;
}

function readTxxxFrame(
  native: mm.IAudioMetadata['native'] | undefined,
  name: string,
): string | undefined {
  if (!native) return undefined;
  const upperTarget = name.toUpperCase();
  for (const tagType of Object.keys(native)) {
    const list = native[tagType];
    if (!Array.isArray(list)) continue;
    for (const tag of list) {
      if (
        tag.id === `TXXX:${name}` ||
        tag.id === `TXXX:${upperTarget}` ||
        tag.id === `TXXX:TXXX:${name}` ||
        tag.id === `TXXX:TXXX:${upperTarget}`
      ) {
        if (typeof tag.value === 'string' && tag.value.trim()) return tag.value.trim();
      }
      if (tag.id === 'TXXX' && tag.value && typeof tag.value === 'object') {
        const obj = tag.value as { description?: string; text?: string };
        const desc = obj.description?.toUpperCase();
        if ((desc === upperTarget || desc === `TXXX:${upperTarget}`) && obj.text?.trim()) {
          return obj.text.trim();
        }
      }
    }
  }
  return undefined;
}

/**
 * Reads canonical metadata, front cover APIC artwork, and embedded USLT lyrics from an audio file.
 */
export async function readMp3Metadata(audioPath: string): Promise<ParsedMp3Metadata> {
  const parsed = await mm.parseFile(audioPath, { duration: true });
  const common = parsed.common;
  const native = parsed.native;

  const txxxArtistsRaw = readTxxxFrame(native, 'YIMSTA_ARTISTS');
  let artists: string[] = [];
  if (txxxArtistsRaw) {
    try {
      const arr = JSON.parse(txxxArtistsRaw);
      if (Array.isArray(arr) && arr.length > 0) {
        artists = arr.map((x) => String(x).trim()).filter(Boolean);
      }
    } catch {
      // ignore invalid JSON in custom tag
    }
  }

  if (artists.length === 0) {
    if (common.artists && common.artists.length > 0) {
      artists = normalizeArtistList(common.artist, common.artists);
    } else if (common.artist) {
      artists = normalizeArtistList(common.artist);
    } else if (common.albumartist) {
      artists = normalizeArtistList(common.albumartist);
    }
  }

  let lyricsText: string | undefined;
  if (Array.isArray(common.lyrics) && common.lyrics.length > 0) {
    const first = common.lyrics[0] as unknown;
    if (typeof first === 'string' && first.trim()) {
      lyricsText = first.trim();
    } else if (first && typeof first === 'object') {
      const obj = first as { text?: string; syncText?: Array<{ text: string }> };
      if (typeof obj.text === 'string' && obj.text.trim()) {
        lyricsText = obj.text.trim();
      } else if (Array.isArray(obj.syncText) && obj.syncText.length > 0) {
        lyricsText = obj.syncText.map((s) => s.text).join('\n').trim() || undefined;
      }
    }
  }

  const isrc =
    (Array.isArray(common.isrc) ? common.isrc[0] : undefined) ||
    readNativeTagValue(native, ['TSRC', 'ISRC']) ||
    undefined;

  const releaseDate =
    readTxxxFrame(native, 'YIMSTA_RELEASE_DATE') ||
    (typeof common.date === 'string' && common.date.trim() ? common.date.trim() : undefined);

  const year =
    common.year ??
    parseReleaseYear(undefined, releaseDate);

  const frontCover = pickFrontCoverPicture(common.picture);

  return {
    title: common.title?.trim() || undefined,
    artist: common.artist?.trim() || (artists[0] ?? undefined),
    artists,
    featuredArtists: artists.slice(1),
    album: common.album?.trim() || undefined,
    albumArtist: common.albumartist?.trim() || undefined,
    trackNumber: common.track?.no ?? undefined,
    totalTracks: common.track?.of ?? undefined,
    discNumber: common.disk?.no ?? undefined,
    year,
    releaseDate,
    genre: common.genre?.[0]?.trim() || undefined,
    isrc,
    spotifyId: readTxxxFrame(native, 'SPOTIFY_ID'),
    provenance: readTxxxFrame(native, 'YIMSTA_PROVENANCE'),
    duration: parsed.format.duration ? Math.round(parsed.format.duration) : undefined,
    lyricsText,
    frontCover,
  };
}
