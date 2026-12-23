import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Clock3, Disc3, Music2, Search as SearchIcon, Users, X } from 'lucide-react';
import {
  CatalogueArtworkCard, CatalogueTrackRows, type CatalogueTrack,
} from '../components/jukebox/CatalogueUi';
import type { DiscoveryItemDto } from '../types/catalogue';
import { usePlayback } from '../context/PlaybackContext.tsx';

type Filter = 'all' | 'song' | 'album' | 'artist' | 'playlist';
type SearchPayload = {
  catalogueSongs: CatalogueTrack[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  cataloguePlaylists: DiscoveryItemDto[];
  providerWarnings?: string[];
};
const filters: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' }, { id: 'song', label: 'Songs' },
  { id: 'album', label: 'Albums' }, { id: 'artist', label: 'Artists' },
  { id: 'playlist', label: 'Playlists' },
];
async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}
function readRecent(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem('yimzo_search_recent') || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 10) : [];
  } catch { return []; }
}
function SearchBox({ value, onChange, onSubmit, compact = false }: {
  value: string; onChange: (value: string) => void; onSubmit: (event: FormEvent) => void; compact?: boolean;
}) {
  return <form onSubmit={onSubmit} className={`flex items-center gap-3 rounded-xl border border-white/[0.09] bg-[#141619] px-4 transition-colors focus-within:border-[var(--yimzo-accent)]/60 ${compact ? 'h-11' : 'h-14'}`}>
    <SearchIcon className="h-5 w-5 shrink-0 text-zinc-500" />
    <input value={value} onChange={event => onChange(event.target.value)} placeholder="Search songs, artists, albums or playlists…" aria-label="Search music" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />
    {value && <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="grid size-7 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-white/[0.07] hover:text-white"><X size={15} /></button>}
    <button type="submit" disabled={!value.trim()} className="rounded-lg bg-[var(--yimzo-accent)] px-4 py-2 text-xs font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">Search</button>
  </form>;
}
export default function SearchPage() {
  const { query = '' } = useParams();
  const navigate = useNavigate();
  const { playSong } = usePlayback();
  const [term, setTerm] = useState(query);
  const [filter, setFilter] = useState<Filter>('all');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [results, setResults] = useState<SearchPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [userPlaylists, setUserPlaylists] = useState<Array<{ id: number; name: string; canEdit?: boolean }>>([]);
  const [externalFavoriteKeys, setExternalFavoriteKeys] = useState<Set<string>>(() => new Set());
  const [downloadingTrackId, setDownloadingTrackId] = useState<string>();

  useEffect(() => { setTerm(query); setFilter('all'); }, [query]);
  useEffect(() => {
    const value = query.trim();
    if (!value) { setResults(null); setLoading(false); setError(''); return; }
    const controller = new AbortController();
    setResults(null);
    setLoading(true); setError('');
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: value });
      if (filter !== 'all') params.set('type', filter);
      void getJson<SearchPayload>('/api/discovery/search?' + params.toString(), controller.signal)
        .then(data => setResults(data))
        .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Search failed.'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query, filter]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = term.trim();
    if (!value) { navigate('/search'); return; }
    const next = [value, ...recent.filter(item => item.toLowerCase() !== value.toLowerCase())].slice(0, 10);
    setRecent(next);
    try { window.localStorage.setItem('yimzo_search_recent', JSON.stringify(next)); } catch { /* storage is optional */ }
    setFilter('all');
    navigate('/search/' + encodeURIComponent(value));
  };
  const openItem = useCallback((item: DiscoveryItemDto) => {
    navigate(`/${item.type}/${encodeURIComponent(item.provider)}/${encodeURIComponent(item.externalId)}`);
  }, [navigate]);
  const playTrack = useCallback((track: CatalogueTrack) => {
    if (!track.localSongId) return;
    playSong({
      id: track.localSongId, title: track.title,
      artist: track.artist || track.subtitle || 'Unknown Artist',
      album: track.album ?? undefined, duration: track.duration,
      hasArtwork: Boolean(track.artworkUrl),
    });
  }, [playSong]);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getJson<{ playlists?: Array<{ id: number; name: string; canEdit?: boolean }> }>('/api/playlists', controller.signal),
      getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>('/api/favorites/external', controller.signal),
    ]).then(([playlistData, favoriteData]) => {
      if (controller.signal.aborted) return;
      setUserPlaylists((playlistData.playlists ?? []).filter(item => item.canEdit !== false));
      setExternalFavoriteKeys(new Set((favoriteData.favorites ?? []).map(item => `${item.provider}:${item.externalId}`)));
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load search actions.');
    });
    return () => controller.abort();
  }, []);

  const toggleFavorite = useCallback(async (track: CatalogueTrack) => {
    const key = `${track.provider}:${track.externalId}`;
    const isFavorite = externalFavoriteKeys.has(key);
    const response = await fetch(isFavorite
      ? `/api/favorites/external/${encodeURIComponent(track.provider)}/${encodeURIComponent(track.externalId)}`
      : '/api/favorites/external', {
      method: isFavorite ? 'DELETE' : 'PUT', credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(isFavorite ? {} : { body: JSON.stringify({
        provider: track.provider, externalId: track.externalId, title: track.title,
        artist: track.artist || track.subtitle || 'Unknown Artist', album: track.album,
        artworkUrl: track.artworkUrl, duration: track.duration ?? 0, externalUrl: track.externalUrl,
      }) }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `Favourite update failed (HTTP ${response.status})`);
    setExternalFavoriteKeys(previous => {
      const next = new Set(previous);
      if (isFavorite) next.delete(key); else next.add(key);
      return next;
    });
  }, [externalFavoriteKeys]);

  const downloadTrack = useCallback(async (track: CatalogueTrack, targetPlaylistId?: number) => {
    const artist = track.artist || track.subtitle || 'Unknown Artist';
    const response = await fetch('/api/library/download-collection', {
      method: 'POST', credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collectionType: 'song', provider: track.provider, externalId: track.externalId,
        title: track.title, artist, artworkUrl: track.artworkUrl,
        ...(targetPlaylistId ? { targetPlaylistId } : {}),
        tracks: [{ provider: track.provider, externalId: track.externalId, title: track.title,
          artist, album: track.album, artworkUrl: track.artworkUrl, duration: track.duration ?? 0,
          trackNumber: track.trackNumber, discNumber: track.discNumber, releaseYear: track.releaseYear,
          isrc: track.isrc, versionTag: track.versionTag }],
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `Download request failed (HTTP ${response.status})`);
  }, []);
  const removeFromLibrary = useCallback(async (track: CatalogueTrack) => {
    if (track.libraryEntryId == null) return;
    const response = await fetch(`/api/library/entries/${track.libraryEntryId}`, { method: 'DELETE', credentials: 'include', headers: { Accept: 'application/json' } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `Could not remove library entry (HTTP ${response.status})`);
    setResults(current => current ? { ...current, catalogueSongs: current.catalogueSongs.filter(item => item.id !== track.id) } : current);
  }, []);

  const addTrackToPlaylist = useCallback(async (track: CatalogueTrack, playlistId: number) => {
    setDownloadingTrackId(track.id);
    try {
      await downloadTrack(track, playlistId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add track to playlist.');
    } finally {
      setDownloadingTrackId(undefined);
    }
  }, [downloadTrack]);

  const songs = results?.catalogueSongs ?? [];
  const albums = results?.catalogueAlbums ?? [];
  const artists = results?.catalogueArtists ?? [];
  const playlists = results?.cataloguePlaylists ?? [];
  const hasResults = songs.length + albums.length + artists.length + playlists.length > 0;

  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-7 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="search">
    {!query.trim() ? <>
      <header><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Your catalogue</p><h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Search</h1><p className="mt-1 text-sm text-zinc-400">Search the external catalogue and your available Yimzo music.</p></header>
      <SearchBox value={term} onChange={setTerm} onSubmit={submit} />
      <section className="grid gap-4 md:grid-cols-3" aria-label="Search tips">
        <article className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5"><Music2 className="text-[var(--yimzo-accent)]" size={21}/><h2 className="mt-3 text-sm font-semibold text-white">Find songs</h2><p className="mt-1 text-xs leading-5 text-zinc-400">Search by title, artist, album or track details.</p></article>
        <article className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5"><Disc3 className="text-[var(--yimzo-accent)]" size={21}/><h2 className="mt-3 text-sm font-semibold text-white">Explore albums</h2><p className="mt-1 text-xs leading-5 text-zinc-400">Browse releases, artwork and track listings.</p></article>
        <article className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5"><Users className="text-[var(--yimzo-accent)]" size={21}/><h2 className="mt-3 text-sm font-semibold text-white">Discover artists</h2><p className="mt-1 text-xs leading-5 text-zinc-400">Find artists and explore their music.</p></article>
      </section>
      {recent.length > 0 && <section><div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-white">Recent searches</h2><button type="button" onClick={() => { setRecent([]); try { window.localStorage.removeItem('yimzo_search_recent'); } catch { /* optional */ } }} className="text-xs text-zinc-500 hover:text-white">Clear history</button></div><div className="mt-3 flex flex-wrap gap-2">{recent.map(item => <button key={item} type="button" onClick={() => navigate('/search/' + encodeURIComponent(item))} className="flex h-9 items-center gap-2 rounded-full bg-white/[0.055] px-3.5 text-sm text-zinc-300 hover:bg-white/[0.1]"><Clock3 size={14}/>{item}</button>)}</div></section>}
    </> : <>
      <header className="flex flex-col gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Search results</p><h1 className="mt-1 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl">Results for “{query}”</h1><p className="mt-1 text-sm text-zinc-500">Live results from the Yimzo discovery catalogue.</p></div><SearchBox value={term} onChange={setTerm} onSubmit={submit} compact/><div className="flex gap-2 overflow-x-auto border-b border-white/[0.08] pb-3" role="group" aria-label="Filter results">{filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold ${filter === item.id ? 'bg-[var(--yimzo-accent)] text-black' : 'bg-white/[0.055] text-zinc-400 hover:bg-white/[0.09] hover:text-white'}`}>{item.label}</button>)}</div></header>
      {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200"><AlertCircle size={17}/>{error}</div>}
      {loading && <p role="status" className="text-xs text-zinc-500">Searching catalogue…</p>}
      {results?.providerWarnings?.length ? <p className="text-xs text-amber-200/80">{results.providerWarnings.join(' ')}</p> : null}
      {!loading && !error && !hasResults && <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 py-12 text-center"><Music2 className="mx-auto h-7 w-7 text-zinc-600"/><p className="mt-3 text-sm font-semibold text-zinc-300">No results found</p><p className="mt-1 text-xs text-zinc-500">Try another title, artist or album.</p></div>}
      {(filter === 'all' || filter === 'song') && songs.length > 0 && <section className="flex flex-col gap-3"><div><h2 className="text-xl font-semibold text-white">Songs</h2><p className="mt-1 text-xs text-zinc-500">{songs.length} matching tracks</p></div><div className="rounded-2xl border border-white/[0.07] bg-[#141619]/70 p-2"><CatalogueTrackRows tracks={songs} onPlay={playTrack} onDownload={track => { setDownloadingTrackId(track.id); void downloadTrack(track).catch(cause => setError(cause instanceof Error ? cause.message : 'Download failed.')).finally(() => setDownloadingTrackId(undefined)); }} downloadingTrackId={downloadingTrackId} onToggleFavorite={track => { void toggleFavorite(track).catch(cause => setError(cause instanceof Error ? cause.message : 'Favourite update failed.')); }} playlists={userPlaylists} onAddToPlaylist={(track, playlistId) => { void addTrackToPlaylist(track, playlistId); }} onRemoveFromLibrary={track => { void removeFromLibrary(track).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not remove library entry.')); }}/></div></section>}
      {(filter === 'all' || filter === 'album') && albums.length > 0 && <section className="flex flex-col gap-3"><h2 className="text-xl font-semibold text-white">Albums</h2><div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">{albums.map(item => <CatalogueArtworkCard key={item.id} item={item} kind="album" onOpen={() => openItem(item)}/>)}</div></section>}
      {(filter === 'all' || filter === 'artist') && artists.length > 0 && <section className="flex flex-col gap-3"><h2 className="text-xl font-semibold text-white">Artists</h2><div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">{artists.map(item => <CatalogueArtworkCard key={item.id} item={item} kind="artist" onOpen={() => openItem(item)}/>)}</div></section>}
      {(filter === 'all' || filter === 'playlist') && playlists.length > 0 && <section className="flex flex-col gap-3"><h2 className="text-xl font-semibold text-white">Playlists</h2><div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">{playlists.map(item => <CatalogueArtworkCard key={item.id} item={item} kind="playlist" onOpen={() => openItem(item)}/>)}</div></section>}
    </>}
  </main>;
}
