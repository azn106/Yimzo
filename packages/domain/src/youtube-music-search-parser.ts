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
  trackNumber?: number | null;
  views?: string | null;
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

function parseSongRuns(runs: any[], skipTypeSpecifier = false): Pick<YouTubeMusicSearchResult, 'artists' | 'album' | 'duration' | 'durationSeconds' | 'year' | 'views'> {
  // Downtify's parse_song_runs(skip_type_spec=True) skips the leading
  // unlinked label (Song / Single / Album) and its bullet separator.
  const sourceRuns = skipTypeSpecifier && runs.length > 2 &&
    !runs[0]?.navigationEndpoint && runs[1]?.text === ' • '
    ? runs.slice(2)
    : runs;
  const result: Pick<YouTubeMusicSearchResult, 'artists' | 'album' | 'duration' | 'durationSeconds' | 'year' | 'views'> = {};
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
    } else if (/views?$/i.test(name)) {
      result.views = name.replace(/\s*views?$/i, '').trim() || null;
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
    const fixedDuration = textAt(item, [
      'fixedColumns', 0, 'musicResponsiveListItemFixedColumnRenderer', 'text', 'simpleText',
    ]) ?? textAt(item, [
      'fixedColumns', 0, 'musicResponsiveListItemFixedColumnRenderer', 'text', 'runs', 0, 'text',
    ]);
    if (!result.duration && fixedDuration) {
      result.duration = fixedDuration;
      result.durationSeconds = durationSeconds(fixedDuration);
    }
    result.videoType = resultVideoType(item);
    const explicitLabel = textAt(item, [
      'badges', 0, 'musicInlineBadgeRenderer', 'accessibilityData', 'accessibilityData', 'label',
    ]);
    result.isExplicit = Boolean(explicitLabel && /explicit/i.test(explicitLabel));
  }

  const trackNumber = textAt(item, ['index', 'runs', 0, 'text']);
  if (trackNumber && /^\d+$/.test(trackNumber)) result.trackNumber = Number(trackNumber);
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


function findAllByKey(value: any, key: string, output: any[] = []): any[] {
  if (!value || typeof value !== 'object') return output;
  if (Array.isArray(value)) {
    for (const child of value) findAllByKey(child, key, output);
    return output;
  }
  if (Object.prototype.hasOwnProperty.call(value, key)) output.push(value[key]);
  for (const child of Object.values(value)) findAllByKey(child, key, output);
  return output;
}

function firstText(value: any): string | undefined {
  if (typeof value?.runs?.[0]?.text === 'string') return value.runs[0].text;
  if (typeof value?.simpleText === 'string') return value.simpleText;
  return undefined;
}

function browseThumbnails(value: any): Array<{ url: string; width?: number; height?: number }> {
  const candidates = [
    at(value, ['thumbnail', 'musicThumbnailRenderer', 'thumbnail', 'thumbnails']),
    at(value, ['thumbnail', 'croppedSquareThumbnailRenderer', 'thumbnail', 'thumbnails']),
    at(value, ['thumbnailRenderer', 'musicThumbnailRenderer', 'thumbnail', 'thumbnails']),
  ];
  const found = candidates.find(Array.isArray);
  return Array.isArray(found)
    ? found.filter((entry: any) => typeof entry?.url === 'string').map((entry: any) => ({
        url: entry.url,
        ...(typeof entry.width === 'number' ? { width: entry.width } : {}),
        ...(typeof entry.height === 'number' ? { height: entry.height } : {}),
      }))
    : [];
}

