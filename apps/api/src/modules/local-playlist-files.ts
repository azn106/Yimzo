import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isPathWithinRoot, SUPPORTED_AUDIO_EXTENSIONS } from '@yimsta/domain';

export const MAX_LOCAL_PLAYLIST_BYTES = 2 * 1024 * 1024;
export const MAX_LOCAL_PLAYLIST_LINES = 20_000;
export const MAX_LOCAL_PLAYLIST_FILES = 500;
export const MAX_LOCAL_PLAYLIST_ENTRIES = 100_000;

export interface RegisteredLibraryRoot {
  id: number;
  name: string;
  path: string;
}

export interface LocalPlaylistEntry {
  sourcePosition: number;
  rawPath: string;
  title: string | null;
  duration: number | null;
}

export interface LocalPlaylistDocument {
  title: string;
  entries: LocalPlaylistEntry[];
}

export interface DiscoveredLocalPlaylist {
  libraryId: number;
  relativePath: string;
  name: string;
  totalEntries: number;
  matchedEntries: number;
  missingEntries: number;
  repeatedEntries: number;
  sourceHash: string;
  entries: Array<LocalPlaylistEntry & { songId: number | null }>;
}

function safeText(value: string): string {
  return value.replace(/[\r\n\0]/g, ' ').trim();
}

export async function readLocalPlaylistFile(filePath: string): Promise<LocalPlaylistDocument | null> {
  let data: Buffer;
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size > MAX_LOCAL_PLAYLIST_BYTES) return null;
    data = await fs.readFile(filePath);
  } catch {
    return null;
  }

  let text: string;
  try {
    text = data.toString('utf-8').replace(/^\uFEFF/, '');
    // Reject invalid UTF-8 rather than silently replacing bytes.
    if (text.includes('\uFFFD')) throw new Error('Invalid UTF-8');
  } catch {
    if (path.extname(filePath).toLowerCase() !== '.m3u') return null;
    try {
      text = new TextDecoder('windows-1252', { fatal: true }).decode(data);
    } catch {
      return null;
    }
  }
  if (text.includes('\0')) return null;

  const lines = text.split(/\r?\n/);
  if (lines.length > MAX_LOCAL_PLAYLIST_LINES) return null;
  const entries: LocalPlaylistEntry[] = [];
  let pendingTitle: string | null = null;
  let pendingDuration: number | null = null;
  let title = path.basename(filePath, path.extname(filePath));
  if (title.toLowerCase() === 'playlist') title = path.basename(path.dirname(filePath));

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;
    if (line.startsWith('#PLAYLIST:')) {
      title = safeText(line.slice('#PLAYLIST:'.length)) || title;
      continue;
    }
    if (line.startsWith('#EXTINF:')) {
      const payload = line.slice('#EXTINF:'.length);
      const comma = payload.indexOf(',');
      const rawDuration = comma >= 0 ? payload.slice(0, comma) : payload;
      const parsedDuration = Number.parseInt(rawDuration, 10);
      pendingDuration = Number.isFinite(parsedDuration) ? parsedDuration : null;
      pendingTitle = comma >= 0 ? safeText(payload.slice(comma + 1)) || null : null;
      continue;
    }
    if (line.startsWith('#')) continue;
    entries.push({
      sourcePosition: entries.length,
      rawPath: line,
      title: pendingTitle,
      duration: pendingDuration,
    });
    pendingTitle = null;
    pendingDuration = null;
  }

  return { title: safeText(title) || 'Imported playlist', entries };
}

export async function resolveLocalPlaylistAudioPath(
  rawEntry: string,
  playlistDirectory: string,
  libraryRoot: string,
): Promise<string | null> {
  const entry = rawEntry.trim();
  if (!entry || entry.includes('\0') || /^[a-z][a-z0-9+.-]*:\/\//i.test(entry)) return null;
  if (/^[a-z]:[\\/]/i.test(entry) || entry.startsWith('\\\\')) return null;

  const candidate = path.isAbsolute(entry) ? path.resolve(entry) : path.resolve(playlistDirectory, entry);
  if (!(await isPathWithinRoot(candidate, libraryRoot))) return null;

  let realCandidate: string;
  let realRoot: string;
  try {
    [realCandidate, realRoot] = await Promise.all([fs.realpath(candidate), fs.realpath(libraryRoot)]);
    const stat = await fs.stat(realCandidate);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }
  const relative = path.relative(realRoot, realCandidate);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (!SUPPORTED_AUDIO_EXTENSIONS.has(path.extname(realCandidate).toLowerCase())) return null;
  return realCandidate;
}

export async function discoverLocalPlaylistFiles(
  roots: RegisteredLibraryRoot[],
  songIdsByAudioPath: Map<string, number>,
): Promise<DiscoveredLocalPlaylist[]> {
  const results: DiscoveredLocalPlaylist[] = [];
  let scannedEntries = 0;

  for (const root of roots) {
    let realRoot: string;
    try {
      realRoot = await fs.realpath(root.path);
      if (!(await fs.stat(realRoot)).isDirectory()) continue;
    } catch {
      continue;
    }

    const pending = [realRoot];
    while (pending.length > 0 && results.length < MAX_LOCAL_PLAYLIST_FILES && scannedEntries < MAX_LOCAL_PLAYLIST_ENTRIES) {
      const directory = pending.pop()!;
      let entries: import('node:fs').Dirent[];
      try {
        entries = await fs.readdir(directory, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (results.length >= MAX_LOCAL_PLAYLIST_FILES || scannedEntries >= MAX_LOCAL_PLAYLIST_ENTRIES) break;
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          pending.push(fullPath);
          continue;
        }
        if (!entry.isFile() || !/\.m3u8?$/i.test(entry.name)) continue;
        if (!(await isPathWithinRoot(fullPath, realRoot))) continue;
        const document = await readLocalPlaylistFile(fullPath);
        if (!document) continue;
        const sourceHash = createHash('sha256').update(await fs.readFile(fullPath)).digest('hex');

        const matchedEntries: DiscoveredLocalPlaylist['entries'] = [];
        const seenSongIds = new Set<number>();
        let repeatedEntries = 0;
        for (const playlistEntry of document.entries) {
          if (scannedEntries >= MAX_LOCAL_PLAYLIST_ENTRIES) break;
          scannedEntries += 1;
          const resolved = await resolveLocalPlaylistAudioPath(playlistEntry.rawPath, path.dirname(fullPath), realRoot);
          const songId = resolved ? songIdsByAudioPath.get(resolved) ?? null : null;
          if (songId !== null) {
            if (seenSongIds.has(songId)) repeatedEntries += 1;
            seenSongIds.add(songId);
          }
          matchedEntries.push({ ...playlistEntry, songId });
        }

        results.push({
          libraryId: root.id,
          relativePath: path.relative(realRoot, fullPath).split(path.sep).join('/'),
          name: document.title,
          totalEntries: document.entries.length,
          matchedEntries: matchedEntries.filter((entry) => entry.songId !== null).length,
          missingEntries: matchedEntries.filter((entry) => entry.songId === null).length,
          repeatedEntries,
          sourceHash,
          entries: matchedEntries,
        });
      }
    }
  }

  return results;
}
