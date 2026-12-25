import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Album as AlbumIcon, ArrowDownWideNarrow, Grid2X2, HardDrive,
  List, ListMusic, Music2, Plus, RefreshCw, Search, Shuffle, Trash2,
  Users, Video, WandSparkles, Play, X, Heart, MoreHorizontal,
} from 'lucide-react';
import { apiJson } from '../lib/api-client.js';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';
import VirtualGrid from '../components/library/VirtualGrid.tsx';
import LocalPlaylistImport from '../components/library/LocalPlaylistImport.tsx';
import VideoLibraryPanel from '../components/library/VideoLibraryPanel.tsx';

type Tab = 'albums' | 'artists' | 'playlists' | 'tracks' | 'videos';
type Song = {
  id: number; title: string; artist: string; artists?: Array<{ id: number; name: string }>;
  album?: string | null; albumId?: number | null; duration?: number; variant?: 'original' | 'instrumental' | 'vocal';
  hasArtwork?: boolean; artworkUrl?: string | null; artworkPath?: string | null;
  hasOriginal?: boolean; hasInstrumental?: boolean; hasVocal?: boolean; createdAt?: string;
};
type Album = { id: number; title: string; artistName: string; year?: number | null; songCount: number; artworkUrl?: string | null };
type Artist = { id: number; name: string; songCount: number; artworkUrl?: string | null; artistArtworkUrl?: string | null };
type Playlist = { id: number; name: string; description?: string | null; songCount?: number; isPublic?: boolean; isOwner?: boolean; canEdit?: boolean; coverUrl?: string | null; ownerName?: string | null };
type ExternalFavorite = { provider: string; externalId: string; title: string; artist: string; album?: string | null; artworkUrl?: string | null; externalUrl?: string | null };
type Payload<T> = { items?: T[]; songs?: T[]; albums?: T[]; artists?: T[]; playlists?: T[]; total?: number; nextCursor?: string | null };

const tabs: { id: Tab; label: string; icon: typeof Music2 }[] = [
  { id: 'albums', label: 'Albums', icon: AlbumIcon },
  { id: 'artists', label: 'Artists', icon: Users },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'tracks', label: 'Tracks', icon: Music2 },
  { id: 'videos', label: 'Videos', icon: Video },
];

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  return apiJson<T>(url, init);
}
function durationLabel(value?: number) {
  if (!value || !Number.isFinite(value)) return '—';
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}
function toPlaybackSong(song: Song): PlaybackSong {
  return {
    id: song.id, title: song.title, artist: song.artist,
    artists: song.artists?.map(item => ({ id: item.id, name: item.name })),
    album: song.album || undefined, albumId: song.albumId,
    duration: song.duration, hasArtwork: Boolean(song.artworkUrl || song.hasArtwork),
    hasInstrumental: song.hasInstrumental, hasVocal: song.hasVocal,
    variant: song.variant || 'original',
  };
}

function Artwork({ src, title, round = false }: { src?: string | null; title: string; round?: boolean }) {
  return <div className={`grid aspect-square shrink-0 place-items-center overflow-hidden border border-white/[0.07] bg-[#1b1d22] ${round ? 'rounded-full' : 'rounded-xl'}`}>
    {src ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Music2 className="h-9 w-9 text-zinc-600" aria-label={title} />}
  </div>;
}

