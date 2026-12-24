import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ListMusic, Plus, RefreshCw, Search, X } from 'lucide-react';
import { CatalogueArtworkCard, CatalogueEmpty, CatalogueSection } from '../components/jukebox/CatalogueUi';
import type { DiscoveryItemDto } from '../types/catalogue';

type LocalPlaylist = {
  id: number;
  name: string;
  description?: string | null;
  songCount?: number;
  songs?: unknown[];
  ownerName?: string | null;
  coverImageUrl?: string | null;
  coverPath?: string | null;
  isPublic?: boolean;
  [key: string]: unknown;
};
type HomePayload = { curatedPlaylists?: DiscoveryItemDto[]; providerWarnings?: string[] };
type Filter = 'all' | 'mine' | 'community' | 'discover';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}

function LocalPlaylistCard({ playlist, onOpen }: { playlist: LocalPlaylist; onOpen: () => void }) {
  const cover = playlist.coverImageUrl && /^(https?:|data:)/i.test(playlist.coverImageUrl)
    ? playlist.coverImageUrl
    : playlist.coverPath || playlist.coverImageUrl ? `/api/playlists/${playlist.id}/cover` : null;
  return <button type="button" aria-label={`Open playlist ${playlist.name}`} onClick={onOpen} className="group min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--yimzo-accent)]">
    <div className="relative aspect-square overflow-hidden rounded-xl border border-white/[0.07] bg-[#17191d]">
      {cover ? <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.035]" /> : <div className="grid h-full w-full place-items-center text-zinc-600"><ListMusic className="h-12 w-12" /></div>}
      <span className="absolute bottom-2 right-2 rounded-full border border-white/10 bg-black/65 px-2 py-1 text-[10px] font-semibold text-zinc-200 backdrop-blur">{playlist.isPublic ? 'Public' : 'Private'}</span>
    </div>
    <span className="mt-2 block truncate text-sm font-semibold text-zinc-100 group-hover:text-[var(--yimzo-accent)]">{playlist.name}</span>
    <span className="mt-0.5 block truncate text-xs text-zinc-500">{playlist.songCount ?? playlist.songs?.length ?? 0} songs · {playlist.ownerName || 'Your playlist'}</span>
  </button>;
}