function parseBrowseEntity(item: any, type: 'album' | 'artist', artistName?: string) {
  const title = firstText(item?.title) ?? '';
  const id = textAt(item, ['title', 'runs', 0, 'navigationEndpoint', 'browseEndpoint', 'browseId'])
    ?? textAt(item, ['navigationEndpoint', 'browseEndpoint', 'browseId']);
  if (!title || !id) return null;
  const subtitleRuns = at(item, ['subtitle', 'runs']) ?? [];
  const parsedSubtitle = parseSongRuns(subtitleRuns);
  const firstSubtitle = textAt(item, ['subtitle', 'runs', 0, 'text']) ?? textAt(item, ['subtitle', 'simpleText']) ?? null;
  const releaseType = type === 'album' && firstSubtitle && !/^\d{4}$/.test(firstSubtitle)
    ? firstSubtitle
    : null;
  const year = parsedSubtitle.year ?? (firstSubtitle && /^\d{4}$/.test(firstSubtitle) ? firstSubtitle : null);
  const artistNames = type === 'artist'
    ? []
    : (parsedSubtitle.artists ?? []).map((entry) => entry.name).filter(Boolean);
  return {
    id,
    title,
    type,
    artist: artistName ?? artistNames.join(', '),
    artists: artistName ? [artistName] : artistNames,
    year,
    releaseType,
    thumbnails: browseThumbnails(item),
    isExplicit: /explicit/i.test(textAt(item, [
      'subtitleBadges', 0, 'musicInlineBadgeRenderer', 'accessibilityData', 'accessibilityData', 'label',
    ]) ?? ''),
  };
}

/** Parse the browse response for one YouTube Music album into its header and track rows. */
export function parseYouTubeMusicAlbumBrowseResponse(response: unknown): {
  browseId: string | null;
  title: string;
  artist: string;
  artists: Array<{ name: string; id: string | null }>;
  year: string | null;
  releaseType: string | null;
  thumbnails: Array<{ url: string; width?: number; height?: number }>;
  isExplicit: boolean;
  trackCount: number | null;
  tracks: YouTubeMusicSearchResult[];
} | null {
  if (!response || typeof response !== 'object') return null;
  const root = response as JsonObject;
  const sections = at(root, ['contents', 'twoColumnBrowseResultsRenderer', 'secondaryContents', 'sectionListRenderer', 'contents']);
  if (!Array.isArray(sections)) return null;
  const header = findAllByKey(sections, 'musicResponsiveHeaderRenderer')[0]
    ?? findAllByKey(root, 'musicResponsiveHeaderRenderer')[0];
  if (!header) return null;
  const title = firstText(header.title) ?? '';
  if (!title) return null;
  const subtitleRuns = at(header, ['subtitle', 'runs']) ?? [];
  const parsedSubtitle = parseSongRuns(subtitleRuns.slice(2));
  const artists = parsedSubtitle.artists ?? [];
  const artist = artists.map((entry) => entry.name).filter(Boolean).join(', ');
  const shelf = findAllByKey(sections, 'musicShelfRenderer')[0];
  const trackRows = Array.isArray(shelf?.contents) ? shelf.contents : [];
  const tracks = trackRows
    .map((entry: any) => parseYouTubeMusicTrackRow(entry))
    .filter((entry: YouTubeMusicSearchResult | null): entry is YouTubeMusicSearchResult => Boolean(entry?.videoId));
  const trackCountText = textAt(header, ['secondSubtitle', 'runs', 0, 'text']);
  const trackCountMatch = trackCountText?.match(/[\d,]+/);
  const trackCount = trackCountMatch ? Number(trackCountMatch[0].replace(/,/g, '')) : null;
  const firstSubtitle = textAt(header, ['subtitle', 'runs', 0, 'text']) ?? null;
  const releaseType = firstSubtitle && !/^\d{4}$/.test(firstSubtitle) ? firstSubtitle : null;
  const explicitLabel = textAt(header, [
    'subtitleBadges', 0, 'musicInlineBadgeRenderer', 'accessibilityData', 'accessibilityData', 'label',
  ]);
  return {
    browseId: textAt(root, ['header', 'musicDetailHeaderRenderer', 'title', 'runs', 0, 'navigationEndpoint', 'browseEndpoint', 'browseId']) ?? null,
    title,
    artist,
    artists,
    year: parsedSubtitle.year ?? null,
    releaseType,
    thumbnails: browseThumbnails(header),
    isExplicit: Boolean(explicitLabel && /explicit/i.test(explicitLabel)),
    trackCount: trackCount ?? (tracks.length || null),
    tracks,
  };
}

