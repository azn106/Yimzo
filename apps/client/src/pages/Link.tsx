import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCircle2,
  Clock3,
  Disc3,
  Download,
  Link2,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  UserRound,
  WandSparkles,
  X,
} from 'lucide-react';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext';
import { apiJson } from '../lib/api-client';
import type {
  DiscoveryEntityType,
  DiscoveryProvider,
  LibraryEntryDto,
  SongDto,
} from '@yimsta/contracts';
import type {
  DownloadQueueItemDto,
  ResolvedCollectionPage,
  ResolvedTrack,
} from '@yimsta/contracts';

type FilterId = 'all' | 'new' | 'library' | 'queue';
type RowStatus = 'new' | 'library' | 'queue';
type CollectionKind = 'track' | 'album' | 'playlist' | 'artist' | 'search';

interface ReleaseItem {
  id: string;
  url: string;
  title: string;
  artist?: string;
  year?: number | null;
  artworkUrl?: string | null;
  kind?: string;
}

interface ExtendedCollection extends ResolvedCollectionPage {
  artist?: string;
  subtitle?: string;
  year?: number | null;
  albums?: ReleaseItem[];
}

interface StatusToast {
  message: string;
  kind: 'info' | 'success' | 'error';
  action?: { label: string; to: string };
}

interface LibraryEntriesResponse {
  entries?: Array<LibraryEntryDto & { metadataJson?: Record<string, unknown> | null }>;
}

interface SongsListResponse {
  items?: SongDto[];
  library?: SongDto[];
}

interface ResolvedRow {
  track: ResolvedTrack;
  index: number;
  key: string;
  status: RowStatus;
  localSong: SongDto | null;
  queueItem: DownloadQueueItemDto | null;
}

const PAGE_LIMIT = 50;
const MAX_TRACKS_PER_JOB = 100;