export default function LibraryPage() {
  const params = useParams();
  const navigate = useNavigate();
  const { playQueue, addToQueue } = usePlayback();
  const tab = (tabs.some(item => item.id === params.tab) ? params.tab : 'albums') as Tab;
  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [savedLinks, setSavedLinks] = useState<ExternalFavorite[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState('all');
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

  const load = useCallback(async (signal?: AbortSignal) => {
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
        requestJson<{ favorites?: ExternalFavorite[] }>('/api/favorites/external', { signal }).catch(() => ({ favorites: [] })),
      ]);
      if (!signal?.aborted) { setPlaylists(data.playlists || []); setSavedLinks(saved.favorites || []); }
    }
  }, [tab]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setSelected([]);
    void load(controller.signal)
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Library could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  const refresh = async () => {
    if (tab === 'videos') { setVideoRefreshToken(value => value + 1); return; }
    setRefreshing(true);
    try { await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Library could not be refreshed.'); }
    finally { setRefreshing(false); }
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    const cursor = encodeURIComponent(nextCursor);
    try {
      if (tab === 'tracks') {
        const data = await requestJson<Payload<Song>>(`/api/songs?limit=500&sort=recent&order=desc&cursor=${cursor}`);
        setSongs(current => [...current, ...(data.items || data.songs || [])]);
        setNextCursor(data.nextCursor ?? null);
      } else if (tab === 'albums') {
        const data = await requestJson<Payload<Album>>(`/api/albums?limit=100&cursor=${cursor}`);
        setAlbums(current => [...current, ...(data.items || data.albums || [])]);
        setNextCursor(data.nextCursor ?? null);
      } else if (tab === 'artists') {
        const data = await requestJson<Payload<Artist>>(`/api/artists?limit=100&cursor=${cursor}`);
        setArtists(current => [...current, ...(data.items || data.artists || [])]);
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
    return songs.filter(song => {
      const matches = !needle || [song.title, song.artist, song.album].some(value => String(value || '').toLowerCase().includes(needle));
      return matches && (version === 'all' || song.variant === version);
    }).sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'artist' ? a.artist.localeCompare(b.artist) : sort === 'album' ? String(a.album || '').localeCompare(String(b.album || '')) : String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [songs, query, version, sort]);
  const filteredAlbums = useMemo(() => albums.filter(item => !query.trim() || `${item.title} ${item.artistName}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'artist' ? a.artistName.localeCompare(b.artistName) : b.id-a.id), [albums, query, sort]);
  const filteredArtists = useMemo(() => artists.filter(item => !query.trim() || item.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) => sort === 'title' ? a.name.localeCompare(b.name) : b.songCount-a.songCount), [artists, query, sort]);
  const filteredPlaylists = useMemo(() => playlists.filter(item => item.isOwner !== false && (!query.trim() || `${item.name} ${item.description || ''} ${item.ownerName || ''}`.toLowerCase().includes(query.trim().toLowerCase()))).sort((a,b) => sort === 'title' ? a.name.localeCompare(b.name) : b.id-a.id), [playlists, query, sort]);
  const filteredSharedPlaylists = useMemo(() => playlists.filter(item => item.isOwner === false && !item.isPublic && (!query.trim() || `${item.name} ${item.description || ''} ${item.ownerName || ''}`.toLowerCase().includes(query.trim().toLowerCase()))), [playlists, query]);
  const filteredPublicPlaylists = useMemo(() => playlists.filter(item => item.isPublic && item.isOwner === false && (!query.trim() || `${item.name} ${item.description || ''}`.toLowerCase().includes(query.trim().toLowerCase()))), [playlists, query]);
  const filteredSavedLinks = useMemo(() => savedLinks.filter(item => !query.trim() || `${item.title} ${item.artist} ${item.album || ''}`.toLowerCase().includes(query.trim().toLowerCase())), [savedLinks, query]);

  const changeTab = (next: Tab) => {
    setSelected([]); setQuery(''); setVersion('all');
    navigate(next === 'albums' ? '/library' : `/library/${next}`);
  };
  const playTracks = (list: Song[], shuffle = false) => {
    const queue = list.map(toPlaybackSong);
    if (shuffle) queue.sort(() => Math.random() - 0.5);
    if (queue.length) playQueue(queue);
  };
  const toggleSelected = (id: number) => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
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
      setFavoriteIds(current => { const next = new Set(current); if (isFavorite) next.delete(song.id); else next.add(song.id); return next; });
      setNotice(isFavorite ? `Removed “${song.title}” from favourites.` : `Added “${song.title}” to favourites.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Favourite could not be updated.'); }
  };

  const createPlaylist = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true); setError('');
    try {
      const result = await requestJson<{ playlist: Playlist }>('/api/playlists', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), description: newDescription.trim() || undefined, isPublic: false }),
      });
      if (!result.playlist?.id) throw new Error('The server returned an invalid playlist.');
      setPlaylists(current => [result.playlist, ...current]);
      setCreateOpen(false); setNewName(''); setNewDescription('');
      navigate(`/playlist/${result.playlist.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Playlist could not be created.'); }
    finally { setCreating(false); }
  };

  const addSongsToPlaylist = async (playlistId: number, songIds: number[]) => {
    if (!songIds.length) return;
    setActionBusy(playlistId); setError('');
    try {
      await requestJson(`/api/playlists/${playlistId}/songs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songIds }),
      });
      setNotice(`Added ${songIds.length} track${songIds.length === 1 ? '' : 's'} to the playlist.`);
      setSelected(current => current.filter(id => !songIds.includes(id)));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Tracks could not be added.'); }
    finally { setActionBusy(null); }
  };

  const addSelectedToPlaylist = (playlistId: number) => addSongsToPlaylist(playlistId, selected);

  const deletePlaylist = async (playlist: Playlist) => {
    if (!window.confirm(`Delete playlist “${playlist.name}”? This cannot be undone.`)) return;
    try {
      await requestJson(`/api/playlists/${playlist.id}`, { method: 'DELETE' });
      setPlaylists(current => current.filter(item => item.id !== playlist.id));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Playlist could not be deleted.'); }
  };

  const isCollectionTab = tab === 'albums' || tab === 'artists' || tab === 'playlists';
  const count = tab === 'tracks' ? filteredSongs.length : tab === 'albums' ? filteredAlbums.length : tab === 'artists' ? filteredArtists.length : tab === 'playlists' ? filteredPlaylists.length : 0;
  const hasPlaylistExtras = tab === 'playlists' && (filteredSharedPlaylists.length > 0 || filteredPublicPlaylists.length > 0 || filteredSavedLinks.length > 0);

  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="library">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[var(--yimzo-accent)]">Your collection</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Library</h1>
        <p className="mt-1 text-sm text-zinc-400">Your saved music, albums, artists and playlists.</p>
        <p className="mt-2 text-xs text-zinc-500">{loading ? 'Loading your collection…' : tab === 'videos' ? 'Browse saved music videos' : `${count.toLocaleString()} ${tab === 'tracks' ? 'tracks' : tab === 'albums' ? 'albums' : tab === 'artists' ? 'artists' : 'playlists'}`}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tab === 'playlists' && <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#180d14] hover:brightness-110"><Plus size={14}/>Create playlist</button>}
        <button type="button" onClick={() => navigate('/upgrade')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.05]"><WandSparkles size={14}/>Upgrade</button>
        <button type="button" onClick={() => navigate('/storage')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.05]"><HardDrive size={14}/>Storage</button>
        <button type="button" onClick={() => navigate('/trash')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.05]"><Trash2 size={14}/>Trash</button>
        <button type="button" aria-label="Refresh library" onClick={() => void refresh()} disabled={refreshing || loading} className="grid size-9 place-items-center rounded-xl border border-white/[0.09] text-zinc-400 hover:bg-white/[0.05] disabled:opacity-50"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''}/></button>
      </div>
    </header>

    <nav className="flex gap-1 overflow-x-auto border-b border-white/[0.08]" role="tablist" aria-label="Library categories">
      {tabs.map(item => { const Icon = item.icon; return <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => changeTab(item.id)} className={'-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold ' + (tab === item.id ? 'border-[var(--yimzo-accent)] text-white' : 'border-transparent text-zinc-500 hover:text-zinc-200')}><Icon size={16}/>{item.label}</button>; })}
    </nav>

    {tab !== 'videos' && <div className="flex flex-wrap items-center gap-2">
      <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-xl border border-white/[0.09] bg-[#141619] px-3 sm:max-w-xs"><Search size={15} className="text-zinc-500"/><input aria-label="Filter library" value={query} onChange={event => setQuery(event.target.value)} placeholder={`Filter ${tab}…`} className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-zinc-600"/></label>
      {tab === 'tracks' && <div className="flex gap-1" role="group" aria-label="Filter by version">{[['all','All versions'],['original','Original'],['instrumental','Instrumental'],['vocal','Vocal']].map(([value,label]) => <button key={value} type="button" aria-pressed={version === value} onClick={() => setVersion(value)} className={'rounded-lg px-3 py-2 text-[11px] font-semibold ' + (version === value ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]' : 'text-zinc-500 hover:bg-white/[0.04]')}>{label}</button>)}</div>}
      <div className="ml-auto flex items-center gap-2">
        <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] bg-[#141619] px-3 text-xs text-zinc-500"><ArrowDownWideNarrow size={14}/><span className="sr-only">Sort library</span><select aria-label="Sort library" value={sort} onChange={event => setSort(event.target.value)} className="bg-transparent text-zinc-300 outline-none"><option value="recent">Recently added</option><option value="title">Name</option><option value="artist">Artist</option><option value="album">Album</option></select></label>
        {isCollectionTab && <div className="flex rounded-xl border border-white/[0.09] bg-[#141619] p-1"><button type="button" onClick={() => setView('grid')} aria-label="Grid view" aria-pressed={view === 'grid'} className={'grid size-8 place-items-center rounded-lg ' + (view === 'grid' ? 'bg-white/[0.1] text-white' : 'text-zinc-600')}><Grid2X2 size={15}/></button><button type="button" onClick={() => setView('list')} aria-label="List view" aria-pressed={view === 'list'} className={'grid size-8 place-items-center rounded-lg ' + (view === 'list' ? 'bg-white/[0.1] text-white' : 'text-zinc-600')}><List size={15}/></button></div>}
      </div>
    </div>}

    {tab === 'tracks' && !loading && !error && <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => playTracks(filteredSongs)} disabled={!filteredSongs.length} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#180d14] disabled:opacity-40"><Play size={14}/>Play all</button><button type="button" onClick={() => playTracks(filteredSongs, true)} disabled={!filteredSongs.length} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 disabled:opacity-40"><Shuffle size={14}/>Shuffle</button><span className="ml-auto text-xs text-zinc-500">{filteredSongs.length} tracks</span></div>}

    {tab === 'tracks' && selected.length > 0 && <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--yimzo-accent)]/25 bg-[var(--yimzo-accent)]/[0.06] p-3" aria-label="Selected tracks actions"><span className="mr-auto text-xs font-semibold text-white">{selected.length} selected</span><button type="button" onClick={() => playTracks(filteredSongs.filter(item => selected.includes(item.id)))} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-zinc-200"><Play size={13}/>Play</button><button type="button" onClick={() => addToQueue(filteredSongs.filter(item => selected.includes(item.id)).map(toPlaybackSong))} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-zinc-200"><ListMusic size={13}/>Enqueue</button><select aria-label="Add selected tracks to playlist" defaultValue="" onChange={event => { const id = Number(event.target.value); if (id) void addSelectedToPlaylist(id); event.target.value = ''; }} disabled={!playlists.length || actionBusy !== null} className="h-9 max-w-48 rounded-lg border border-white/10 bg-[#17191d] px-2 text-xs text-zinc-200"><option value="">Add to playlist…</option>{playlists.filter(item => item.canEdit !== false).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button type="button" onClick={() => setSelected(filteredSongs.map(item => item.id))} className="h-9 rounded-lg border border-white/10 px-3 text-xs text-zinc-300">Select all</button><button type="button" onClick={() => setSelected([])} className="grid size-9 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.05]" aria-label="Clear selection"><X size={15}/></button></section>}

    {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] px-4 py-3 text-xs text-rose-200"><span>{error}</span><button type="button" onClick={() => void refresh()} className="shrink-0 underline">Retry</button></div>}
    {notice && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/[0.06] px-4 py-3 text-xs text-zinc-300"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={14}/></button></div>}

    {loading ? <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6" aria-busy="true">{Array.from({length:12},(_,index)=><div key={index}><div className="aspect-square animate-pulse rounded-xl bg-white/[0.05]"/><div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-white/[0.05]"/><div className="mt-2 h-2 w-1/2 animate-pulse rounded bg-white/[0.04]"/></div>)}</div>
    : tab === 'tracks' ? <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
      <div className="grid grid-cols-[28px_minmax(0,1fr)_0px_74px_42px_32px_32px] sm:grid-cols-[32px_minmax(0,1fr)_minmax(0,.8fr)_100px_54px_36px_36px] gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-zinc-600"><span/><span>Track</span><span className="hidden sm:block">Album</span><span>Version</span><span className="text-right">Time</span><span/><span/></div>
      {filteredSongs.map(song=><div key={song.id} className="grid grid-cols-[28px_minmax(0,1fr)_0px_74px_42px_32px_32px] sm:grid-cols-[32px_minmax(0,1fr)_minmax(0,.8fr)_100px_54px_36px_36px] items-center gap-3 border-b border-white/[0.05] px-4 py-3 last:border-0 hover:bg-white/[0.025]">
        <input type="checkbox" aria-label={`Select ${song.title}`} checked={selected.includes(song.id)} onChange={()=>toggleSelected(song.id)} className="accent-[var(--yimzo-accent)]"/>
        <div className="flex min-w-0 items-center gap-3"><div className="size-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.05]">{song.artworkUrl ? <img src={song.artworkUrl} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-zinc-600"><Music2 size={16}/></div>}</div><div className="min-w-0"><p className="truncate text-xs font-semibold text-zinc-200">{song.title}</p><p className="truncate text-[11px] text-zinc-500">{song.artist}</p></div></div>
        <span className="hidden truncate text-xs text-zinc-500 sm:block">{song.album || '—'}</span><span className="text-[10px] font-semibold capitalize text-zinc-500">{song.variant || 'original'}</span><span className="text-right text-[11px] tabular-nums text-zinc-600">{durationLabel(song.duration)}</span>
        <button type="button" onClick={()=>playTracks([song])} aria-label={`Play ${song.title}`} className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-[var(--yimzo-accent)]/15 hover:text-[var(--yimzo-accent)]"><Play size={14}/></button><details className="relative"><summary aria-label={`More options for ${song.title}`} className="grid size-8 cursor-pointer list-none place-items-center rounded-full text-zinc-400 hover:bg-white/[0.06] [&::-webkit-details-marker]:hidden"><MoreHorizontal size={15}/></summary><div className="absolute right-0 top-9 z-30 min-w-40 rounded-xl border border-white/10 bg-[#1b1d23] p-1.5 shadow-2xl"><button type="button" onClick={()=>void toggleFavorite(song)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"><Heart size={13} className={favoriteIds.has(song.id) ? "fill-current text-[var(--yimzo-accent)]" : "text-zinc-400"}/>{favoriteIds.has(song.id) ? "Remove favourite" : "Add to favourites"}</button>{playlists.filter(item=>item.canEdit!==false).length>0 && <div className="my-1 border-t border-white/[0.07] pt-1"><p className="px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-zinc-500">Add to playlist</p>{playlists.filter(item=>item.canEdit!==false).map(item=><button key={item.id} type="button" disabled={actionBusy===item.id} onClick={()=>void addSongsToPlaylist(item.id,[song.id])} className="block w-full truncate rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.07] disabled:opacity-50">{item.name}</button>)}</div>}</div></details>
      </div>)}
      {!filteredSongs.length && <div className="p-12 text-center text-sm text-zinc-500">{query ? 'No tracks match your filter.' : 'Your library has no tracks yet.'}</div>}
    </section>
    : tab === 'albums' || tab === 'artists' || tab === 'playlists' ? (count === 0 && !hasPlaylistExtras ? <div className="rounded-2xl border border-dashed border-white/[0.1] px-6 py-16 text-center"><Music2 className="mx-auto h-8 w-8 text-zinc-600"/><h2 className="mt-3 text-sm font-semibold text-zinc-200">{query ? 'No matches found' : `No ${tab} in your library yet`}</h2><p className="mt-1 text-xs text-zinc-500">{query ? 'Try a different filter.' : 'Items will appear here when they are added to your server library.'}</p></div> : view === 'grid' ? tab === 'albums' ? <VirtualGrid items={filteredAlbums} itemKey={item => item.id} renderItem={item => <article className="group min-w-0"><div className="relative"><button type="button" onClick={() => navigate(`/album/${item.id}`)} className="block w-full text-left"><Artwork src={item.artworkUrl} title={item.title}/></button><button type="button" onClick={() => void playCollection('albums', item.id)} aria-label={`Play album ${item.title}`} className="absolute bottom-3 right-3 grid size-10 place-items-center rounded-full bg-[var(--yimzo-accent)] text-[#180d14] shadow-lg transition-transform hover:scale-105"><Play size={15}/></button></div><button type="button" onClick={() => navigate(`/album/${item.id}`)} className="mt-2 block w-full text-left"><p className="truncate text-sm font-semibold text-zinc-200 group-hover:text-[var(--yimzo-accent)]">{item.title}</p><p className="mt-0.5 truncate text-xs text-zinc-500">{item.artistName} · {item.songCount} tracks</p></button></article>}/> : tab === 'artists' ? <VirtualGrid items={filteredArtists} itemKey={item => item.id} renderItem={item => <article className="group min-w-0 text-center"><div className="relative"><button type="button" onClick={() => navigate(`/artist/${item.id}`)} className="block w-full text-center"><Artwork src={item.artworkUrl || item.artistArtworkUrl} title={item.name} round/></button><button type="button" onClick={() => void playCollection('artists', item.id)} aria-label={`Shuffle artist ${item.name}`} className="absolute bottom-3 right-3 grid size-10 place-items-center rounded-full bg-[var(--yimzo-accent)] text-[#180d14] shadow-lg transition-transform hover:scale-105"><Shuffle size={15}/></button></div><button type="button" onClick={() => navigate(`/artist/${item.id}`)} className="mt-2 block w-full text-center"><p className="truncate text-sm font-semibold text-zinc-200 group-hover:text-[var(--yimzo-accent)]">{item.name}</p><p className="mt-0.5 truncate text-xs text-zinc-500">{item.songCount} tracks</p></button></article>}/> : <VirtualGrid items={filteredPlaylists} itemKey={item => item.id} renderItem={item => <article className="group min-w-0"><div className="relative"><button type="button" onClick={() => navigate(`/playlist/${item.id}`)} className="block w-full text-left"><Artwork src={item.coverUrl || null} title={item.name}/></button><button type="button" onClick={() => void playCollection('playlists', item.id)} aria-label={`Play playlist ${item.name}`} className="absolute bottom-3 right-3 grid size-10 place-items-center rounded-full bg-[var(--yimzo-accent)] text-[#180d14] shadow-lg transition-transform hover:scale-105"><Play size={15}/></button></div><button type="button" onClick={() => navigate(`/playlist/${item.id}`)} className="mt-2 block w-full text-left"><p className="truncate text-sm font-semibold text-zinc-200 group-hover:text-[var(--yimzo-accent)]">{item.name}</p><p className="mt-0.5 truncate text-xs text-zinc-500">{item.songCount ?? 0} tracks · {item.isPublic ? 'Public' : 'Private'}</p></button>{item.isOwner !== false && <button type="button" onClick={() => void deletePlaylist(item)} className="mt-1 inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300"><Trash2 size={12}/>Delete playlist</button>}</article>}/> : tab === 'albums' ? <div className="-mx-3"><VirtualGrid layout="list" rowHeight={72} items={filteredAlbums} itemKey={item => item.id} renderItem={item => <div className="flex h-full items-center gap-3 border-b border-white/[0.05] px-3"><button type="button" onClick={() => navigate(`/album/${item.id}`)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><div className="size-12 shrink-0 overflow-hidden rounded-lg"><Artwork src={item.artworkUrl} title={item.title}/></div><span className="min-w-0"><b className="block truncate text-sm text-zinc-200">{item.title}</b><small className="text-xs text-zinc-500">{item.artistName} · {item.songCount} tracks</small></span></button><button type="button" onClick={() => void playCollection('albums', item.id)} aria-label={`Play album ${item.title}`} className="grid size-9 shrink-0 place-items-center rounded-full text-zinc-400 hover:bg-[var(--yimzo-accent)]/15 hover:text-[var(--yimzo-accent)]"><Play size={15}/></button></div>}/></div> : tab === 'artists' ? <div className="-mx-3"><VirtualGrid layout="list" rowHeight={72} items={filteredArtists} itemKey={item => item.id} renderItem={item => <div className="flex h-full items-center gap-3 border-b border-white/[0.05] px-3"><button type="button" onClick={() => navigate(`/artist/${item.id}`)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><div className="size-12 shrink-0 overflow-hidden rounded-full"><Artwork src={item.artworkUrl || item.artistArtworkUrl} title={item.name} round/></div><span className="min-w-0"><b className="block truncate text-sm text-zinc-200">{item.name}</b><small className="text-xs text-zinc-500">{item.songCount} tracks</small></span></button><button type="button" onClick={() => void playCollection('artists', item.id)} aria-label={`Shuffle artist ${item.name}`} className="grid size-9 shrink-0 place-items-center rounded-full text-zinc-400 hover:bg-[var(--yimzo-accent)]/15 hover:text-[var(--yimzo-accent)]"><Shuffle size={15}/></button></div>}/></div> : <div className="-mx-3"><VirtualGrid layout="list" rowHeight={72} items={filteredPlaylists} itemKey={item => item.id} renderItem={item => <div className="flex h-full items-center gap-3 border-b border-white/[0.05] px-3"><button type="button" onClick={() => navigate(`/playlist/${item.id}`)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><div className="size-12 shrink-0 overflow-hidden rounded-lg"><Artwork src={item.coverUrl || null} title={item.name}/></div><span className="min-w-0"><b className="block truncate text-sm text-zinc-200">{item.name}</b><small className="text-xs text-zinc-500">{item.songCount ?? 0} tracks · {item.isPublic ? 'Public' : 'Private'}</small></span></button><button type="button" onClick={() => void playCollection('playlists', item.id)} aria-label={`Play playlist ${item.name}`} className="grid size-9 shrink-0 place-items-center rounded-full text-zinc-400 hover:bg-[var(--yimzo-accent)]/15 hover:text-[var(--yimzo-accent)]"><Play size={15}/></button>{item.isOwner !== false && <button type="button" onClick={() => void deletePlaylist(item)} aria-label={`Delete ${item.name}`} className="grid size-9 shrink-0 place-items-center rounded-lg text-zinc-500 hover:text-rose-300"><Trash2 size={15}/></button>}</div>}/></div>) : <VideoLibraryPanel refreshToken={videoRefreshToken} />}
    
    {nextCursor && ['tracks', 'albums', 'artists'].includes(tab) && <div className="flex justify-center py-3"><button type="button" onClick={() => void loadMore()} disabled={loadingMore || loading} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.1] px-5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.05] disabled:opacity-50">{loadingMore ? 'Loading…' : 'Load more'}</button></div>}

    {tab === 'playlists' && <div className="flex flex-col gap-7">
      <LocalPlaylistImport onImported={() => void refresh()} />
      {filteredSavedLinks.length > 0 && <section><div className="mb-3 flex items-baseline justify-between"><h2 className="text-sm font-bold text-white">Saved links</h2><span className="text-xs text-zinc-500">{filteredSavedLinks.length}</span></div><div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#141619]">{filteredSavedLinks.map(item=><div key={item.provider + ':' + item.externalId} className="flex items-center gap-3 border-b border-white/[0.05] px-3 py-3 last:border-0"><div className="size-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.05]">{item.artworkUrl ? <img src={item.artworkUrl} alt="" loading="lazy" className="h-full w-full object-cover"/> : <Music2 size={16} className="m-3 text-zinc-600"/>}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-zinc-200">{item.title}</p><p className="truncate text-[11px] text-zinc-500">{item.artist} · {item.provider}</p></div>{item.externalUrl && <a href={item.externalUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-[var(--yimzo-accent)] hover:underline">Open</a>}</div>)}</div></section>}
      {filteredSharedPlaylists.length > 0 && <section><div className="mb-3 flex items-baseline justify-between"><h2 className="text-sm font-bold text-white">Shared with you</h2><span className="text-xs text-zinc-500">{filteredSharedPlaylists.length}</span></div><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">{filteredSharedPlaylists.map(item=><button key={item.id} type="button" onClick={()=>navigate('/playlist/' + item.id)} className="min-w-0 text-left"><Artwork src={item.coverUrl} title={item.name}/><p className="mt-2 truncate text-sm font-semibold text-zinc-200">{item.name}</p><p className="mt-0.5 truncate text-xs text-zinc-500">{item.ownerName || 'Shared playlist'} · {item.songCount ?? 0} tracks</p></button>)}</div></section>}
      {filteredPublicPlaylists.length > 0 && <section><div className="mb-3 flex items-baseline justify-between"><h2 className="text-sm font-bold text-white">Public playlists</h2><span className="text-xs text-zinc-500">{filteredPublicPlaylists.length}</span></div><div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#141619]">{filteredPublicPlaylists.map(item=><button key={item.id} type="button" onClick={()=>navigate('/playlist/' + item.id)} className="flex items-center gap-3 border-b border-white/[0.05] px-3 py-3 text-left last:border-0 hover:bg-white/[0.03]"><div className="size-10 shrink-0 overflow-hidden rounded-lg"><Artwork src={item.coverUrl} title={item.name}/></div><span className="min-w-0 flex-1"><b className="block truncate text-xs text-zinc-200">{item.name}</b><small className="text-[11px] text-zinc-500">{item.songCount ?? 0} tracks · Public</small></span></button>)}</div></section>}
    </div>}

    {createOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onMouseDown={event=>{if(event.target===event.currentTarget)setCreateOpen(false);}}><form onSubmit={createPlaylist} role="dialog" aria-modal="true" aria-labelledby="create-library-playlist-title" className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#17191d] p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 id="create-library-playlist-title" className="text-base font-bold text-white">Create playlist</h2><button type="button" onClick={()=>setCreateOpen(false)} aria-label="Close dialog" className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06]"><X size={16}/></button></div><label className="mt-4 block text-xs font-semibold text-zinc-300">Playlist name<input autoFocus required maxLength={100} value={newName} onChange={event=>setNewName(event.target.value)} placeholder="Playlist name" className="mt-2 h-10 w-full rounded-xl border border-white/[0.1] bg-black/20 px-3 text-sm text-white outline-none focus:border-[var(--yimzo-accent)]"/></label><label className="mt-4 block text-xs font-semibold text-zinc-300">Description (optional)<textarea maxLength={500} rows={3} value={newDescription} onChange={event=>setNewDescription(event.target.value)} placeholder="Add a description" className="mt-2 w-full rounded-xl border border-white/[0.1] bg-black/20 px-3 py-2 text-sm text-white outline-none focus:border-[var(--yimzo-accent)]"/></label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>setCreateOpen(false)} className="h-9 rounded-xl border border-white/10 px-3 text-xs text-zinc-300">Cancel</button><button type="submit" disabled={!newName.trim()||creating} className="h-9 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-[#180d14] disabled:opacity-50">{creating?'Creating…':'Create playlist'}</button></div></form></div>}
  </main>;
}
