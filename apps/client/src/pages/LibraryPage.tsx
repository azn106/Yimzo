import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownWideNarrow,
  ExternalLink,
  Grid2X2,
  HardDrive,
  Heart,
  List,
  ListMusic,
  MoreHorizontal,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  WandSparkles,
  X,
} from 'lucide-react';
import { apiJson } from '../lib/api-client.js';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';
import VirtualGrid from '../components/library/VirtualGrid.tsx';
import LocalPlaylistImport from '../components/library/LocalPlaylistImport.tsx';
import VideoLibraryPanel from '../components/library/VideoLibraryPanel.tsx';
import {
  MediaRow,
  MediaTile,
  PageHeader,
  TrackRow,
  UiBadge,
  UiButton,
  UiChips,
  UiEmpty,
  UiSegmented,
  UiSkeleton,
  UiSkeletonRows,
  UiTabs,
} from '../components/downtify';

type Tab = 'albums' | 'artists' | 'playlists' | 'tracks' | 'videos';
type Song = {
  id: number;
  title: string;
  artist: string;
  artists?: Array<{ id: number; name: string }>;
  album?: string | null;
  albumId?: number | null;
  duration?: number;
  variant?: 'original' | 'instrumental' | 'vocal';
  hasArtwork?: boolean;
  artworkUrl?: string | null;
  artworkPath?: string | null;
  hasOriginal?: boolean;
  hasInstrumental?: boolean;
  hasVocal?: boolean;
  createdAt?: string;
};
type Album = {
  id: number;
  title: string;
  artistName: string;
  year?: number | null;
  songCount: number;
  artworkUrl?: string | null;
};
type Artist = {
  id: number;
  name: string;
  songCount: number;
  artworkUrl?: string | null;
  artistArtworkUrl?: string | null;
};
type Playlist = {
  id: number;
  name: string;
  description?: string | null;
  songCount?: number;
  isPublic?: boolean;
  isOwner?: boolean;
  canEdit?: boolean;
  coverUrl?: string | null;
  ownerName?: string | null;
};
type ExternalFavorite = {
  provider: string;
  externalId: string;
  title: string;
  artist: string;
  album?: string | null;
  artworkUrl?: string | null;
  externalUrl?: string | null;
};
type Payload<T> = {
  items?: T[];
  songs?: T[];
  albums?: T[];
  artists?: T[];
  playlists?: T[];
  total?: number;
  nextCursor?: string | null;
};

const VALID_TABS: Tab[] = ['albums', 'artists', 'playlists', 'tracks', 'videos'];

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  return apiJson<T>(url, init);
}

function durationLabel(value?: number) {
  if (!value || !Number.isFinite(value)) return '—';
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}

function toPlaybackSong(song: Song): PlaybackSong {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    artists: song.artists?.map((item) => ({ id: item.id, name: item.name })),
    album: song.album || undefined,
    albumId: song.albumId,
    duration: song.duration,
    hasArtwork: Boolean(song.artworkUrl || song.hasArtwork),
    hasInstrumental: song.hasInstrumental,
    hasVocal: song.hasVocal,
    variant: song.variant || 'original',
  };
}

/**
 * Official Downtify `views/LibraryView.vue` parity page with `PageHeader`, `UiTabs`,
 * `UiSegmented`, `UiChips`, `MediaTile`/`MediaRow`, `TrackRow`, and sticky `SelectionBar`.
 */
