import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowUpDown, Clock3, Disc3, Download, GripVertical, ListMusic, MoreHorizontal, Pause, Pencil, Play, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import type { CatalogueTrack } from '../components/jukebox/CatalogueUi';
import { usePlayback } from '../context/PlaybackContext.tsx';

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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json', ...(init?.headers || {}) }, ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}
function durationLabel(value: PlaylistTrack['duration']) {
  if (typeof value === 'string' && value.includes(':')) return value;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export default function PlaylistDetailPage() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { playQueue, isPlaying, currentSong, pause, isShuffle, toggleShuffle } = usePlayback();
  const state = (location.state || {}) as { playlist?: Playlist; tracks?: PlaylistTrack[]; missingTracks?: PlaylistTrack[]; failedTracks?: PlaylistTrack[]; batch?: any; loaded?: boolean; found?: boolean };
  const [playlist, setPlaylist] = useState<Playlist | null>(state.playlist || null);
  const [tracks, setTracks] = useState<PlaylistTrack[]>(state.tracks || state.playlist?.tracks || []);
  const [loading, setLoading] = useState(!state.playlist && Number(params.id) > 0);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'all' | 'missing' | 'failed'>('all');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [sort, setSort] = useState<'order' | 'title' | 'artist' | 'album'>('order');
  const [reordering, setReordering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<'add' | 'edit' | 'share' | 'copy' | null>(null);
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
    const data = await requestJson<{ playlist: Playlist; songs?: PlaylistTrack[]; sharedUsers?: SharedUser[] }>(`/api/playlists/${playlistId}`, { signal });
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
      navigate(`/discover?type=playlist&provider=${encodeURIComponent(params.provider)}&id=${encodeURIComponent(params.externalId)}`, { replace: true });
      return;
    }
    if (!Number.isInteger(playlistId) || playlistId <= 0 || state.playlist) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Playlist could not be loaded.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [navigate, params.id, params.provider, params.externalId]);

  const visibleTracks = useMemo(() => {
    const source = view === 'missing' ? missingTracks : view === 'failed' ? failedTracks : tracks;
    const needle = query.trim().toLowerCase();
    const filtered = source.filter(track => {
      const artist = Array.isArray(track.artists) ? track.artists.map(item => typeof item === 'string' ? item : item.name).join(', ') : track.artist || '';
      return !needle || [track.title, track.name, artist, track.album, track.albumName].some(value => String(value || '').toLowerCase().includes(needle));
    });
    if (sort === 'order') return filtered;
    return [...filtered].sort((a, b) => {
      const value = (track: PlaylistTrack) => sort === 'artist' ? (Array.isArray(track.artists) ? String(track.artists[0] || '') : track.artist || '') : sort === 'album' ? (track.album || track.albumName || '') : (track.title || track.name || '');
      return value(a).localeCompare(value(b));
    });
  }, [tracks, missingTracks, failedTracks, view, query, sort]);

  const searchSongs = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!searchTerm.trim()) return;
    setSearching(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: searchTerm.trim(), type: 'song' });
      const result = await requestJson<SearchPayload>('/api/discovery/search?' + params.toString());
      setSearchResults(result.catalogueSongs || []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Song search failed.'); }
    finally { setSearching(false); }
  };

  const addTrack = async (track: CatalogueTrack) => {
    setSaving(true);
    setError('');
    try {
      if (track.localSongId) {
        await requestJson(`/api/playlists/${playlistId}/songs`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ songIds: [track.localSongId] }),
        });
        setActionMessage(`Added “${track.title}” to this playlist.`);
      } else {
        await requestJson('/api/library/download-collection', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collectionType: 'song', provider: track.provider, externalId: track.externalId,
            title: track.title, artist: track.artist || track.subtitle || 'Unknown Artist', artworkUrl: track.artworkUrl,
            targetPlaylistId: playlistId,
            tracks: [{ provider: track.provider, externalId: track.externalId, title: track.title, artist: track.artist || track.subtitle || 'Unknown Artist', album: track.album, artworkUrl: track.artworkUrl, duration: track.duration ?? 0, isrc: track.isrc, versionTag: track.versionTag }],
          }),
        });
        setActionMessage(`Queued “${track.title}” for download into this playlist.`);
      }
      await load();
      setSearchResults(current => current.filter(item => item.id !== track.id));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Track could not be added.'); }
    finally { setSaving(false); }
  };

  const saveDetails = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      const result = await requestJson<{ playlist: Playlist }>(`/api/playlists/${playlistId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editName.trim(), description: editDescription.trim() || null, isPublic }),
      });
      setPlaylist(current => ({ ...current, ...result.playlist }));
      setActionMessage('Playlist details saved.');
      setDialog(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Playlist details could not be saved.'); }
    finally { setSaving(false); }
  };

  const removeTrack = async (track: PlaylistTrack) => {
    if (!track.playlistSongId) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/playlists/${playlistId}/occurrences/${track.playlistSongId}`, { method: 'DELETE' });
      setTracks(current => current.filter(item => item.playlistSongId !== track.playlistSongId));
      setActionMessage(`Removed “${track.title || track.name || 'track'}” from this playlist.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Track could not be removed.'); }
    finally { setSaving(false); }
  };

  const moveTrack = async (track: PlaylistTrack, direction: -1 | 1) => {
    const index = tracks.findIndex(item => item.playlistSongId === track.playlistSongId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= tracks.length) return;
    const reordered = [...tracks];
    [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
    setTracks(reordered);
    try {
      await requestJson(`/api/playlists/${playlistId}/songs/reorder`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songOrders: reordered.map((item, position) => ({ playlistSongId: item.playlistSongId, position })).filter(item => item.playlistSongId) }),
      });
      setActionMessage('Playlist order saved.');
    } catch (cause) {
      setTracks(current => current);
      setError(cause instanceof Error ? cause.message : 'Playlist order could not be saved.');
      await load();
    }
  };

  const removePlaylist = async () => {
    if (!window.confirm('Delete this playlist? This cannot be undone.')) return;
    setSaving(true);
    try {
      await requestJson(`/api/playlists/${playlistId}`, { method: 'DELETE' });
      navigate('/library/playlists');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Playlist could not be deleted.'); }
    finally { setSaving(false); }
  };

  const copyPlaylist = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true);
    try {
      const result = await requestJson<{ playlist: Playlist }>(`/api/playlists/${playlistId}/copy`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(copyName.trim() ? { name: copyName.trim() } : {}),
      });
      navigate(`/playlist/${result.playlist.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Playlist could not be copied.'); }
    finally { setSaving(false); }
  };

  const addShare = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError('');
    try {
      const lookup = await requestJson<{ user: { id: number; username: string } }>('/api/users/lookup?username=' + encodeURIComponent(username.trim()));
      const next = [...sharedUsers.filter(item => item.id !== lookup.user.id), { ...lookup.user, permission: sharePermission }];
      await requestJson(`/api/playlists/${playlistId}/share`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shares: next.map(item => ({ userId: item.id, permission: item.permission })) }),
      });
      setSharedUsers(next); setUsername(''); setActionMessage(`Shared playlist with ${lookup.user.username}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'User could not be added.'); }
    finally { setSaving(false); }
  };

  const removeShare = async (userId: number) => {
    const next = sharedUsers.filter(item => item.id !== userId);
    setSaving(true);
    try {
      await requestJson(`/api/playlists/${playlistId}/share`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shares: next.map(item => ({ userId: item.id, permission: item.permission })) }),
      });
      setSharedUsers(next); setActionMessage('Sharing permissions updated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sharing settings could not be updated.'); }
    finally { setSaving(false); }
  };

  const uploadCover = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('Choose a JPEG, PNG or WebP image.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Cover image must be 5 MB or smaller.'); return; }
    setCoverBusy(true); setError('');
    try {
      const result = await requestJson<Playlist>(`/api/playlists/${playlistId}/cover`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      setPlaylist(current => ({ ...current, ...result }));
      setActionMessage('Playlist cover updated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Cover could not be uploaded.'); }
    finally { setCoverBusy(false); if (coverInputRef.current) coverInputRef.current.value = ''; }
  };

  const deleteCover = async () => {
    setCoverBusy(true);
    try {
      const result = await requestJson<{ playlist: Playlist }>(`/api/playlists/${playlistId}/cover`, { method: 'DELETE' });
      setPlaylist(current => ({ ...current, ...result.playlist }));
      setActionMessage('Playlist cover removed.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Cover could not be removed.'); }
    finally { setCoverBusy(false); }
  };

  const playAll = () => {
    const songs = tracks.filter(track => Number.isInteger(Number(track.id)) && Number(track.id) > 0).map(track => ({
      id: Number(track.id), title: track.title || track.name || 'Unknown title',
      artist: Array.isArray(track.artists) ? track.artists.map(item => typeof item === 'string' ? item : item.name).join(', ') : track.artist || 'Unknown artist',
      album: track.album || track.albumName || undefined, duration: Number(track.duration) || 0,
      hasArtwork: Boolean(track.artworkUrl || track.hasArtwork), hasInstrumental: Boolean(track.hasInstrumental), hasVocal: Boolean(track.hasVocal),
    }));
    if (songs.length) playQueue(songs);
  };

  if (loading) return <main className="mx-auto max-w-[1680px] px-4 pt-8" aria-busy="true"><div className="h-56 animate-pulse rounded-2xl bg-white/[0.05]"/></main>;
  if (!playlist) return <main className="mx-auto flex max-w-[1680px] flex-col items-center gap-3 px-4 pt-24 text-center"><ListMusic size={34} className="text-zinc-500"/><h1 className="text-xl font-semibold text-white">Playlist not found</h1><p className="text-sm text-zinc-500">{error || 'This playlist may have been removed from the library.'}</p><Link to="/library/playlists" className="mt-2 rounded-xl bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white">Back to playlists</Link></main>;

  const totalDuration = tracks.reduce((sum, track) => sum + (Number(track.duration) || 0), 0);
  const subtitle = [tracks.length + (tracks.length === 1 ? ' track' : ' tracks'), totalDuration ? Math.floor(totalDuration / 60) + ' min' : '', playlist.isPublic ? 'Public playlist' : 'Private playlist'].filter(Boolean).join(' · ');
  const isCurrentPlaylistPlaying = isPlaying && tracks.some(track => Number(track.id) === currentSong?.id);

  return <main className="mx-auto flex max-w-[1680px] flex-col gap-8 pb-28">
    <header className="relative isolate flex min-h-[300px] flex-col justify-end overflow-hidden border-b border-white/[0.06]">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_15%,rgba(244,114,182,.2),transparent_48%),linear-gradient(180deg,rgba(244,114,182,.08),transparent)]"/>
      <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-7 pt-5 sm:px-6 md:flex-row md:items-end md:gap-8 lg:px-10">
        <div className="grid size-48 shrink-0 place-items-center self-center overflow-hidden rounded-2xl border border-white/[0.08] bg-[#17191c] text-[var(--yimzo-accent)] shadow-[0_24px_60px_rgba(0,0,0,.4)] md:self-auto sm:size-56">{playlist.coverUrl ? <img src={playlist.coverUrl} alt={title} className="size-full object-cover"/> : <ListMusic size={64}/>}</div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 max-md:items-center max-md:text-center">
          <span className="text-[11px] font-bold uppercase tracking-[.16em] text-zinc-400">Playlist</span>
          <h1 className="max-w-4xl break-words text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-5xl xl:text-[64px]">{title}</h1>
          <p className="text-sm text-zinc-400"><span className="font-semibold text-zinc-200">{playlist.ownerName || 'Your library'}</span>{subtitle ? ' · ' + subtitle : ''}</p>
          {playlist.description && <p className="max-w-2xl text-sm leading-6 text-zinc-400">{playlist.description}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2.5 max-md:justify-center">
            <button type="button" onClick={() => isCurrentPlaylistPlaying ? pause() : playAll()} aria-label={isCurrentPlaylistPlaying ? 'Pause playlist' : 'Play playlist'} className="flex size-14 shrink-0 items-center justify-center rounded-full bg-[var(--yimzo-accent)] text-black shadow-lg">{isCurrentPlaylistPlaying ? <Pause size={20} fill="currentColor"/> : <Play size={20} fill="currentColor"/>}</button>
            <button type="button" onClick={playAll} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Play size={14}/>Play all</button>
            <button type="button" aria-label="Shuffle playlist" aria-pressed={isShuffle} onClick={toggleShuffle} className={'flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold hover:bg-white/[0.07] ' + (isShuffle ? 'text-[var(--yimzo-accent)]' : 'text-zinc-300')}>Shuffle</button>
            {canEdit && <button type="button" onClick={() => {setSearchTerm('');setSearchResults([]);setDialog('add')}} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Plus size={15}/>Add songs</button>}
            {isOwner && <button type="button" onClick={() => coverInputRef.current?.click()} disabled={coverBusy} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Upload size={14}/>Upload cover</button>}
            {isOwner && playlist.coverUrl && <button type="button" onClick={() => void deleteCover()} disabled={coverBusy} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Trash2 size={14}/>Remove cover</button>}
            {isOwner && <button type="button" onClick={() => {setEditName(playlist.name || '');setEditDescription(playlist.description || '');setIsPublic(Boolean(playlist.isPublic));setDialog('edit')}} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Pencil size={14}/>Edit details</button>}
            {!isOwner && <button type="button" onClick={() => {setCopyName(`Copy of ${title}`);setDialog('copy')}} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]">Save copy</button>}
            {isOwner && <button type="button" onClick={() => setDialog('share')} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]">Sharing settings</button>}
            <a href={`/api/playlists/${playlistId}/m3u`} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Download size={14}/>Export M3U</a>
            <div className="relative">
              <button type="button" aria-label="More playlist actions" aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)} className="grid size-10 place-items-center rounded-full border border-white/[0.12] text-zinc-200 hover:bg-white/[0.07]"><MoreHorizontal size={19}/></button>
              {menuOpen && <div role="menu" className="absolute right-0 top-12 z-30 min-w-52 rounded-xl border border-white/10 bg-[#1b1d21] p-1 shadow-2xl">
                <button type="button" role="menuitem" onClick={() => {setMenuOpen(false);setDialog('edit');setEditName(playlist.name || '');setEditDescription(playlist.description || '');setIsPublic(Boolean(playlist.isPublic))}} className="block w-full rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]">Playlist information</button>
                {isOwner && <button type="button" role="menuitem" onClick={() => {setMenuOpen(false);void removePlaylist()}} className="block w-full rounded-lg px-3 py-2.5 text-left text-xs text-rose-300 hover:bg-white/[0.07]">Delete playlist</button>}
              </div>}
            </div>
          </div>
        </div>
      </div>
    </header>
    <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose playlist cover image" className="hidden" onChange={event => void uploadCover(event.target.files?.[0])}/>
    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-4 px-4 sm:px-6 lg:px-10">
      {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.05] px-4 py-3 text-xs text-rose-200">{error}</p>}
      {actionMessage && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] px-4 py-3 text-xs text-emerald-200">{actionMessage}</p>}
      {batch?.spotify_playlist_id && <section className="rounded-xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5" aria-label="Playlist diagnostics"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-white">Playlist diagnostics</h2><p className="mt-1 text-xs text-zinc-500">Review playlist matching and download issues</p></div><button type="button" onClick={() => setShowDiagnostics(value => !value)} aria-expanded={showDiagnostics} className="rounded-lg px-3 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06]">{showDiagnostics ? 'Hide diagnostics' : 'Check diagnostics'}</button></div>{showDiagnostics && <div className="mt-4 divide-y divide-white/[0.07] rounded-lg border border-white/[0.07]"><div className="flex items-center justify-between px-3 py-3 text-xs"><span className="text-zinc-400">Tracks in playlist</span><span className="font-semibold text-white">{tracks.length}</span></div><div className="flex items-center justify-between px-3 py-3 text-xs"><span className="text-zinc-400">Missing from library</span><span className="font-semibold text-white">{missingTracks.length}</span></div><div className="flex items-center justify-between px-3 py-3 text-xs"><span className="text-zinc-400">Failed downloads</span><span className="font-semibold text-white">{failedTracks.length}</span></div><p className="px-3 py-3 text-xs text-zinc-500">Detailed provider diagnostics are not available for this playlist yet.</p></div>}</section>}
      {playlist.hiddenCount ? <section className="rounded-xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5" aria-label="Hidden playlist tracks"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-white">Hidden tracks ({playlist.hiddenCount})</h2><p className="mt-1 text-xs text-zinc-500">Tracks hidden from this imported playlist</p></div><button type="button" onClick={() => setShowHidden(value => !value)} aria-expanded={showHidden} className="rounded-lg px-3 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06]">{showHidden ? 'Hide tracks' : 'Show hidden tracks'}</button></div>{showHidden && <p className="mt-4 rounded-lg border border-dashed border-white/[0.1] p-5 text-center text-xs text-zinc-500">Hidden track details are not available from the current playlist API.</p>}</section> : null}
      <section className="flex flex-col gap-3" aria-label="Playlist tracks">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#141619] px-3"><Search size={16} className="text-zinc-500"/><input type="search" aria-label="Search playlist tracks" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search playlist…" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none"/>{query && <button type="button" aria-label="Clear playlist search" onClick={() => setQuery('')}><X size={14}/></button>}</label>
          <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#141619] p-1" role="group" aria-label="Playlist track filter"><button type="button" aria-pressed={view === 'all'} onClick={() => setView('all')} className={'rounded-lg px-3 py-2 text-xs font-semibold ' + (view === 'all' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-white')}>All {tracks.length}</button>{missingTracks.length > 0 && <button type="button" aria-pressed={view === 'missing'} onClick={() => setView('missing')} className={'rounded-lg px-3 py-2 text-xs font-semibold ' + (view === 'missing' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-white')}>Missing {missingTracks.length}</button>}{failedTracks.length > 0 && <button type="button" aria-pressed={view === 'failed'} onClick={() => setView('failed')} className={'rounded-lg px-3 py-2 text-xs font-semibold ' + (view === 'failed' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-white')}>Failed {failedTracks.length}</button>}</div>
          <label className="ml-auto flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-[#141619] px-3 text-xs text-zinc-500"><ArrowUpDown size={14}/><select aria-label="Sort playlist tracks" value={sort} disabled={reordering} onChange={event => setSort(event.target.value as typeof sort)} className="bg-transparent text-zinc-300 outline-none"><option value="order">Playlist order</option><option value="title">Title</option><option value="artist">Artist</option><option value="album">Album</option></select></label>
          {canEdit && <button type="button" onClick={() => { setSort('order'); setQuery(''); setView('all'); setReordering(value => !value); }} aria-pressed={reordering} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs font-semibold text-zinc-300"><GripVertical size={14}/>{reordering ? 'Done' : 'Reorder'}</button>}
        </div>
        <div className="overflow-hidden rounded-xl border border-white/[0.07]">
          <div className="grid h-10 grid-cols-[32px_minmax(0,1fr)_minmax(90px,.7fr)_64px] items-center gap-3 border-b border-white/[0.08] bg-white/[0.025] px-3 text-[10px] font-bold uppercase tracking-wider text-zinc-500 sm:grid-cols-[32px_minmax(0,1.5fr)_minmax(110px,.8fr)_minmax(70px,.5fr)_100px]"><span className="text-center">#</span><span>Title</span><span className="hidden sm:block">Album</span><span className="text-right"><Clock3 size={13} className="inline"/></span><span/></div>
          {visibleTracks.length ? visibleTracks.map((track, index) => {
            const trackTitle = track.title || track.name || 'Untitled track';
            const artist = Array.isArray(track.artists) ? track.artists.map(item => typeof item === 'string' ? item : item.name).join(', ') : track.artist || 'Unknown artist';
            return <div key={track.playlistSongId || track.id || index} className="group grid min-h-16 grid-cols-[32px_minmax(0,1fr)_minmax(90px,.7fr)_64px] items-center gap-3 px-3 hover:bg-white/[0.04] sm:grid-cols-[32px_minmax(0,1.5fr)_minmax(110px,.8fr)_minmax(70px,.5fr)_100px]">
              <span className="flex items-center justify-center text-xs text-zinc-500">{index + 1}</span>
              <div className="flex min-w-0 items-center gap-3"><div className="size-10 shrink-0 overflow-hidden rounded-md bg-white/[0.05]">{track.artworkUrl ? <img src={track.artworkUrl} alt="" className="size-full object-cover"/> : <div className="grid size-full place-items-center text-zinc-600"><Disc3 size={17}/></div>}</div><div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{trackTitle}</p><p className="truncate text-xs text-zinc-500">{artist}</p></div></div>
              <span className="hidden truncate text-xs text-zinc-500 sm:block">{track.album || track.albumName || '—'}</span>
              <span className="text-right text-xs tabular-nums text-zinc-500">{durationLabel(track.duration)}</span>
              <span className="flex justify-end gap-1">
                {reordering && canEdit ? <><button type="button" aria-label={`Move ${trackTitle} up`} disabled={index === 0 || saving} onClick={() => void moveTrack(track, -1)} className="rounded p-1 text-zinc-400 disabled:opacity-30">↑</button><button type="button" aria-label={`Move ${trackTitle} down`} disabled={index === visibleTracks.length - 1 || saving} onClick={() => void moveTrack(track, 1)} className="rounded p-1 text-zinc-400 disabled:opacity-30">↓</button></> : canEdit ? <button type="button" aria-label={`Remove ${trackTitle} from playlist`} disabled={saving} onClick={() => void removeTrack(track)} className="grid size-8 place-items-center rounded-lg text-zinc-500 hover:bg-white/[0.07] hover:text-rose-300"><Trash2 size={15}/></button> : null}
              </span>
            </div>;
          }) : <div className="flex min-h-52 flex-col items-center justify-center gap-2 px-5 text-center"><p className="text-sm font-semibold text-zinc-300">{query ? 'No matching tracks' : 'This playlist is empty'}</p><p className="max-w-sm text-xs leading-5 text-zinc-500">{query ? 'Try another search term.' : 'Add songs to this playlist to see them here.'}</p></div>}
        </div>
      </section>
    </div>
    {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation" onMouseDown={event => {if (event.target === event.currentTarget) setDialog(null);}}>
      <section role="dialog" aria-modal="true" aria-label={dialog === 'add' ? 'Add songs to playlist' : dialog === 'share' ? 'Playlist sharing settings' : dialog === 'copy' ? 'Save playlist copy' : 'Edit playlist details'} className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#17191d] p-5 shadow-2xl">
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-white">{dialog === 'add' ? 'Add songs to playlist' : dialog === 'share' ? 'Sharing settings' : dialog === 'copy' ? 'Save playlist copy' : 'Edit playlist details'}</h2><button type="button" aria-label="Close dialog" onClick={() => setDialog(null)} className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06]"><X size={17}/></button></div>
        {dialog === 'add' ? <div className="mt-5 space-y-3">
          <form onSubmit={event => void searchSongs(event)} className="flex gap-2"><input value={searchTerm} onChange={event => setSearchTerm(event.target.value)} aria-label="Search songs to add" placeholder="Search songs, artists…" className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none"/><button type="submit" disabled={!searchTerm.trim() || searching} className="rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-black">{searching ? 'Searching…' : 'Search'}</button></form>
          <div className="max-h-72 space-y-1 overflow-y-auto">{searchResults.map(track => <div key={track.id} className="flex items-center gap-3 rounded-lg p-2 hover:bg-white/[0.04]"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-white">{track.title}</p><p className="truncate text-xs text-zinc-500">{track.artist || track.subtitle}</p></div><button type="button" disabled={saving} onClick={() => void addTrack(track)} className="rounded-lg bg-white/[0.08] px-3 py-2 text-xs font-semibold text-white">Add</button></div>)}{!searching && searchTerm && searchResults.length === 0 && <p className="py-6 text-center text-xs text-zinc-500">No songs found. Search for a title or artist.</p>}</div>
        </div> : dialog === 'edit' ? <form onSubmit={event => void saveDetails(event)} className="mt-5 space-y-3">
          <label className="block space-y-1.5 text-xs text-zinc-300">Name<input required maxLength={100} value={editName} onChange={event => setEditName(event.target.value)} className="h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white"/></label>
          <label className="block space-y-1.5 text-xs text-zinc-300">Description<textarea maxLength={500} rows={3} value={editDescription} onChange={event => setEditDescription(event.target.value)} className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white"/></label>
          <label className="flex items-center gap-2 text-xs text-zinc-300"><input type="checkbox" checked={isPublic} onChange={event => setIsPublic(event.target.checked)}/> Make playlist public</label>
          <button type="submit" disabled={!editName.trim() || saving} className="rounded-xl bg-[var(--yimzo-accent)] px-4 py-2.5 text-xs font-bold text-black">{saving ? 'Saving…' : 'Save changes'}</button>
        </form> : dialog === 'copy' ? <form onSubmit={event => void copyPlaylist(event)} className="mt-5 space-y-3"><label className="block space-y-1.5 text-xs text-zinc-300">New playlist name<input value={copyName} onChange={event => setCopyName(event.target.value)} maxLength={100} className="h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white"/></label><button type="submit" disabled={saving} className="rounded-xl bg-[var(--yimzo-accent)] px-4 py-2.5 text-xs font-bold text-black">Save copy</button></form> : <div className="mt-5 space-y-3">
          <form onSubmit={event => void addShare(event)} className="flex flex-wrap gap-2"><input value={username} onChange={event => setUsername(event.target.value)} aria-label="Username to share with" placeholder="Username" className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white"/><select aria-label="Share permission" value={sharePermission} onChange={event => setSharePermission(event.target.value as 'view' | 'edit')} className="rounded-xl border border-white/10 bg-black/20 px-2 text-xs text-white"><option value="view">Can view</option><option value="edit">Can edit</option></select><button type="submit" disabled={!username.trim() || saving} className="rounded-xl bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-black">Add</button></form>
          <div className="space-y-2">{sharedUsers.map(user => <div key={user.id} className="flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2 text-xs text-zinc-300"><span>{user.username} · {user.permission}</span><button type="button" onClick={() => void removeShare(user.id)} disabled={saving} className="text-rose-300">Remove</button></div>)}</div>
        </div>}
        {error && <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p>}
        <div className="mt-5 flex justify-end"><button type="button" onClick={() => setDialog(null)} className="rounded-lg bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white">Close</button></div>
      </section>
    </div>}
  </main>;
}