export default function PlaylistsPage() {
  const navigate = useNavigate();
  const [localPlaylists, setLocalPlaylists] = useState<LocalPlaylist[]>([]);
  const [externalPlaylists, setExternalPlaylists] = useState<DiscoveryItemDto[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const [localResult, discoveryResult] = await Promise.allSettled([
      getJson<{ playlists?: LocalPlaylist[] }>('/api/playlists', signal),
      getJson<HomePayload>('/api/discovery/home', signal),
    ]);
    if (signal?.aborted) return;
    if (localResult.status === 'fulfilled') setLocalPlaylists(Array.isArray(localResult.value.playlists) ? localResult.value.playlists : []);
    if (discoveryResult.status === 'fulfilled') {
      setExternalPlaylists(Array.isArray(discoveryResult.value.curatedPlaylists) ? discoveryResult.value.curatedPlaylists.filter(item => item?.type === 'playlist') : []);
      setWarnings(Array.isArray(discoveryResult.value.providerWarnings) ? discoveryResult.value.providerWarnings : []);
    }
    const failures = [localResult, discoveryResult].filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length === 2) throw failures[0].reason;
    setError(failures.length ? 'Some playlist sources could not be loaded.' : '');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal)
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Playlists could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    try { await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Playlists could not be refreshed.'); }
    finally { setRefreshing(false); }
  };

  const createPlaylist = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    setError('');
    try {
      const response = await fetch('/api/playlists', {
        method: 'POST', credentials: 'include',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), description: newDescription.trim() || undefined, isPublic: false }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Playlist could not be created.');
      if (!payload?.playlist?.id) throw new Error('The server returned an invalid playlist.');
      setLocalPlaylists(current => [payload.playlist as LocalPlaylist, ...current]);
      setNewName('');
      setNewDescription('');
      setCreateOpen(false);
      navigate(`/playlist/${payload.playlist.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist could not be created.');
    } finally { setCreating(false); }
  };

  const filteredLocal = useMemo(() => localPlaylists.filter(item => {
    if (filter === 'community' || filter === 'discover') return false;
    const needle = query.trim().toLowerCase();
    return !needle || [item.name, item.description, item.ownerName].some(value => String(value || '').toLowerCase().includes(needle));
  }), [localPlaylists, filter, query]);
  const filteredExternal = useMemo(() => externalPlaylists.filter(item => {
    if (filter === 'mine' || filter === 'community') return false;
    const needle = query.trim().toLowerCase();
    return !needle || [item.title, item.subtitle, item.artist].some(value => String(value || '').toLowerCase().includes(needle));
  }), [externalPlaylists, filter, query]);

  const openExternal = (item: DiscoveryItemDto) => {
    navigate(`/discover?type=playlist&provider=${encodeURIComponent(item.provider)}&id=${encodeURIComponent(item.externalId)}`);
  };

  return <main data-page="playlists" className="mx-auto flex w-full max-w-[1680px] flex-col gap-7 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><ListMusic className="h-3.5 w-3.5" /> Your music collections</p><h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Playlists</h1><p className="mt-2 text-sm text-zinc-400">Your playlists on Yimzo, alongside curated playlists from the external catalogue.</p></div>
      <div className="flex gap-2"><button type="button" onClick={() => setCreateOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-[#180d14] hover:brightness-110"><Plus className="h-4 w-4" /> Create playlist</button><button type="button" onClick={() => void refresh()} disabled={refreshing || loading} aria-label="Refresh playlists" className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Refresh</span></button></div>
    </header>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.08] bg-[#141619] px-3.5 focus-within:border-[var(--yimzo-accent-border)] sm:max-w-md"><Search className="h-4 w-4 shrink-0 text-zinc-500" /><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search playlists" placeholder="Search playlists…" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Clear playlist search" className="text-zinc-500 hover:text-white"><X className="h-4 w-4" /></button>}</label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter playlists">{([{id:'all',label:'All playlists'},{id:'mine',label:'Your playlists'},{id:'discover',label:'Discover' }] as const).map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`rounded-full px-3 py-2 text-xs font-semibold transition ${filter === item.id ? 'bg-[var(--yimzo-accent)] text-[#180d14]' : 'border border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:text-white'}`}>{item.label}</button>)}</div>
    </div>
    {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.05] px-4 py-3 text-xs text-rose-200">{error}</p>}
    {warnings.length > 0 && <p role="status" className="text-xs text-amber-200/80">{warnings.join(' ')}</p>}
    {loading ? <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6" aria-busy="true" aria-label="Loading playlists">{Array.from({length:8},(_,index)=><div key={index} className="space-y-2"><div className="aspect-square animate-pulse rounded-xl bg-white/[0.05]" /><div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.05]" /><div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.035]" /></div>)}</div> : <>
      {(filter === 'all' || filter === 'mine') && <CatalogueSection title="Your playlists" subtitle="Playlists saved on your Yimzo server" action={<span className="text-xs text-zinc-500">{filteredLocal.length} playlists</span>}>{filteredLocal.length ? <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">{filteredLocal.map(playlist => <LocalPlaylistCard key={playlist.id} playlist={playlist} onOpen={() => navigate(`/playlist/${playlist.id}`)} />)}</div> : <CatalogueEmpty title={query ? 'No matching playlists' : 'No playlists yet'} body={query ? 'Try another search term.' : 'Create a playlist to start building your own collection.'} />}</CatalogueSection>}
      {(filter === 'all' || filter === 'discover') && <CatalogueSection title="Discover playlists" subtitle="Curated playlists from the external music catalogue" action={<span className="text-xs text-zinc-500">{filteredExternal.length} playlists</span>}>{filteredExternal.length ? <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">{filteredExternal.map(item => <CatalogueArtworkCard key={item.id} item={item} kind="playlist" onOpen={() => openExternal(item)} />)}</div> : <CatalogueEmpty title={query ? 'No matching playlists' : 'No curated playlists available'} body={query ? 'Try another search term.' : 'The external catalogue has not returned curated playlists yet.'} />}</CatalogueSection>}
    </>}
    {createOpen && <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="create-playlist-title"><button type="button" aria-label="Close create playlist dialog" onClick={() => setCreateOpen(false)} className="absolute inset-0" /><form onSubmit={event => void createPlaylist(event)} className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-white/10 bg-[#17191d] p-5 shadow-2xl"><header className="flex items-center justify-between"><div><h2 id="create-playlist-title" className="text-base font-bold text-white">Create playlist</h2><p className="mt-1 text-xs text-zinc-500">Start a new collection on your Yimzo server.</p></div><button type="button" onClick={() => setCreateOpen(false)} aria-label="Close" className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]"><X className="h-4 w-4" /></button></header><label className="block space-y-1.5"><span className="text-xs font-semibold text-zinc-300">Name</span><input autoFocus required maxLength={120} value={newName} onChange={event => setNewName(event.target.value)} placeholder="Playlist name" className="h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-[var(--yimzo-accent-border)]" /></label><label className="block space-y-1.5"><span className="text-xs font-semibold text-zinc-300">Description</span><textarea rows={3} maxLength={500} value={newDescription} onChange={event => setNewDescription(event.target.value)} placeholder="Optional description" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none focus:border-[var(--yimzo-accent-border)]" /></label><div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl px-4 py-2.5 text-xs font-semibold text-zinc-400 hover:bg-white/[0.06]">Cancel</button><button type="submit" disabled={!newName.trim() || creating} className="rounded-xl bg-[var(--yimzo-accent)] px-4 py-2.5 text-xs font-bold text-[#180d14] disabled:opacity-50">{creating ? 'Creating…' : 'Create playlist'}</button></div></form></div>}
  </main>;
}
