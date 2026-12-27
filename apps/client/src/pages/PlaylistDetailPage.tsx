import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  GripVertical,
  ListMusic,
  Mic,
  MoreHorizontal,
  Music2,
  Pencil,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { CatalogueTrack } from '../components/jukebox/CatalogueUi';
import {
  CollectionHero,
  DetailState,
  PlayButton,
  TrackRow,
  UiBadge,
  UiButton,
  UiChips,
  UiEmpty,
  type UiChipItem,
} from '../components/downtify';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';

type PlaylistTrack = {
  id?: number;
  playlistSongId?: number;
  position?: number;
  title?: string;
  name?: string;
  artist?: string;
  artists?: Array<{ name: string }> | string[];
  album?: string | null;
  albumName?: string;
  artworkUrl?: string | null;
  duration?: number | string;
  hasArtwork?: boolean;
  hasInstrumental?: boolean;
  hasVocal?: boolean;
};

type SharedUser = { id: number; username: string; permission: 'view' | 'edit' };

type Playlist = {
  id: number;
  name?: string;
  title?: string;
  description?: string | null;
  isPublic?: boolean;
  isOwner?: boolean;
  canEdit?: boolean;
  permission?: string;
  coverUrl?: string | null;
  ownerName?: string | null;
  sharedUsers?: SharedUser[];
  tracks?: PlaylistTrack[];
  hiddenCount?: number;
};

type SearchPayload = { catalogueSongs?: CatalogueTrack[]; providerWarnings?: string[] };
type TrackView = 'all' | 'missing' | 'failed';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: { Accept: 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  }
  return payload as T;
}

