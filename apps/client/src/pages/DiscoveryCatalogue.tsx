import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Disc3, Download, ListPlus, Loader2, MoreVertical, Music2, Play, RefreshCw, Search, Sparkles, Users } from 'lucide-react';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import type { DiscoveryItemDto } from '../types/catalogue';

type CatalogueTrack = DiscoveryItemDto & { duration?: number; previewUrl?: string | null };
type DiscoveryHome = {
  trendingTracks: CatalogueTrack[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  recentlyAdded: Array<{ id: number; title: string; artist: string; album?: string | null; artworkUrl?: string | null; duration?: number | null }>;
  providerWarnings: string[];
  cachedAt?: string;
};
type SearchResults = {
  catalogueSongs: CatalogueTrack[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  cataloguePlaylists: DiscoveryItemDto[];
  providerWarnings: string[];
};
type CatalogueFilter = 'all' | 'song' | 'album' | 'artist' | 'playlist';

const FILTERS: Array<{ value: CatalogueFilter; label: string }> = [
  { value: 'all', label: 'All results' }, { value: 'song', label: 'Songs' },
  { value: 'album', label: 'Albums' }, { value: 'artist', label: 'Artists' },
  { value: 'playlist', label: 'Playlists' },
];

function formatDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function isDiscoveryItem(value: unknown): value is DiscoveryItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<DiscoveryItemDto>;
  return typeof item.id === 'string' && typeof item.title === 'string' &&
    typeof item.type === 'string' && typeof item.provider === 'string';
}

function availability(item: DiscoveryItemDto): { label: string; className: string; detail: string } {
  switch (item.state) {
    case 'ready_for_playback':
    case 'available_locally':
      return { label: 'Available on server', className: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300', detail: 'A matching local item is present on this Yimzo server.' };
    case 'processing':
      return { label: 'Processing', className: 'border-amber-300/25 bg-amber-300/10 text-amber-200', detail: 'This item is being processed on the server.' };
    case 'download_queued':
      return { label: 'Queued', className: 'border-amber-300/25 bg-amber-300/10 text-amber-200', detail: 'A download is queued on the server.' };
    case 'downloading':
      return { label: 'Downloading', className: 'border-sky-300/25 bg-sky-300/10 text-sky-200', detail: 'The server is downloading this item.' };
    case 'download_failed':
      return { label: 'Download failed', className: 'border-rose-300/25 bg-rose-300/10 text-rose-200', detail: item.downloadError || 'The latest download attempt failed.' };
    case 'added_to_library':
      return { label: 'In library · audio unverified', className: 'border-violet-300/25 bg-violet-300/10 text-violet-200', detail: 'This catalogue item is saved, but usable local audio has not been confirmed.' };
    default:
      return { label: 'Not on server', className: 'border-white/10 bg-white/[0.04] text-zinc-400', detail: 'Found in the external catalogue; no matching local audio is confirmed.' };
  }
}

function AvailabilityBadge({ item, compact = false }: { item: DiscoveryItemDto; compact?: boolean }) {
  const status = availability(item);
  return (
    <span title={status.detail} className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${compact ? 'text-[9px]' : 'text-[10px]'} ${status.className}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{status.label}</span>
    </span>
  );
}

function ItemGrid({ items, kind }: { items: DiscoveryItemDto[]; kind: 'song' | 'album' | 'artist' | 'playlist' }) {
  if (!items.length) return <p className="py-5 text-sm text-zinc-500">Nothing to show yet.</p>;
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {items.map((item) => (
        <article key={item.id} className="group min-w-0 rounded-2xl border border-white/[0.06] bg-[#121419] p-3 transition duration-200 hover:-translate-y-0.5 hover:border-white/[0.14] hover:bg-[#171a20]">
          <div className={kind === 'artist' ? 'mx-auto aspect-square w-full max-w-[220px] overflow-hidden rounded-full' : 'aspect-square overflow-hidden rounded-xl'}>
            <SafeArtwork src={item.artworkUrl} alt={item.title} kind={kind} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.025]" iconClassName="h-10 w-10 text-zinc-600" />
          </div>
          <div className="mt-3 min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-100" title={item.title}>{item.title}</p>
            <p className="mt-1 truncate text-xs text-zinc-500" title={item.subtitle}>{item.subtitle || item.artist || item.provider}</p>
            <div className="mt-2"><AvailabilityBadge item={item} compact /></div>
            <div className="mt-3 flex items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
              <button type="button" disabled title="Playback will be connected in the next integration phase" aria-label={"Play " + item.title} className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.035] text-[10px] font-semibold text-zinc-400 opacity-75"><Play className="h-3 w-3" />Play</button>
              <button type="button" disabled title="Downloads will be connected in the next integration phase" aria-label={"Download " + item.title} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-zinc-400 opacity-75"><Download className="h-3.5 w-3.5" /></button>
              <button type="button" disabled title="Playlist actions will be connected in the next integration phase" aria-label={"Add " + item.title + " to playlist"} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-zinc-400 opacity-75"><ListPlus className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function TrackList({ tracks }: { tracks: CatalogueTrack[] }) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  if (!tracks.length) return <p className="py-5 text-sm text-zinc-500">No tracks available.</p>;
  return (
    <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#121419]">
      {tracks.map((track, index) => {
        const isAvailable = track.state === 'available_locally' || track.state === 'ready_for_playback';
        const isBusy = track.state === 'download_queued' || track.state === 'downloading' || track.state === 'processing';
        const primaryLabel = isAvailable ? 'Play' : track.state === 'download_failed' ? 'Retry Download' : track.state === 'download_queued' ? 'Queued' : track.state === 'downloading' ? 'Downloading' : track.state === 'processing' ? 'Processing' : 'Download';
        return (
          <div key={track.id} className="flex min-w-0 items-center gap-3 px-3 py-3 transition-colors hover:bg-white/[0.025] sm:px-4">
            <span className="w-5 shrink-0 text-center text-xs tabular-nums text-zinc-600">{index + 1}</span>
            <SafeArtwork src={track.artworkUrl} alt={track.title} kind="song" className="h-11 w-11 shrink-0 rounded-lg" iconClassName="h-5 w-5 text-zinc-600" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-zinc-100">{track.title}</p>
              <p className="mt-0.5 truncate text-xs text-zinc-500">{track.artist || track.subtitle}{track.album ? ` · ${track.album}` : ''}</p>
            </div>
            <span className="hidden shrink-0 text-xs text-zinc-600 sm:block">{formatDuration(track.duration)}</span>
            <div className="hidden sm:block"><AvailabilityBadge item={track} compact /></div>
            <div className="relative flex shrink-0 items-center gap-1">
              <button type="button" disabled title={isAvailable ? 'Playback will be connected in the next integration phase' : isBusy ? primaryLabel : 'Downloads will be connected in the next integration phase'} aria-label={`${primaryLabel} ${track.title}`} className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold ${isAvailable ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300' : isBusy ? 'border-amber-300/20 bg-amber-300/10 text-amber-200' : 'border-[var(--yimzo-accent)]/25 bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]'} disabled:cursor-not-allowed disabled:opacity-75`}>
                {isAvailable ? <Play className="h-3.5 w-3.5" /> : isBusy ? <Loader2 className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{primaryLabel}</span>
              </button>
              <button type="button" onClick={() => setOpenMenuId(openMenuId === track.id ? null : track.id)} aria-label={`More options for ${track.title}`} aria-expanded={openMenuId === track.id} title="More options" className="grid h-8 w-8 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-zinc-300 transition hover:bg-white/[0.09] hover:text-white">
                <MoreVertical className="h-4 w-4" />
              </button>
              {openMenuId === track.id && (
                <div className="absolute right-0 top-10 z-30 w-56 rounded-xl border border-white/10 bg-[#1a1d24] p-3 shadow-2xl">
                  <p className="text-xs font-semibold text-white">Song information</p>
                  <p className="mt-2 text-[11px] text-zinc-400">Source: <span className="text-zinc-200">{track.provider}</span></p>
                  <p className="mt-1 text-[11px] text-zinc-400">Server status: <span className="text-zinc-200">{availability(track).label}</span></p>
                  {track.matchConfidence != null && <p className="mt-1 text-[11px] text-zinc-400">Local match confidence: <span className="text-zinc-200">{Math.round(track.matchConfidence * 100)}%</span></p>}
                  {track.downloadError && <p className="mt-2 text-[11px] text-rose-300">{track.downloadError}</p>}
                  {track.externalUrl && <a href={track.externalUrl} target="_blank" rel="noreferrer" className="mt-3 block border-t border-white/[0.07] pt-2 text-xs font-semibold text-[var(--yimzo-accent)] hover:underline">Open provider page</a>}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CatalogueSkeleton() {
  return (
    <div className="space-y-8" aria-label="Loading external catalogue" aria-live="polite">
      <section className="space-y-3"><div className="h-5 w-40 animate-pulse rounded bg-white/[0.07]" /><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="space-y-3 rounded-2xl border border-white/[0.04] p-3"><div className="aspect-square animate-pulse rounded-xl bg-white/[0.06]" /><div className="h-3 w-4/5 animate-pulse rounded bg-white/[0.06]" /><div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.04]" /><div className="h-5 w-28 animate-pulse rounded-full bg-white/[0.05]" /></div>)}</div></section>
      <section className="space-y-3"><div className="h-5 w-36 animate-pulse rounded bg-white/[0.07]" />{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-[66px] animate-pulse rounded-xl bg-white/[0.05]" />)}</section>
    </div>
  );
}

export default function DiscoveryCatalogue() {
  const [home, setHome] = useState<DiscoveryHome | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState('');
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('search') || '');
  const autoSearchRef = useRef('');
  const [filter, setFilter] = useState<CatalogueFilter>('all');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [lastSearch, setLastSearch] = useState('');

  const loadHome = useCallback(async (signal?: AbortSignal) => {
    setHomeLoading(true); setHomeError('');
    try {
      const response = await fetch('/api/discovery/home', { credentials: 'include', headers: { Accept: 'application/json' }, signal });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Catalogue request failed (HTTP ${response.status})`);
      setHome({
        trendingTracks: Array.isArray(payload?.trendingTracks) ? payload.trendingTracks.filter(isDiscoveryItem) as CatalogueTrack[] : [],
        popularAlbums: Array.isArray(payload?.popularAlbums) ? payload.popularAlbums.filter(isDiscoveryItem) : [],
        featuredArtists: Array.isArray(payload?.featuredArtists) ? payload.featuredArtists.filter(isDiscoveryItem) : [],
        curatedPlaylists: Array.isArray(payload?.curatedPlaylists) ? payload.curatedPlaylists.filter(isDiscoveryItem) : [],
        recentlyAdded: Array.isArray(payload?.recentlyAdded) ? payload.recentlyAdded : [],
        providerWarnings: Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : [],
        cachedAt: payload?.cachedAt,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setHomeError(error instanceof Error ? error.message : 'Unable to load the catalogue.');
    } finally { if (!signal?.aborted) setHomeLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHome(controller.signal);
    return () => controller.abort();
  }, [loadHome]);

  const runSearch = useCallback(async (event?: FormEvent, overrideQuery?: string) => {
    event?.preventDefault();
    const cleanQuery = (overrideQuery ?? query).trim();
    if (cleanQuery.length < 2) { setSearchError('Enter at least two characters to search the catalogue.'); return; }
    setSearching(true); setSearchError(''); setLastSearch(cleanQuery);
    try {
      const params = new URLSearchParams({ q: cleanQuery });
      if (filter !== 'all') params.set('type', filter);
      const response = await fetch(`/api/discovery/search?${params.toString()}`, { credentials: 'include', headers: { Accept: 'application/json' } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Search failed (HTTP ${response.status})`);
      setResults({
        catalogueSongs: Array.isArray(payload?.catalogueSongs) ? payload.catalogueSongs.filter(isDiscoveryItem) as CatalogueTrack[] : [],
        catalogueAlbums: Array.isArray(payload?.catalogueAlbums) ? payload.catalogueAlbums.filter(isDiscoveryItem) : [],
        catalogueArtists: Array.isArray(payload?.catalogueArtists) ? payload.catalogueArtists.filter(isDiscoveryItem) : [],
        cataloguePlaylists: Array.isArray(payload?.cataloguePlaylists) ? payload.cataloguePlaylists.filter(isDiscoveryItem) : [],
        providerWarnings: Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : [],
      });
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Catalogue search failed.'); setResults(null);
    } finally { setSearching(false); }
  }, [query, filter]);

  useEffect(() => {
    const incoming = new URLSearchParams(window.location.search).get('search')?.trim() || '';
    if (incoming.length >= 2 && autoSearchRef.current !== incoming) {
      autoSearchRef.current = incoming;
      setQuery(incoming);
      void runSearch(undefined, incoming);
    }
  }, [runSearch]);

  const searchCount = useMemo(() => results ? results.catalogueSongs.length + results.catalogueAlbums.length + results.catalogueArtists.length + results.cataloguePlaylists.length : 0, [results]);
  const hasSearch = Boolean(lastSearch && results);
  const allWarnings = hasSearch ? results?.providerWarnings ?? [] : home?.providerWarnings ?? [];
  const currentItems = hasSearch && results ? [...results.catalogueSongs, ...results.catalogueAlbums, ...results.catalogueArtists, ...results.cataloguePlaylists] : home ? [...home.trendingTracks, ...home.popularAlbums, ...home.featuredArtists, ...home.curatedPlaylists] : [];
  const availableCount = currentItems.filter((item) => item.state === 'available_locally' || item.state === 'ready_for_playback').length;
  const externalCount = currentItems.filter((item) => item.state === 'catalogue_only').length;

  return (
    <main className="space-y-8 pb-12" data-page="deezer-catalogue">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><Sparkles className="h-3.5 w-3.5" /> Discover · External catalogue</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Music catalogue</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Explore live catalogue information from Deezer, alongside verified availability on this Yimzo server.</p>
        </div>
        <button type="button" onClick={() => { setResults(null); setLastSearch(''); void loadHome(); }} disabled={homeLoading} className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-semibold text-zinc-300 transition hover:bg-white/[0.07] disabled:opacity-50 lg:self-auto">
          <RefreshCw className={`h-4 w-4 ${homeLoading ? 'animate-spin' : ''}`} /> Refresh catalogue
        </button>
      </header>

      <section className="rounded-2xl border border-white/[0.07] bg-[#121419] p-3 sm:p-4">
        <form onSubmit={runSearch} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search songs, albums, artists and playlists" aria-label="Search external catalogue" className="h-12 w-full rounded-xl border border-white/[0.08] bg-[#0b0d11] pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]" />
          </div>
          <select value={filter} onChange={(event) => setFilter(event.target.value as CatalogueFilter)} aria-label="Catalogue search type" className="h-12 rounded-xl border border-white/[0.08] bg-[#0b0d11] px-3 text-sm text-zinc-300 outline-none focus:border-[var(--yimzo-accent)]">
            {FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <button type="submit" disabled={searching} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-[#180d14] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Search
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/[0.06] pt-3 text-[10px] text-zinc-500">
          <span className="font-semibold uppercase tracking-[0.12em] text-zinc-400">Server status</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Available on server ({availableCount})</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-zinc-500" /> External only ({externalCount})</span>
          <span>Other states show queued, downloading, processing or failed.</span>
        </div>
      </section>

      {searchError && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200">{searchError}</p>}
      {searching && <div className="flex items-center gap-2 text-xs text-zinc-400" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Searching the external catalogue…</div>}

      {hasSearch ? (
        <section className="space-y-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-xl font-bold text-white">Results for “{lastSearch}”</h2><p className="mt-1 text-xs text-zinc-500">{searchCount} external catalogue results · server status checked separately</p></div>
            <button type="button" onClick={() => { setResults(null); setLastSearch(''); }} className="text-xs font-semibold text-zinc-400 hover:text-white">Back to discovery</button>
          </div>
          {allWarnings.length > 0 && <p className="rounded-xl border border-amber-300/15 bg-amber-300/[0.05] px-4 py-3 text-xs text-amber-100/80">{allWarnings.join(' ')}</p>}
          {searchCount === 0 ? <div className="rounded-2xl border border-dashed border-white/10 px-5 py-14 text-center text-sm text-zinc-500">No matching catalogue items were found.</div> : <>
            {results.catalogueSongs.length > 0 && <section className="space-y-3"><h3 className="flex items-center gap-2 text-base font-bold text-white"><Music2 className="h-4 w-4 text-[var(--yimzo-accent)]" /> Songs</h3><TrackList tracks={results.catalogueSongs} /></section>}
            {results.catalogueAlbums.length > 0 && <section className="space-y-3"><h3 className="flex items-center gap-2 text-base font-bold text-white"><Disc3 className="h-4 w-4 text-[var(--yimzo-accent)]" /> Albums</h3><ItemGrid items={results.catalogueAlbums} kind="album" /></section>}
            {results.catalogueArtists.length > 0 && <section className="space-y-3"><h3 className="flex items-center gap-2 text-base font-bold text-white"><Users className="h-4 w-4 text-[var(--yimzo-accent)]" /> Artists</h3><ItemGrid items={results.catalogueArtists} kind="artist" /></section>}
            {results.cataloguePlaylists.length > 0 && <section className="space-y-3"><h3 className="text-base font-bold text-white">Playlists</h3><ItemGrid items={results.cataloguePlaylists} kind="playlist" /></section>}
          </>}
        </section>
      ) : (
        <>
          {homeError && <div role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] px-5 py-4"><p className="text-sm font-semibold text-rose-200">Catalogue could not load</p><p className="mt-1 text-xs text-rose-200/70">{homeError}</p><button type="button" onClick={() => void loadHome()} className="mt-3 text-xs font-bold text-rose-100 underline underline-offset-4">Try again</button></div>}
          {homeLoading && !home ? <CatalogueSkeleton /> : home ? (
            <div className="space-y-9">
              {allWarnings.length > 0 && <p className="rounded-xl border border-amber-300/15 bg-amber-300/[0.05] px-4 py-3 text-xs text-amber-100/80">{allWarnings.join(' ')}</p>}
              <section className="space-y-4"><div className="flex items-end justify-between gap-3"><div><h2 className="text-xl font-bold text-white">Trending songs</h2><p className="mt-1 text-xs text-zinc-500">Popular tracks on Deezer</p></div><span className="text-xs text-zinc-600">{home.trendingTracks.length} tracks</span></div><TrackList tracks={home.trendingTracks} /></section>
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Popular albums</h2><p className="mt-1 text-xs text-zinc-500">Albums listeners are exploring</p></div><ItemGrid items={home.popularAlbums} kind="album" /></section>
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Featured artists</h2><p className="mt-1 text-xs text-zinc-500">Artists to discover</p></div><ItemGrid items={home.featuredArtists} kind="artist" /></section>
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Curated playlists</h2><p className="mt-1 text-xs text-zinc-500">Playlists from the Deezer catalogue</p></div><ItemGrid items={home.curatedPlaylists} kind="playlist" /></section>
              {home.recentlyAdded.length > 0 && <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Recently added to Yimzo</h2><p className="mt-1 text-xs text-zinc-500">Your local collection, separate from external discovery</p></div><div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#121419]">{home.recentlyAdded.map((song) => <div key={song.id} className="flex items-center gap-3 px-4 py-3"><SafeArtwork src={song.artworkUrl} alt={song.title} kind="song" className="h-10 w-10 shrink-0 rounded-lg" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-zinc-100">{song.title}</p><p className="truncate text-xs text-zinc-500">{song.artist}</p></div><span className="text-xs text-zinc-600">{formatDuration(song.duration)}</span><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">On server</span></div>)}</div></section>}
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}
