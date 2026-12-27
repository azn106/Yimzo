import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Disc3,
  Download,
  FileMusic,
  Headphones,
  Link2,
  ListMusic,
  Music2,
  Play,
  Radio,
  Search,
  X,
  Youtube,
} from 'lucide-react';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';
import {
  CoverArt,
  MediaTile,
  UiButton,
  UiEqBars,
  UiSkeleton,
} from '../components/downtify';

type LibrarySummary = {
  totalSongs: number;
  totalArtists: number;
  totalAlbums: number;
  totalPlaylists: number;
  totalFileSizeBytes: number;
  totalFavorites: number;
  recentAlbums: AlbumDto[];
};

type AlbumDto = {
  id: number;
  artistId: number;
  artistName: string;
  title: string;
  year: number | null;
  artworkUrl: string | null;
  songCount: number;
};

type PlaylistDto = {
  id: number;
  name: string;
  description: string | null;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  coverUrl: string | null;
  songCount: number;
  shared: boolean;
  isOwner: boolean;
  canEdit: boolean;
  permission: 'owner' | 'edit' | 'view';
};

type SongDto = {
  id: number;
  artist: string;
  artists: Array<{ id: number; name: string }>;
  albumId: number | null;
  album: string | null;
  title: string;
  duration: number;
  variant: 'original' | 'instrumental' | 'vocal';
  hasOriginal: boolean;
  hasInstrumental: boolean;
  hasVocal: boolean;
  artworkUrl: string | null;
  genre: string | null;
};

type ListenEventDto = {
  id: string;
  songId: number | null;
  title: string;
  artist: string;
  album: string | null;
  durationSeconds: number;
  playedAt: string;
};

type CompatibleQueueEntry = {
  song: {
    song_id: string;
    title: string;
    artist: string;
    album: string;
    url: string;
  };
  status: 'queued' | 'downloading' | 'done' | 'error';
  progress: number;
  message: string;
  position: number;
  download_job_id: string;
};

type ShortcutEntry = {
  id: string;
  title: string;
  subtitle: string;
  cover: string | null;
  kind: 'song' | 'history' | 'playlist';
  playing?: boolean;
  onOpen: () => void;
  onPlay?: () => void;
};

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', signal });
  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }
  return response.json() as Promise<T>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** unitIndex;
  return `${value.toLocaleString(undefined, { maximumFractionDigits: unitIndex === 0 ? 0 : 1 })} ${units[unitIndex]}`;
}

function toPlaybackSong(song: SongDto): PlaybackSong {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    artists: song.artists,
    album: song.album ?? undefined,
    albumId: song.albumId,
    duration: song.duration,
    genre: song.genre,
    hasArtwork: Boolean(song.artworkUrl),
    hasInstrumental: song.hasInstrumental,
    hasVocal: song.hasVocal,
    variant: song.variant,
  };
}

function HomeShortcutCard({ entry }: { entry: ShortcutEntry }) {
  return (
    <div className="group relative min-w-0 overflow-hidden rounded-[12px] bg-[var(--c-surface-2,#1a1b1f)]">
      <button
        type="button"
        onClick={entry.onOpen}
        className="flex h-16 w-full min-w-0 items-center gap-2.5 pr-3 text-left transition-colors hover:bg-[var(--c-line-2,#1f2025)]"
      >
        <CoverArt
          src={entry.cover}
          name={entry.title}
          alt={entry.title}
          kind={entry.kind === 'playlist' ? 'playlist' : 'song'}
          roundedClass="rounded-none"
          letterSize={16}
          iconSize={20}
          className="size-14 shrink-0"
        />
        <span className={`flex min-w-0 flex-1 flex-col ${entry.onPlay ? 'pr-7' : ''}`}>
          <span className="truncate text-[13px] font-semibold text-[var(--c-text,#ecedef)]" title={entry.title}>
            {entry.title}
          </span>
          <span className="truncate text-xs text-[var(--c-muted,#8b8f98)]">
            {entry.subtitle}
          </span>
        </span>
        {entry.playing && <UiEqBars size={12} />}
      </button>
      {entry.onPlay && (
        <button
          type="button"
          onClick={entry.onPlay}
          aria-label={`Play ${entry.title}`}
          className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--c-text-3,#b5b8bf)] transition hover:bg-white/10 hover:text-[var(--yimzo-accent,#F472B6)]"
        >
          <Play size={14} className="ml-0.5 fill-current" />
        </button>
      )}
    </div>
  );
}