/**
 * Strip Spotify locale path segment (e.g. /intl-pt/) so URL parsing and
 * deduplication behave identically across locales (matching Downtify url.js).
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

function isPersonalMixUrl(raw: string): boolean {
  return /open\.spotify\.com\/playlist\/37i9dQZF1E/i.test(normalizeSpotifyURL(raw));
}

function isArtistUrl(raw: string): boolean {
  const normalized = normalizeSpotifyURL(raw).toLowerCase();
  return (
    /open\.spotify\.com\/artist\//.test(normalized) ||
    /deezer\.com\/(?:[a-z]{2}\/)?artist\//.test(normalized) ||
    /music\.youtube\.com\/channel\//.test(normalized) ||
    /youtube\.com\/(?:channel|c|@)/.test(normalized)
  );
}

function detectSource(raw: string, sourceType?: string): { label: string; provider: DiscoveryProvider } {
  if (sourceType === 'spotify') return { label: 'Spotify', provider: 'spotify' };
  if (sourceType === 'youtube') return { label: 'YouTube Music', provider: 'youtube' };
  const value = raw.toLowerCase();
  if (value.includes('spotify.com') || value.startsWith('spotify:')) {
    return { label: 'Spotify', provider: 'spotify' };
  }
  if (value.includes('deezer.com')) {
    return { label: 'Deezer', provider: 'deezer' };
  }
  if (value.includes('youtube.com') || value.includes('youtu.be')) {
    return { label: 'YouTube Music', provider: 'youtube' };
  }
  if (value.includes('soundcloud.com')) {
    return { label: 'SoundCloud', provider: 'custom' };
  }
  return { label: 'Music link', provider: 'custom' };
}

function inferKind(url: string, collection: ExtendedCollection | null): CollectionKind {
  if (isArtistUrl(url)) return 'artist';
  if (collection?.type === 'playlist') return 'playlist';
  if (collection?.type === 'album') return 'album';
  if (collection?.type === 'track') return 'track';
  const normalized = normalizeSpotifyURL(url).toLowerCase();
  if (/\/playlist[/:?]|list=pl/.test(normalized)) return 'playlist';
  if (/\/album[/:?]|list=olak/.test(normalized)) return 'album';
  if (/\/track[/:?]|[?&]v=|youtu\.be\//.test(normalized)) return 'track';
  return 'search';
}

function kindLabel(kind: CollectionKind): string {
  switch (kind) {
    case 'playlist':
      return 'Playlist';
    case 'album':
      return 'Album';
    case 'artist':
      return 'Artist';
    case 'track':
      return 'Track';
    default:
      return 'Link preview';
  }
}

function toDiscoveryEntityType(kind: CollectionKind): DiscoveryEntityType | null {
  switch (kind) {
    case 'playlist':
      return 'playlist';
    case 'album':
      return 'album';
    case 'artist':
      return 'artist';
    case 'track':
      return 'song';
    default:
      return null;
  }
}

function normalizeMatchText(value?: string | null): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function primaryArtist(track: Pick<ResolvedTrack, 'artist' | 'artists'>): string {
  if (Array.isArray(track.artists) && track.artists.length > 0 && track.artists[0]?.trim()) {
    return track.artists[0].trim();
  }
  return track.artist || '';
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const rounded = Math.round(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatTotalLength(tracks: ResolvedTrack[]): string {
  const totalSeconds = tracks.reduce((sum, track) => sum + (Number(track.duration) || 0), 0);
  if (totalSeconds <= 0) return '';
  const totalMinutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(1, totalMinutes)} min`;
}

function hueFor(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return (hash + 330) % 360;
}

function stableTrackKey(track: ResolvedTrack, index: number): string {
  return track.id || track.sourceUrl || track.spotifyUrl || track.youtubeUrl || `row-${index}`;
}

function deriveExternalId(url: string, collection: ExtendedCollection): string {
  if (collection.id?.trim()) return collection.id.trim().slice(0, 255);
  const normalized = normalizeSpotifyURL(url);
  const match = normalized.match(/\/(?:playlist|album|artist|track)\/([A-Za-z0-9_-]+)/);
  if (match?.[1]) return match[1].slice(0, 255);
  return normalized.slice(0, 255);
}

function buildTrackJobPayload(track: ResolvedTrack, albumOverride?: { album: string; albumArtist?: string; artworkUrl?: string }) {
  const hasPairedSource = Boolean(track.sourceUrl?.trim()) && Boolean(track.sourceProvider);
  const safeArtwork = albumOverride?.artworkUrl || track.artworkUrl || undefined;
  return {
    title: track.title.trim().slice(0, 200),
    artist: track.artist.trim().slice(0, 200),
    ...(track.artists?.length ? { artists: track.artists } : {}),
    ...(albumOverride?.album
      ? { album: albumOverride.album.slice(0, 200) }
      : track.album
        ? { album: track.album.slice(0, 200) }
        : {}),
    ...(albumOverride?.albumArtist
      ? { albumArtist: albumOverride.albumArtist.slice(0, 200) }
      : track.albumArtist
        ? { albumArtist: track.albumArtist.slice(0, 200) }
        : {}),
    ...(track.duration > 0 ? { duration: Math.round(track.duration) } : {}),
    ...(track.trackNumber && track.trackNumber > 0 ? { trackNumber: track.trackNumber } : {}),
    ...(track.totalTracks && track.totalTracks > 0 ? { totalTracks: track.totalTracks } : {}),
    ...(track.discNumber && track.discNumber > 0 ? { discNumber: track.discNumber } : {}),
    ...(track.releaseYear && track.releaseYear >= 1900 && track.releaseYear <= 2100 ? { releaseYear: track.releaseYear } : {}),
    ...(track.releaseDate ? { releaseDate: track.releaseDate.slice(0, 32) } : {}),
    ...(track.genre ? { genre: track.genre.slice(0, 120) } : {}),
    ...(track.isrc ? { isrc: track.isrc.slice(0, 32) } : {}),
    ...(track.spotifyId ? { spotifyId: track.spotifyId.slice(0, 128) } : {}),
    ...(track.provenance ? { provenance: track.provenance.slice(0, 200) } : {}),
    ...(track.spotifyUrl ? { spotifyUrl: track.spotifyUrl } : {}),
    ...(track.youtubeUrl ? { youtubeUrl: track.youtubeUrl } : {}),
    ...(hasPairedSource ? { sourceUrl: track.sourceUrl!.trim(), sourceProvider: track.sourceProvider } : {}),
    ...(safeArtwork ? { artworkUrl: safeArtwork } : {}),
  };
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

function IntroCard({ icon: Icon, title, body }: { icon: typeof Music2; title: string; body: string }) {
  return (
    <article className="flex gap-3 rounded-2xl border border-solid border-white/[0.08] bg-[#141619] p-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]">
        <Icon size={19} />
      </span>
      <div>
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <p className="mt-1 text-xs leading-5 text-zinc-500">{body}</p>
      </div>
    </article>
  );
}

function CollectionMosaic({ covers, name, kind }: { covers: string[]; name: string; kind: CollectionKind }) {
  const uniqueCovers = covers.slice(0, 4);
  if (uniqueCovers.length >= 4) {
    return (
      <div className="grid size-full grid-cols-2 grid-rows-2 overflow-hidden rounded-[16px] bg-[#1A1C2C] shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
        {uniqueCovers.map((src, idx) => (
          <SafeArtwork
            key={`${src}-${idx}`}
            src={src}
            alt=""
            kind="song"
            className="size-full"
            iconClassName="size-6 text-zinc-600"
          />
        ))}
      </div>
    );
  }
  const artworkKind = kind === 'artist' ? 'artist' : kind === 'playlist' ? 'playlist' : kind === 'track' ? 'song' : 'album';
  return (
    <SafeArtwork
      src={uniqueCovers[0] ?? null}
      alt={name}
      kind={artworkKind}
      className={`size-full shadow-[0_24px_60px_rgba(0,0,0,0.45)] ${kind === 'artist' ? 'rounded-full' : 'rounded-[16px]'}`}
      iconClassName="size-16 text-zinc-500"
    />
  );
}

function LinkSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Resolving link">
      <header className="relative isolate -mx-4 -mt-6 overflow-hidden bg-gradient-to-b from-[#F472B6]/10 to-transparent px-4 pb-6 pt-6 sm:-mx-6 sm:-mt-8 sm:px-6 sm:pt-8 lg:-mx-10 lg:px-10">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:gap-8">
          <div className="size-48 shrink-0 animate-pulse self-center rounded-[16px] bg-white/[0.06] sm:size-56 md:self-auto lg:size-[232px]" />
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

export default function LinkPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { currentSong, isPlaying, playSong, togglePlay } = usePlayback();

  const rawUrlParam = params.get('url') || '';
  const activeUrl = useMemo(() => normalizeSpotifyURL(rawUrlParam), [rawUrlParam]);
  const safeExternalUrl = useMemo(() => getSafeExternalUrl(activeUrl), [activeUrl]);

  const [inputUrl, setInputUrl] = useState(rawUrlParam);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [collection, setCollection] = useState<ExtendedCollection | null>(null);
  const [localSongs, setLocalSongs] = useState<SongDto[]>([]);
  const [queueItems, setQueueItems] = useState<DownloadQueueItemDto[]>([]);
  const [savedEntry, setSavedEntry] = useState<LibraryEntryDto | null>(null);
  const [savingLink, setSavingLink] = useState(false);
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittingRowKey, setSubmittingRowKey] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterId>('all');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<StatusToast | null>(null);

  const requestSeqRef = useRef(0);

  useEffect(() => {
    setInputUrl(rawUrlParam);
  }, [rawUrlParam]);

  const showToast = useCallback((next: StatusToast) => {
    setToast(next);
  }, []);

  const refreshQueueAndLibrary = useCallback(async () => {
    const [songsResult, queueResult] = await Promise.allSettled([
      apiJson<SongsListResponse>('/api/songs?limit=500'),
      apiJson<DownloadQueueItemDto[]>('/api/queue'),
    ]);
    if (songsResult.status === 'fulfilled') {
      const payload = songsResult.value;
      const list = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.library)
          ? payload.library
          : [];
      setLocalSongs(list);
    }
    if (queueResult.status === 'fulfilled' && Array.isArray(queueResult.value)) {
      setQueueItems(queueResult.value);
    }
  }, []);

  const lookupSavedEntry = useCallback(async (targetUrl: string, resolved: ExtendedCollection) => {
    try {
      const payload = await apiJson<LibraryEntriesResponse>('/api/library/entries');
      const entries = Array.isArray(payload?.entries) ? payload.entries : [];
      const extId = deriveExternalId(targetUrl, resolved);
      const source = detectSource(targetUrl, resolved.sourceType);
      const found =
        entries.find(
          (entry) =>
            (entry.provider === source.provider && entry.externalId === extId) ||
            (typeof entry.metadataJson?.externalUrl === 'string' &&
              normalizeSpotifyURL(entry.metadataJson.externalUrl) === targetUrl),
        ) ?? null;
      return found;
    } catch {
      return null;
    }
  }, []);

  const resolveLink = useCallback(async () => {
    if (!activeUrl) {
      setCollection(null);
      setError('');
      setLoading(false);
      return;
    }
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError('');
    setCollection(null);
    setSavedEntry(null);
    setFilter('all');
    setSelected(new Set());
    setToast(null);

    try {
      const [resolved] = await Promise.all([
        apiJson<ExtendedCollection>('/api/downloader/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: activeUrl, limit: PAGE_LIMIT, offset: 0 }),
        }),
        refreshQueueAndLibrary(),
      ]);
      if (seq !== requestSeqRef.current) return;
      const normalizedPage: ExtendedCollection = {
        ...resolved,
        tracks: Array.isArray(resolved?.tracks) ? resolved.tracks : [],
        albums: Array.isArray(resolved?.albums) ? resolved.albums : [],
        hasMore: Boolean(resolved?.hasMore),
        nextOffset: typeof resolved?.nextOffset === 'number' ? resolved.nextOffset : 0,
      };
      setCollection(normalizedPage);
      const existing = await lookupSavedEntry(activeUrl, normalizedPage);
      if (seq === requestSeqRef.current) {
        setSavedEntry(existing);
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to resolve this music link.');
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeUrl, lookupSavedEntry, refreshQueueAndLibrary]);

  useEffect(() => {
    void resolveLink();
  }, [resolveLink]);

  const loadMoreTracks = async () => {
    if (!collection || !collection.hasMore || loadingMore || !activeUrl) return;
    const seq = requestSeqRef.current;
    setLoadingMore(true);
    try {
      const nextPage = await apiJson<ExtendedCollection>('/api/downloader/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: activeUrl,
          limit: PAGE_LIMIT,
          offset: collection.nextOffset,
        }),
      });
      if (seq !== requestSeqRef.current) return;
      setCollection((prev) => {
        if (!prev) return nextPage;
        const incoming = Array.isArray(nextPage?.tracks) ? nextPage.tracks : [];
        const existingKeys = new Set(prev.tracks.map((track, idx) => stableTrackKey(track, idx)));
        const merged = [...prev.tracks];
        incoming.forEach((track, idx) => {
          const key = stableTrackKey(track, prev.tracks.length + idx);
          if (!existingKeys.has(key)) {
            existingKeys.add(key);
            merged.push(track);
          }
        });
        return {
          ...prev,
          tracks: merged,
          hasMore: Boolean(nextPage?.hasMore),
          nextOffset: typeof nextPage?.nextOffset === 'number' ? nextPage.nextOffset : merged.length,
        };
      });
    } catch (err) {
      showToast({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not load more tracks.',
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const source = useMemo(
    () => detectSource(activeUrl, collection?.sourceType),
    [activeUrl, collection?.sourceType],
  );
  const kind = useMemo(() => inferKind(activeUrl, collection), [activeUrl, collection]);
  const personalMix = useMemo(
    () => kind === 'playlist' && isPersonalMixUrl(activeUrl),
    [kind, activeUrl],
  );
  const saveable = useMemo(() => Boolean(collection && toDiscoveryEntityType(kind)), [collection, kind]);

  const localSongIndex = useMemo(() => {
    const byArtistTitle = new Map<string, SongDto>();
    const byArtistTitleAlbum = new Map<string, SongDto>();
    for (const song of localSongs) {
      const titleKey = normalizeMatchText(song.title);
      const artistKey = normalizeMatchText(song.artist);
      if (titleKey && artistKey) {
        const pairKey = `${artistKey}::${titleKey}`;
        if (!byArtistTitle.has(pairKey)) byArtistTitle.set(pairKey, song);
        const albumKey = normalizeMatchText(song.album);
        if (albumKey) {
          const tripleKey = `${artistKey}::${titleKey}::${albumKey}`;
          if (!byArtistTitleAlbum.has(tripleKey)) byArtistTitleAlbum.set(tripleKey, song);
        }
      }
      if (Array.isArray(song.artists)) {
        for (const artistObj of song.artists) {
          const altArtist = normalizeMatchText(artistObj.name);
          if (titleKey && altArtist) {
            const altPair = `${altArtist}::${titleKey}`;
            if (!byArtistTitle.has(altPair)) byArtistTitle.set(altPair, song);
          }
        }
      }
    }
    return { byArtistTitle, byArtistTitleAlbum };
  }, [localSongs]);

  const queueIndexMap = useMemo(() => {
    const byKey = new Map<string, DownloadQueueItemDto>();
    for (const item of queueItems) {
      if (item.status === 'error' || item.status === 'done') continue;
      const artistKey = normalizeMatchText(item.song?.artist);
      const titleKey = normalizeMatchText(item.song?.title);
      if (artistKey && titleKey) {
        byKey.set(`${artistKey}::${titleKey}`, item);
      }
      if (item.song?.url) {
        byKey.set(normalizeSpotifyURL(item.song.url), item);
      }
    }
    return byKey;
  }, [queueItems]);

  const rows = useMemo<ResolvedRow[]>(() => {
    const tracks = collection?.tracks ?? [];
    return tracks.map((track, index) => {
      const artistNorm = normalizeMatchText(primaryArtist(track));
      const fullArtistNorm = normalizeMatchText(track.artist);
      const titleNorm = normalizeMatchText(track.title);
      const albumNorm = normalizeMatchText(track.album || collection?.title);

      // Matching Downtify #546: on an album, match against that specific album
      // so tracks held only on another release can still be downloaded.
      const localSong =
        kind === 'album' && albumNorm
          ? localSongIndex.byArtistTitleAlbum.get(`${artistNorm}::${titleNorm}::${albumNorm}`) ??
            localSongIndex.byArtistTitleAlbum.get(`${fullArtistNorm}::${titleNorm}::${albumNorm}`) ??
            null
          : localSongIndex.byArtistTitle.get(`${artistNorm}::${titleNorm}`) ??
            localSongIndex.byArtistTitle.get(`${fullArtistNorm}::${titleNorm}`) ??
            null;

      const queueItem =
        queueIndexMap.get(`${artistNorm}::${titleNorm}`) ??
        queueIndexMap.get(`${fullArtistNorm}::${titleNorm}`) ??
        (track.sourceUrl ? queueIndexMap.get(normalizeSpotifyURL(track.sourceUrl)) : undefined) ??
        (track.spotifyUrl ? queueIndexMap.get(normalizeSpotifyURL(track.spotifyUrl)) : undefined) ??
        (track.youtubeUrl ? queueIndexMap.get(normalizeSpotifyURL(track.youtubeUrl)) : undefined) ??
        null;

      const status: RowStatus = localSong ? 'library' : queueItem ? 'queue' : 'new';
      return {
        track,
        index,
        key: stableTrackKey(track, index),
        status,
        localSong,
        queueItem,
      };
    });
  }, [collection, kind, localSongIndex, queueIndexMap]);

  const newTracks = useMemo(
    () => rows.filter((row) => row.status === 'new').map((row) => row.track),
    [rows],
  );
  const allInLibrary = useMemo(
    () => rows.length > 0 && rows.every((row) => row.status === 'library'),
    [rows],
  );
  const availableLocalRows = useMemo(
    () => rows.filter((row): row is ResolvedRow & { localSong: SongDto } => Boolean(row.localSong)),
    [rows],
  );

  const filterChips = useMemo(() => {
    const count = (status: RowStatus) => rows.filter((row) => row.status === status).length;
    return (
      [
        { id: 'all' as FilterId, label: 'All', count: rows.length },
        { id: 'new' as FilterId, label: 'New', count: count('new') },
        { id: 'library' as FilterId, label: 'In library', count: count('library') },
        { id: 'queue' as FilterId, label: 'In queue', count: count('queue') },
      ] as const
    ).filter((chip) => chip.id === 'all' || chip.count > 0);
  }, [rows]);

  const visibleRows = useMemo(
    () => (filter === 'all' ? rows : rows.filter((row) => row.status === filter)),
    [filter, rows],
  );

  const selectedTracks = useMemo(
    () => rows.filter((row) => selected.has(row.key)).map((row) => row.track),
    [rows, selected],
  );

  const mosaicCovers = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const track of collection?.tracks ?? []) {
      const cover = track.artworkUrl?.trim();
      if (cover && !seen.has(cover)) {
        seen.add(cover);
        out.push(cover);
      }
      if (out.length >= 4) break;
    }
    return out;
  }, [collection?.tracks]);

  const collectionTitle = collection?.title?.trim() || 'Untitled collection';
  const lengthLabel = useMemo(() => formatTotalLength(collection?.tracks ?? []), [collection?.tracks]);
  const subtitleParts = useMemo(() => {
    const parts: string[] = [];
    if (collection?.year) parts.push(String(collection.year));
    const trackCount = collection?.totalTracks && collection.totalTracks > rows.length
      ? collection.totalTracks
      : rows.length;
    if (trackCount > 0) parts.push(`${trackCount} ${trackCount === 1 ? 'track' : 'tracks'}`);
    if (lengthLabel) parts.push(lengthLabel);
    return parts;
  }, [collection?.totalTracks, collection?.year, lengthLabel, rows.length]);

  const heroTint = useMemo(
    () => `oklch(0.42 0.1 ${hueFor(collectionTitle)} / 0.36)`,
    [collectionTitle],
  );

  const submitUrlForm = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = normalizeSpotifyURL(inputUrl);
    if (!cleaned) return;
    if (!getSafeExternalUrl(cleaned)) {
      showToast({ kind: 'error', message: 'Enter a valid http:// or https:// music link.' });
      return;
    }
    navigate(`/link?url=${encodeURIComponent(cleaned)}`);
  };

  const toggleRow = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const queueDownloads = async (
    tracks: ResolvedTrack[],
    options: { asAlbum?: boolean; rowKey?: string } = {},
  ) => {
    if (!tracks.length) return;
    if (options.rowKey) setSubmittingRowKey(options.rowKey);
    else setSubmitting(true);

    try {
      const albumOverride = options.asAlbum
        ? {
            album: collectionTitle,
            albumArtist: collection?.artist || collectionTitle,
            artworkUrl: collection?.artworkUrl || mosaicCovers[0] || undefined,
          }
        : undefined;

      let queuedCount = 0;
      for (let i = 0; i < tracks.length; i += MAX_TRACKS_PER_JOB) {
        const chunk = tracks.slice(i, i + MAX_TRACKS_PER_JOB);
        const payload = {
          ...(activeUrl ? { urlOrQuery: activeUrl } : {}),
          tracks: chunk.map((track) => buildTrackJobPayload(track, albumOverride)),
        };
        const res = await apiJson<{ tracks?: unknown[] }>('/api/downloader/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        queuedCount += Array.isArray(res?.tracks) ? res.tracks.length : chunk.length;
      }

      if (!options.rowKey) setSelected(new Set());
      await refreshQueueAndLibrary();
      showToast({
        kind: 'success',
        message:
          queuedCount === 1
            ? `Queued "${tracks[0].title}" for download.`
            : `Queued ${queuedCount} tracks from "${collectionTitle}".`,
        action: { label: 'Open Downloads', to: '/queue' },
      });
    } catch (err) {
      showToast({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to queue downloads.',
      });
    } finally {
      setSubmitting(false);
      setSubmittingRowKey(null);
    }
  };

  const handleSavePlaylist = async () => {
    if (savingPlaylist || !collection) return;
    if (availableLocalRows.length === 0) {
      showToast({
        kind: 'error',
        message: 'None of these tracks are in your local library yet. Download them first to save a playlist.',
      });
      return;
    }

    setSavingPlaylist(true);
    try {
      const canImport =
        (collection.sourceType === 'spotify' || collection.sourceType === 'youtube') &&
        Boolean(collection.id?.trim());

      let playlistId: number;
      if (canImport) {
        const safeArtwork = collection.artworkUrl ? getSafeExternalUrl(collection.artworkUrl) : null;
        const imported = await apiJson<{ playlist?: { id: number } }>('/api/playlists/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceType: collection.sourceType,
            sourceId: collection.id!.trim(),
            name: collectionTitle.slice(0, 100),
            ...(safeArtwork ? { artworkUrl: safeArtwork } : {}),
          }),
        });
        if (!imported?.playlist?.id) throw new Error('Playlist could not be created.');
        playlistId = imported.playlist.id;
        await apiJson(`/api/playlists/${playlistId}/imported-songs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: availableLocalRows.map((row) => ({
              songId: row.localSong.id,
              sourcePosition: row.index,
            })),
          }),
        });
      } else {
        const created = await apiJson<{ playlist?: { id: number } }>('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: collectionTitle.slice(0, 100),
            description: `Saved ${availableLocalRows.length} of ${rows.length} tracks from link.`,
          }),
        });
        if (!created?.playlist?.id) throw new Error('Playlist could not be created.');
        playlistId = created.playlist.id;
        await apiJson(`/api/playlists/${playlistId}/songs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            songIds: availableLocalRows.map((row) => row.localSong.id),
          }),
        });
      }

      showToast({
        kind: 'success',
        message: `Saved "${collectionTitle}" with ${availableLocalRows.length} available ${availableLocalRows.length === 1 ? 'track' : 'tracks'}.`,
        action: { label: 'Open Playlists', to: '/playlists' },
      });
    } catch (err) {
      showToast({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not save playlist.',
      });
    } finally {
      setSavingPlaylist(false);
    }
  };

  const handleToggleSaved = async () => {
    if (savingLink || !collection) return;
    const entryType = toDiscoveryEntityType(kind);
    if (!entryType) return;

    setSavingLink(true);
    try {
      if (savedEntry) {
        await apiJson(`/api/library/entries/${savedEntry.id}`, { method: 'DELETE' });
        setSavedEntry(null);
        showToast({ kind: 'info', message: `Removed "${collectionTitle}" from your library.` });
      } else {
        const res = await apiJson<{ entry?: LibraryEntryDto }>('/api/library/entries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entryType,
            provider: source.provider,
            externalId: deriveExternalId(activeUrl, collection),
            title: collectionTitle.slice(0, 300),
            artist: (collection.artist || collection.tracks[0]?.artist || source.label).slice(0, 300),
            artworkUrl: collection.artworkUrl || mosaicCovers[0] || null,
            duration: collection.tracks.reduce((sum, track) => sum + (Number(track.duration) || 0), 0),
            releaseYear: collection.year ?? null,
            externalUrl: safeExternalUrl,
            metadataJson: {
              externalUrl: activeUrl,
              kind,
              sourceLabel: source.label,
            },
          }),
        });
        setSavedEntry(res?.entry ?? null);
        showToast({
          kind: 'success',
          message: `Saved "${collectionTitle}" to your library.`,
          action: { label: 'Open Library', to: '/library' },
        });
      }
    } catch (err) {
      showToast({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not update saved link.',
      });
    } finally {
      setSavingLink(false);
    }
  };

  const handlePlayLocalRow = (row: ResolvedRow) => {
    if (!row.localSong) return;
    if (currentSong?.id === row.localSong.id) {
      togglePlay();
      return;
    }
    const queue = availableLocalRows.map((entry) => toPlaybackSong(entry.localSong));
    const idx = availableLocalRows.findIndex((entry) => entry.localSong.id === row.localSong!.id);
    playSong(toPlaybackSong(row.localSong), queue, Math.max(0, idx));
  };

  return (
    <main className="flex w-full flex-col gap-6 pb-20" data-page="link">
      {!activeUrl ? (
        <div className="flex w-full flex-col gap-7">
          <header className="flex flex-col gap-1">
            <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">
              Import from a link
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white">Open a music link</h1>
            <p className="text-sm text-zinc-400">
              Bring a track, album, artist or playlist into your Yimzo catalogue.
            </p>
          </header>

          <section className="relative isolate overflow-hidden rounded-2xl border border-solid border-white/[0.09] bg-[#141619] p-6 sm:p-8">
            <div className="pointer-events-none absolute -right-16 -top-20 -z-10 size-64 rounded-full bg-[var(--yimzo-accent)]/[0.08] blur-3xl" />
            <div className="flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]">
                <Link2 size={21} />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-white">Paste a link</h2>
                <p className="text-xs text-zinc-500">Spotify, YouTube Music, Deezer or SoundCloud</p>
              </div>
            </div>
            <form onSubmit={submitUrlForm} className="mt-5 flex flex-col gap-2 sm:flex-row">
              <input
                value={inputUrl}
                onChange={(event) => setInputUrl(event.target.value)}
                placeholder="https://open.spotify.com/playlist/..."
                aria-label="Music URL"
                className="h-12 min-w-0 flex-1 rounded-xl border border-solid border-white/[0.1] bg-[#0c0e10] px-4 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]"
              />
              <button
                type="submit"
                disabled={!inputUrl.trim()}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-[#1a0d15] transition hover:brightness-110 disabled:opacity-40"
              >
                <Search size={16} />
                Open link
              </button>
            </form>
            {toast && (
              <p role="status" className="mt-3 text-xs text-rose-300">
                {toast.message}
              </p>
            )}
          </section>

          <section className="grid gap-4 md:grid-cols-3" aria-label="Supported link types">
            <IntroCard
              icon={Music2}
              title="Tracks and albums"
              body="Preview shared tracks, albums and their complete tracklists."
            />
            <IntroCard
              icon={Disc3}
              title="Artists and releases"
              body="Explore artist profiles, top songs and available releases."
            />
            <IntroCard
              icon={UserRound}
              title="Playlists"
              body="Check which tracks are already in your library and queue the rest."
            />
          </section>

          <section className="rounded-2xl border border-dashed border-white/[0.09] bg-[#121416]/60 p-5">
            <div className="flex items-center gap-3">
              <Sparkles size={18} className="shrink-0 text-[var(--yimzo-accent)]" />
              <div>
                <h2 className="text-sm font-semibold text-white">How link importing works</h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Paste any supported URL to inspect its tracklist, filter by server availability, save it to your library, or queue selected tracks for download.
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : loading ? (
        <LinkSkeleton />
      ) : error ? (
        <div className="flex w-full flex-col gap-6">
          <Link to="/search" className="inline-flex w-fit items-center gap-2 text-xs text-zinc-500 hover:text-white">
            <ArrowLeft size={14} />
            Back to search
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
                onClick={() => void resolveLink()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-bold text-[#1a0d15] transition hover:brightness-110"
              >
                <RefreshCw size={15} />
                Retry
              </button>
              <Link
                to="/link"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 px-4 text-sm font-semibold text-zinc-300 transition hover:bg-white/5 hover:text-white"
              >
                Open another link
              </Link>
            </div>
          </section>
        </div>
      ) : collection ? (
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
              <Link to="/search" className="inline-flex w-fit items-center gap-2 text-xs text-zinc-400 hover:text-white">
                <ArrowLeft size={14} />
                Back to search
              </Link>

              <div className="flex flex-col gap-6 md:flex-row md:items-end md:gap-8">
                <div className="size-48 shrink-0 self-center sm:size-56 md:self-auto lg:size-[232px]">
                  {collection.artworkUrl ? (
                    <SafeArtwork
                      src={collection.artworkUrl}
                      alt={collectionTitle}
                      kind={kind === 'artist' ? 'artist' : kind === 'playlist' ? 'playlist' : kind === 'track' ? 'song' : 'album'}
                      className={`size-full shadow-[0_24px_60px_rgba(0,0,0,0.45)] ${kind === 'artist' ? 'rounded-full' : 'rounded-[16px]'}`}
                      iconClassName="size-16 text-zinc-500"
                    />
                  ) : (
                    <CollectionMosaic covers={mosaicCovers} name={collectionTitle} kind={kind} />
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-3 max-md:items-center max-md:text-center">
                  <span className="text-[11px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">
                    {source.label} · {kindLabel(kind)}
                  </span>
                  <h1 className="line-clamp-2 break-words text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-5xl xl:text-[64px]">
                    {collectionTitle}
                  </h1>
                  {(collection.subtitle || subtitleParts.length > 0 || (collection.albums?.length ?? 0) > 0) && (
                    <p className="flex flex-col gap-1 text-[15px] text-zinc-300">
                      {collection.subtitle && <span className="line-clamp-2">{collection.subtitle}</span>}
                      {subtitleParts.length > 0 && (
                        <span className="tabular-nums text-zinc-400">{subtitleParts.join(' · ')}</span>
                      )}
                      {rows.length === 0 && (collection.albums?.length ?? 0) > 0 && (
                        <span className="tabular-nums text-zinc-400">
                          {collection.albums!.length} {collection.albums!.length === 1 ? 'release' : 'releases'}
                        </span>
                      )}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-2 max-md:justify-center">
                    {rows.length > 0 && (
                      <>
                        {newTracks.length > 0 ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void queueDownloads(newTracks)}
                            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-bold text-[#1a0d15] shadow-[0_10px_28px_rgba(244,114,182,0.22)] transition hover:brightness-110 disabled:opacity-50"
                          >
                            {submitting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                            {newTracks.length === rows.length
                              ? `Download all (${newTracks.length})`
                              : `Download new (${newTracks.length})`}
                          </button>
                        ) : (
                          <span className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)]/12 px-4 text-sm font-semibold text-[var(--yimzo-accent)]">
                            {allInLibrary ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
                            {allInLibrary ? 'All in library' : 'All queued or in library'}
                          </span>
                        )}

                        {newTracks.length > 0 && newTracks.length < rows.length && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void queueDownloads(rows.map((row) => row.track))}
                            className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/5 px-3.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 disabled:opacity-50"
                          >
                            Re-download all
                          </button>
                        )}
                      </>
                    )}

                    {kind === 'playlist' && rows.length > 0 && (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          title="Download every track tagged as one album named after this playlist"
                          onClick={() => void queueDownloads(rows.map((row) => row.track), { asAlbum: true })}
                          className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/5 px-3.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 disabled:opacity-50"
                        >
                          <Disc3 size={15} />
                          Download as album
                        </button>
                        <button
                          type="button"
                          disabled={savingPlaylist}
                          onClick={() => void handleSavePlaylist()}
                          className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-[var(--yimzo-accent)]/35 bg-[var(--yimzo-accent)]/10 px-3.5 text-sm font-semibold text-[var(--yimzo-accent)] transition hover:bg-[var(--yimzo-accent)]/20 disabled:opacity-50"
                        >
                          {savingPlaylist ? <Loader2 size={15} className="animate-spin" /> : <ListMusic size={15} />}
                          Save playlist
                        </button>
                      </>
                    )}

                    {saveable && (
                      <button
                        type="button"
                        disabled={savingLink}
                        aria-pressed={Boolean(savedEntry)}
                        onClick={() => void handleToggleSaved()}
                        className={`inline-flex h-10 items-center gap-2 rounded-xl border border-solid px-3.5 text-sm font-semibold transition disabled:opacity-50 ${
                          savedEntry
                            ? 'border-[var(--yimzo-accent)]/40 bg-[var(--yimzo-accent)]/12 text-[var(--yimzo-accent)]'
                            : 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10'
                        }`}
                      >
                        {savingLink ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Bookmark size={15} className={savedEntry ? 'fill-current' : ''} />
                        )}
                        {savedEntry ? 'Saved' : 'Save'}
                      </button>
                    )}

                    {(kind === 'playlist' || kind === 'artist') && (
                      <button
                        type="button"
                        onClick={() =>
                          showToast({
                            kind: 'info',
                            message: 'Automated watch schedules are managed from Monitor once backend watch syncing is enabled.',
                            action: { label: 'Open Monitor', to: '/monitor' },
                          })
                        }
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/5 px-3.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10"
                      >
                        <Radar size={15} />
                        {kind === 'artist' ? 'Watch artist' : 'Watch playlist'}
                      </button>
                    )}

                    {kind === 'artist' && (
                      <Link
                        to={`/link/top-songs?url=${encodeURIComponent(activeUrl)}`}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/5 px-3.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10"
                      >
                        <TrendingUp size={15} />
                        Top songs
                      </Link>
                    )}

                    {safeExternalUrl && (
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white"
                      >
                        <span className="max-sm:sr-only">{source.label}</span>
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
                      : 'border-white/[0.1] bg-[#141619] text-zinc-200'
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
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}

            {personalMix && (
              <p
                role="note"
                className="flex items-start gap-3 rounded-xl border border-solid border-amber-400/20 bg-amber-500/[0.06] px-4 py-3 text-[13px] text-zinc-300"
              >
                <AlertCircle size={18} className="mt-0.5 shrink-0 text-amber-400" />
                <span>
                  <span className="font-semibold text-white">Personalized Spotify mix: </span>
                  Spotify generates a different tracklist per listener, so Yimzo can only read the public signed-out version of this mix.
                </span>
              </p>
            )}

            {rows.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Filter link tracks">
                    {filterChips.map((chip) => {
                      const active = filter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFilter(chip.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[var(--yimzo-accent)] text-[#1a0d15]'
                              : 'border border-solid border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                          }`}
                        >
                          <span>{chip.label}</span>
                          <span className={`tabular-nums ${active ? 'text-[#1a0d15]/75' : 'text-zinc-500'}`}>
                            {chip.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {selected.size > 0 && (
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                      <span className="text-sm tabular-nums text-zinc-400">{selected.size} selected</span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void queueDownloads(selectedTracks)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#1a0d15] transition hover:brightness-110 disabled:opacity-50"
                      >
                        <Download size={13} />
                        Download selected
                      </button>
                      <button
                        type="button"
                        aria-label="Clear selection"
                        onClick={() => setSelected(new Set())}
                        className="grid size-8 place-items-center rounded-lg border border-solid border-white/[0.1] text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}
                </div>

                <ol className="-mx-2 flex flex-col sm:-mx-3">
                  {visibleRows.map((row) => {
                    const isChecked = selected.has(row.key);
                    const isCurrentLocal = Boolean(row.localSong && currentSong?.id === row.localSong.id);
                    const artistText = row.track.artists?.length
                      ? row.track.artists.join(', ')
                      : row.track.artist;
                    const primary = primaryArtist(row.track);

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
                          aria-label={`Select ${row.track.title}`}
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
                              aria-label={isCurrentLocal && isPlaying ? `Pause ${row.track.title}` : `Play ${row.track.title}`}
                              onClick={() => handlePlayLocalRow(row)}
                              className="grid size-7 place-items-center rounded-full text-zinc-300 transition hover:bg-white/[0.08] hover:text-[var(--yimzo-accent)]"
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
                          src={row.track.artworkUrl}
                          alt={row.track.title}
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
                            {row.track.title}
                          </p>
                          <p className="truncate text-[13px] text-zinc-400">{artistText}</p>
                        </div>

                        <span className="hidden w-[24%] truncate text-[13px] text-zinc-500 lg:block">
                          {row.track.album || ''}
                        </span>

                        <span className="hidden w-12 shrink-0 text-right text-[13px] tabular-nums text-zinc-500 sm:block">
                          {formatDuration(row.track.duration)}
                        </span>

                        <Link
                          to={`/similar?artist=${encodeURIComponent(primary)}&title=${encodeURIComponent(row.track.title)}`}
                          title="Find similar songs"
                          aria-label={`Find songs similar to ${row.track.title}`}
                          className="hidden size-8 shrink-0 place-items-center rounded-lg text-zinc-500 opacity-0 transition hover:bg-white/[0.06] hover:text-[var(--yimzo-accent)] focus:opacity-100 group-hover:opacity-100 md:grid"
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
                              onClick={() => void queueDownloads([row.track], { rowKey: row.key })}
                              className="inline-flex items-center gap-1 rounded-full border border-solid border-white/[0.12] bg-white/[0.03] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:border-[var(--yimzo-accent)]/40 hover:bg-[var(--yimzo-accent)]/12 hover:text-[var(--yimzo-accent)] disabled:opacity-50"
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

                {visibleRows.length === 0 && (
                  <p className="py-10 text-center text-sm text-zinc-500">
                    No tracks match this filter.
                  </p>
                )}

                {collection.hasMore && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void loadMoreTracks()}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/[0.1] bg-[#141619] px-5 text-sm font-semibold text-zinc-200 transition hover:bg-white/[0.06] disabled:opacity-50"
                    >
                      {loadingMore && <Loader2 size={15} className="animate-spin" />}
                      Load more tracks
                    </button>
                  </div>
                )}
              </>
            ) : collection.albums && collection.albums.length > 0 ? (
              <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                {collection.albums.map((release) => (
                  <Link
                    key={release.id || release.url}
                    to={`/link?url=${encodeURIComponent(release.url)}`}
                    className="group flex flex-col gap-2.5"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-[12px] bg-[#141619]">
                      <SafeArtwork
                        src={release.artworkUrl}
                        alt={release.title}
                        kind="album"
                        className="size-full transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white group-hover:text-[var(--yimzo-accent)]">
                        {release.title}
                      </p>
                      <p className="truncate text-xs text-zinc-500">
                        {[release.year, release.kind || release.artist].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <section className="flex flex-col items-center justify-center rounded-2xl border border-solid border-white/[0.08] bg-[#141619] px-6 py-16 text-center">
                <Search size={28} className="text-zinc-500" />
                <h2 className="mt-4 text-base font-semibold text-white">No tracks found for this link</h2>
                <p className="mt-1.5 max-w-md text-xs leading-5 text-zinc-500">
                  {kind === 'artist'
                    ? 'Open Top songs to browse popular tracks from this artist.'
                    : 'The source did not return any playable or downloadable tracks for this URL.'}
                </p>
                {kind === 'artist' && (
                  <Link
                    to={`/link/top-songs?url=${encodeURIComponent(activeUrl)}`}
                    className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-bold text-[#1a0d15]"
                  >
                    <TrendingUp size={15} />
                    Top songs
                  </Link>
                )}
              </section>
            )}
          </div>
        </>
      ) : null}
    </main>
  );
}