export default function LibraryPage() {
  const params = useParams();
  const navigate = useNavigate();
  const { playQueue, addToQueue, currentSong, isPlaying } = usePlayback();
  const tab = (VALID_TABS.includes(params.tab as Tab) ? params.tab : 'albums') as Tab;

  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [savedLinks, setSavedLinks] = useState<ExternalFavorite[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState<'all' | 'original' | 'instrumental' | 'vocal'>('all');
  const [sort, setSort] = useState('recent');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [selected, setSelected] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [actionBusy, setActionBusy] = useState<number | null>(null);
  const [videoRefreshToken, setVideoRefreshToken] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError('');
      setNextCursor(null);
      if (tab === 'tracks') {
        const [data, playlistData, favorites] = await Promise.all([
          requestJson<Payload<Song>>('/api/songs?limit=500&sort=recent&order=desc', { signal }),
          requestJson<Payload<Playlist>>('/api/playlists', { signal }).catch(() => ({ playlists: [] })),
          requestJson<{ songIds?: number[] }>('/api/favorites', { signal }).catch(() => ({ songIds: [] })),
        ]);
        if (!signal?.aborted) {
          setSongs(data.items || data.songs || []);
          setNextCursor(data.nextCursor ?? null);
          setPlaylists(playlistData.playlists || []);
          setFavoriteIds(new Set(favorites.songIds || []));
        }
      } else if (tab === 'albums') {
        const data = await requestJson<Payload<Album>>('/api/albums?limit=100', { signal });
        if (!signal?.aborted) {
          setAlbums(data.items || data.albums || []);
          setNextCursor(data.nextCursor ?? null);
        }
      } else if (tab === 'artists') {
        const data = await requestJson<Payload<Artist>>('/api/artists?limit=100', { signal });
        if (!signal?.aborted) {
          setArtists(data.items || data.artists || []);
          setNextCursor(data.nextCursor ?? null);
        }
      } else if (tab === 'playlists') {
        const [data, saved] = await Promise.all([
          requestJson<Payload<Playlist>>('/api/playlists', { signal }),
          requestJson<{ favorites?: ExternalFavorite[] }>('/api/favorites/external', { signal }).catch(
            () => ({ favorites: [] }),
          ),
        ]);
        if (!signal?.aborted) {
          setPlaylists(data.playlists || []);
          setSavedLinks(saved.favorites || []);
        }
      }
    },
    [tab],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setSelected([]);
    void load(controller.signal)
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Library could not be loaded.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load]);

  const refresh = async () => {
    if (tab === 'videos') {
      setVideoRefreshToken((value) => value + 1);
      return;
    }
    setRefreshing(true);
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Library could not be refreshed.');
    } finally {
      setRefreshing(false);
    }
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    const cursor = encodeURIComponent(nextCursor);
    try {
      if (tab === 'tracks') {
        const data = await requestJson<Payload<Song>>(
          `/api/songs?limit=500&sort=recent&order=desc&cursor=${cursor}`,
        );
        setSongs((current) => [...current, ...(data.items || data.songs || [])]);
        setNextCursor(data.nextCursor ?? null);
      } else if (tab === 'albums') {
        const data = await requestJson<Payload<Album>>(`/api/albums?limit=100&cursor=${cursor}`);
        setAlbums((current) => [...current, ...(data.items || data.albums || [])]);
        setNextCursor(data.nextCursor ?? null);
      } else if (tab === 'artists') {
        const data = await requestJson<Payload<Artist>>(`/api/artists?limit=100&cursor=${cursor}`);
        setArtists((current) => [...current, ...(data.items || data.artists || [])]);
        setNextCursor(data.nextCursor ?? null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'More library items could not be loaded.');
    } finally {
      setLoadingMore(false);
    }
  };

  const filteredSongs = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return songs
      .filter((song) => {
        const matches =
          !needle ||
          [song.title, song.artist, song.album].some((value) =>
            String(value || '').toLowerCase().includes(needle),
          );
        return matches && (version === 'all' || song.variant === version);
      })
      .sort((a, b) =>
        sort === 'title'
          ? a.title.localeCompare(b.title)
          : sort === 'artist'
            ? a.artist.localeCompare(b.artist)
            : sort === 'album'
              ? String(a.album || '').localeCompare(String(b.album || ''))
              : String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      );
  }, [songs, query, version, sort]);

  const filteredAlbums = useMemo(
    () =>
      albums
        .filter(
          (item) =>
            !query.trim() ||
            `${item.title} ${item.artistName}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort((a, b) =>
          sort === 'title'
            ? a.title.localeCompare(b.title)
            : sort === 'artist'
              ? a.artistName.localeCompare(b.artistName)
              : b.id - a.id,
        ),
    [albums, query, sort],
  );

  const filteredArtists = useMemo(
    () =>
      artists
        .filter((item) => !query.trim() || item.name.toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => (sort === 'title' ? a.name.localeCompare(b.name) : b.songCount - a.songCount)),
    [artists, query, sort],
  );

  const filteredPlaylists = useMemo(
    () =>
      playlists
        .filter(
          (item) =>
            item.isOwner !== false &&
            (!query.trim() ||
              `${item.name} ${item.description || ''} ${item.ownerName || ''}`
                .toLowerCase()
                .includes(query.trim().toLowerCase())),
        )
        .sort((a, b) => (sort === 'title' ? a.name.localeCompare(b.name) : b.id - a.id)),
    [playlists, query, sort],
  );

  const filteredSharedPlaylists = useMemo(
    () =>
      playlists.filter(
        (item) =>
          item.isOwner === false &&
          !item.isPublic &&
          (!query.trim() ||
            `${item.name} ${item.description || ''} ${item.ownerName || ''}`
              .toLowerCase()
              .includes(query.trim().toLowerCase())),
      ),
    [playlists, query],
  );

  const filteredPublicPlaylists = useMemo(
    () =>
      playlists.filter(
        (item) =>
          item.isPublic &&
          item.isOwner === false &&
          (!query.trim() ||
            `${item.name} ${item.description || ''}`
              .toLowerCase()
              .includes(query.trim().toLowerCase())),
      ),
    [playlists, query],
  );

  const filteredSavedLinks = useMemo(
    () =>
      savedLinks.filter(
        (item) =>
          !query.trim() ||
          `${item.title} ${item.artist} ${item.album || ''}`
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [savedLinks, query],
  );

  const changeTab = (next: Tab) => {
    setSelected([]);
    setQuery('');
    setVersion('all');
    navigate(next === 'albums' ? '/library' : `/library/${next}`);
  };

  const playTracks = (list: Song[], shuffle = false) => {
    const queue = list.map(toPlaybackSong);
    if (shuffle) queue.sort(() => Math.random() - 0.5);
    if (queue.length) playQueue(queue);
  };

  const toggleSelected = (id: number) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );

  const playCollection = async (kind: 'albums' | 'artists' | 'playlists', id: number) => {
    try {
      const data = await requestJson<{ songs?: Song[] }>(`/api/${kind}/${id}`);
      const tracks = data.songs || [];
      if (tracks.length) playTracks(tracks, kind === 'artists');
      else setNotice('This collection has no playable tracks yet.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Collection could not be played.');
    }
  };

  const toggleFavorite = async (song: Song) => {
    const isFavorite = favoriteIds.has(song.id);
    try {
      await requestJson(`/api/favorites/${song.id}`, { method: isFavorite ? 'DELETE' : 'POST' });
      setFavoriteIds((current) => {
        const next = new Set(current);
        if (isFavorite) next.delete(song.id);
        else next.add(song.id);
        return next;
      });
      setNotice(
        isFavorite ? `Removed “${song.title}” from favourites.` : `Added “${song.title}” to favourites.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Favourite could not be updated.');
    }
  };

  const createPlaylist = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    setError('');
    try {
      const result = await requestJson<{ playlist: Playlist }>('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          description: newDescription.trim() || undefined,
          isPublic: false,
        }),
      });
      if (!result.playlist?.id) throw new Error('The server returned an invalid playlist.');
      setPlaylists((current) => [result.playlist, ...current]);
      setCreateOpen(false);
      setNewName('');
      setNewDescription('');
      navigate(`/playlist/${result.playlist.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist could not be created.');
    } finally {
      setCreating(false);
    }
  };

  const addSongsToPlaylist = async (playlistId: number, songIds: number[]) => {
    if (!songIds.length) return;
    setActionBusy(playlistId);
    setError('');
    try {
      await requestJson(`/api/playlists/${playlistId}/songs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songIds }),
      });
      setNotice(`Added ${songIds.length} track${songIds.length === 1 ? '' : 's'} to the playlist.`);
      setSelected((current) => current.filter((id) => !songIds.includes(id)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tracks could not be added.');
    } finally {
      setActionBusy(null);
    }
  };

  const deletePlaylist = async (playlist: Playlist) => {
    if (!window.confirm(`Delete playlist “${playlist.name}”? This cannot be undone.`)) return;
    try {
      await requestJson(`/api/playlists/${playlist.id}`, { method: 'DELETE' });
      setPlaylists((current) => current.filter((item) => item.id !== playlist.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist could not be deleted.');
    }
  };

  const isCollectionTab = tab === 'albums' || tab === 'artists' || tab === 'playlists';
  const count =
    tab === 'tracks'
      ? filteredSongs.length
      : tab === 'albums'
        ? filteredAlbums.length
        : tab === 'artists'
          ? filteredArtists.length
          : tab === 'playlists'
            ? filteredPlaylists.length
            : 0;
  const hasPlaylistExtras =
    tab === 'playlists' &&
    (filteredSharedPlaylists.length > 0 ||
      filteredPublicPlaylists.length > 0 ||
      filteredSavedLinks.length > 0);

  const tabItems = useMemo(
    () => [
      { id: 'albums' as const, label: 'Albums', count: tab === 'albums' && !loading ? albums.length : undefined },
      { id: 'artists' as const, label: 'Artists', count: tab === 'artists' && !loading ? artists.length : undefined },
      { id: 'playlists' as const, label: 'Playlists', count: tab === 'playlists' && !loading ? playlists.length : undefined },
      { id: 'tracks' as const, label: 'Tracks', count: tab === 'tracks' && !loading ? songs.length : undefined },
      { id: 'videos' as const, label: 'Videos' },
    ],
    [tab, loading, albums.length, artists.length, playlists.length, songs.length],
  );

  const versionChips = useMemo(
    () => [
      { id: 'all' as const, label: 'All' },
      { id: 'original' as const, label: 'Original' },
      { id: 'instrumental' as const, label: 'Instrumental' },
      { id: 'vocal' as const, label: 'Vocal' },
    ],
    [],
  );

  return (
    <div className="flex flex-col gap-7 pb-8" data-page="library">
      <PageHeader
        title="Library"
        subtitle={
          loading
            ? 'Loading your collection…'
            : tab === 'videos'
              ? 'Browse saved music videos'
              : `${count.toLocaleString()} ${tab}`
        }
      >
        <UiButton variant="ghost" icon={<WandSparkles size={15} />} onClick={() => navigate('/upgrade')}>
          <span className="max-sm:sr-only">Upgrade</span>
        </UiButton>
        <UiButton variant="ghost" icon={<HardDrive size={15} />} onClick={() => navigate('/storage')}>
          <span className="max-sm:sr-only">Storage</span>
        </UiButton>
        <UiButton variant="ghost" icon={<Trash2 size={15} />} onClick={() => navigate('/trash')}>
          <span className="max-sm:sr-only">Trash</span>
        </UiButton>
        <UiButton
          variant="ghost"
          icon={<RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />}
          loading={refreshing}
          onClick={() => void refresh()}
        >
          <span className="max-sm:sr-only">Refresh</span>
        </UiButton>
      </PageHeader>

      <UiTabs
        items={tabItems}
        value={tab}
        onChange={changeTab}
        ariaLabel="Library categories"
      />

      {tab === 'videos' ? (
        <VideoLibraryPanel refreshToken={videoRefreshToken} />
      ) : (
        <>
          {/* Filter + Version chips + Sort + View switcher */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2.5 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] px-3 transition-colors focus-within:border-[var(--yimzo-accent,#F472B6)] sm:max-w-xs">
              <Search size={15} className="text-[var(--c-faint,#5d616a)]" />
              <span className="sr-only">Filter library</span>
              <input
                aria-label="Filter library"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`Filter ${tab}…`}
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-[var(--c-text,#ecedef)] outline-none placeholder:text-[var(--c-faint,#5d616a)]"
              />
            </label>

            {tab === 'tracks' && (
              <UiChips
                items={versionChips}
                value={version}
                onChange={setVersion}
                ariaLabel="Filter by audio version"
                className="max-w-full"
              />
            )}

            <div className="ml-auto flex items-center gap-2">
              {tab === 'playlists' && (
                <UiButton
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={() => setCreateOpen(true)}
                >
                  Create playlist
                </UiButton>
              )}
              <label className="flex h-10 items-center gap-2 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] px-3 text-[13px] text-[var(--c-muted,#8b8f98)]">
                <ArrowDownWideNarrow size={14} />
                <span className="sr-only">Sort library</span>
                <select
                  aria-label="Sort library"
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                  className="bg-transparent text-[var(--c-text-3,#b5b8bf)] outline-none"
                >
                  <option value="recent">Recently added</option>
                  <option value="title">Name</option>
                  <option value="artist">Artist</option>
                  <option value="album">Album</option>
                </select>
              </label>
              {isCollectionTab && (
                <UiSegmented
                  value={view}
                  onChange={setView}
                  ariaLabel="Library view mode"
                  options={[
                    { value: 'grid', label: 'Grid', icon: <Grid2X2 size={14} /> },
                    { value: 'list', label: 'List', icon: <List size={14} /> },
                  ]}
                />
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-solid border-rose-400/20 bg-rose-400/[0.06] px-4 py-3 text-xs text-rose-200"
            >
              <span>{error}</span>
              <button type="button" onClick={() => void refresh()} className="shrink-0 underline">
                Retry
              </button>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl border border-solid border-[var(--yimzo-accent-border)] bg-[var(--yimzo-accent-soft)] px-4 py-3 text-xs text-zinc-200"
            >
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice">
                <X size={14} />
              </button>
            </div>
          )}

          {/* Loading Skeletons matching LibraryView.vue */}
          {loading ? (
            tab === 'tracks' || view === 'list' ? (
              <UiSkeletonRows count={10} round={tab === 'artists'} />
            ) : (
              <div
                className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6"
                aria-busy="true"
              >
                {Array.from({ length: 12 }, (_, index) => (
                  <div key={index} className="flex flex-col gap-2.5">
                    <UiSkeleton
                      className={`aspect-square ${tab === 'artists' ? '!rounded-full' : '!rounded-[12px]'}`}
                    />
                    <UiSkeleton className={`h-4 w-3/4 ${tab === 'artists' ? 'mx-auto' : ''}`} />
                    <UiSkeleton className={`h-3 w-1/2 ${tab === 'artists' ? 'mx-auto' : ''}`} />
                  </div>
                ))}
              </div>
            )
          ) : tab === 'tracks' ? (
            <>
              {/* Sticky SelectionBar matching Downtify SelectionBar.vue */}
              {selected.length > 0 && (
                <div
                  aria-label="Selected tracks actions"
                  className="sticky top-[76px] z-20 flex flex-wrap items-center gap-2 rounded-[14px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface-2,#1a1b1f)]/95 p-2 pl-4 shadow-2xl backdrop-blur-xl md:top-[84px]"
                >
                  <span className="tabular text-sm font-semibold text-[var(--c-text,#ecedef)]">
                    {selected.length} selected
                  </span>
                  {selected.length < filteredSongs.length && (
                    <button
                      type="button"
                      onClick={() => setSelected(filteredSongs.map((item) => item.id))}
                      className="rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--yimzo-accent,#F472B6)] hover:bg-[var(--yimzo-accent)]/10"
                    >
                      Select all {filteredSongs.length}
                    </button>
                  )}
                  <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    <UiButton
                      size="sm"
                      variant="secondary"
                      icon={<Play size={13} />}
                      onClick={() => playTracks(filteredSongs.filter((item) => selected.includes(item.id)))}
                    >
                      <span className="max-sm:sr-only">Play</span>
                    </UiButton>
                    <UiButton
                      size="sm"
                      variant="secondary"
                      icon={<ListMusic size={13} />}
                      onClick={() =>
                        addToQueue(filteredSongs.filter((item) => selected.includes(item.id)).map(toPlaybackSong))
                      }
                    >
                      <span className="max-sm:sr-only">Add to queue</span>
                    </UiButton>
                    <select
                      aria-label="Add selected tracks to playlist"
                      defaultValue=""
                      disabled={!playlists.length || actionBusy !== null}
                      onChange={(event) => {
                        const id = Number(event.target.value);
                        if (id) void addSongsToPlaylist(id, selected);
                        event.target.value = '';
                      }}
                      className="h-8 max-w-44 rounded-[10px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-bg,#0b0c0e)] px-2.5 text-[13px] text-[var(--c-text,#ecedef)] outline-none"
                    >
                      <option value="">Add to playlist…</option>
                      {playlists
                        .filter((item) => item.canEdit !== false)
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setSelected([])}
                      aria-label="Clear selection"
                      className="grid size-8 place-items-center rounded-lg text-[var(--c-muted,#8b8f98)] hover:bg-white/[0.06] hover:text-white"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <UiButton
                  variant="primary"
                  icon={<Play size={15} className="fill-current" />}
                  disabled={!filteredSongs.length}
                  onClick={() => playTracks(filteredSongs)}
                >
                  Play all
                </UiButton>
                <UiButton
                  variant="secondary"
                  icon={<Shuffle size={15} />}
                  disabled={!filteredSongs.length}
                  onClick={() => playTracks(filteredSongs, true)}
                >
                  Shuffle
                </UiButton>
                <span className="tabular ml-auto text-[13px] text-[var(--c-muted,#8b8f98)]">
                  {filteredSongs.length} {filteredSongs.length === 1 ? 'track' : 'tracks'}
                </span>
              </div>

              {filteredSongs.length === 0 ? (
                <UiEmpty
                  title={query ? 'No tracks match your filter' : 'Your library has no tracks yet'}
                  body={
                    query
                      ? 'Try clearing or broadening your filter.'
                      : 'Search or download music to start building your library.'
                  }
                />
              ) : (
                <ul className="-mx-2 flex flex-col sm:-mx-3">
                  {filteredSongs.map((song, idx) => {
                    const checked = selected.includes(song.id);
                    const isCur = currentSong?.id === song.id;
                    return (
                      <TrackRow
                        key={song.id}
                        index={idx}
                        title={song.title}
                        subtitle={song.artist}
                        cover={song.artworkUrl}
                        album={song.album || undefined}
                        duration={durationLabel(song.duration)}
                        selectable
                        checked={checked}
                        onToggleSelect={() => toggleSelected(song.id)}
                        playable
                        isCurrent={isCur}
                        isPlaying={isCur && isPlaying}
                        onPlay={() => playTracks([song])}
                        meta={
                          song.variant && song.variant !== 'original' ? (
                            <UiBadge tone="accent" className="hidden capitalize md:inline-flex">
                              {song.variant}
                            </UiBadge>
                          ) : undefined
                        }
                        actionsWidthClass="w-auto"
                        actions={
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void toggleFavorite(song)}
                              aria-label={favoriteIds.has(song.id) ? `Unfavourite ${song.title}` : `Favourite ${song.title}`}
                              className="grid size-8 place-items-center rounded-full text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
                            >
                              <Heart
                                size={15}
                                className={
                                  favoriteIds.has(song.id)
                                    ? 'fill-[var(--yimzo-accent,#F472B6)] text-[var(--yimzo-accent,#F472B6)]'
                                    : ''
                                }
                              />
                            </button>
                            <details className="relative">
                              <summary
                                aria-label={`More options for ${song.title}`}
                                className="grid size-8 cursor-pointer list-none place-items-center rounded-full text-zinc-400 hover:bg-white/[0.06] hover:text-white [&::-webkit-details-marker]:hidden"
                              >
                                <MoreHorizontal size={15} />
                              </summary>
                              <div className="absolute right-0 top-9 z-30 min-w-44 rounded-xl border border-solid border-white/10 bg-[#1b1d23] p-1.5 shadow-2xl">
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    addToQueue([toPlaybackSong(song)]);
                                    const d = event.currentTarget.closest('details');
                                    if (d) d.open = false;
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"
                                >
                                  <ListMusic size={13} /> Add to queue
                                </button>
                                {playlists.filter((item) => item.canEdit !== false).length > 0 && (
                                  <div className="my-1 border-t border-solid border-white/[0.07] pt-1">
                                    <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                      Add to playlist
                                    </p>
                                    {playlists
                                      .filter((item) => item.canEdit !== false)
                                      .map((item) => (
                                        <button
                                          key={item.id}
                                          type="button"
                                          disabled={actionBusy === item.id}
                                          onClick={(event) => {
                                            void addSongsToPlaylist(item.id, [song.id]);
                                            const d = event.currentTarget.closest('details');
                                            if (d) d.open = false;
                                          }}
                                          className="block w-full truncate rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.07] disabled:opacity-50"
                                        >
                                          {item.name}
                                        </button>
                                      ))}
                                  </div>
                                )}
                              </div>
                            </details>
                          </div>
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </>
          ) : count === 0 && !hasPlaylistExtras ? (
            <UiEmpty
              icon={<Music2 size={24} />}
              title={query ? 'No matches found' : `No ${tab} in your library yet`}
              body={query ? 'Try a different filter.' : 'Items will appear here when they are added to your server library.'}
            />
          ) : view === 'grid' ? (
            tab === 'albums' ? (
              <VirtualGrid
                items={filteredAlbums}
                itemKey={(item) => item.id}
                renderItem={(item) => (
                  <MediaTile
                    onOpen={() => navigate(`/album/${item.id}`)}
                    title={item.title}
                    subtitle={[item.artistName, `${item.songCount} tracks`].filter(Boolean).join(' · ')}
                    name={item.title}
                    cover={item.artworkUrl}
                    kind="album"
                    playable
                    onPlay={() => void playCollection('albums', item.id)}
                  />
                )}
              />
            ) : tab === 'artists' ? (
              <VirtualGrid
                items={filteredArtists}
                itemKey={(item) => item.id}
                renderItem={(item) => (
                  <MediaTile
                    onOpen={() => navigate(`/artist/${item.id}`)}
                    title={item.name}
                    subtitle={`${item.songCount} tracks`}
                    name={item.name}
                    cover={item.artworkUrl || item.artistArtworkUrl}
                    kind="artist"
                    round
                    playable
                    onPlay={() => void playCollection('artists', item.id)}
                  />
                )}
              />
            ) : (
              <VirtualGrid
                items={filteredPlaylists}
                itemKey={(item) => item.id}
                renderItem={(item) => (
                  <MediaTile
                    onOpen={() => navigate(`/playlist/${item.id}`)}
                    title={item.name}
                    subtitle={`${item.songCount ?? 0} tracks · ${item.isPublic ? 'Public' : 'Private'}`}
                    name={item.name}
                    cover={item.coverUrl}
                    kind="playlist"
                    playable={(item.songCount ?? 0) > 0}
                    onPlay={() => void playCollection('playlists', item.id)}
                    overlay={
                      item.isOwner !== false ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void deletePlaylist(item);
                          }}
                          title={`Delete ${item.name}`}
                          aria-label={`Delete ${item.name}`}
                          className="flex size-8 items-center justify-center rounded-full bg-black/55 text-zinc-200 opacity-0 backdrop-blur transition group-hover:opacity-100 hover:bg-rose-500/80 hover:text-white"
                        >
                          <Trash2 size={14} />
                        </button>
                      ) : undefined
                    }
                  />
                )}
              />
            )
          ) : tab === 'albums' ? (
            <div className="-mx-3">
              <VirtualGrid
                layout="list"
                rowHeight={72}
                items={filteredAlbums}
                itemKey={(item) => item.id}
                renderItem={(item) => (
                  <MediaRow
                    onOpen={() => navigate(`/album/${item.id}`)}
                    title={item.title}
                    subtitle={item.artistName}
                    aside={`${item.songCount} tracks`}
                    name={item.title}
                    cover={item.artworkUrl}
                    kind="album"
                    playable
                    onPlay={() => void playCollection('albums', item.id)}
                  />
                )}
              />
            </div>
          ) : tab === 'artists' ? (
            <div className="-mx-3">
              <VirtualGrid
                layout="list"
                rowHeight={72}
                items={filteredArtists}
                itemKey={(item) => item.id}
                renderItem={(item) => (
                  <MediaRow
                    onOpen={() => navigate(`/artist/${item.id}`)}
                    title={item.name}
                    subtitle={`${item.songCount} tracks`}
                    name={item.name}
                    cover={item.artworkUrl || item.artistArtworkUrl}
                    kind="artist"
                    round
                    playable
                    onPlay={() => void playCollection('artists', item.id)}
                  />
                )}
              />
            </div>
          ) : (
            <div className="-mx-3">
              <VirtualGrid
                layout="list"
                rowHeight={72}
                items={filteredPlaylists}
                itemKey={(item) => item.id}
                renderItem={(item) => (
                  <MediaRow
                    onOpen={() => navigate(`/playlist/${item.id}`)}
                    title={item.name}
                    subtitle={`${item.songCount ?? 0} tracks · ${item.isPublic ? 'Public' : 'Private'}`}
                    name={item.name}
                    cover={item.coverUrl}
                    kind="playlist"
                    playable={(item.songCount ?? 0) > 0}
                    onPlay={() => void playCollection('playlists', item.id)}
                    actions={
                      item.isOwner !== false ? (
                        <button
                          type="button"
                          onClick={() => void deletePlaylist(item)}
                          aria-label={`Delete ${item.name}`}
                          className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-white/[0.06] hover:text-rose-300"
                        >
                          <Trash2 size={15} />
                        </button>
                      ) : undefined
                    }
                  />
                )}
              />
            </div>
          )}

          {nextCursor && ['tracks', 'albums', 'artists'].includes(tab) && (
            <div className="flex justify-center py-3">
              <UiButton
                variant="secondary"
                loading={loadingMore}
                disabled={loading}
                onClick={() => void loadMore()}
              >
                Load more
              </UiButton>
            </div>
          )}

          {tab === 'playlists' && (
            <div className="flex flex-col gap-8">
              <LocalPlaylistImport onImported={() => void refresh()} />

              {filteredSavedLinks.length > 0 && (
                <section className="flex flex-col gap-3">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-display text-lg font-semibold text-[var(--c-text,#ecedef)]">
                      Saved links
                    </h2>
                    <span className="tabular text-xs text-[var(--c-muted,#8b8f98)]">
                      {filteredSavedLinks.length}
                    </span>
                  </div>
                  <div className="-mx-3 flex flex-col">
                    {filteredSavedLinks.map((item) => (
                      <MediaRow
                        key={`${item.provider}:${item.externalId}`}
                        title={item.title}
                        subtitle={`${item.artist} · ${item.provider}`}
                        cover={item.artworkUrl}
                        name={item.title}
                        playable={false}
                        onOpen={() => {
                          if (item.externalUrl) window.open(item.externalUrl, '_blank', 'noreferrer');
                        }}
                        actions={
                          item.externalUrl ? (
                            <a
                              href={item.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--yimzo-accent,#F472B6)] hover:bg-white/[0.05]"
                            >
                              Open <ExternalLink size={12} />
                            </a>
                          ) : undefined
                        }
                      />
                    ))}
                  </div>
                </section>
              )}

              {filteredSharedPlaylists.length > 0 && (
                <section className="flex flex-col gap-4">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-display text-lg font-semibold text-[var(--c-text,#ecedef)]">
                      Shared with you
                    </h2>
                    <span className="tabular text-xs text-[var(--c-muted,#8b8f98)]">
                      {filteredSharedPlaylists.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                    {filteredSharedPlaylists.map((item) => (
                      <MediaTile
                        key={item.id}
                        to={`/playlist/${item.id}`}
                        title={item.name}
                        subtitle={`${item.ownerName || 'Shared playlist'} · ${item.songCount ?? 0} tracks`}
                        cover={item.coverUrl}
                        name={item.name}
                        kind="playlist"
                        playable={(item.songCount ?? 0) > 0}
                        onPlay={() => void playCollection('playlists', item.id)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {filteredPublicPlaylists.length > 0 && (
                <section className="flex flex-col gap-3">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-display text-lg font-semibold text-[var(--c-text,#ecedef)]">
                      Public playlists
                    </h2>
                    <span className="tabular text-xs text-[var(--c-muted,#8b8f98)]">
                      {filteredPublicPlaylists.length}
                    </span>
                  </div>
                  <div className="-mx-3 flex flex-col">
                    {filteredPublicPlaylists.map((item) => (
                      <MediaRow
                        key={item.id}
                        to={`/playlist/${item.id}`}
                        title={item.name}
                        subtitle={`${item.songCount ?? 0} tracks · Public`}
                        cover={item.coverUrl}
                        name={item.name}
                        kind="playlist"
                        playable={(item.songCount ?? 0) > 0}
                        onPlay={() => void playCollection('playlists', item.id)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}

      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCreateOpen(false);
          }}
        >
          <form
            onSubmit={createPlaylist}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-library-playlist-title"
            className="w-full max-w-md rounded-[18px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface,#141518)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="create-library-playlist-title" className="text-base font-bold text-[var(--c-text,#ecedef)]">
                Create playlist
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close dialog"
                className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06]"
              >
                <X size={16} />
              </button>
            </div>
            <label className="mt-4 block text-xs font-semibold text-zinc-300">
              Playlist name
              <input
                autoFocus
                required
                maxLength={100}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Playlist name"
                className="mt-2 h-10 w-full rounded-[10px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-bg,#0b0c0e)] px-3 text-sm text-[var(--c-text,#ecedef)] outline-none focus:border-[var(--yimzo-accent,#F472B6)]"
              />
            </label>
            <label className="mt-4 block text-xs font-semibold text-zinc-300">
              Description (optional)
              <textarea
                maxLength={500}
                rows={3}
                value={newDescription}
                onChange={(event) => setNewDescription(event.target.value)}
                placeholder="Add a description"
                className="mt-2 w-full rounded-[10px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-bg,#0b0c0e)] px-3 py-2 text-sm text-[var(--c-text,#ecedef)] outline-none focus:border-[var(--yimzo-accent,#F472B6)]"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <UiButton variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </UiButton>
              <UiButton type="submit" variant="primary" size="sm" loading={creating} disabled={!newName.trim()}>
                Create playlist
              </UiButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
