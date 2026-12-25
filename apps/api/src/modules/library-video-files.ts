import fs from 'node:fs/promises';
import path from 'node:path';
import { isPathWithinRoot } from '@yimsta/domain';

export const SUPPORTED_LIBRARY_VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.webm', '.mov'] as const;


export interface LibraryVideoByteRange {
  start: number;
  end: number;
}

/** Parses one RFC 7233 byte range supported by the library video endpoint. */
export function parseLibraryVideoRange(header: string, fileSize: number): LibraryVideoByteRange | null {
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) return null;
  const match = /^bytes=(\\d*)-(\\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : fileSize - 1;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= fileSize || end < start) return null;
  return { start, end: Math.min(end, fileSize - 1) };
}

export interface ResolvedLibraryVideo {
  filePath: string;
  fileName: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: Date;
}

/**
 * Finds a Downtify-compatible sibling music video for an indexed song.
 * Only files named "<audio-stem>-video.<supported extension>" inside the
 * song's registered library are considered; no caller-supplied file path is used.
 */
export async function resolveSongLibraryVideo(
  libraryRoot: string,
  audioPath: string | null | undefined,
): Promise<ResolvedLibraryVideo | null> {
  if (!audioPath || !(await isPathWithinRoot(audioPath, libraryRoot))) return null;

  let realRoot: string;
  let realAudio: string;
  try {
    [realRoot, realAudio] = await Promise.all([fs.realpath(libraryRoot), fs.realpath(audioPath)]);
    const audioStat = await fs.stat(realAudio);
    if (!audioStat.isFile()) return null;
  } catch {
    return null;
  }

  const relativeAudio = path.relative(realRoot, realAudio);
  if (!relativeAudio || relativeAudio.startsWith('..') || path.isAbsolute(relativeAudio)) return null;

  const directory = path.dirname(realAudio);
  const stem = path.basename(realAudio, path.extname(realAudio));
  for (const extension of SUPPORTED_LIBRARY_VIDEO_EXTENSIONS) {
    const candidate = path.join(directory, stem + '-video' + extension);
    if (!(await isPathWithinRoot(candidate, realRoot))) continue;
    try {
      const realCandidate = await fs.realpath(candidate);
      const relativeVideo = path.relative(realRoot, realCandidate);
      if (!relativeVideo || relativeVideo.startsWith('..') || path.isAbsolute(relativeVideo)) continue;
      const stat = await fs.stat(realCandidate);
      if (!stat.isFile() || stat.size <= 0) continue;
      return {
        filePath: realCandidate,
        fileName: path.basename(realCandidate),
        extension,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime,
      };
    } catch {
      // Try the next supported extension.
    }
  }
  return null;
}