function durationLabel(value: PlaylistTrack['duration']) {
  if (typeof value === 'string' && value.includes(':')) return value;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function trackArtistLabel(track: PlaylistTrack) {
  return Array.isArray(track.artists)
    ? track.artists.map((item) => (typeof item === 'string' ? item : item.name)).join(', ')
    : track.artist || 'Unknown artist';
}

function trackArtworkUrl(track: PlaylistTrack) {
  if (track.artworkUrl) return track.artworkUrl;
  if (track.hasArtwork && Number.isInteger(Number(track.id)) && Number(track.id) > 0) {
    return `/api/songs/${Number(track.id)}/artwork`;
  }
  return undefined;
}

export default function PlaylistDetailPage() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { playQueue, isPlaying, currentSong, pause, isShuffle, toggleShuffle } = usePlayback();
  const state = (location.state || {}) as {
    playlist?: Playlist;
    tracks?: PlaylistTrack[];
    missingTracks?: PlaylistTrack[];
    failedTracks?: PlaylistTrack[];
    batch?: any;
  };
  const [playlist, setPlaylist] = useState<Playlist | null>(state.playlist || null);
  const [tracks, setTracks] = useState<PlaylistTrack[]>(state.tracks || state.playlist?.tracks || []);
  const [loading, setLoading] = useState(!state.playlist && Number(params.id) > 0);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<TrackView>('all');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [sort, setSort] = useState<'order' | 'title' | 'artist' | 'album'>('order');
  const [reordering, setReordering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<'add' | 'edit' | 'share' | 'copy' | 'delete' | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<CatalogueTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [username, setUsername] = useState('');
  const [sharePermission, setSharePermission] = useState<'view' | 'edit'>('view');
  const [sharedUsers, setSharedUsers] = useState<SharedUser[]>([]);
  const [copyName, setCopyName] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const playlistId = Number(params.id);
  const canEdit = Boolean(playlist?.canEdit);
  const isOwner = Boolean(playlist?.isOwner);
  const title = playlist?.name || playlist?.title || params.id || params.externalId || 'Playlist';
  const missingTracks = state.missingTracks || [];
  const failedTracks = state.failedTracks || [];
  const batch = state.batch || null;

  const load = async (signal?: AbortSignal) => {
    const data = await requestJson<{
      playlist: Playlist;
      songs?: PlaylistTrack[];
      sharedUsers?: SharedUser[];
    }>(`/api/playlists/${playlistId}`, { signal });
    if (signal?.aborted) return;
    setPlaylist(data.playlist);
    setTracks(data.songs || []);
    setSharedUsers(data.sharedUsers || []);
    setEditName(data.playlist.name || '');
    setEditDescription(data.playlist.description || '');
    setIsPublic(Boolean(data.playlist.isPublic));
  };

  useEffect(() => {
    if (params.provider && params.externalId) {
      navigate(
        `/discover?type=playlist&provider=${encodeURIComponent(params.provider)}&id=${encodeURIComponent(
          params.externalId,
        )}`,
        { replace: true },
      );
      return;
    }
    if (!Number.isInteger(playlistId) || playlistId <= 0 || state.playlist) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal)
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Playlist could not be loaded.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [navigate, params.id, params.provider, params.externalId]);

  const visibleTracks = useMemo(() => {
    const source = view === 'missing' ? missingTracks : view === 'failed' ? failedTracks : tracks;
    const needle = query.trim().toLowerCase();
    const filtered = source.filter((track) => {
      const artist = trackArtistLabel(track);
      return (
        !needle ||
        [track.title, track.name, artist, track.album, track.albumName].some((value) =>
          String(value || '').toLowerCase().includes(needle),
        )
      );
    });
    if (sort === 'order') return filtered;
    return [...filtered].sort((a, b) => {
      const value = (track: PlaylistTrack) =>
        sort === 'artist'
          ? trackArtistLabel(track)
          : sort === 'album'
            ? track.album || track.albumName || ''
            : track.title || track.name || '';
      return value(a).localeCompare(value(b));
    });
  }, [tracks, missingTracks, failedTracks, view, query, sort]);

  const toPlaybackSong = (track: PlaylistTrack): PlaybackSong | null => {
    const id = Number(track.id);
    if (!Number.isInteger(id) || id <= 0) return null;
    return {
      id,
      title: track.title || track.name || 'Unknown title',
      artist: trackArtistLabel(track),
      album: track.album || track.albumName || undefined,
      duration: Number(track.duration) || 0,
      hasArtwork: Boolean(track.artworkUrl || track.hasArtwork),
      hasInstrumental: Boolean(track.hasInstrumental),
      hasVocal: Boolean(track.hasVocal),
    };
  };

  const playableSongs = useMemo(
    () => tracks.map(toPlaybackSong).filter((song): song is PlaybackSong => Boolean(song)),
    [tracks],
  );

  const searchSongs = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!searchTerm.trim()) return;
    setSearching(true);
    setError('');
    try {
      const search = new URLSearchParams({ q: searchTerm.trim(), type: 'song' });
      const result = await requestJson<SearchPayload>(`/api/discovery/search?${search.toString()}`);
      setSearchResults(result.catalogueSongs || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Song search failed.');
    } finally {
      setSearching(false);
    }
  };

  const addTrack = async (track: CatalogueTrack) => {
    setSaving(true);
    setError('');
    try {
      if (track.localSongId) {
        await requestJson(`/api/playlists/${playlistId}/songs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ songIds: [track.localSongId] }),
        });
        setActionMessage(`Added “${track.title}” to this playlist.`);
      } else {
        await requestJson('/api/library/download-collection', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collectionType: 'song',
            provider: track.provider,
            externalId: track.externalId,
            title: track.title,
            artist: track.artist || track.subtitle || 'Unknown Artist',
            artworkUrl: track.artworkUrl,
            targetPlaylistId: playlistId,
            tracks: [
              {
                provider: track.provider,
                externalId: track.externalId,
                title: track.title,
                artist: track.artist || track.subtitle || 'Unknown Artist',
                album: track.album,
                artworkUrl: track.artworkUrl,
                duration: track.duration ?? 0,
                isrc: track.isrc,
                versionTag: track.versionTag,
              },
            ],
          }),
        });
        setActionMessage(`Queued “${track.title}” for download into this playlist.`);
      }
      await load();
      setSearchResults((current) => current.filter((item) => item.id !== track.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Track could not be added.');
    } finally {
      setSaving(false);
    }
  };

  const saveDetails = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await requestJson<{ playlist: Playlist }>(`/api/playlists/${playlistId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim() || null,
          isPublic,
        }),
      });
      setPlaylist((current) => ({ ...current, ...result.playlist }));
      setActionMessage('Playlist details saved.');
      setDialog(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist details could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const removeTrack = async (track: PlaylistTrack) => {
    if (!track.playlistSongId) return;
    setSaving(true);
    setError('');
    try {
      await requestJson(`/api/playlists/${playlistId}/occurrences/${track.playlistSongId}`, {
        method: 'DELETE',
      });
      setTracks((current) => current.filter((item) => item.playlistSongId !== track.playlistSongId));
      setActionMessage(`Removed “${track.title || track.name || 'track'}” from this playlist.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Track could not be removed.');
    } finally {
      setSaving(false);
    }
  };

  const moveTrack = async (track: PlaylistTrack, direction: -1 | 1) => {
    const index = tracks.findIndex((item) => item.playlistSongId === track.playlistSongId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= tracks.length) return;
    const reordered = [...tracks];
    [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
    setTracks(reordered);
    try {
      await requestJson(`/api/playlists/${playlistId}/songs/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          songOrders: reordered
            .map((item, position) => ({ playlistSongId: item.playlistSongId, position }))
            .filter((item) => item.playlistSongId),
        }),
      });
      setActionMessage('Playlist order saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist order could not be saved.');
      await load();
    }
  };

  const removePlaylist = async () => {
    setSaving(true);
    setError('');
    try {
      await requestJson(`/api/playlists/${playlistId}`, { method: 'DELETE' });
      navigate('/library/playlists');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist could not be deleted.');
    } finally {
      setSaving(false);
    }
  };

  const copyPlaylist = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await requestJson<{ playlist: Playlist }>(`/api/playlists/${playlistId}/copy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(copyName.trim() ? { name: copyName.trim() } : {}),
      });
      navigate(`/playlist/${result.playlist.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist could not be copied.');
    } finally {
      setSaving(false);
    }
  };

  const addShare = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const lookup = await requestJson<{ user: { id: number; username: string } }>(
        `/api/users/lookup?username=${encodeURIComponent(username.trim())}`,
      );
      const next = [
        ...sharedUsers.filter((item) => item.id !== lookup.user.id),
        { ...lookup.user, permission: sharePermission },
      ];
      await requestJson(`/api/playlists/${playlistId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shares: next.map((item) => ({ userId: item.id, permission: item.permission })),
        }),
      });
      setSharedUsers(next);
      setUsername('');
      setActionMessage(`Shared playlist with ${lookup.user.username}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'User could not be added.');
    } finally {
      setSaving(false);
    }
  };

  const removeShare = async (userId: number) => {
    const next = sharedUsers.filter((item) => item.id !== userId);
    setSaving(true);
    try {
      await requestJson(`/api/playlists/${playlistId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shares: next.map((item) => ({ userId: item.id, permission: item.permission })),
        }),
      });
      setSharedUsers(next);
      setActionMessage('Sharing permissions updated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sharing settings could not be updated.');
    } finally {
      setSaving(false);
    }
  };

  const uploadCover = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Cover image must be 5 MB or smaller.');
      return;
    }
    setCoverBusy(true);
    setError('');
    try {
      const result = await requestJson<Playlist>(`/api/playlists/${playlistId}/cover`, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      setPlaylist((current) => ({ ...current, ...result }));
      setActionMessage('Playlist cover updated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Cover could not be uploaded.');
    } finally {
      setCoverBusy(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const deleteCover = async () => {
    setCoverBusy(true);
    try {
      const result = await requestJson<{ playlist: Playlist }>(`/api/playlists/${playlistId}/cover`, {
        method: 'DELETE',
      });
      setPlaylist((current) => ({ ...current, ...result.playlist }));
      setActionMessage('Playlist cover removed.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Cover could not be removed.');
    } finally {
      setCoverBusy(false);
    }
  };

  const playAll = (startIndex = 0) => {
    if (playableSongs.length) playQueue(playableSongs, startIndex);
  };

  const mosaicCovers = useMemo(
    () =>
      tracks
        .map(trackArtworkUrl)
        .filter((url): url is string => Boolean(url))
        .slice(0, 4),
    [tracks],
  );

  const totalDuration = useMemo(
    () => tracks.reduce((sum, track) => sum + (Number(track.duration) || 0), 0),
    [tracks],
  );
  const facts = [
    `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}`,
    totalDuration ? `${Math.max(1, Math.round(totalDuration / 60))} min` : '',
    playlist?.isPublic ? 'Public' : 'Private',
  ]
    .filter(Boolean)
    .join(' · ');

  const isCurrentPlaylistPlaying =
    isPlaying && tracks.some((track) => Number(track.id) === currentSong?.id);

  const viewChips: Array<UiChipItem<TrackView>> = [
    { id: 'all', label: 'All', count: tracks.length },
    ...(missingTracks.length ? [{ id: 'missing' as const, label: 'Missing', count: missingTracks.length }] : []),
    ...(failedTracks.length ? [{ id: 'failed' as const, label: 'Failed', count: failedTracks.length }] : []),
  ];

  return (
    <div data-page="playlist-detail" className="flex flex-col gap-6 pb-8">
      <DetailState
        loaded={!loading}
        found={Boolean(playlist)}
        missingTitle="Playlist not found"
        missingBody={error || 'This playlist may have been removed from the library.'}
        onBack={() => navigate('/library/playlists')}
        backLabel="Back to playlists"
      >
        <CollectionHero
          title={title}
          kicker="Playlist"
          cover={playlist?.coverUrl}
          covers={!playlist?.coverUrl && mosaicCovers.length >= 2 ? mosaicCovers : undefined}
          kind="playlist"
          name={title}
          subtitle={
            <>
              <span className="font-semibold text-[var(--c-text,#ecedef)]">
                {playlist?.ownerName || 'Your library'}
              </span>
              {facts ? ` · ${facts}` : ''}
              {playlist?.description && (
                <span className="mt-1.5 block max-w-2xl text-sm text-[var(--c-muted,#8b8f98)]">
                  {playlist.description}
                </span>
              )}
            </>
          }
          actions={
            <>
              <PlayButton
                label={`Play ${title}`}
                playing={isCurrentPlaylistPlaying}
                disabled={!playableSongs.length}
                onClick={() => (isCurrentPlaylistPlaying ? pause() : playAll(0))}
              />
              <button
                type="button"
                aria-label="Shuffle playlist"
                aria-pressed={isShuffle}
                onClick={toggleShuffle}
                className={`flex size-12 items-center justify-center rounded-full border border-solid transition-colors ${
                  isShuffle
                    ? 'border-[var(--yimzo-accent-border)] bg-[var(--yimzo-accent,#F472B6)]/15 text-[var(--yimzo-accent,#F472B6)]'
                    : 'border-[var(--c-line-3,#26272c)] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text,#ecedef)] hover:bg-[var(--c-raised,#25262b)]'
                }`}
              >
                <Shuffle size={18} />
              </button>
              {canEdit && (
                <UiButton
                  variant="secondary"
                  icon={<Plus size={16} />}
                  onClick={() => {
                    setSearchTerm('');
                    setSearchResults([]);
                    setDialog('add');
                  }}
                >
                  Add songs
                </UiButton>
              )}
              {isOwner && (
                <UiButton
                  variant="ghost"
                  icon={<Upload size={15} />}
                  disabled={coverBusy}
                  onClick={() => coverInputRef.current?.click()}
                >
                  Upload cover
                </UiButton>
              )}
              {isOwner && playlist?.coverUrl && (
                <UiButton
                  variant="ghost"
                  icon={<Trash2 size={15} />}
                  disabled={coverBusy}
                  onClick={() => void deleteCover()}
                >
                  Remove cover
                </UiButton>
              )}
              {isOwner && (
                <UiButton
                  variant="ghost"
                  icon={<Pencil size={15} />}
                  onClick={() => {
                    setEditName(playlist?.name || '');
                    setEditDescription(playlist?.description || '');
                    setIsPublic(Boolean(playlist?.isPublic));
                    setDialog('edit');
                  }}
                >
                  Edit details
                </UiButton>
              )}
              {!isOwner && (
                <UiButton
                  variant="secondary"
                  icon={<Copy size={15} />}
                  onClick={() => {
                    setCopyName(`Copy of ${title}`);
                    setDialog('copy');
                  }}
                >
                  Save copy
                </UiButton>
              )}
              {isOwner && (
                <UiButton
                  variant="ghost"
                  icon={<Users size={15} />}
                  onClick={() => setDialog('share')}
                >
                  Share
                </UiButton>
              )}
              <a
                href={`/api/playlists/${playlistId}/m3u`}
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] px-4 text-sm font-semibold text-[var(--c-text-3,#b5b8bf)] transition hover:border-[var(--c-line-3,#26272c)] hover:bg-[var(--c-surface-2,#1a1b1f)] hover:text-[var(--c-text,#ecedef)] max-sm:hidden"
              >
                <Download size={15} />
                Export M3U
              </a>

              <div className="relative">
                <button
                  type="button"
                  aria-label="More playlist actions"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((value) => !value)}
                  className="flex size-10 items-center justify-center rounded-full border border-solid border-[var(--c-line-3,#26272c)] text-[var(--c-text-3,#b5b8bf)] transition-colors hover:bg-[var(--c-surface-2,#1a1b1f)] hover:text-[var(--c-text,#ecedef)]"
                >
                  <MoreHorizontal size={18} />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-12 z-30 min-w-52 rounded-[12px] border border-solid border-white/10 bg-[#1b1d21] p-1 shadow-2xl"
                  >
                    <a
                      href={`/api/playlists/${playlistId}/m3u`}
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07] sm:hidden"
                    >
                      <Download size={14} /> Export M3U
                    </a>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setEditName(playlist?.name || '');
                        setEditDescription(playlist?.description || '');
                        setIsPublic(Boolean(playlist?.isPublic));
                        setDialog('edit');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"
                    >
                      <Pencil size={14} /> Playlist information
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setDialog('delete');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs text-rose-400 hover:bg-white/[0.07]"
                      >
                        <Trash2 size={14} /> Delete playlist
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          }
        />

        <input
          ref={coverInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Choose playlist cover image"
          className="hidden"
          onChange={(event) => void uploadCover(event.target.files?.[0])}
        />

        {error && (
          <p role="alert" className="rounded-[12px] border border-solid border-rose-400/20 bg-rose-400/5 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </p>
        )}
        {actionMessage && (
          <p role="status" className="rounded-[12px] border border-solid border-emerald-400/20 bg-emerald-400/5 px-4 py-2.5 text-xs text-emerald-200">
            {actionMessage}
          </p>
        )}

        {batch?.spotify_playlist_id && (
          <section
            className="rounded-[14px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-4 sm:p-5"
            aria-label="Playlist diagnostics"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">Playlist diagnostics</h2>
                <p className="mt-1 text-xs text-[var(--c-muted,#8b8f98)]">
                  Review playlist matching and download issues
                </p>
              </div>
              <UiButton
                variant="ghost"
                size="sm"
                onClick={() => setShowDiagnostics((value) => !value)}
                aria-expanded={showDiagnostics}
              >
                {showDiagnostics ? 'Hide diagnostics' : 'Check diagnostics'}
              </UiButton>
            </div>
            {showDiagnostics && (
              <div className="mt-4 divide-y divide-white/[0.07] rounded-[10px] border border-solid border-white/[0.07]">
                <div className="flex items-center justify-between px-3 py-3 text-xs">
                  <span className="text-zinc-400">Tracks in playlist</span>
                  <span className="tabular-nums font-semibold text-white">{tracks.length}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-3 text-xs">
                  <span className="text-zinc-400">Missing from library</span>
                  <span className="tabular-nums font-semibold text-white">{missingTracks.length}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-3 text-xs">
                  <span className="text-zinc-400">Failed downloads</span>
                  <span className="tabular-nums font-semibold text-white">{failedTracks.length}</span>
                </div>
              </div>
            )}
          </section>
        )}

        {playlist?.hiddenCount ? (
          <section
            className="rounded-[14px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-4 sm:p-5"
            aria-label="Hidden playlist tracks"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Hidden tracks ({playlist.hiddenCount})
                </h2>
                <p className="mt-1 text-xs text-[var(--c-muted,#8b8f98)]">
                  Tracks hidden from this imported playlist
                </p>
              </div>
              <UiButton
                variant="ghost"
                size="sm"
                onClick={() => setShowHidden((value) => !value)}
                aria-expanded={showHidden}
              >
                {showHidden ? 'Hide tracks' : 'Show hidden tracks'}
              </UiButton>
            </div>
            {showHidden && (
              <p className="mt-4 rounded-[10px] border border-dashed border-white/[0.1] p-5 text-center text-xs text-zinc-500">
                Hidden track details are not available from the current playlist API.
              </p>
            )}
          </section>
        ) : null}

        <section className="flex flex-col gap-3" aria-label="Playlist tracks">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2.5 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] px-3 focus-within:border-[var(--yimzo-accent-border)] sm:max-w-xs">
              <Search size={16} className="shrink-0 text-[var(--c-faint,#5d616a)]" />
              <input
                type="search"
                aria-label="Search playlist tracks"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search playlist…"
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-[var(--c-text,#ecedef)] outline-none placeholder:text-[var(--c-faint,#5d616a)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear playlist search"
                  onClick={() => setQuery('')}
                  className="text-zinc-500 hover:text-white"
                >
                  <X size={14} />
                </button>
              )}
            </label>

            {viewChips.length > 1 && (
              <UiChips
                items={viewChips}
                value={view}
                onChange={setView}
                ariaLabel="Playlist track filter"
              />
            )}

            <label className="ml-auto flex h-10 items-center gap-2 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] px-3 text-xs text-[var(--c-muted,#8b8f98)]">
              <ArrowUpDown size={14} />
              <select
                aria-label="Sort playlist tracks"
                value={sort}
                disabled={reordering}
                onChange={(event) => setSort(event.target.value as typeof sort)}
                className="bg-transparent text-[var(--c-text,#ecedef)] outline-none"
              >
                <option value="order">Playlist order</option>
                <option value="title">Title</option>
                <option value="artist">Artist</option>
                <option value="album">Album</option>
              </select>
            </label>

            {canEdit && tracks.length > 1 && (
              <UiButton
                variant={reordering ? 'primary' : 'ghost'}
                icon={<GripVertical size={15} />}
                aria-pressed={reordering}
                onClick={() => {
                  setSort('order');
                  setQuery('');
                  setView('all');
                  setReordering((value) => !value);
                }}
              >
                {reordering ? 'Done' : 'Reorder'}
              </UiButton>
            )}
          </div>

          {query.trim() && (
            <p className="tabular-nums text-[13px] text-[var(--c-muted,#8b8f98)]" aria-live="polite">
              Showing {visibleTracks.length} of {tracks.length} tracks
            </p>
          )}

          {visibleTracks.length ? (
            <ul className="-mx-2 flex flex-col sm:-mx-3">
              {visibleTracks.map((track, index) => {
                const trackTitle = track.title || track.name || 'Untitled track';
                const artist = trackArtistLabel(track);
                const playbackSong = toPlaybackSong(track);
                const isCurrent = Boolean(playbackSong && currentSong?.id === playbackSong.id);
                const titleBadges =
                  track.hasInstrumental || track.hasVocal ? (
                    <span className="inline-flex items-center gap-1">
                      {track.hasInstrumental && (
                        <UiBadge tone="accent" icon={<Music2 size={10} />}>
                          Inst
                        </UiBadge>
                      )}
                      {track.hasVocal && (
                        <UiBadge tone="neutral" icon={<Mic size={10} />}>
                          Vocal
                        </UiBadge>
                      )}
                    </span>
                  ) : undefined;

                return (
                  <TrackRow
                    key={track.playlistSongId || track.id || index}
                    index={index}
                    title={trackTitle}
                    subtitle={artist}
                    cover={trackArtworkUrl(track)}
                    album={track.album || track.albumName || ''}
                    duration={durationLabel(track.duration)}
                    playable={Boolean(playbackSong)}
                    isCurrent={isCurrent}
                    isPlaying={isCurrent && isPlaying}
                    titleBadges={titleBadges}
                    onPlay={
                      playbackSong
                        ? () => {
                            if (isCurrent && isPlaying) {
                              pause();
                              return;
                            }
                            const queueIndex = playableSongs.findIndex((s) => s.id === playbackSong.id);
                            if (queueIndex >= 0) playQueue(playableSongs, queueIndex);
                          }
                        : undefined
                    }
                    actionsWidthClass="w-20"
                    actions={
                      reordering && canEdit ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Move ${trackTitle} up`}
                            disabled={index === 0 || saving}
                            onClick={() => void moveTrack(track, -1)}
                            className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.07] hover:text-white disabled:opacity-30"
                          >
                            <ChevronUp size={15} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${trackTitle} down`}
                            disabled={index === visibleTracks.length - 1 || saving}
                            onClick={() => void moveTrack(track, 1)}
                            className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.07] hover:text-white disabled:opacity-30"
                          >
                            <ChevronDown size={15} />
                          </button>
                        </div>
                      ) : canEdit ? (
                        <button
                          type="button"
                          aria-label={`Remove ${trackTitle} from playlist`}
                          disabled={saving}
                          onClick={() => void removeTrack(track)}
                          className="grid size-8 place-items-center rounded-lg text-zinc-500 opacity-100 transition-opacity hover:bg-white/[0.07] hover:text-rose-300 md:opacity-0 md:group-hover:opacity-100"
                        >
                          <Trash2 size={15} />
                        </button>
                      ) : null
                    }
                  />
                );
              })}
            </ul>
          ) : (
            <UiEmpty
              icon={query ? <Search size={24} /> : <ListMusic size={24} />}
              title={query ? 'No matching tracks' : 'This playlist is empty'}
              body={query ? 'Try another search term.' : 'Add songs to this playlist to see them here.'}
            >
              {canEdit && !query && (
                <UiButton
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => {
                    setSearchTerm('');
                    setSearchResults([]);
                    setDialog('add');
                  }}
                >
                  Add songs
                </UiButton>
              )}
            </UiEmpty>
          )}
        </section>
      </DetailState>

      {dialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={
              dialog === 'add'
                ? 'Add songs to playlist'
                : dialog === 'share'
                  ? 'Playlist sharing settings'
                  : dialog === 'copy'
                    ? 'Save playlist copy'
                    : dialog === 'delete'
                      ? 'Delete playlist'
                      : 'Edit playlist details'
            }
            className="w-full max-w-lg rounded-[16px] border border-solid border-white/10 bg-[#17191d] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">
                {dialog === 'add'
                  ? 'Add songs to playlist'
                  : dialog === 'share'
                    ? 'Sharing settings'
                    : dialog === 'copy'
                      ? 'Save playlist copy'
                      : dialog === 'delete'
                        ? 'Delete playlist'
                        : 'Edit playlist details'}
              </h2>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setDialog(null)}
                className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06]"
              >
                <X size={17} />
              </button>
            </div>

            {dialog === 'add' ? (
              <div className="mt-5 space-y-3">
                <form onSubmit={(event) => void searchSongs(event)} className="flex gap-2">
                  <input
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    aria-label="Search songs to add"
                    placeholder="Search songs, artists…"
                    className="h-11 min-w-0 flex-1 rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 text-sm text-white outline-none"
                  />
                  <UiButton type="submit" variant="primary" disabled={!searchTerm.trim() || searching} loading={searching}>
                    Search
                  </UiButton>
                </form>
                <div className="max-h-72 space-y-1 overflow-y-auto">
                  {searchResults.map((track) => (
                    <div
                      key={track.id}
                      className="flex items-center gap-3 rounded-[10px] p-2 hover:bg-white/[0.04]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{track.title}</p>
                        <p className="truncate text-xs text-zinc-500">{track.artist || track.subtitle}</p>
                      </div>
                      <UiButton size="sm" variant="secondary" disabled={saving} onClick={() => void addTrack(track)}>
                        Add
                      </UiButton>
                    </div>
                  ))}
                  {!searching && searchTerm && searchResults.length === 0 && (
                    <p className="py-6 text-center text-xs text-zinc-500">
                      No songs found. Search for a title or artist.
                    </p>
                  )}
                </div>
              </div>
            ) : dialog === 'edit' ? (
              <form onSubmit={(event) => void saveDetails(event)} className="mt-5 space-y-3">
                <label className="block space-y-1.5 text-xs text-zinc-300">
                  Name
                  <input
                    required
                    maxLength={100}
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    className="h-11 w-full rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 text-sm text-white outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs text-zinc-300">
                  Description
                  <textarea
                    maxLength={500}
                    rows={3}
                    value={editDescription}
                    onChange={(event) => setEditDescription(event.target.value)}
                    className="w-full rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(event) => setIsPublic(event.target.checked)}
                    className="accent-[var(--yimzo-accent,#F472B6)]"
                  />
                  Make playlist public
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <UiButton variant="ghost" onClick={() => setDialog(null)}>
                    Cancel
                  </UiButton>
                  <UiButton type="submit" variant="primary" disabled={!editName.trim() || saving} loading={saving}>
                    Save changes
                  </UiButton>
                </div>
              </form>
            ) : dialog === 'copy' ? (
              <form onSubmit={(event) => void copyPlaylist(event)} className="mt-5 space-y-3">
                <label className="block space-y-1.5 text-xs text-zinc-300">
                  New playlist name
                  <input
                    value={copyName}
                    onChange={(event) => setCopyName(event.target.value)}
                    maxLength={100}
                    className="h-11 w-full rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 text-sm text-white outline-none"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <UiButton variant="ghost" onClick={() => setDialog(null)}>
                    Cancel
                  </UiButton>
                  <UiButton type="submit" variant="primary" disabled={saving} loading={saving}>
                    Save copy
                  </UiButton>
                </div>
              </form>
            ) : dialog === 'delete' ? (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-[var(--c-text-3,#b5b8bf)]">
                  Delete <strong className="text-white">{title}</strong>? This removes the playlist and cannot be undone.
                </p>
                <div className="flex justify-end gap-2">
                  <UiButton variant="ghost" onClick={() => setDialog(null)}>
                    Cancel
                  </UiButton>
                  <UiButton variant="danger" disabled={saving} loading={saving} onClick={() => void removePlaylist()}>
                    Delete playlist
                  </UiButton>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                <form onSubmit={(event) => void addShare(event)} className="flex flex-wrap gap-2">
                  <input
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    aria-label="Username to share with"
                    placeholder="Username"
                    className="h-10 min-w-0 flex-1 rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 text-sm text-white outline-none"
                  />
                  <select
                    aria-label="Share permission"
                    value={sharePermission}
                    onChange={(event) => setSharePermission(event.target.value as 'view' | 'edit')}
                    className="rounded-[10px] border border-solid border-white/10 bg-black/20 px-2.5 text-xs text-white"
                  >
                    <option value="view">Can view</option>
                    <option value="edit">Can edit</option>
                  </select>
                  <UiButton type="submit" variant="primary" disabled={!username.trim() || saving} loading={saving}>
                    Add
                  </UiButton>
                </form>
                <div className="space-y-2">
                  {sharedUsers.map((user) => (
                    <div
                      key={user.id}
                      className="flex items-center justify-between rounded-[10px] bg-white/[0.04] px-3 py-2 text-xs text-zinc-300"
                    >
                      <span>
                        {user.username} · {user.permission}
                      </span>
                      <button
                        type="button"
                        onClick={() => void removeShare(user.id)}
                        disabled={saving}
                        className="text-rose-300 hover:text-rose-200"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="mt-3 text-xs text-rose-300">
                {error}
              </p>
            )}
            {(dialog === 'add' || dialog === 'share') && (
              <div className="mt-5 flex justify-end">
                <UiButton variant="secondary" onClick={() => setDialog(null)}>
                  Close
                </UiButton>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
