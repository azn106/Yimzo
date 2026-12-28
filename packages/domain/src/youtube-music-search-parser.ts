/**
 * TypeScript port of Downtify's ytmusicapi 1.12.4 filtered search result
 * parsing (parsers/search.py, parsers/songs.py, parsers/_utils.py,
 * navigation.py). The parser intentionally accepts unknown JSON at its
 * boundary because YouTube Music's response is an undocumented wire format.
 */

import type { YouTubeMusicSearchFilter } from './youtube-music-client.js';

export type YouTubeMusicResultType = 'song' | 'video' | 'album' | 'artist' | 'playlist';

export interface YouTubeMusicSearchResult {
  resultType: YouTubeMusicResultType;
  title: string;
  browseId?: string;
  videoId?: string;
  playlistId?: string;
  artist?: string;
  artists?: Array<{ name: string; id: string | null }>;
  album?: { name: string; id: string | null } | null;
  duration?: string | null;
  durationSeconds?: number | null;
  year?: string | null;
  type?: string;
  author?: string | null;
  itemCount?: number | null;
  thumbnails: Array<{ url: string; width?: number; height?: number }>;
  isAvailable?: boolean;
  isExplicit?: boolean;
  videoType?: string;
  category?: string | null;
}

type JsonObject = Record<string, any>;

const FILTER_RESULT_TYPE: Partial<Record<YouTubeMusicSearchFilter, YouTubeMusicResultType>> = {
  songs: 'song',
  videos: 'video',
  albums: 'album',
  artists: 'artist',
  playlists: 'playlist',
};

function at(value: any, path: Array<string | number>): any {
  let current = value;
  for (const key of path) {
    if (current === null || current === undefined) return undefined;
    current = current[key];
  }
  return current;
}

function textAt(value: any, path: Array<string | number>): string | undefined {
  const result = at(value, path);
  return typeof result === 'string' ? result : undefined;
}

function flexColumn(item: JsonObject, index: number): JsonObject | undefined {
  const column = item?.flexColumns?.[index]?.musicResponsiveListItemFlexColumnRenderer;
  return column?.text?.runs ? column : undefined;
}

function columnText(item: JsonObject, index: number, runIndex = 0): string | undefined {
  const runs = flexColumn(item, index)?.text?.runs;
  const text = runs?.[runIndex]?.text;
  return typeof text === 'string' ? text : undefined;
}

