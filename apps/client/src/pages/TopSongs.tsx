import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  Link2,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Search,
  WandSparkles,
  X,
} from 'lucide-react';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext';
import { apiJson } from '../lib/api-client';
import type {
  DiscoveryItemDto,
  DiscoveryProvider,
  DownloadQueueItemDto,
  ResolvedCollectionPage,
  ResolvedTrack,
  SongDto,
} from '@yimsta/contracts';

type RowStatus = 'new' | 'library' | 'queue';
type SourceKind = 'spotify' | 'youtube' | 'deezer' | 'itunes' | 'unknown';

interface TopSongItem {
  key: string;
  title: string;
  artist: string;
  artists: string[];
  album: string | null;
  albumArtist?: string | null;
  artworkUrl: string | null;
  duration: number;
  releaseYear?: number | null;
  isrc?: string | null;
  spotifyId?: string | null;
  spotifyUrl?: string;
  youtubeUrl?: string;
  sourceUrl?: string;
  sourceProvider?: ResolvedTrack['sourceProvider'];
  externalId?: string;
  provider: DiscoveryProvider;
  source: SourceKind;
  playCount?: number | null;
  trackNumber?: number | null;
  discNumber?: number | null;
}

interface ArtistTopSongsData {
  name: string;
  externalId: string;
  provider: DiscoveryProvider;
  source: SourceKind;
  coverUrl: string | null;
  songs: TopSongItem[];
  warning?: string;
}

interface TopSongRow {
  song: TopSongItem;
  index: number;
  key: string;
  status: RowStatus;
  localSong: SongDto | null;
}

interface StatusToast {
  message: string;
  kind: 'info' | 'success' | 'error';
  action?: { label: string; to: string };
}

interface SongsListResponse {
  items?: SongDto[];
  library?: SongDto[];
}

interface PlaylistsResponse {
  playlists?: Array<{ id: number; name: string }>;
}

interface DiscoveryArtistDetailResponse {
  entity?: DiscoveryItemDto;
  tracks?: Array<
    DiscoveryItemDto & {
      rank?: number;
      playCount?: number;
      play_count?: number;
    }
  >;
  providerWarnings?: string[];
}

interface ExtendedResolvedTrack extends ResolvedTrack {
  playCount?: number;
  play_count?: number;
}

const PRESELECTED = 5;
const MAX_TRACKS_PER_JOB = 100;
const MAX_COLLECTION_TRACKS = 200;

/**
 * Strip Spotify locale path segment (e.g. /intl-pt/) so artist URL detection
 * works identically across locales (matching Downtify url.js).
 */
function normalizeSpotifyURL(raw: string): string {
  return (raw || '').trim().replace(
    /(open\.spotify\.com\/)intl-[a-zA-Z]{2,4}(?:-[a-zA-Z]{2,4})?\//,
    '$1',
  );
}

function getSafeExternalUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function classifyArtistSource(raw: string): {
  source: SourceKind;
  provider: DiscoveryProvider;
  externalId: string;
  label: string;
  kickerSource: string;
} {
  const normalized = normalizeSpotifyURL(raw);
  const lower = normalized.toLowerCase();

  const deezerMatch = normalized.match(/deezer\.com\/(?:[a-z]{2}\/)?artist\/(\d+)/i);
  if (deezerMatch) {
    return {
      source: 'deezer',
      provider: 'deezer',
      externalId: deezerMatch[1],
      label: 'Open on Deezer',
      kickerSource: 'Deezer',
    };
  }

  const itunesMatch = normalized.match(/music\.apple\.com\/(?:[a-z]{2}\/)?artist\/(?:[^/]+\/)?(\d+)/i);
  if (itunesMatch) {
    return {
      source: 'itunes',
      provider: 'itunes',
      externalId: itunesMatch[1],
      label: 'Open on Apple Music',
      kickerSource: 'Apple Music',
    };
  }

  const spotifyMatch = normalized.match(/open\.spotify\.com\/artist\/([A-Za-z0-9_-]+)/i);
  if (spotifyMatch || lower.includes('spotify.com') || lower.startsWith('spotify:')) {
    return {
      source: 'spotify',
      provider: 'spotify',
      externalId: spotifyMatch?.[1] || normalized.slice(0, 255),
      label: 'Spotify',
      kickerSource: 'Spotify',
    };
  }

  const ytChannelMatch = normalized.match(/youtube\.com\/(?:channel\/([A-Za-z0-9_-]+)|@([A-Za-z0-9_.-]+))/i);
  if (ytChannelMatch || lower.includes('youtube.com') || lower.includes('youtu.be')) {
    return {
      source: 'youtube',
      provider: 'youtube',
      externalId: ytChannelMatch?.[1] || ytChannelMatch?.[2] || normalized.slice(0, 255),
      label: 'YouTube Music',
      kickerSource: 'YouTube Music',
    };
  }

  return {
    source: 'unknown',
    provider: 'custom',
    externalId: normalized.slice(0, 255),
    label: 'Open source',
    kickerSource: 'Artist',
  };
}

function normalizeMatchText(value?: string | null): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function sanitizePlaylistName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').replace(/\s+/g, ' ').trim();
}