/** Parse a YouTube Music artist browse response, including top releases and related artists. */
export function parseYouTubeMusicArtistBrowseResponse(response: unknown): {
  channelId: string | null;
  name: string;
  thumbnails: Array<{ url: string; width?: number; height?: number }>;
  description: string | null;
  subscribers: string | null;
  albumParams: string | null;
  tracks: YouTubeMusicSearchResult[];
  albums: Array<{
    id: string; title: string; artist: string; artists: string[];
    year: string | null; releaseType: string | null;
    thumbnails: Array<{ url: string; width?: number; height?: number }>;
    isExplicit: boolean;
  }>;
  relatedArtists: Array<{
    id: string; title: string;
    thumbnails: Array<{ url: string; width?: number; height?: number }>;
  }>;
} | null {
  if (!response || typeof response !== 'object') return null;
  const root = response as JsonObject;
  const header = at(root, ['header', 'musicImmersiveHeaderRenderer']);
  if (!header) return null;
  const name = firstText(header.title) ?? '';
  if (!name) return null;
  const sections = at(root, ['contents', 'singleColumnBrowseResultsRenderer', 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer', 'contents'])
    ?? at(root, ['contents', 'twoColumnBrowseResultsRenderer', 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer', 'contents'])
    ?? [];
  const shelf = findAllByKey(sections, 'musicShelfRenderer')[0];
  const tracks = (Array.isArray(shelf?.contents) ? shelf.contents : [])
    .map((entry: any) => parseYouTubeMusicTrackRow(entry))
    .filter((entry: YouTubeMusicSearchResult | null): entry is YouTubeMusicSearchResult => Boolean(entry?.videoId));

  const albums: Array<{
    id: string; title: string; artist: string; artists: string[];
    year: string | null; releaseType: string | null;
    thumbnails: Array<{ url: string; width?: number; height?: number }>;
    isExplicit: boolean;
  }> = [];
  const relatedArtists: Array<{ id: string; title: string; thumbnails: Array<{ url: string; width?: number; height?: number }> }> = [];
  let albumParams: string | null = null;
  for (const carousel of findAllByKey(sections, 'musicCarouselShelfRenderer')) {
    const label = (firstText(at(carousel, ['header', 'musicCarouselShelfBasicHeaderRenderer', 'title'])) ?? '').toLowerCase();
    const items = Array.isArray(carousel.contents) ? carousel.contents : [];
    if (label.includes('album') || label.includes('single') || label.includes('ep')) {
      if (label.includes('album')) {
        albumParams = textAt(carousel, [
          'header', 'musicCarouselShelfBasicHeaderRenderer', 'title', 'runs', 0,
          'navigationEndpoint', 'browseEndpoint', 'params',
        ]) ?? null;
      }
      const releaseType = label.includes('single') || label.includes('ep') ? 'Single' : 'Album';
      for (const entry of items) {
        const item = entry?.musicTwoRowItemRenderer;
        if (!item) continue;
        const parsed = parseBrowseEntity(item, 'album', name);
        if (parsed) albums.push({ ...parsed, releaseType: parsed.releaseType || releaseType });
      }
    } else if (label.includes('related') || label.includes('fans might')) {
      for (const entry of items) {
        const item = entry?.musicTwoRowItemRenderer;
        if (!item) continue;
        const parsed = parseBrowseEntity(item, 'artist');
        if (parsed) relatedArtists.push({ id: parsed.id, title: parsed.title, thumbnails: parsed.thumbnails });
      }
    }
  }
  const descriptionShelf = findAllByKey(sections, 'musicDescriptionShelfRenderer')[0];
  const descriptionRuns = at(descriptionShelf, ['description', 'runs']);
  const description = Array.isArray(descriptionRuns)
    ? descriptionRuns.map((run: any) => run?.text ?? '').join('').trim() || null
    : null;
  const subscriberText = textAt(header, ['subscriptionButton', 'subscribeButtonRenderer', 'subscriberCountText', 'runs', 0, 'text']) ?? null;
  return {
    channelId: textAt(header, ['subscriptionButton', 'subscribeButtonRenderer', 'channelId']) ?? null,
    name,
    thumbnails: browseThumbnails(header),
    description,
    subscribers: subscriberText,
    albumParams,
    tracks,
    albums: [...new Map(albums.map((album) => [album.id, album])).values()],
    relatedArtists: [...new Map(relatedArtists.map((artist) => [artist.id, artist])).values()],
  };
}

/** Parse a browse/list row from a YouTube Music album or artist song shelf. */
export function parseYouTubeMusicTrackRow(value: unknown): YouTubeMusicSearchResult | null {
  if (!value || typeof value !== 'object') return null;
  const wrapper = value as JsonObject;
  const row = wrapper.musicResponsiveListItemRenderer ?? wrapper;
  if (!row || typeof row !== 'object') return null;
  return parseRow(row, 'song');
}


/** Parse the paged grid returned by browse(channelId, { params: artistAlbumsParams }). */
export function parseYouTubeMusicArtistAlbumsBrowseResponse(
  response: unknown,
  artistName: string,
): Array<{
  id: string; title: string; artist: string; artists: string[];
  year: string | null; releaseType: string | null;
  thumbnails: Array<{ url: string; width?: number; height?: number }>;
  isExplicit: boolean;
}> {
  if (!response || typeof response !== 'object') return [];
  const grid = findAllByKey(response, 'gridRenderer')[0];
  const items = Array.isArray(grid?.items) ? grid.items : [];
  return items
    .map((entry: any) => entry?.musicTwoRowItemRenderer
      ? parseBrowseEntity(entry.musicTwoRowItemRenderer, 'album', artistName)
      : null)
    .filter((item: any): item is NonNullable<typeof item> => Boolean(item));
}


export interface YouTubeMusicRadioTrack {
  song_id: string; name: string; artists: string[]; album_name: string;
  cover_url: string; duration: number | null; url: string; explicit: boolean;
  source: 'youtube'; match: number;
}

/** Convert ytmusicapi get_watch_playlist tracks to Downtify's radio row contract. */
export function parseYouTubeMusicRadioResponse(response: unknown, seedVideoId: string, limit = 20): YouTubeMusicRadioTrack[] {
  if (!response || typeof response !== 'object') return [];
  const rawTracks = Array.isArray((response as JsonObject).tracks) ? (response as JsonObject).tracks : [];
  const candidates = rawTracks.filter((entry: any) =>
    typeof entry?.videoId === 'string' && entry.videoId && entry.videoId !== seedVideoId &&
    typeof entry?.title === 'string' && entry.title.trim() &&
    Array.isArray(entry?.artists) && entry.artists.some((artist: any) => typeof artist?.name === 'string' && artist.name.trim()),
  );
  const total = Math.max(candidates.length, 1);
  return candidates.slice(0, Math.max(1, Math.min(50, Math.floor(limit)))).map((entry: any, index: number) => {
    const thumbs = Array.isArray(entry.thumbnail) ? entry.thumbnail : [];
    const cover = thumbs.length && typeof thumbs[thumbs.length - 1]?.url === 'string'
      ? String(thumbs[thumbs.length - 1].url).replace(/=w\\d+-h\\d+/, '=w600-h600') : '';
    const duration = durationSeconds(typeof entry.length === 'string' ? entry.length : '');
    return {
      song_id: String(entry.videoId), name: String(entry.title).trim(),
      artists: entry.artists.map((artist: any) => String(artist.name).trim()).filter(Boolean),
      album_name: typeof entry.album?.name === 'string' ? entry.album.name : '',
      cover_url: cover, duration,
      url: 'https://music.youtube.com/watch?v=' + encodeURIComponent(String(entry.videoId)),
      explicit: Boolean(entry.isExplicit), source: 'youtube' as const,
      match: Number(Math.max(0, 1 - index / Math.max(1, Math.floor(limit))).toFixed(4)),
    };
  });
}