function durationSeconds(value?: string | null): number | null {
  if (!value || !/^(\d+:)?\d{1,2}:\d{2}$/.test(value)) return null;
  const parts = value.split(':').map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function parseSongRuns(runs: any[], skipTypeSpecifier = false): Pick<YouTubeMusicSearchResult, 'artists' | 'album' | 'duration' | 'durationSeconds' | 'year'> {
  // Downtify's parse_song_runs(skip_type_spec=True) skips the leading
  // unlinked label (Song / Single / Album) and its bullet separator.
  const sourceRuns = skipTypeSpecifier && runs.length > 2 &&
    !runs[0]?.navigationEndpoint && runs[1]?.text === ' • '
    ? runs.slice(2)
    : runs;
  const result: Pick<YouTubeMusicSearchResult, 'artists' | 'album' | 'duration' | 'durationSeconds' | 'year'> = {};
  const artists: Array<{ name: string; id: string | null }> = [];

  for (let index = 0; index < sourceRuns.length; index += 2) {
    const run = sourceRuns[index];
    const name = typeof run?.text === 'string' ? run.text : '';
    if (!name) continue;

    const browseId = textAt(run, ['navigationEndpoint', 'browseEndpoint', 'browseId']) ?? null;
    if (browseId && (browseId.startsWith('MPRE') || browseId.includes('release_detail'))) {
      result.album = { name, id: browseId };
    } else if (browseId) {
      artists.push({ name, id: browseId });
    } else if (/^(\d+:)?\d{1,2}:\d{2}$/.test(name)) {
      result.duration = name;
      result.durationSeconds = durationSeconds(name);
    } else if (/^\d{4}$/.test(name)) {
      result.year = name;
    } else {
      artists.push({ name, id: null });
    }
  }

  if (artists.length) result.artists = artists;
  return result;
}

function thumbnails(item: JsonObject): Array<{ url: string; width?: number; height?: number }> {
  const values = at(item, ['thumbnail', 'musicThumbnailRenderer', 'thumbnail', 'thumbnails']);
  if (!Array.isArray(values)) return [];
  return values
    .filter((entry: any) => typeof entry?.url === 'string')
    .map((entry: any) => ({
      url: entry.url,
      ...(typeof entry.width === 'number' ? { width: entry.width } : {}),
      ...(typeof entry.height === 'number' ? { height: entry.height } : {}),
    }));
}

function resultVideoId(item: JsonObject): string | undefined {
  return textAt(item, [
    'overlay', 'musicItemThumbnailOverlayRenderer', 'content',
    'musicPlayButtonRenderer', 'playNavigationEndpoint', 'watchEndpoint', 'videoId',
  ]) ?? textAt(item, ['navigationEndpoint', 'watchEndpoint', 'videoId']);
}

function resultVideoType(item: JsonObject): string | undefined {
  return textAt(item, [
    'overlay', 'musicItemThumbnailOverlayRenderer', 'content',
    'musicPlayButtonRenderer', 'playNavigationEndpoint', 'watchEndpoint',
    'watchEndpointMusicSupportedConfigs', 'watchEndpointMusicConfig', 'musicVideoType',
  ]);
}

function browseId(item: JsonObject): string | undefined {
  return textAt(item, ['navigationEndpoint', 'browseEndpoint', 'browseId']);
}

function parseRow(
  item: JsonObject,
  resultType: YouTubeMusicResultType,
  category?: string,
): YouTubeMusicSearchResult | null {
  const title = columnText(item, 0);
  const id = browseId(item);
  const flex1 = flexColumn(item, 1);
  if (!title && resultType !== 'artist') return null;

  const result: YouTubeMusicSearchResult = {
    resultType,
    title: title ?? columnText(item, 0) ?? '',
    thumbnails: thumbnails(item),
    category: category ?? null,
  };

  if (resultType === 'artist') {
    result.artist = title ?? '';
    result.title = title ?? '';
    if (id) result.browseId = id;
  } else if (resultType === 'album') {
    result.type = columnText(item, 1) ?? '';
    if (id) result.browseId = id;
    const runs = flex1?.text?.runs ?? [];
    Object.assign(result, parseSongRuns(runs.slice(2)));
  } else if (resultType === 'playlist') {
    if (id) result.browseId = id;
    const runs = flex1?.text?.runs ?? [];
    const defaultOffset = 2;
    const hasAuthor = runs.length === defaultOffset + 3;
    const info = columnText(item, 1, hasAuthor ? defaultOffset : 0)?.split(' ') ?? [];
    result.itemCount = info.length >= 2 && info[1] === 'songs' && /^\d+$/.test(info[0])
      ? Number(info[0]) : null;
    result.author = hasAuthor ? columnText(item, 1, defaultOffset) ?? null : null;
  } else {
    result.videoId = resultVideoId(item);
    result.videoType = resultVideoType(item);
    result.isAvailable = item.musicItemRendererDisplayPolicy !==
      'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT';
    const runs = [
      ...(flex1?.text?.runs ?? []),
      ...(flexColumn(item, 2)?.text?.runs ? [{ text: '' }, ...flexColumn(item, 2)!.text.runs] : []),
    ];
    Object.assign(result, parseSongRuns(runs, true));
    result.videoType = resultVideoType(item);
    result.isExplicit = Boolean(at(item, ['badges', 0, 'musicInlineBadgeRenderer']));
  }

  return result;
}

function collectShelves(value: any, shelves: Array<{ category?: string; contents: any[] }> = []): Array<{ category?: string; contents: any[] }> {
  if (!value || typeof value !== 'object') return shelves;
  if (Array.isArray(value)) {
    for (const child of value) collectShelves(child, shelves);
    return shelves;
  }

  if (value.musicShelfRenderer && Array.isArray(value.musicShelfRenderer.contents)) {
    const runs = value.musicShelfRenderer.title?.runs;
    const category = Array.isArray(runs) ? runs.map((run: any) => run?.text ?? '').join('') : undefined;
    shelves.push({ category, contents: value.musicShelfRenderer.contents });
  } else if (value.itemSectionRenderer && Array.isArray(value.itemSectionRenderer.contents)) {
    shelves.push({ contents: value.itemSectionRenderer.contents });
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === 'musicShelfRenderer' || key === 'itemSectionRenderer') continue;
    if (child && typeof child === 'object') collectShelves(child, shelves);
  }
  return shelves;
}

/**
 * Parse a category-filtered response. Downtify requests each category
 * independently, so the requested filter determines the result type.
 */
export function parseYouTubeMusicSearchResponse(
  response: unknown,
  filter: YouTubeMusicSearchFilter,
): YouTubeMusicSearchResult[] {
  const resultType = FILTER_RESULT_TYPE[filter];
  if (!resultType || !response || typeof response !== 'object') return [];

  const root = response as JsonObject;
  const tabs = at(root, ['contents', 'tabbedSearchResultsRenderer', 'tabs']);
  const searchContent = Array.isArray(tabs)
    ? at(tabs, [0, 'tabRenderer', 'content'])
    : root.contents;
  const shelves = collectShelves(searchContent);
  const parsed: YouTubeMusicSearchResult[] = [];

  for (const shelf of shelves) {
    for (const entry of shelf.contents) {
      const row = entry?.musicResponsiveListItemRenderer;
      if (!row) continue;
      const item = parseRow(row, resultType, shelf.category);
      if (item) parsed.push(item);
    }
  }

  return parsed;
}
