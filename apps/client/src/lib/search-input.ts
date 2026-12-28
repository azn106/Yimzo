// Port of Downtify's frontend/src/lib/input.js input classification.
// Keep URL recognition separate from routing so the header and Search page
// always interpret pasted links identically.

export type SearchEntityKind = 'track' | 'album' | 'playlist' | 'artist';
export type SearchLinkSource = 'spotify' | 'youtube' | 'deezer' | 'soundcloud';

export type SearchInput =
  | { type: 'empty' }
  | { type: 'search'; query: string }
  | { type: 'link'; source: SearchLinkSource; kind: SearchEntityKind; url: string }
  | { type: 'unsupported'; source: 'spotify' | 'web'; kind: string | null };

const SPOTIFY_ENTITY = /open\.spotify\.com\/(track|album|playlist|artist|show|episode)\//i;
const DEEZER_ENTITY = /deezer\.com\/(?:[a-z]{2}\/)?(track|album|playlist|artist)\//i;

const SOUNDCLOUD_PAGES = new Set([
  'charts', 'discover', 'feed', 'messages', 'mobile', 'notifications',
  'pages', 'people', 'search', 'settings', 'stations', 'stream', 'tags',
  'terms-of-use', 'upload', 'you',
]);
const SOUNDCLOUD_USER_TABS = new Set([
  'albums', 'comments', 'followers', 'following', 'likes', 'popular-tracks',
  'reposts', 'sets', 'spotlight', 'tracks',
]);

function normalizeSpotifyURL(value: string): string {
  return value.replace(
    /(open\.spotify\.com\/)intl-[a-zA-Z]{2,4}(?:-[a-zA-Z]{2,4})?\//,
    '$1',
  );
}

function isYouTubePlaylistURL(value: string): boolean {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!/^(?:(?:www|m)\.)?youtube\.com$|^music\.youtube\.com$/i.test(url.hostname)) return false;
    // Match Downtify's backend URL rules: playlist browse pages are lists,
    // OLAK5uy_ is an album, RD... radio mixes are not stable playlists,
    // and watch URLs remain tracks even when they carry a list parameter.
    if (/^\/browse\/VL[\w-]+/i.test(url.pathname)) return true;
    if (url.searchParams.has('v') || url.hostname.toLowerCase() === 'youtu.be') return false;
    const id = url.searchParams.get('list');
    if (!id || id.startsWith('OLAK5uy_')) return false;
    return !(id.startsWith('RD') && !id.startsWith('RDCLAK5uy_'));
  } catch {
    return false;
  }
}

function soundcloudTrackURL(value: string): string | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (!/^(?:www\.|m\.)?soundcloud\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const isPrivate = parts.length === 3 && parts[2].startsWith('s-');
  if (parts.length !== 2 && !isPrivate) return null;
  if (
    SOUNDCLOUD_PAGES.has(parts[0].toLowerCase()) ||
    SOUNDCLOUD_USER_TABS.has((parts[1] || '').toLowerCase()) ||
    !parts.every((part) => /^[\w-]+$/.test(part))
  ) return null;
  return `https://soundcloud.com/${parts.join('/')}`;
}

function youtubeKind(value: string): SearchEntityKind | null {
  if (!/(?:youtube\.com|youtu\.be)\//i.test(value)) return null;
  if (/\/channel\/UC|youtube\.com\/@/i.test(value)) return 'artist';
  if (/\/browse\/MPREb_/i.test(value)) return 'album';
  if (value.includes('/playlist?') && /[?&]list=OLAK5uy_/i.test(value)) return 'album';
  if (isYouTubePlaylistURL(value)) return 'playlist';
  if (/[?&]v=/i.test(value) || /youtu\.be\//i.test(value)) return 'track';
  return null;
}

/** Match Downtify's global search input classification and supported URL types. */
export function classifySearchInput(raw: string): SearchInput {
  const value = normalizeSpotifyURL(String(raw || '').trim());
  if (!value) return { type: 'empty' };

  const spotify = SPOTIFY_ENTITY.exec(value);
  if (spotify) {
    const kind = spotify[1].toLowerCase();
    if (kind === 'track' || kind === 'album' || kind === 'playlist' || kind === 'artist') {
      return { type: 'link', source: 'spotify', kind, url: value };
    }
    return { type: 'unsupported', source: 'spotify', kind };
  }

  const deezer = DEEZER_ENTITY.exec(value);
  if (deezer) {
    return {
      type: 'link',
      source: 'deezer',
      kind: deezer[1].toLowerCase() as SearchEntityKind,
      url: value,
    };
  }

  const soundcloud = soundcloudTrackURL(value);
  if (soundcloud) return { type: 'link', source: 'soundcloud', kind: 'track', url: soundcloud };

  const looksLikeUrl = /^https?:\/\//i.test(value) || /(?:youtube\.com|youtu\.be)\//i.test(value);
  if (looksLikeUrl) {
    const kind = youtubeKind(value);
    if (kind) return { type: 'link', source: 'youtube', kind, url: value };
    return { type: 'unsupported', source: 'web', kind: null };
  }

  return { type: 'search', query: value };
}
