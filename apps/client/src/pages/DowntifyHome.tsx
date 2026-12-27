import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Clock3,
  Disc3,
  Download,
  FileMusic,
  Headphones,
  Library,
  Link2,
  ListMusic,
  Music2,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Youtube,
  type LucideIcon,
} from 'lucide-react';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';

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

type DownloadJobDto = {
  id: string;
  query: string;
  status: string;
  progress: number;
  errorMessage: string | null;
  createdAt: string;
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

type HomeEntry = {
  id: string | number;
  title: string;
  subtitle: string;
  image: string | null;
  kind: 'album' | 'playlist' | 'song' | 'history';
  data: AlbumDto | PlaylistDto | SongDto | ListenEventDto;
};

type ShelfProps = {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  entries: HomeEntry[];
  loading: boolean;
  action?: () => void;
  onSelect: (entry: HomeEntry) => void;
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

function Shelf({ title, subtitle, icon: Icon, entries, loading, action, onSelect }: ShelfProps) {
  return (
    <section className="flex flex-col gap-4" aria-label={title} aria-busy={loading}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-white">{title}</h2>
          <p className="mt-1 text-xs text-zinc-500">{subtitle}</p>
        </div>
        {action && (
          <button type="button" onClick={action} className="inline-flex items-center text-xs font-semibold text-[var(--yimzo-accent)] transition-colors hover:text-white">
            See all <ArrowUpRight className="ml-1 size-3" />
          </button>
        )}
      </div>
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="min-w-0 rounded-xl border border-white/[0.06] bg-[#121416]/70 p-2.5">
              <div className="aspect-square animate-pulse rounded-lg bg-white/[0.05]" />
              <div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-white/[0.08]" />
              <div className="mt-2 h-2.5 w-1/2 animate-pulse rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>
      ) : entries.length > 0 ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
          {entries.slice(0, 6).map((entry) => (
            <button
              key={String(entry.id)}
              type="button"
              onClick={() => onSelect(entry)}
              className="min-w-0 rounded-xl border border-white/[0.06] bg-[#121416]/70 p-2.5 text-left transition-colors hover:border-[var(--yimzo-accent)]/40"
            >
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-white/[0.035]">
                {entry.image ? (
                  <img src={entry.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <Icon className="size-7 text-zinc-700" />
                )}
              </div>
              <p className="mt-3 truncate text-sm font-medium text-zinc-200">{entry.title}</p>
              <p className="mt-1 truncate text-xs text-zinc-500">{entry.subtitle || ' '}</p>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export default function DowntifyHome() {
  const [text, setText] = useState('');
  const [showImportHint, setShowImportHint] = useState(false);
  const [summary, setSummary] = useState<LibrarySummary | null>(null);
  const [albums, setAlbums] = useState<AlbumDto[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistDto[]>([]);
  const [favorites, setFavorites] = useState<SongDto[]>([]);
  const [recent, setRecent] = useState<ListenEventDto[]>([]);
  const [jobs, setJobs] = useState<DownloadJobDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();
  const playback = usePlayback();

  const loadHome = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError('');
    const results = await Promise.allSettled([
      fetchJson<LibrarySummary>('/api/library/summary', signal),
      fetchJson<{ playlists: PlaylistDto[] }>('/api/playlists', signal),
      fetchJson<{ items: SongDto[] }>('/api/songs?favoritesOnly=true&limit=6&sort=recent&order=desc', signal),
      fetchJson<{ items: ListenEventDto[] }>('/api/stats/listens?limit=6', signal),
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
      setPlaylists([...playlistsResult.value.playlists].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    } else failures.push('playlists');
    if (favoritesResult.status === 'fulfilled' && Array.isArray(favoritesResult.value?.items)) {
      setFavorites(favoritesResult.value.items);
    } else failures.push('favourites');
    if (recentResult.status === 'fulfilled' && Array.isArray(recentResult.value?.items)) {
      setRecent(recentResult.value.items);
    } else failures.push('listening history');
    if (jobsResult.status === 'fulfilled' && Array.isArray(jobsResult.value)) {
      setJobs(jobsResult.value
        .filter((entry): entry is CompatibleQueueEntry => Boolean(entry && entry.song))
        .map((entry) => ({
          id: entry.song.song_id,
          query: [entry.song.title, entry.song.artist].filter(Boolean).join(' — '),
          status: entry.status === 'done' ? 'completed' : entry.status === 'error' ? 'failed' : entry.status,
          progress: entry.status === 'done' ? 100 : entry.progress,
          errorMessage: entry.message || null,
          createdAt: '',
        })));
    } else failures.push('downloads');

    setLoadError(failures.length === 5
      ? 'Home data could not be loaded. Check your connection and try again.'
      : failures.length > 0
        ? 'Some Home data could not be loaded: ' + failures.join(', ') + '.'
        : '');
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHome(controller.signal);
    return () => controller.abort();
  }, [loadHome]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }, []);

  const link = /^(https?:\/\/)?(open\.spotify\.com|music\.youtube\.com|deezer\.com|soundcloud\.com)/i.test(text.trim());
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!text.trim()) return;
    navigate(link ? '/link?url=' + encodeURIComponent(text.trim()) : '/search/' + encodeURIComponent(text.trim()));
  };

  const activeJobs = useMemo(
    () => jobs.filter((job) => ['queued', 'downloading', 'processing', 'cancelling'].includes(job.status.toLowerCase())),
    [jobs],
  );

  useEffect(() => {
    if (activeJobs.length === 0) return;
    let disposed = false;
    const refreshQueue = async () => {
      try {
        const queue = await fetchJson<CompatibleQueueEntry[]>('/api/queue');
        if (disposed || !Array.isArray(queue)) return;
        setJobs(queue
          .filter((entry): entry is CompatibleQueueEntry => Boolean(entry && entry.song))
          .map((entry) => ({
            id: entry.song.song_id,
            query: [entry.song.title, entry.song.artist].filter(Boolean).join(' — '),
            status: entry.status === 'done' ? 'completed' : entry.status === 'error' ? 'failed' : entry.status,
            progress: entry.status === 'done' ? 100 : entry.progress,
            errorMessage: entry.message || null,
            createdAt: '',
          })));
      } catch {
        // Keep the last successful progress snapshot; Home's main refresh
        // already surfaces initial queue-load failures to the user.
      }
    };
    const timer = window.setInterval(() => void refreshQueue(), 3000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activeJobs.length]);

  const favoriteEntries: HomeEntry[] = favorites.map((song) => ({
    id: song.id,
    title: song.title,
    subtitle: song.artist,
    image: song.artworkUrl,
    kind: 'song',
    data: song,
  }));
  const recentEntries: HomeEntry[] = recent.map((event) => ({
    id: event.id,
    title: event.title,
    subtitle: event.artist,
    image: null,
    kind: 'history',
    data: event,
  }));
  const albumEntries: HomeEntry[] = albums.map((album) => ({
    id: album.id,
    title: album.title,
    subtitle: [album.artistName, album.year].filter(Boolean).join(' · '),
    image: album.artworkUrl,
    kind: 'album',
    data: album,
  }));
  const playlistEntries: HomeEntry[] = playlists.slice(0, 6).map((playlist) => ({
    id: playlist.id,
    title: playlist.name,
    subtitle: `${playlist.songCount} ${playlist.songCount === 1 ? 'track' : 'tracks'}`,
    image: playlist.coverUrl,
    kind: 'playlist',
    data: playlist,
  }));

  const selectEntry = useCallback(async (entry: HomeEntry) => {
    if (entry.kind === 'song') {
      const song = entry.data as SongDto;
      const queue = favorites.map(toPlaybackSong);
      const index = queue.findIndex((item) => item.id === song.id);
      playback.playSong(toPlaybackSong(song), queue, Math.max(index, 0));
      return;
    }
    if (entry.kind === 'history') {
      const event = entry.data as ListenEventDto;
      if (event.songId === null) return;
      try {
        const response = await fetchJson<{ song: SongDto }>(`/api/songs/${event.songId}`);
        playback.playSong(toPlaybackSong(response.song), [toPlaybackSong(response.song)], 0);
      } catch {
        setLoadError('That recently played song is no longer available in the library.');
      }
      return;
    }
    if (entry.kind === 'album') {
      const album = entry.data as AlbumDto;
      try {
        const detail = await fetchJson<{ album: AlbumDto; songs: SongDto[] }>(`/api/albums/${album.id}`);
        const params = new URLSearchParams({ artist: detail.album.artistName, title: detail.album.title });
        navigate('/library/album?' + params.toString(), {
          state: { album: detail.album, tracks: detail.songs },
        });
      } catch {
        setLoadError('That album could not be opened. Refresh Home and try again.');
      }
      return;
    }
    const playlist = entry.data as PlaylistDto;
    try {
      const detail = await fetchJson<{
        playlist: {
          id: number;
          name: string;
          description: string | null;
          isPublic: boolean;
          coverUrl: string | null;
          isOwner: boolean;
          canEdit: boolean;
          permission: 'owner' | 'edit' | 'view';
        };
        songs: SongDto[];
      }>(`/api/playlists/${playlist.id}`);
      navigate('/playlist/' + playlist.id, {
        state: {
          playlist: {
            ...detail.playlist,
            title: detail.playlist.name,
            cover: detail.playlist.coverUrl,
            tracks: detail.songs.map((song) => ({
              id: song.id,
              title: song.title,
              artist: song.artist,
              artists: song.artists.map((artist) => artist.name),
              album: song.album ?? undefined,
              artworkUrl: song.artworkUrl ?? undefined,
              duration: song.duration,
              available: song.hasOriginal || song.hasInstrumental || song.hasVocal,
            })),
            mine: detail.playlist.isOwner,
            visibility: detail.playlist.isPublic ? 'public' : 'private',
          },
        },
      });
    } catch {
      setLoadError('That playlist could not be opened. Refresh Home and try again.');
    }
  }, [favorites, navigate, playback]);

  const stats = [
    { label: 'Tracks', icon: Music2, value: summary?.totalSongs },
    { label: 'Albums', icon: Disc3, value: summary?.totalAlbums },
    { label: 'Artists', icon: Headphones, value: summary?.totalArtists },
    { label: 'Size', icon: Library, value: summary ? formatBytes(summary.totalFileSizeBytes) : undefined },
  ];

  return (
    <main className="mx-auto flex max-w-[1680px] flex-col gap-10 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="home">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="relative isolate flex flex-col gap-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] p-6 sm:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-72 rounded-full bg-[var(--yimzo-accent)]/[0.1] blur-3xl" />
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-[32px]">{greeting}.</h1>
            <p className="mt-2 text-[15px] text-zinc-400">Your music, all in one place. Search for music or paste a link to get started.</p>
          </div>
          <form onSubmit={submit} className="relative flex flex-col gap-2 sm:flex-row">
            <label className={'flex h-14 min-w-0 flex-1 items-center gap-3 rounded-[14px] border bg-[#0d0f11] px-4 transition-colors focus-within:border-[var(--yimzo-accent)] ' + (link ? 'border-[var(--yimzo-accent)]/60' : 'border-white/[0.09]')}>
              <span className={link ? 'text-[var(--yimzo-accent)]' : 'text-zinc-500'}>{link ? <Link2 size={20} /> : <Search size={20} />}</span>
              <span className="sr-only">Search or paste music link</span>
              <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Search songs, artists, albums or paste a link…" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />
            </label>
            <button type="submit" disabled={!text.trim()} className="inline-flex h-14 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
              {link ? <Download size={17} /> : <Search size={17} />}{link ? 'Open link' : 'Search'}
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5"><Music2 size={14} />Spotify</span>
            <span className="flex items-center gap-1.5"><Youtube size={14} />YouTube Music</span>
            <span className="flex items-center gap-1.5"><Radio size={14} />Deezer</span>
            <span className="flex items-center gap-1.5"><Headphones size={14} />SoundCloud</span>
            <button type="button" onClick={() => setShowImportHint(true)} className="flex items-center gap-1.5 transition-colors hover:text-white">
              <FileMusic size={14} />Import CSV
            </button>
          </div>
          {showImportHint && (
            <p role="status" className="text-xs text-zinc-500">CSV download import is not yet exposed by Yimzo's backend. No file has been uploaded.</p>
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#141619] p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">{activeJobs.length ? 'Downloading' : 'Your library'}</h2>
            <button type="button" onClick={() => navigate(activeJobs.length ? '/download' : '/library')} className="text-xs font-semibold text-[var(--yimzo-accent)] hover:text-white">
              {activeJobs.length ? 'Open downloads' : 'Open library'}
            </button>
          </div>
          {activeJobs.length > 0 ? (
            <div className="space-y-3">
              {activeJobs.slice(0, 3).map((job) => (
                <div key={job.id} className="flex items-center gap-3">
                  <Download size={16} className="shrink-0 text-[var(--yimzo-accent)]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-white">{job.query}</p>
                      <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">{job.progress}%</span>
                    </div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div className="h-full rounded-full bg-[var(--yimzo-accent)]" style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">{job.status}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-5">
              {stats.map(({ label, icon: Icon, value }) => (
                <div key={label} className="flex flex-col gap-1">
                  <dt className="flex items-center gap-2 text-xs text-zinc-500"><Icon size={14} />{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums text-white">{loading || value === undefined ? '—' : typeof value === 'number' ? value.toLocaleString() : value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-zinc-600">
            <span className="flex min-w-0 items-center gap-2 truncate"><Library size={13} />{loadError || (loading ? 'Loading your library…' : 'Live library data')}</span>
            <button type="button" onClick={() => void loadHome()} aria-label="Refresh Home data" className="shrink-0 text-zinc-400 hover:text-white"><RefreshCw size={13} /></button>
          </div>
        </section>
      </div>

      {!loading && (recentEntries.length > 0 || favoriteEntries.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-2" data-home-access>
          {recentEntries.length > 0 && (
            <Shelf title="Jump back in" subtitle="Pick up where you left off" icon={Clock3} entries={recentEntries} loading={false} onSelect={(entry) => void selectEntry(entry)} />
          )}
          {favoriteEntries.length > 0 && (
            <Shelf title="Your favourites" subtitle="Your favourite music and collections" icon={Sparkles} entries={favoriteEntries} loading={false} onSelect={(entry) => void selectEntry(entry)} />
          )}
        </div>
      )}
      {loading && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Shelf title="Jump back in" subtitle="Pick up where you left off" icon={Clock3} entries={[]} loading onSelect={() => undefined} />
          <Shelf title="Your favourites" subtitle="Your favourite music and collections" icon={Sparkles} entries={[]} loading onSelect={() => undefined} />
        </div>
      )}
      {(loading || albumEntries.length > 0) && (
        <Shelf title="Recently added" subtitle="The latest additions to your library" icon={Disc3} entries={albumEntries} loading={loading} action={() => navigate('/library/albums')} onSelect={(entry) => void selectEntry(entry)} />
      )}
      {(loading || playlistEntries.length > 0) && (
        <Shelf title="Playlists" subtitle="Your playlists and shared collections" icon={ListMusic} entries={playlistEntries} loading={loading} action={() => navigate('/library/playlists')} onSelect={(entry) => void selectEntry(entry)} />
      )}

      {!loading && summary?.totalSongs === 0 && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white">Get started with Yimzo</h2>
            <p className="mt-1 text-xs text-zinc-500">Your music workflow, all in one place.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {[
              { number: '01', title: 'Find music', body: 'Search the catalogue or paste a music link.', icon: Search },
              { number: '02', title: 'Build your library', body: 'Bring tracks, albums and playlists together.', icon: Library },
              { number: '03', title: 'Listen your way', body: 'Play originals, switch to instrumentals and follow lyrics.', icon: Headphones },
            ].map((item) => (
              <article key={item.number} className="rounded-2xl border border-dashed border-white/[0.09] bg-[#141619]/50 p-5">
                <p className="text-xs font-bold text-[var(--yimzo-accent)]">{item.number}</p>
                <item.icon className="mt-3 size-5 text-zinc-500" />
                <h3 className="mt-3 text-sm font-semibold text-white">{item.title}</h3>
                <p className="mt-1 text-xs leading-5 text-zinc-500">{item.body}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