function HomeShelf({
  title,
  kind,
  entries,
}: {
  title: string;
  kind: 'recent' | 'favorites';
  entries: ShortcutEntry[];
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section
      data-home-shelf={kind}
      className="flex min-w-0 flex-col gap-4 rounded-[18px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-4 sm:p-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-display text-lg font-semibold text-[var(--c-text,#ecedef)]">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="shrink-0 text-[13px] font-semibold text-[var(--yimzo-accent,#F472B6)] transition-colors hover:brightness-110"
        >
          See all
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3" data-home-preview>
        {entries.slice(0, 6).map((entry) => (
          <HomeShortcutCard key={entry.id} entry={entry} />
        ))}
      </div>

      {expanded && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setExpanded(false);
          }}
        >
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col gap-4 overflow-hidden rounded-[18px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface,#141518)] p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">
                {title}
              </h3>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label={`Close ${title}`}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {entries.map((entry) => (
                <HomeShortcutCard
                  key={entry.id}
                  entry={{
                    ...entry,
                    onOpen: () => {
                      setExpanded(false);
                      entry.onOpen();
                    },
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Official Downtify `views/HomeView.vue` parity page with Yimzo pink accent & karaoke/stem onboarding.
 */
export default function DowntifyHome() {
  const [text, setText] = useState('');
  const [showImportHint, setShowImportHint] = useState(false);
  const [summary, setSummary] = useState<LibrarySummary | null>(null);
  const [albums, setAlbums] = useState<AlbumDto[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistDto[]>([]);
  const [favorites, setFavorites] = useState<SongDto[]>([]);
  const [recent, setRecent] = useState<ListenEventDto[]>([]);
  const [jobs, setJobs] = useState<
    Array<{ id: string; query: string; status: string; progress: number }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();
  const playback = usePlayback();

  const loadHome = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError('');
    const results = await Promise.allSettled([
      fetchJson<LibrarySummary>('/api/library/summary', signal),
      fetchJson<{ playlists: PlaylistDto[] }>('/api/playlists', signal),
      fetchJson<{ items: SongDto[] }>('/api/songs?favoritesOnly=true&limit=12&sort=recent&order=desc', signal),
      fetchJson<{ items: ListenEventDto[] }>('/api/stats/listens?limit=12', signal),
      fetchJson<CompatibleQueueEntry[]>('/api/queue', signal),
    ]);
    if (signal?.aborted) return;

    const failures: string[] = [];
    const [summaryResult, playlistsResult, favoritesResult, recentResult, jobsResult] = results;

    if (summaryResult.status === 'fulfilled' && summaryResult.value && typeof summaryResult.value === 'object') {
      setSummary(summaryResult.value);
      setAlbums(Array.isArray(summaryResult.value.recentAlbums) ? summaryResult.value.recentAlbums : []);
    } else failures.push('library summary');

    if (playlistsResult.status === 'fulfilled' && Array.isArray(playlistsResult.value?.playlists)) {
      setPlaylists(
        [...playlistsResult.value.playlists].sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
        ),
      );
    } else failures.push('playlists');

    if (favoritesResult.status === 'fulfilled' && Array.isArray(favoritesResult.value?.items)) {
      setFavorites(favoritesResult.value.items);
    } else failures.push('favourites');

    if (recentResult.status === 'fulfilled' && Array.isArray(recentResult.value?.items)) {
      setRecent(recentResult.value.items);
    } else failures.push('listening history');

    if (jobsResult.status === 'fulfilled' && Array.isArray(jobsResult.value)) {
      setJobs(
        jobsResult.value
          .filter((entry): entry is CompatibleQueueEntry => Boolean(entry && entry.song))
          .map((entry) => ({
            id: entry.song.song_id,
            query: [entry.song.title, entry.song.artist].filter(Boolean).join(' — '),
            status:
              entry.status === 'done'
                ? 'completed'
                : entry.status === 'error'
                  ? 'failed'
                  : entry.status,
            progress: entry.status === 'done' ? 100 : entry.progress,
          })),
      );
    } else failures.push('downloads');

    setLoadError(
      failures.length === 5 ? 'Home data could not be loaded. Check your connection and try again.' : '',
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHome(controller.signal);
    return () => controller.abort();
  }, [loadHome]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    return hour < 5
      ? 'Good night'
      : hour < 12
        ? 'Good morning'
        : hour < 18
          ? 'Good afternoon'
          : 'Good evening';
  }, []);

  const isLinkInput = /^(https?:\/\/)?(open\.spotify\.com|music\.youtube\.com|deezer\.com|soundcloud\.com)/i.test(
    text.trim(),
  );

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = text.trim();
    if (!q) return;
    navigate(isLinkInput ? `/link?url=${encodeURIComponent(q)}` : `/search/${encodeURIComponent(q)}`);
  };

  const activeJobs = useMemo(
    () =>
      jobs.filter((job) =>
        ['queued', 'downloading', 'processing', 'cancelling'].includes(job.status.toLowerCase()),
      ),
    [jobs],
  );

  useEffect(() => {
    if (activeJobs.length === 0) return;
    let disposed = false;
    const refreshQueue = async () => {
      try {
        const queue = await fetchJson<CompatibleQueueEntry[]>('/api/queue');
        if (disposed || !Array.isArray(queue)) return;
        setJobs(
          queue
            .filter((entry): entry is CompatibleQueueEntry => Boolean(entry && entry.song))
            .map((entry) => ({
              id: entry.song.song_id,
              query: [entry.song.title, entry.song.artist].filter(Boolean).join(' — '),
              status:
                entry.status === 'done'
                  ? 'completed'
                  : entry.status === 'error'
                    ? 'failed'
                    : entry.status,
              progress: entry.status === 'done' ? 100 : entry.progress,
            })),
        );
      } catch {
        // Keep last progress snapshot.
      }
    };
    const timer = window.setInterval(() => void refreshQueue(), 3000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activeJobs.length]);

  const playAlbum = useCallback(
    async (album: AlbumDto) => {
      try {
        const detail = await fetchJson<{ album: AlbumDto; songs: SongDto[] }>(`/api/albums/${album.id}`);
        const queue = (detail.songs || []).map(toPlaybackSong);
        if (queue.length > 0) {
          playback.playSong(queue[0], queue, 0);
        }
      } catch {
        setLoadError('Unable to play album right now.');
      }
    },
    [playback],
  );

  const openAlbum = useCallback(
    async (album: AlbumDto) => {
      try {
        const detail = await fetchJson<{ album: AlbumDto; songs: SongDto[] }>(`/api/albums/${album.id}`);
        const params = new URLSearchParams({
          artist: detail.album.artistName,
          title: detail.album.title,
        });
        navigate(`/library/album?${params.toString()}`, {
          state: { album: detail.album, tracks: detail.songs },
        });
      } catch {
        navigate(`/library/albums`);
      }
    },
    [navigate],
  );

  const playPlaylist = useCallback(
    async (playlist: PlaylistDto) => {
      try {
        const detail = await fetchJson<{ songs: SongDto[] }>(`/api/playlists/${playlist.id}`);
        const queue = (detail.songs || []).map(toPlaybackSong);
        if (queue.length > 0) {
          playback.playSong(queue[0], queue, 0);
        }
      } catch {
        setLoadError('Unable to play playlist right now.');
      }
    },
    [playback],
  );

  const openPlaylist = useCallback(
    async (playlist: PlaylistDto) => {
      navigate(`/playlist/${playlist.id}`);
    },
    [navigate],
  );

  const playRecentEvent = useCallback(
    async (event: ListenEventDto) => {
      if (event.songId == null) return;
      try {
        const response = await fetchJson<{ song: SongDto }>(`/api/songs/${event.songId}`);
        const song = toPlaybackSong(response.song);
        playback.playSong(song, [song], 0);
      } catch {
        setLoadError('That recently played song is no longer available in the library.');
      }
    },
    [playback],
  );

  const jumpBackInEntries: ShortcutEntry[] = useMemo(
    () =>
      recent.map((event) => ({
        id: `hist-${event.id}`,
        title: event.title,
        subtitle: event.artist || 'Recently played',
        cover: event.songId ? `/api/songs/${event.songId}/artwork` : null,
        kind: 'history',
        playing: playback.currentSong?.id === event.songId && playback.isPlaying,
        onOpen: () => void playRecentEvent(event),
        onPlay: event.songId != null ? () => void playRecentEvent(event) : undefined,
      })),
    [playback.currentSong?.id, playback.isPlaying, playRecentEvent, recent],
  );

  const favoriteEntries: ShortcutEntry[] = useMemo(() => {
    const queue = favorites.map(toPlaybackSong);
    return favorites.map((song, idx) => ({
      id: `fav-${song.id}`,
      title: song.title,
      subtitle: song.artist || 'Track',
      cover: song.artworkUrl,
      kind: 'song',
      playing: playback.currentSong?.id === song.id && playback.isPlaying,
      onOpen: () => playback.playSong(toPlaybackSong(song), queue, idx),
      onPlay: () => playback.playSong(toPlaybackSong(song), queue, idx),
    }));
  }, [favorites, playback]);

  const stats = [
    { label: 'Tracks', value: summary?.totalSongs },
    { label: 'Albums', value: summary?.totalAlbums },
    { label: 'Artists', value: summary?.totalArtists },
    {
      label: 'Size',
      value: summary ? formatBytes(summary.totalFileSizeBytes) : undefined,
    },
  ];

  const onboarding = [
    {
      title: 'Find music',
      body: 'Search the catalogue or paste any Spotify, YouTube Music, Deezer, or SoundCloud link.',
    },
    {
      title: 'Build your library',
      body: 'Bring tracks, albums, and playlists together across devices.',
    },
    {
      title: 'Listen your way',
      body: 'Play originals, switch to instrumental/vocal stems, and follow synced lyrics.',
    },
  ];

  return (
    <div className="flex flex-col gap-10 pb-8" data-page="home">
      {/* Hero: paste or search + Library summary card */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="relative flex flex-col gap-5 overflow-hidden rounded-[18px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-6 sm:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-[var(--yimzo-accent,#F472B6)]/10 blur-3xl"
          />
          <div className="relative flex flex-col gap-1.5">
            <h1 className="text-display text-3xl font-bold text-[var(--c-text,#ecedef)] sm:text-[32px]">
              {greeting}.
            </h1>
            <p className="text-[15px] text-[var(--c-muted,#8b8f98)]">
              Your music, all in one place. Search for music or paste a link to get started.
            </p>
          </div>
          <form onSubmit={submit} className="relative flex flex-col gap-2 sm:flex-row">
            <label
              className={`flex h-14 min-w-0 flex-none items-center gap-3 rounded-[14px] border border-solid bg-[var(--c-bg,#0b0c0e)] px-4 transition-colors focus-within:border-[var(--yimzo-accent,#F472B6)] sm:flex-1 ${
                isLinkInput
                  ? 'border-[var(--yimzo-accent,#F472B6)]/60'
                  : 'border-[var(--c-line-3,#26272c)]'
              }`}
            >
              <span
                className={
                  isLinkInput
                    ? 'text-[var(--yimzo-accent,#F472B6)]'
                    : 'text-[var(--c-faint,#5d616a)]'
                }
              >
                {isLinkInput ? <Link2 size={20} /> : <Search size={20} />}
              </span>
              <span className="sr-only">Search or paste music link</span>
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                type="text"
                enterKeyHint="go"
                autoComplete="off"
                placeholder="Search music or paste a link…"
                className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-[var(--c-text,#ecedef)] outline-none placeholder:text-[var(--c-faint,#5d616a)]"
              />
            </label>
            <UiButton
              type="submit"
              variant="primary"
              size="lg"
              disabled={!text.trim()}
              icon={isLinkInput ? <Download size={17} /> : <Search size={17} />}
              className="!h-14 sm:!px-6"
            >
              {isLinkInput ? 'Get it' : 'Search'}
            </UiButton>
          </form>

          {loadError && (
            <p className="relative -mt-2 text-[13px] text-rose-400" role="alert">
              {loadError}
            </p>
          )}

          <div className="relative flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--c-faint,#5d616a)]">
            <span className="flex items-center gap-1.5">
              <Music2 size={14} className="text-[#1ed760]" />
              Spotify
            </span>
            <span className="flex items-center gap-1.5">
              <Youtube size={14} className="text-[#ff4e45]" />
              YouTube Music
            </span>
            <span className="flex items-center gap-1.5">
              <Radio size={14} className="text-[#a238ff]" />
              Deezer
            </span>
            <span className="flex items-center gap-1.5">
              <Headphones size={14} className="text-[#ff7700]" />
              SoundCloud
            </span>
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="flex items-center gap-1.5 transition-colors hover:text-[var(--c-text,#ecedef)]"
            >
              <FileMusic size={14} />
              Import CSV
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={() => setShowImportHint(true)}
            />
          </div>
          {showImportHint && (
            <p role="status" className="text-xs text-[var(--c-muted,#8b8f98)]">
              Paste a Spotify, YouTube Music, Deezer, or SoundCloud link above or visit Playlists to import local playlists.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-[18px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[var(--c-text,#ecedef)]">
              {activeJobs.length ? 'Downloading' : 'Your library'}
            </h2>
            <Link
              to={activeJobs.length ? '/queue' : '/library'}
              className="text-[13px] font-semibold text-[var(--yimzo-accent,#F472B6)] transition-colors hover:brightness-110"
            >
              {activeJobs.length ? 'Open queue' : 'Open library'}
            </Link>
          </div>

          {activeJobs.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {activeJobs.slice(0, 3).map((job) => (
                <li key={job.id} className="flex items-center gap-3">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-[8px] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--yimzo-accent,#F472B6)]">
                    <Disc3 size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold text-[var(--c-text,#ecedef)]">
                        {job.query}
                      </span>
                      <span className="tabular-nums shrink-0 text-[11px] text-[var(--c-muted,#8b8f98)]">
                        {job.progress}%
                      </span>
                    </div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[var(--yimzo-accent,#F472B6)] transition-[width]"
                        style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <dl className="grid grid-cols-2 gap-4">
              {stats.map((stat) => (
                <div key={stat.label} className="flex flex-col gap-0.5">
                  <dt className="text-xs text-[var(--c-muted,#8b8f98)]">{stat.label}</dt>
                  <dd className="text-display tabular text-2xl font-semibold text-[var(--c-text,#ecedef)]">
                    {loading || stat.value === undefined ? (
                      <UiSkeleton className="mt-1 h-7 w-16" />
                    ) : typeof stat.value === 'number' ? (
                      stat.value.toLocaleString()
                    ) : (
                      stat.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>

      {/* Personal shortcuts */}
      {!loading && (jumpBackInEntries.length > 0 || favoriteEntries.length > 0) && (
        <div
          className={`grid gap-5 ${
            jumpBackInEntries.length > 0 && favoriteEntries.length > 0 ? 'lg:grid-cols-2' : ''
          }`}
          data-home-access
        >
          {jumpBackInEntries.length > 0 && (
            <HomeShelf title="Jump back in" kind="recent" entries={jumpBackInEntries} />
          )}
          {favoriteEntries.length > 0 && (
            <HomeShelf title="Your favourites" kind="favorites" entries={favoriteEntries} />
          )}
        </div>
      )}

      {/* Library skeleton state while loading */}
      {loading && (
        <section className="flex flex-col gap-4" aria-busy="true">
          <UiSkeleton className="h-7 w-48" />
          <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={`flex flex-col gap-2.5 ${i >= 4 ? 'max-sm:hidden' : ''}`}>
                <UiSkeleton className="aspect-square w-full !rounded-[12px]" />
                <UiSkeleton className="h-4 w-3/4" />
                <UiSkeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recently added albums using Downtify MediaTile */}
      {!loading && albums.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">
              Recently added
            </h2>
            <Link
              to="/library/albums"
              className="text-[13px] font-semibold text-[var(--c-muted,#8b8f98)] transition-colors hover:text-[var(--c-text,#ecedef)]"
            >
              See all
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
            {albums.slice(0, 6).map((album) => (
              <MediaTile
                key={album.id}
                onOpen={() => void openAlbum(album)}
                title={album.title}
                subtitle={[album.artistName, album.year].filter(Boolean).join(' · ')}
                cover={album.artworkUrl}
                name={album.title}
                kind="album"
                playable
                onPlay={() => void playAlbum(album)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Playlists using Downtify MediaTile */}
      {!loading && playlists.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">
              Playlists
            </h2>
            <Link
              to="/library/playlists"
              className="text-[13px] font-semibold text-[var(--c-muted,#8b8f98)] transition-colors hover:text-[var(--c-text,#ecedef)]"
            >
              See all
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
            {playlists.slice(0, 6).map((playlist) => (
              <MediaTile
                key={playlist.id}
                onOpen={() => void openPlaylist(playlist)}
                title={playlist.name}
                subtitle={`${playlist.songCount} ${playlist.songCount === 1 ? 'track' : 'tracks'}`}
                cover={playlist.coverUrl}
                name={playlist.name}
                kind="playlist"
                playable={playlist.songCount > 0}
                onPlay={() => void playPlaylist(playlist)}
              />
            ))}
          </div>
        </section>
      )}

      {/* First run onboarding */}
      {!loading && summary?.totalSongs === 0 && (
        <section className="grid gap-4 md:grid-cols-3">
          {onboarding.map((step, index) => (
            <div
              key={step.title}
              className="flex flex-col gap-2 rounded-[18px] border border-dashed border-[var(--c-line-3,#26272c)] p-5"
            >
              <span className="text-display tabular text-sm font-semibold text-[var(--yimzo-accent,#F472B6)]">
                0{index + 1}
              </span>
              <p className="text-[15px] font-semibold text-[var(--c-text,#ecedef)]">
                {step.title}
              </p>
              <p className="text-[13px] text-pretty text-[var(--c-muted,#8b8f98)]">
                {step.body}
              </p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
