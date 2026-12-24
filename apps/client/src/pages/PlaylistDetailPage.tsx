import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowUpDown, Clock3, Copy, Disc3, Download, FileArchive, Globe, GripVertical, Heart, Link2, ListMusic, MoreHorizontal, Pause, Pencil, Play, Plus, Search, Share2, Shuffle, Trash2, Upload, Users, X } from 'lucide-react';

type PlaylistTrack = {
  id?: string | number;
  title?: string;
  name?: string;
  artist?: string;
  artists?: string[];
  album?: string;
  albumName?: string;
  artworkUrl?: string;
  cover?: string;
  duration?: number | string;
  available?: boolean;
  status?: string;
};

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
  const state = (location.state || {}) as { playlist?: any; tracks?: PlaylistTrack[]; missingTracks?: PlaylistTrack[]; failedTracks?: PlaylistTrack[]; batch?: any; loaded?: boolean; found?: boolean };
  const [resolvedPlaylist, setResolvedPlaylist] = useState<any>(state.playlist || null);
  const [resolvedTracks, setResolvedTracks] = useState<PlaylistTrack[]>(state.tracks || state.playlist?.tracks || []);
  const [detailLoading, setDetailLoading] = useState(!state.playlist && Number.isInteger(Number(params.id)) && Number(params.id) > 0);
  const [detailFound, setDetailFound] = useState(state.found !== false);
  const [detailError, setDetailError] = useState('');
  const playlist = resolvedPlaylist || state.playlist || {};
  const title = playlist.title || playlist.name || params.id || params.externalId || 'Playlist';
  const tracks = Array.isArray(playlist.tracks) ? playlist.tracks : resolvedTracks;
  const missingTracks = Array.isArray(state.missingTracks) ? state.missingTracks : [];
  const failedTracks = Array.isArray(state.failedTracks) ? state.failedTracks : [];
  const batch = playlist.batch || state.batch || null;
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'all' | 'missing' | 'failed'>('all');
  const [sort, setSort] = useState<'order' | 'title' | 'artist' | 'album'>('order');
  const [playing, setPlaying] = useState(false);
  const [shuffled, setShuffled] = useState(false);
  const [liked, setLiked] = useState(Boolean(playlist.liked));
  const [reordering, setReordering] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAddSongs, setShowAddSongs] = useState(false);
  const [showDescription, setShowDescription] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const loaded = state.loaded !== false && !detailLoading;
  const found = state.found !== false && detailFound;

  useEffect(() => {
    if (params.provider && params.externalId) {
      navigate(`/discover?type=playlist&provider=${encodeURIComponent(params.provider)}&id=${encodeURIComponent(params.externalId)}`, { replace: true });
      return;
    }
    const playlistId = Number(params.id);
    if (!Number.isInteger(playlistId) || playlistId <= 0 || state.playlist) return;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError('');
    void fetch(`/api/playlists/${playlistId}`, { credentials: 'include', headers: { Accept: 'application/json' }, signal: controller.signal })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload?.message || payload?.error || `Playlist request failed (HTTP ${response.status})`);
        if (!payload?.playlist) throw new Error('The server returned an invalid playlist response.');
        setResolvedPlaylist({ ...payload.playlist, tracks: Array.isArray(payload.songs) ? payload.songs : [] });
        setResolvedTracks(Array.isArray(payload.songs) ? payload.songs : []);
        setDetailFound(true);
      })
      .catch(cause => {
        if (controller.signal.aborted) return;
        setDetailFound(false);
        setDetailError(cause instanceof Error ? cause.message : 'Playlist could not be loaded.');
      })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [navigate, params.id, params.provider, params.externalId, state.playlist]);

  const visibleTracks = useMemo(() => {
    const source = view === 'missing' ? missingTracks : view === 'failed' ? failedTracks : tracks;
    const needle = query.trim().toLowerCase();
    const filtered = source.filter((track) => {
      const artist = Array.isArray(track.artists) ? track.artists.join(', ') : track.artist || '';
      return !needle || [track.title, track.name, artist, track.album, track.albumName].some((value) => String(value || '').toLowerCase().includes(needle));
    });
    if (sort === 'order') return filtered;
    return [...filtered].sort((a, b) => {
      const left = sort === 'artist' ? (a.artist || a.artists?.[0] || '') : sort === 'album' ? (a.album || a.albumName || '') : (a.title || a.name || '');
      const right = sort === 'artist' ? (b.artist || b.artists?.[0] || '') : sort === 'album' ? (b.album || b.albumName || '') : (b.title || b.name || '');
      return left.localeCompare(right);
    });
  }, [tracks, missingTracks, view, query, sort]);

  if (!loaded) return <main className="mx-auto flex max-w-[1680px] flex-col gap-7 px-4 pt-8 sm:px-6 lg:px-10" aria-busy="true"><div className="flex gap-6"><div className="size-48 animate-pulse rounded-2xl bg-white/[0.06]"/><div className="flex-1 space-y-4 pt-8"><div className="h-3 w-24 rounded bg-white/[0.06]"/><div className="h-12 w-2/3 rounded bg-white/[0.06]"/><div className="h-4 w-1/2 rounded bg-white/[0.06]"/></div></div><div className="h-14 rounded-xl bg-white/[0.04]"/><div className="h-14 rounded-xl bg-white/[0.04]"/></main>;
  if (!found) return <main className="mx-auto flex max-w-[1680px] flex-col items-center gap-3 px-4 pt-24 text-center"><ListMusic size={34} className="text-zinc-500"/><h1 className="text-xl font-semibold text-white">Playlist not found</h1><p className="text-sm text-zinc-500">{detailError || 'This playlist may have been removed from the library.'}</p><Link to="/library/playlists" className="mt-2 rounded-xl bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white">Back to playlists</Link></main>;

  const totalDuration = tracks.reduce((sum, track) => sum + (Number(track.duration) || 0), 0);
  const duration = totalDuration > 0 ? Math.floor(totalDuration / 60) + ' min' : '';
  const owner = playlist.owner || playlist.creator || 'Your library';
  const subtitle = [tracks.length + (tracks.length === 1 ? ' track' : ' tracks'), duration, playlist.visibility === 'public' ? 'Public playlist' : playlist.visibility === 'shared' ? 'Shared playlist' : 'Private playlist'].filter(Boolean).join(' · ');

  return <main className="mx-auto flex max-w-[1680px] flex-col gap-8 pb-28">
    <header className="relative isolate flex min-h-[300px] flex-col justify-end overflow-hidden border-b border-white/[0.06]">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_15%,rgba(244,114,182,.2),transparent_48%),linear-gradient(180deg,rgba(244,114,182,.08),transparent)]"/>
      <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-7 pt-5 sm:px-6 md:flex-row md:items-end md:gap-8 lg:px-10">
        <div className="grid size-48 shrink-0 place-items-center self-center overflow-hidden rounded-2xl border border-white/[0.08] bg-[#17191c] text-[var(--yimzo-accent)] shadow-[0_24px_60px_rgba(0,0,0,.4)] md:self-auto sm:size-56">
          {playlist.cover || playlist.artworkUrl ? <img src={playlist.cover || playlist.artworkUrl} alt={title} className="size-full object-cover"/> : <ListMusic size={64}/>}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 max-md:items-center max-md:text-center">
          <span className="text-[11px] font-bold uppercase tracking-[.16em] text-zinc-400">Playlist</span>
          <h1 className="max-w-4xl break-words text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-5xl xl:text-[64px]">{title}</h1>
          <p className="text-sm text-zinc-400"><span className="font-semibold text-zinc-200">{owner}</span>{subtitle ? ' · ' + subtitle : ''}</p>
          {playlist.description && <p className="max-w-2xl text-sm leading-6 text-zinc-400">{playlist.description}</p>}
          {batch?.expected_count > 0 && <div className="mb-1 w-full max-w-sm rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2.5"><div className="flex items-center justify-between gap-3 text-xs"><span className="font-semibold text-zinc-300">Playlist download</span><span className="tabular-nums text-zinc-400">{batch.completed_count || 0} / {batch.expected_count}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full rounded-full bg-[var(--yimzo-accent)]" style={{width: Math.min(100, ((batch.completed_count || 0) / batch.expected_count) * 100) + '%'}}/></div><p className="mt-2 text-[11px] text-zinc-500">{batch.missing_count ? batch.missing_count + ' tracks still missing' : 'Playlist downloads complete'}</p></div>}
          <div className="mt-3 flex flex-wrap items-center gap-2.5 max-md:justify-center">
            <button type="button" onClick={() => setPlaying(value => !value)} aria-label={playing ? 'Pause playlist' : 'Play playlist'} className="flex size-14 shrink-0 items-center justify-center rounded-full bg-[var(--yimzo-accent)] text-black shadow-lg transition-transform hover:scale-105 active:scale-95">{playing ? <Pause size={20} fill="currentColor"/> : <Play size={20} fill="currentColor"/>}</button>
            <button type="button" aria-label="Shuffle playlist" aria-pressed={shuffled} onClick={() => setShuffled(value => !value)} className={'flex size-10 items-center justify-center rounded-full border border-white/[0.12] transition-colors hover:bg-white/[0.07] '+(shuffled ? 'text-[var(--yimzo-accent)]' : 'text-zinc-200')}><Shuffle size={17}/></button>
            <button type="button" onClick={() => setShowAddSongs(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 transition-colors hover:bg-white/[0.07]"><Plus size={15}/>Add songs</button>
            {batch?.missing_count > 0 && <button type="button" onClick={() => setView('missing')} className="flex h-10 items-center gap-2 rounded-full bg-[var(--yimzo-accent)] px-3 text-xs font-semibold text-black"><Download size={14}/>Download missing ({batch.missing_count})</button>}
            {playlist.manual && playlist.mine && !playlist.liked && <button type="button" onClick={() => setShowDescription(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Pencil size={14}/>Edit details</button>}
            {playlist.manual && playlist.mine && !playlist.liked && !playlist.cover && <button type="button" onClick={() => coverInputRef.current?.click()} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Upload size={14}/>Upload cover</button>}
            {playlist.manual && playlist.mine && playlist.cover && <button type="button" onClick={() => setShowDescription(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Trash2 size={14}/>Remove cover</button>}
            {!playlist.mine && playlist.visibility === 'public' && <button type="button" onClick={() => setLiked(value => !value)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Heart size={14}/>{playlist.followed ? 'Following' : 'Follow'}</button>}
            {!playlist.mine && <button type="button" onClick={() => setShowDescription(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Copy size={14}/>Save copy</button>}
            {playlist.mine && playlist.visibility !== 'private' && <button type="button" onClick={() => setShowShare(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Share2 size={14}/>Share</button>}
            {playlist.mine && !playlist.manual && <button type="button" onClick={() => setShowDescription(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07]"><Link2 size={14}/>Detach</button>}
            {tracks.length > 0 && <button type="button" onClick={() => setShowDescription(true)} className="hidden h-10 items-center gap-2 rounded-full px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07] sm:flex"><FileArchive size={14}/>Download ZIP</button>}
            <button type="button" aria-label={liked ? 'Unlike playlist' : 'Like playlist'} aria-pressed={liked} onClick={() => setLiked(value => !value)} className={'grid size-10 place-items-center rounded-full border border-white/[0.12] transition-colors hover:bg-white/[0.07] '+(liked ? 'text-[var(--yimzo-accent)]' : 'text-zinc-200')}><Heart size={17} fill={liked ? 'currentColor' : 'none'}/></button>
            <div className="relative">
              <button type="button" aria-label="More playlist actions" aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)} className="grid size-10 place-items-center rounded-full border border-white/[0.12] text-zinc-200 hover:bg-white/[0.07]"><MoreHorizontal size={19}/></button>
              {menuOpen && <div role="menu" className="absolute right-0 top-12 z-30 min-w-52 rounded-xl border border-white/10 bg-[#1b1d21] p-1 shadow-2xl"><button type="button" role="menuitem" onClick={() => {setMenuOpen(false);setShowDescription(true)}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]">Playlist information</button>{playlist.mine && !playlist.liked && <button type="button" role="menuitem" onClick={() => {setMenuOpen(false);setShowDescription(true)}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"><Pencil size={14}/>Rename playlist</button>}<button type="button" role="menuitem" onClick={() => {setMenuOpen(false);setShowAddSongs(true)}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"><Plus size={14}/>Add songs</button>{playlist.mine && playlist.visibility !== 'private' && <button type="button" role="menuitem" onClick={() => {setMenuOpen(false);setShowShare(true)}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"><Share2 size={14}/>Sharing settings</button>}<button type="button" role="menuitem" onClick={() => setMenuOpen(false)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"><Download size={14}/>Download playlist</button></div>}
            </div>
          </div>
        </div>
      </div>
    </header>

    <input ref={coverInputRef} type="file" accept="image/*" aria-label="Choose playlist cover image" className="hidden" />

    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 sm:px-6 lg:px-10">
      {batch?.spotify_playlist_id && <section className="rounded-xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5" aria-label="Playlist diagnostics">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-white">Playlist diagnostics</h2><p className="mt-1 text-xs text-zinc-500">Review playlist matching and download issues</p></div><button type="button" onClick={() => setShowDiagnostics(value => !value)} aria-expanded={showDiagnostics} className="rounded-lg px-3 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06]">{showDiagnostics ? 'Hide diagnostics' : 'Check diagnostics'}</button></div>
        {showDiagnostics && <div className="mt-4 divide-y divide-white/[0.07] rounded-lg border border-white/[0.07]"><div className="flex items-center justify-between px-3 py-3 text-xs"><span className="text-zinc-400">Tracks in playlist</span><span className="font-semibold text-white">{tracks.length}</span></div><div className="flex items-center justify-between px-3 py-3 text-xs"><span className="text-zinc-400">Missing from library</span><span className="font-semibold text-white">{missingTracks.length}</span></div><div className="flex items-center justify-between px-3 py-3 text-xs"><span className="text-zinc-400">Failed downloads</span><span className="font-semibold text-white">{failedTracks.length}</span></div><p className="px-3 py-3 text-xs text-zinc-500">Detailed provider diagnostics will be connected during the backend phase.</p></div>}
      </section>}
      {playlist.hiddenCount > 0 && <section className="rounded-xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5" aria-label="Hidden playlist tracks"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-white">Hidden tracks ({playlist.hiddenCount})</h2><p className="mt-1 text-xs text-zinc-500">Tracks hidden from this imported playlist</p></div><button type="button" onClick={() => setShowHidden(value => !value)} aria-expanded={showHidden} className="rounded-lg px-3 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06]">{showHidden ? 'Hide tracks' : 'Show hidden tracks'}</button></div>{showHidden && <p className="mt-4 rounded-lg border border-dashed border-white/[0.1] p-5 text-center text-xs text-zinc-500">Hidden track details will be available when playlist data is connected.</p>}</section>}
      <section className="flex flex-col gap-3" aria-label="Playlist tracks">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#141619] px-3 focus-within:border-[var(--yimzo-accent)] sm:max-w-xs"><Search size={16} className="shrink-0 text-zinc-500"/><input type="search" aria-label="Search playlist tracks" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search playlist…" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600"/>{query && <button type="button" aria-label="Clear playlist search" onClick={() => setQuery('')} className="text-zinc-500 hover:text-white"><X size={14}/></button>}</label>
          <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#141619] p-1" role="group" aria-label="Playlist track filter">
            <button type="button" aria-pressed={view === 'all'} onClick={() => setView('all')} className={'rounded-lg px-3 py-2 text-xs font-semibold '+(view === 'all' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-white')}>All <span className="ml-1 text-zinc-500">{tracks.length}</span></button>
            {missingTracks.length > 0 && <button type="button" aria-pressed={view === 'missing'} onClick={() => setView('missing')} className={'rounded-lg px-3 py-2 text-xs font-semibold '+(view === 'missing' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-white')}>Missing <span className="ml-1 text-zinc-500">{missingTracks.length}</span></button>}
            {failedTracks.length > 0 && <button type="button" aria-pressed={view === 'failed'} onClick={() => setView('failed')} className={'rounded-lg px-3 py-2 text-xs font-semibold '+(view === 'failed' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-white')}>Failed <span className="ml-1 text-zinc-500">{failedTracks.length}</span></button>}
          </div>
          <label className="ml-auto flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-[#141619] px-3 text-xs text-zinc-500"><ArrowUpDown size={14}/><select aria-label="Sort playlist tracks" value={sort} onChange={event => setSort(event.target.value as typeof sort)} className="bg-transparent text-zinc-300 outline-none"><option value="order">Playlist order</option><option value="title">Title</option><option value="artist">Artist</option><option value="album">Album</option></select></label>
          <button type="button" onClick={() => setReordering(value => !value)} aria-pressed={reordering} className={'inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs font-semibold '+(reordering ? 'border-[var(--yimzo-accent)] text-[var(--yimzo-accent)]' : 'text-zinc-400 hover:bg-white/[0.05]')}><GripVertical size={14}/>{reordering ? 'Done' : 'Reorder'}</button>
        </div>
        {query && <p className="text-xs text-zinc-500" aria-live="polite">Showing {visibleTracks.length} of {(view === 'missing' ? missingTracks : view === 'failed' ? failedTracks : tracks).length} tracks</p>}
        <div className="overflow-hidden rounded-xl border border-white/[0.07]">
          <div className="grid h-10 grid-cols-[32px_minmax(0,1fr)_minmax(90px,.7fr)_64px] items-center gap-3 border-b border-white/[0.08] bg-white/[0.025] px-3 text-[10px] font-bold uppercase tracking-wider text-zinc-500 sm:grid-cols-[32px_minmax(0,1.5fr)_minmax(110px,.8fr)_minmax(70px,.5fr)_64px]"><span className="text-center">#</span><span>Title</span><span className="hidden sm:block">Album</span><span className="text-right"><Clock3 size={13} className="inline"/></span><span/></div>
          {visibleTracks.length ? visibleTracks.map((track, index) => {
            const trackTitle = track.title || track.name || 'Untitled track';
            const artist = Array.isArray(track.artists) ? track.artists.join(', ') : track.artist || 'Unknown artist';
            return <div key={track.id || index} className="group grid min-h-16 grid-cols-[32px_minmax(0,1fr)_minmax(90px,.7fr)_64px] items-center gap-3 px-3 transition-colors hover:bg-white/[0.04] sm:grid-cols-[32px_minmax(0,1.5fr)_minmax(110px,.8fr)_minmax(70px,.5fr)_64px]">
              <span className="flex items-center justify-center text-xs text-zinc-500">{reordering ? <GripVertical size={15}/> : index + 1}</span>
              <div className="flex min-w-0 items-center gap-3"><div className="size-10 shrink-0 overflow-hidden rounded-md bg-white/[0.05]">{track.artworkUrl || track.cover ? <img src={track.artworkUrl || track.cover} alt="" className="size-full object-cover"/> : <div className="grid size-full place-items-center text-zinc-600"><Disc3 size={17}/></div>}</div><div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{trackTitle}</p><p className="truncate text-xs text-zinc-500">{artist}</p></div></div>
              <span className="hidden truncate text-xs text-zinc-500 sm:block">{track.album || track.albumName || '—'}</span>
              <span className="text-right text-xs tabular-nums text-zinc-500">{durationLabel(track.duration)}</span>
              <span className="flex justify-end"><button type="button" aria-label={'More options for ' + trackTitle} className="grid size-8 place-items-center rounded-lg text-zinc-500 opacity-100 hover:bg-white/[0.07] hover:text-white sm:opacity-0 sm:group-hover:opacity-100"><MoreHorizontal size={16}/></button></span>
            </div>;
          }) : <div className="flex min-h-52 flex-col items-center justify-center gap-2 px-5 text-center"><span className="grid size-11 place-items-center rounded-xl bg-white/[0.04] text-zinc-500"><Search size={19}/></span><p className="text-sm font-semibold text-zinc-300">{query ? 'No matching tracks' : view === 'missing' ? 'No missing tracks' : view === 'failed' ? 'No failed tracks' : 'This playlist is empty'}</p><p className="max-w-sm text-xs leading-5 text-zinc-500">{query ? 'Try another search term.' : view === 'missing' ? 'All playlist tracks are accounted for.' : view === 'failed' ? 'No failed downloads are currently reported.' : 'Add songs to this playlist to see them here.'}</p></div>}
        </div>
      </section>
    </div>

    {(showAddSongs || showDescription || showShare) && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation" onMouseDown={event => {if (event.target === event.currentTarget) {setShowAddSongs(false);setShowDescription(false);setShowShare(false);}}}><section role="dialog" aria-modal="true" aria-label={showAddSongs ? 'Add songs to playlist' : showShare ? 'Playlist sharing settings' : 'Playlist information'} className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#17191d] p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-base font-semibold text-white">{showAddSongs ? 'Add songs to playlist' : showShare ? 'Sharing settings' : 'Playlist information'}</h2><button type="button" aria-label="Close dialog" onClick={() => {setShowAddSongs(false);setShowDescription(false);setShowShare(false)}} className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06]"><X size={17}/></button></div>{showAddSongs ? <div className="mt-5 flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/10 text-center"><Plus size={22} className="text-zinc-500"/><p className="text-sm text-zinc-300">Song selection will be connected in the backend phase.</p></div> : showShare ? <div className="mt-5 space-y-3"><p className="text-sm text-zinc-400">Control how this playlist is shared. Sharing actions will be connected during the backend phase.</p><div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-sm text-zinc-300"><Globe size={15} className="mr-2 inline"/> {playlist.visibility || 'Private'} playlist</div></div> : <p className="mt-4 text-sm leading-6 text-zinc-400">{playlist.description || 'No description has been added to this playlist.'}</p>}<div className="mt-5 flex justify-end"><button type="button" onClick={() => {setShowAddSongs(false);setShowDescription(false);setShowShare(false)}} className="rounded-lg bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white">Close</button></div></section></div>}
  </main>;
}