function topSongsPlaylistName(artistName: string): string {
  return sanitizePlaylistName(`Top Songs of ${artistName}`).slice(0, 100);
}

function primaryArtist(song: Pick<TopSongItem, 'artist' | 'artists'>): string {
  if (song.artists.length > 0 && song.artists[0]?.trim()) return song.artists[0].trim();
  return song.artist || '';
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const rounded = Math.round(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatTotalLength(songs: TopSongItem[]): string {
  const totalSeconds = songs.reduce((sum, song) => sum + (Number(song.duration) || 0), 0);
  if (totalSeconds <= 0) return '';
  const totalMinutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(1, totalMinutes)} min`;
}

function formatPlayCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  try {
    return new Intl.NumberFormat(undefined, {
      notation: 'compact',
      maximumFractionDigits: count >= 1_000_000 ? 1 : 0,
    }).format(count);
  } catch {
    if (count >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(1)}B`;
    if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
    if (count >= 1_000) return `${Math.round(count / 1_000)}K`;
    return String(count);
  }
}

function hueFor(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return (hash + 330) % 360;
}

function toPlaybackSong(song: SongDto): PlaybackSong {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    artists: song.artists,
    album: song.album ?? undefined,
    albumId: song.albumId ?? null,
    duration: song.duration,
    genre: song.genre ?? null,
    hasArtwork: Boolean(song.artworkUrl),
    hasInstrumental: song.hasInstrumental,
    hasVocal: song.hasVocal,
    artworkPath: song.artworkUrl ?? null,
    variant: 'original',
  };
}

function buildTrackJobPayload(song: TopSongItem) {
  const hasPairedSource = Boolean(song.sourceUrl?.trim()) && Boolean(song.sourceProvider);
  return {
    title: song.title.trim().slice(0, 200),
    artist: song.artist.trim().slice(0, 200),
    ...(song.artists.length ? { artists: song.artists } : {}),
    ...(song.album ? { album: song.album.slice(0, 200) } : {}),
    ...(song.albumArtist ? { albumArtist: song.albumArtist.slice(0, 200) } : {}),
    ...(song.duration > 0 ? { duration: Math.round(song.duration) } : {}),
    ...(song.trackNumber && song.trackNumber > 0 ? { trackNumber: song.trackNumber } : {}),
    ...(song.discNumber && song.discNumber > 0 ? { discNumber: song.discNumber } : {}),
    ...(song.releaseYear && song.releaseYear >= 1900 && song.releaseYear <= 2100 ? { releaseYear: song.releaseYear } : {}),
    ...(song.isrc ? { isrc: song.isrc.slice(0, 32) } : {}),
    ...(song.spotifyId ? { spotifyId: song.spotifyId.slice(0, 128) } : {}),
    ...(song.spotifyUrl ? { spotifyUrl: song.spotifyUrl } : {}),
    ...(song.youtubeUrl ? { youtubeUrl: song.youtubeUrl } : {}),
    ...(hasPairedSource ? { sourceUrl: song.sourceUrl!.trim(), sourceProvider: song.sourceProvider } : {}),
    ...(song.artworkUrl ? { artworkUrl: song.artworkUrl } : {}),
  };
}

function TopSongsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Resolving top songs">
      <header className="relative isolate -mx-4 -mt-6 overflow-hidden bg-gradient-to-b from-[#F472B6]/10 to-transparent px-4 pb-6 pt-6 sm:-mx-6 sm:-mt-8 sm:px-6 sm:pt-8 lg:-mx-10 lg:px-10">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:gap-8">
          <div className="size-48 shrink-0 animate-pulse self-center rounded-full bg-white/[0.06] sm:size-56 md:self-auto lg:size-[232px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-3 max-md:items-center">
            <div className="h-3 w-32 animate-pulse rounded-full bg-white/[0.07]" />
            <div className="h-10 w-64 max-w-full animate-pulse rounded-xl bg-white/[0.08] sm:h-14 sm:w-96" />
            <div className="h-4 w-44 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="mt-3 flex items-center gap-2 text-sm text-zinc-400">
              <Loader2 className="size-4 animate-spin text-[var(--yimzo-accent)]" />
              <span>Resolving link…</span>
            </div>
          </div>
        </div>
      </header>
      <div className="h-16 w-full animate-pulse rounded-[12px] bg-white/[0.05]" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, idx) => (
          <div key={idx} className="flex h-16 items-center gap-3 rounded-xl px-3">
            <div className="size-[18px] animate-pulse rounded bg-white/[0.06]" />
            <div className="size-7 animate-pulse rounded bg-white/[0.05]" />
            <div className="size-11 animate-pulse rounded-[8px] bg-white/[0.07]" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3.5 w-48 max-w-[60%] animate-pulse rounded bg-white/[0.07]" />
              <div className="h-3 w-32 max-w-[40%] animate-pulse rounded bg-white/[0.05]" />
            </div>
            <div className="hidden h-3 w-10 animate-pulse rounded bg-white/[0.05] sm:block" />
            <div className="h-7 w-20 animate-pulse rounded-full bg-white/[0.06]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TopSongs() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { currentSong, isPlaying, playSong, togglePlay } = usePlayback();

  const rawUrlParam = params.get('url') || '';
  const activeUrl = useMemo(() => normalizeSpotifyURL(rawUrlParam), [rawUrlParam]);
  const safeExternalUrl = useMemo(() => getSafeExternalUrl(activeUrl), [activeUrl]);
  const sourceMeta = useMemo(() => classifyArtistSource(activeUrl), [activeUrl]);

  const [inputUrl, setInputUrl] = useState(rawUrlParam);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [artist, setArtist] = useState<ArtistTopSongsData | null>(null);
  const [localSongs, setLocalSongs] = useState<SongDto[]>([]);
  const [queueItems, setQueueItems] = useState<DownloadQueueItemDto[]>([]);
  const [existingPlaylistNames, setExistingPlaylistNames] = useState<Set<string>>(() => new Set());
  const [playlistChoice, setPlaylistChoice] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [submittingRowKey, setSubmittingRowKey] = useState<string | null>(null);
  const [toast, setToast] = useState<StatusToast | null>(null);

  const requestSeqRef = useRef(0);

  useEffect(() => {
    setInputUrl(rawUrlParam);
  }, [rawUrlParam]);

  const refreshState = useCallback(async () => {
    const [songsRes, queueRes, playlistsRes] = await Promise.allSettled([
      apiJson<SongsListResponse>('/api/songs?limit=500'),
      apiJson<DownloadQueueItemDto[]>('/api/queue'),
      apiJson<PlaylistsResponse>('/api/playlists'),
    ]);

    if (songsRes.status === 'fulfilled') {
      const payload = songsRes.value;
      const list = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.library)
          ? payload.library
          : [];
      setLocalSongs(list);
    }
    if (queueRes.status === 'fulfilled' && Array.isArray(queueRes.value)) {
      setQueueItems(queueRes.value);
    }
    if (playlistsRes.status === 'fulfilled' && Array.isArray(playlistsRes.value?.playlists)) {
      setExistingPlaylistNames(
        new Set(
          playlistsRes.value.playlists
            .map((playlist) => normalizeMatchText(playlist.name))
            .filter(Boolean),
        ),
      );
    }
  }, []);

  const loadTopSongs = useCallback(async () => {
    if (!activeUrl) {
      setArtist(null);
      setError('');
      setLoading(false);
      setSelected(new Set());
      setPlaylistChoice(null);
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError('');
    setArtist(null);
    setPlaylistChoice(null);
    setSelected(new Set());
    setToast(null);

    try {
      const info = classifyArtistSource(activeUrl);
      const statePromise = refreshState();

      let loaded: ArtistTopSongsData;
      if (info.source === 'deezer' || info.source === 'itunes') {
        const detail = await apiJson<DiscoveryArtistDetailResponse>(
          `/api/discovery/artists/${encodeURIComponent(info.provider)}/${encodeURIComponent(info.externalId)}`,
        );
        const name = detail?.entity?.title?.trim() || 'Unknown artist';
        const rawTracks = Array.isArray(detail?.tracks) ? detail.tracks : [];
        const songs: TopSongItem[] = rawTracks.map((track, idx) => {
          const playCount =
            typeof track.playCount === 'number'
              ? track.playCount
              : typeof track.play_count === 'number'
                ? track.play_count
                : null;
          return {
            key: track.externalId || `${info.provider}-${idx}`,
            title: track.title,
            artist: track.artist || name,
            artists: Array.isArray(track.artists) && track.artists.length > 0 ? track.artists : [track.artist || name],
            album: track.album ?? null,
            artworkUrl: track.artworkUrl ?? detail?.entity?.artworkUrl ?? null,
            duration: Number(track.duration) || 0,
            releaseYear: track.releaseYear ?? null,
            isrc: track.isrc ?? null,
            externalId: track.externalId,
            provider: info.provider,
            source: info.source,
            playCount,
          };
        });
        loaded = {
          name,
          externalId: detail?.entity?.externalId || info.externalId,
          provider: info.provider,
          source: info.source,
          coverUrl: detail?.entity?.artworkUrl ?? null,
          songs,
          warning: detail?.providerWarnings?.[0],
        };
      } else {
        const resolved = await apiJson<ResolvedCollectionPage>('/api/downloader/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: activeUrl, limit: 50, offset: 0 }),
        });
        const rawTracks = Array.isArray(resolved?.tracks)
          ? (resolved.tracks as ExtendedResolvedTrack[])
          : [];
        const fallbackName =
          resolved?.title?.trim() ||
          rawTracks[0]?.artists?.[0]?.trim() ||
          rawTracks[0]?.artist?.trim() ||
          'Artist';
        const songs: TopSongItem[] = rawTracks.map((track, idx) => {
          const trackSource: SourceKind =
            track.source === 'youtube' ? 'youtube' : track.source === 'spotify' ? 'spotify' : info.source;
          const playCount =
            typeof track.playCount === 'number'
              ? track.playCount
              : typeof track.play_count === 'number'
                ? track.play_count
                : null;
          return {
            key: track.id || track.sourceUrl || track.spotifyUrl || track.youtubeUrl || `row-${idx}`,
            title: track.title,
            artist: track.artist || fallbackName,
            artists:
              Array.isArray(track.artists) && track.artists.length > 0
                ? track.artists
                : [track.artist || fallbackName],
            album: track.album ?? null,
            albumArtist: track.albumArtist ?? null,
            artworkUrl: track.artworkUrl ?? resolved?.artworkUrl ?? null,
            duration: Number(track.duration) || 0,
            releaseYear: track.releaseYear ?? null,
            isrc: track.isrc ?? null,
            spotifyId: track.spotifyId ?? null,
            spotifyUrl: track.spotifyUrl,
            youtubeUrl: track.youtubeUrl,
            sourceUrl: track.sourceUrl,
            sourceProvider: track.sourceProvider,
            externalId: track.id,
            provider: track.source === 'youtube' ? 'youtube' : track.source === 'spotify' ? 'spotify' : info.provider,
            source: trackSource,
            playCount,
            trackNumber: track.trackNumber ?? null,
            discNumber: track.discNumber ?? null,
          };
        });
        loaded = {
          name: fallbackName,
          externalId: resolved?.id?.trim() || info.externalId,
          provider: resolved?.sourceType || info.provider,
          source: resolved?.sourceType || info.source,
          coverUrl: resolved?.artworkUrl ?? songs[0]?.artworkUrl ?? null,
          songs,
        };
      }

      await statePromise;
      if (seq !== requestSeqRef.current) return;
      setArtist(loaded);
      setSelected(new Set(loaded.songs.slice(0, PRESELECTED).map((song) => song.key)));
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load top songs for this artist link.',
      );
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeUrl, refreshState]);

  useEffect(() => {
    void loadTopSongs();
  }, [loadTopSongs]);

  const localSongIndex = useMemo(() => {
    const map = new Map<string, SongDto>();
    for (const song of localSongs) {
      const titleKey = normalizeMatchText(song.title);
      const artistKey = normalizeMatchText(song.artist);
      if (titleKey && artistKey && !map.has(`${artistKey}::${titleKey}`)) {
        map.set(`${artistKey}::${titleKey}`, song);
      }
      if (Array.isArray(song.artists)) {
        for (const artistObj of song.artists) {
          const altArtist = normalizeMatchText(artistObj.name);
          if (titleKey && altArtist && !map.has(`${altArtist}::${titleKey}`)) {
            map.set(`${altArtist}::${titleKey}`, song);
          }
        }
      }
    }
    return map;
  }, [localSongs]);

  const queueLookup = useMemo(() => {
    const set = new Set<string>();
    for (const item of queueItems) {
      if (item.status === 'error' || item.status === 'done') continue;
      const artistKey = normalizeMatchText(item.song?.artist);
      const titleKey = normalizeMatchText(item.song?.title);
      if (artistKey && titleKey) set.add(`${artistKey}::${titleKey}`);
      if (item.song?.url) set.add(normalizeSpotifyURL(item.song.url));
    }
    return set;
  }, [queueItems]);

  const rows = useMemo<TopSongRow[]>(() => {
    const songs = artist?.songs ?? [];
    return songs.map((song, index) => {
      const artistNorm = normalizeMatchText(primaryArtist(song));
      const fullArtistNorm = normalizeMatchText(song.artist);
      const titleNorm = normalizeMatchText(song.title);

      const localSong =
        localSongIndex.get(`${artistNorm}::${titleNorm}`) ??
        localSongIndex.get(`${fullArtistNorm}::${titleNorm}`) ??
        null;

      const isQueued =
        queueLookup.has(`${artistNorm}::${titleNorm}`) ||
        queueLookup.has(`${fullArtistNorm}::${titleNorm}`) ||
        Boolean(song.sourceUrl && queueLookup.has(normalizeSpotifyURL(song.sourceUrl))) ||
        Boolean(song.spotifyUrl && queueLookup.has(normalizeSpotifyURL(song.spotifyUrl))) ||
        Boolean(song.youtubeUrl && queueLookup.has(normalizeSpotifyURL(song.youtubeUrl)));

      const status: RowStatus = localSong ? 'library' : isQueued ? 'queue' : 'new';
      return {
        song,
        index,
        key: song.key,
        status,
        localSong,
      };
    });
  }, [artist?.songs, localSongIndex, queueLookup]);

  const hasPlays = useMemo(
    () => rows.some((row) => typeof row.song.playCount === 'number' && row.song.playCount > 0),
    [rows],
  );
  const newSongs = useMemo(
    () => rows.filter((row) => row.status === 'new').map((row) => row.song),
    [rows],
  );
  const allInLibrary = useMemo(
    () => rows.length > 0 && rows.every((row) => row.status === 'library'),
    [rows],
  );
  const selectedSongs = useMemo(
    () => rows.filter((row) => selected.has(row.key)).map((row) => row.song),
    [rows, selected],
  );
  const allSelected = rows.length > 0 && selected.size === rows.length;
  const availableLocalRows = useMemo(
    () => rows.filter((row): row is TopSongRow & { localSong: SongDto } => Boolean(row.localSong)),
    [rows],
  );

  const playlistExists = useMemo(() => {
    if (!artist) return false;
    return existingPlaylistNames.has(normalizeMatchText(topSongsPlaylistName(artist.name)));
  }, [artist, existingPlaylistNames]);
  const createPlaylist = playlistChoice ?? playlistExists;

  const lengthLabel = useMemo(() => formatTotalLength(artist?.songs ?? []), [artist?.songs]);
  const heroTint = useMemo(
    () => `oklch(0.42 0.1 ${hueFor(artist?.name || 'Top songs')} / 0.36)`,
    [artist?.name],
  );

  const submitUrlForm = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = normalizeSpotifyURL(inputUrl);
    if (!cleaned) return;
    if (!getSafeExternalUrl(cleaned)) {
      setToast({ kind: 'error', message: 'Enter a valid http:// or https:// artist link.' });
      return;
    }
    navigate(`/link/top-songs?url=${encodeURIComponent(cleaned)}`);
  };

  const toggleRow = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAll = () => {
    setSelected(new Set(rows.map((row) => row.key)));
  };

  const clearSelection = () => {
    setSelected(new Set());
  };

  const handlePlayLocalRow = (row: TopSongRow) => {
    if (!row.localSong) return;
    if (currentSong?.id === row.localSong.id) {
      togglePlay();
      return;
    }
    const queue = availableLocalRows.map((entry) => toPlaybackSong(entry.localSong));
    const idx = availableLocalRows.findIndex((entry) => entry.localSong.id === row.localSong.id);
    playSong(toPlaybackSong(row.localSong), queue, Math.max(0, idx));
  };

  const downloadSongs = async (songs: TopSongItem[], options: { rowKey?: string } = {}) => {
    if (!songs.length || !artist) return;
    if (options.rowKey) setSubmittingRowKey(options.rowKey);
    else setSubmitting(true);

    try {
      // Keep songs in ranking order matching Downtify topSongs.js
      const ordered = [...songs].sort(
        (a, b) => artist.songs.indexOf(a) - artist.songs.indexOf(b),
      );
      let queuedCount = 0;

      if (createPlaylist && !options.rowKey) {
        const playlistTitle = topSongsPlaylistName(artist.name);
        const safeCover = artist.coverUrl ? getSafeExternalUrl(artist.coverUrl) : null;
        for (let i = 0; i < ordered.length; i += MAX_COLLECTION_TRACKS) {
          const chunk = ordered.slice(i, i + MAX_COLLECTION_TRACKS);
          const response = await apiJson<{ queuedCount?: number; tracks?: unknown[] }>(
            '/api/library/download-collection',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                collectionType: 'artist',
                provider: artist.provider,
                externalId: artist.externalId,
                title: playlistTitle,
                artist: artist.name.slice(0, 300),
                ...(safeCover ? { artworkUrl: safeCover } : {}),
                saveCollectionToLibrary: true,
                createLocalPlaylist: true,
                tracks: chunk.map((song, idx) => ({
                  provider: song.provider,
                  ...(song.externalId ? { externalId: song.externalId.slice(0, 255) } : {}),
                  title: song.title.trim().slice(0, 300),
                  artist: song.artist.trim().slice(0, 300),
                  ...(song.artists.length ? { artists: song.artists } : {}),
                  ...(song.album ? { album: song.album.slice(0, 300) } : {}),
                  ...(song.artworkUrl ? { artworkUrl: song.artworkUrl.slice(0, 2048) } : {}),
                  duration: Math.max(0, Math.round(song.duration || 0)),
                  trackNumber: artist.songs.indexOf(song) >= 0 ? artist.songs.indexOf(song) + 1 : i + idx + 1,
                  ...(song.releaseYear && song.releaseYear >= 1900 && song.releaseYear <= 2100
                    ? { releaseYear: song.releaseYear }
                    : {}),
                  ...(song.isrc ? { isrc: song.isrc.slice(0, 64) } : {}),
                  ...(song.spotifyUrl ? { spotifyUrl: song.spotifyUrl.slice(0, 2048) } : {}),
                  ...(song.youtubeUrl ? { youtubeUrl: song.youtubeUrl.slice(0, 2048) } : {}),
                })),
              }),
            },
          );
          queuedCount +=
            typeof response?.queuedCount === 'number'
              ? response.queuedCount
              : Array.isArray(response?.tracks)
                ? response.tracks.length
                : chunk.length;
        }
      } else {
        for (let i = 0; i < ordered.length; i += MAX_TRACKS_PER_JOB) {
          const chunk = ordered.slice(i, i + MAX_TRACKS_PER_JOB);
          const response = await apiJson<{ tracks?: unknown[] }>('/api/downloader/jobs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(activeUrl ? { urlOrQuery: activeUrl } : {}),
              tracks: chunk.map(buildTrackJobPayload),
            }),
          });
          queuedCount += Array.isArray(response?.tracks) ? response.tracks.length : chunk.length;
        }
      }

      if (!options.rowKey) setSelected(new Set());
      await refreshState();
      setToast({
        kind: 'success',
        message:
          queuedCount === 1
            ? `Queued "${ordered[0].title}" for download.`
            : createPlaylist && !options.rowKey
              ? `Queued ${queuedCount} tracks from ${artist.name} into "${topSongsPlaylistName(artist.name)}".`
              : `Queued ${queuedCount} tracks from ${artist.name}.`,
        action: { label: 'Open Downloads', to: '/queue' },
      });
    } catch (err) {
      setToast({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to queue downloads.',
      });
    } finally {
      setSubmitting(false);
      setSubmittingRowKey(null);
    }
  };

  return (
    <main data-page="top-songs" className="flex w-full flex-col gap-6 pb-20">
      {!activeUrl ? (
        <div className="flex w-full flex-col gap-7">
          <Link to="/link" className="inline-flex w-fit items-center gap-2 text-xs text-zinc-400 hover:text-white">
            <ArrowLeft size={14} />
            Back to link import
          </Link>
          <header className="flex flex-col gap-1">
            <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">
              Artist ranking
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white">Top songs</h1>
            <p className="text-sm text-zinc-400">
              Open an artist link to browse and queue their most popular tracks.
            </p>
          </header>
          <section className="relative isolate overflow-hidden rounded-2xl border border-solid border-white/10 bg-[#141619] p-6 sm:p-8">
            <div className="pointer-events-none absolute -right-16 -top-20 -z-10 size-64 rounded-full bg-[var(--yimzo-accent)]/[0.08] blur-3xl" />
            <div className="flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]">
                <Link2 size={21} />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-white">Paste an artist link</h2>
                <p className="text-xs text-zinc-500">Deezer, Apple Music, Spotify or YouTube Music artist URL</p>
              </div>
            </div>
            <form onSubmit={submitUrlForm} className="mt-5 flex flex-col gap-2 sm:flex-row">
              <input
                value={inputUrl}
                onChange={(event) => setInputUrl(event.target.value)}
                placeholder="https://www.deezer.com/artist/..."
                aria-label="Artist URL"
                className="h-12 min-w-0 flex-1 rounded-xl border border-solid border-white/10 bg-[#0c0e10] px-4 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]"
              />
              <button
                type="submit"
                disabled={!inputUrl.trim()}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-[#1a0d15] transition hover:brightness-110 disabled:opacity-40"
              >
                <Search size={16} />
                Open top songs
              </button>
            </form>
            {toast && (
              <p role="status" className="mt-3 text-xs text-rose-300">
                {toast.message}
              </p>
            )}
          </section>
        </div>
      ) : loading ? (
        <TopSongsSkeleton />
      ) : error ? (
        <div className="flex w-full flex-col gap-6">
          <Link
            to={`/link?url=${encodeURIComponent(activeUrl)}`}
            className="inline-flex w-fit items-center gap-2 text-xs text-zinc-400 hover:text-white"
          >
            <ArrowLeft size={14} />
            Back to artist link
          </Link>
          <section className="flex flex-col items-center justify-center rounded-2xl border border-solid border-white/10 bg-[#141619] px-6 py-16 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-rose-500/10 text-rose-400">
              <AlertCircle size={24} />
            </span>
            <h1 className="mt-4 text-xl font-bold text-white">Could not open this link</h1>
            <p className="mt-2 max-w-md text-sm text-zinc-400">{error}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void loadTopSongs()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-bold text-[#1a0d15] transition hover:brightness-110"
              >
                <RefreshCw size={15} />
                Retry
              </button>
              <Link
                to="/link/top-songs"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 px-4 text-sm font-semibold text-zinc-300 transition hover:bg-white/5 hover:text-white"
              >
                Open another link
              </Link>
            </div>
          </section>
        </div>
      ) : artist ? (
        <>
          <header className="relative isolate -mx-4 -mt-6 overflow-hidden px-4 pb-6 pt-5 sm:-mx-6 sm:-mt-8 sm:px-6 sm:pt-7 lg:-mx-10 lg:px-10">
            <div
              className="pointer-events-none absolute inset-0 -z-10 opacity-85"
              style={{
                background: `linear-gradient(180deg, ${heroTint} 0%, transparent 100%)`,
              }}
              aria-hidden="true"
            />
            <div className="flex flex-col gap-5">
              <Link
                to={`/link?url=${encodeURIComponent(activeUrl)}`}
                className="inline-flex w-fit items-center gap-2 text-xs text-zinc-400 hover:text-white"
              >
                <ArrowLeft size={14} />
                Back to artist link
              </Link>

              <div className="flex flex-col gap-6 md:flex-row md:items-end md:gap-8">
                <div className="size-48 shrink-0 self-center sm:size-56 md:self-auto lg:size-[232px]">
                  <SafeArtwork
                    src={artist.coverUrl}
                    alt={artist.name}
                    kind="artist"
                    className="size-full rounded-full shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
                    iconClassName="size-16 text-zinc-500"
                  />
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-3 max-md:items-center max-md:text-center">
                  <span className="text-[11px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">
                    {sourceMeta.kickerSource} · Top songs
                  </span>
                  <h1 className="line-clamp-2 break-words text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-5xl xl:text-[64px]">
                    Top songs of {artist.name}
                  </h1>
                  {rows.length > 0 && (
                    <p className="tabular-nums text-[15px] text-zinc-400">
                      {[`${rows.length} ${rows.length === 1 ? 'track' : 'tracks'}`, lengthLabel]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-2 max-md:justify-center">
                    {rows.length > 0 && (
                      <>
                        {newSongs.length > 0 ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void downloadSongs(newSongs)}
                            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-bold text-[#1a0d15] shadow-[0_10px_28px_rgba(244,114,182,0.22)] transition hover:brightness-110 disabled:opacity-50"
                          >
                            {submitting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                            {newSongs.length === rows.length
                              ? `Download all (${newSongs.length})`
                              : `Download new (${newSongs.length})`}
                          </button>
                        ) : (
                          <span className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)]/12 px-4 text-sm font-semibold text-[var(--yimzo-accent)]">
                            {allInLibrary ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
                            {allInLibrary ? 'All in library' : 'All queued or in library'}
                          </span>
                        )}

                        {newSongs.length > 0 && newSongs.length < rows.length && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void downloadSongs(rows.map((row) => row.song))}
                            className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/5 px-3.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 disabled:opacity-50"
                          >
                            Re-download all
                          </button>
                        )}
                      </>
                    )}

                    {safeExternalUrl && (
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white max-sm:border max-sm:border-solid max-sm:border-white/10 max-sm:bg-white/5 max-sm:text-zinc-200"
                      >
                        <span>{sourceMeta.label}</span>
                        <ArrowUpRight size={15} />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </header>

          <div className="flex w-full flex-col gap-5">
            {toast && (
              <div
                role="status"
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-solid px-4 py-3 text-sm ${
                  toast.kind === 'error'
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    : toast.kind === 'success'
                      ? 'border-[var(--yimzo-accent)]/30 bg-[var(--yimzo-accent)]/10 text-zinc-100'
                      : 'border-white/10 bg-[#141619] text-zinc-200'
                }`}
              >
                <span>{toast.message}</span>
                <div className="flex items-center gap-3">
                  {toast.action && (
                    <Link
                      to={toast.action.to}
                      className="text-xs font-semibold text-[var(--yimzo-accent)] hover:underline"
                    >
                      {toast.action.label}
                    </Link>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss notice"
                    onClick={() => setToast(null)}
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/5 hover:text-white"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}

            {artist.warning && (
              <p
                role="note"
                className="flex items-start gap-3 rounded-xl border border-solid border-white/10 bg-[#141619] px-4 py-3 text-xs text-zinc-400"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0 text-[var(--yimzo-accent)]" />
                <span>{artist.warning}</span>
              </p>
            )}

            {rows.length > 0 ? (
              <section className="flex flex-col gap-5">
                <div className="flex items-center justify-between gap-4 rounded-[12px] border border-solid border-white/10 bg-[#141619] p-4">
                  <div className="min-w-0">
                    <p id="create-playlist-label" className="text-sm font-semibold text-white">
                      Create playlist
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Save downloaded tracks into &ldquo;{topSongsPlaylistName(artist.name)}&rdquo; in ranking order.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={createPlaylist}
                    aria-labelledby="create-playlist-label"
                    onClick={() => setPlaylistChoice(!createPlaylist)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      createPlaylist ? 'bg-[var(--yimzo-accent)]' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                        createPlaylist ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Selection controls">
                    <button
                      type="button"
                      aria-pressed={allSelected}
                      onClick={selectAll}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        allSelected
                          ? 'bg-[var(--yimzo-accent)] text-[#1a0d15]'
                          : 'border border-solid border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span>Select all</span>
                      <span className={`tabular-nums ${allSelected ? 'text-[#1a0d15]/75' : 'text-zinc-500'}`}>
                        {rows.length}
                      </span>
                    </button>
                    {selected.size > 0 && (
                      <button
                        type="button"
                        onClick={clearSelection}
                        className="inline-flex items-center gap-1.5 rounded-full border border-solid border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                      >
                        Clear selection
                      </button>
                    )}
                  </div>

                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <span className="text-sm tabular-nums text-zinc-400">{selected.size} selected</span>
                    {selected.size > 0 && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void downloadSongs(selectedSongs)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#1a0d15] transition hover:brightness-110 disabled:opacity-50"
                      >
                        <Download size={13} />
                        Download selected
                      </button>
                    )}
                  </div>
                </div>

                <ol className="-mx-2 flex flex-col sm:-mx-3">
                  {rows.map((row) => {
                    const isChecked = selected.has(row.key);
                    const isCurrentLocal = Boolean(row.localSong && currentSong?.id === row.localSong.id);
                    const artistText = row.song.artists.length
                      ? row.song.artists.join(', ')
                      : row.song.artist;
                    const primary = primaryArtist(row.song);
                    const isYoutube = row.song.source === 'youtube';

                    return (
                      <li
                        key={row.key}
                        className={`group flex h-16 items-center gap-3 rounded-[12px] px-2 transition-colors sm:px-3 ${
                          isChecked ? 'bg-[var(--yimzo-accent)]/[0.08]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          aria-label={`Select ${row.song.title}`}
                          onClick={() => toggleRow(row.key)}
                          className={`flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border border-solid transition-colors ${
                            isChecked
                              ? 'border-[var(--yimzo-accent)] bg-[var(--yimzo-accent)] text-[#1a0d15]'
                              : 'border-zinc-600 bg-white/[0.03] text-transparent hover:border-zinc-300'
                          }`}
                        >
                          {isChecked && <Check size={12} strokeWidth={3} />}
                        </button>

                        <div className="flex w-7 shrink-0 items-center justify-center">
                          {row.localSong ? (
                            <button
                              type="button"
                              aria-label={isCurrentLocal && isPlaying ? `Pause ${row.song.title}` : `Play ${row.song.title}`}
                              onClick={() => handlePlayLocalRow(row)}
                              className="grid size-7 place-items-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-[var(--yimzo-accent)]"
                            >
                              {isCurrentLocal && isPlaying ? (
                                <Pause size={14} className="fill-current text-[var(--yimzo-accent)]" />
                              ) : (
                                <Play size={14} className="ml-0.5 fill-current" />
                              )}
                            </button>
                          ) : (
                            <span className="text-xs tabular-nums text-zinc-500">{row.index + 1}</span>
                          )}
                        </div>

                        <SafeArtwork
                          src={row.song.artworkUrl}
                          alt={row.song.title}
                          kind="song"
                          className="size-11 shrink-0 rounded-[8px]"
                          iconClassName="size-5 text-zinc-500"
                        />

                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-sm font-semibold ${
                              isCurrentLocal ? 'text-[var(--yimzo-accent)]' : 'text-white'
                            }`}
                          >
                            {row.song.title}
                          </p>
                          <p className="truncate text-[13px] text-zinc-400">{artistText}</p>
                        </div>

                        <span className="hidden w-[24%] truncate text-[13px] text-zinc-500 lg:block">
                          {row.song.album || ''}
                        </span>

                        <span className="hidden w-12 shrink-0 text-right text-[13px] tabular-nums text-zinc-500 sm:block">
                          {formatDuration(row.song.duration)}
                        </span>

                        {hasPlays && (
                          <div className="hidden w-32 shrink-0 justify-end md:flex">
                            {row.song.playCount && row.song.playCount > 0 ? (
                              <span
                                title={isYoutube ? 'YouTube Music play count (rounded)' : 'Play count'}
                                className={`inline-flex items-center gap-1 rounded-full border border-solid px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                                  isYoutube
                                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                                    : 'border-[var(--yimzo-accent)]/30 bg-[var(--yimzo-accent)]/10 text-pink-200'
                                }`}
                              >
                                <Eye size={11} />
                                {formatPlayCount(row.song.playCount)}
                              </span>
                            ) : null}
                          </div>
                        )}

                        <Link
                          to={`/similar?artist=${encodeURIComponent(primary)}&title=${encodeURIComponent(row.song.title)}`}
                          title="Find similar songs"
                          aria-label={`Find songs similar to ${row.song.title}`}
                          className="hidden size-8 shrink-0 place-items-center rounded-lg text-zinc-500 opacity-0 transition hover:bg-white/10 hover:text-[var(--yimzo-accent)] focus:opacity-100 group-hover:opacity-100 md:grid"
                        >
                          <WandSparkles size={14} />
                        </Link>

                        <div className="flex w-[104px] shrink-0 justify-end sm:w-28">
                          {row.status === 'library' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--yimzo-accent)]/12 px-2.5 py-1 text-[11px] font-semibold text-[var(--yimzo-accent)]">
                              <CheckCircle2 size={12} />
                              In library
                            </span>
                          ) : row.status === 'queue' ? (
                            <Link
                              to="/queue"
                              className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.12]"
                            >
                              <Clock3 size={12} />
                              In queue
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled={submitting || submittingRowKey === row.key}
                              onClick={() => void downloadSongs([row.song], { rowKey: row.key })}
                              className="inline-flex items-center gap-1 rounded-full border border-solid border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:border-[var(--yimzo-accent)]/40 hover:bg-[var(--yimzo-accent)]/12 hover:text-[var(--yimzo-accent)] disabled:opacity-50"
                            >
                              {submittingRowKey === row.key ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Download size={12} />
                              )}
                              Download
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ) : (
              <section className="flex flex-col items-center justify-center rounded-2xl border border-solid border-white/10 bg-[#141619] px-6 py-16 text-center">
                <Music2 size={28} className="text-zinc-500" />
                <h2 className="mt-4 text-base font-semibold text-white">No top songs found</h2>
                <p className="mt-1.5 max-w-md text-xs leading-5 text-zinc-500">
                  This artist link did not return ranked popular tracks. Try opening a Deezer or Apple Music artist URL, or search directly from Discover.
                </p>
                <Link
                  to="/catalogue"
                  className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/5 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/10"
                >
                  Open Discover
                </Link>
              </section>
            )}
          </div>
        </>
      ) : null}
    </main>
  );
}
