import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, Loader2, RefreshCw, Search, Sparkles } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import {
  CatalogueArtworkCard, CatalogueEmpty, CatalogueGrid, CatalogueSection, CatalogueTrackRows,
  type CatalogueDetail, type CatalogueTrack,
} from '../components/jukebox/CatalogueUi';
import type { DiscoveryItemDto } from '../types/catalogue';

type HomePayload = {
  trendingTracks: CatalogueTrack[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  providerWarnings?: string[];
};
type SearchPayload = {
  catalogueSongs: CatalogueTrack[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  cataloguePlaylists: DiscoveryItemDto[];
  providerWarnings?: string[];
};
type Filter = 'all' | 'song' | 'album' | 'artist' | 'playlist';
const filters: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' }, { id: 'song', label: 'Songs' },
  { id: 'album', label: 'Albums' }, { id: 'artist', label: 'Artists' }, { id: 'playlist', label: 'Playlists' },
];
async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}
function isItem(value: unknown): value is DiscoveryItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<DiscoveryItemDto>;
  return typeof item.id === 'string' && typeof item.title === 'string' && typeof item.type === 'string' && typeof item.provider === 'string';
}
function readRecent(): string[] {
  try { const value = JSON.parse(window.localStorage.getItem('yimzo_discover_recent') || '[]'); return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 8) : []; } catch { return []; }
}
export default function DiscoveryCatalogue() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') || params.get('search') || '').trim();
  const selectedType = params.get('type') || '';
  const selectedProvider = params.get('provider') || '';
  const selectedId = params.get('id') || '';
  const selectedAlbumId = params.get('album') || '';
  const [input, setInput] = useState(query);
  const [filter, setFilter] = useState<Filter>('all');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [home, setHome] = useState<HomePayload | null>(null);
  const [artistsForYou, setArtistsForYou] = useState<DiscoveryItemDto[]>([]);
  const [albumsForYou, setAlbumsForYou] = useState<DiscoveryItemDto[]>([]);
  const [moreFromArtists, setMoreFromArtists] = useState<DiscoveryItemDto[]>([]);
  const [searchResults, setSearchResults] = useState<SearchPayload | null>(null);
  const [detail, setDetail] = useState<CatalogueDetail | null>(null);
  const [selectedAlbumDetail, setSelectedAlbumDetail] = useState<CatalogueDetail | null>(null);
  const [selectedAlbumLoading, setSelectedAlbumLoading] = useState(false);
  const [loadingHome, setLoadingHome] = useState(true);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');

  const openItem = useCallback((item: DiscoveryItemDto) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('q'); next.delete('search'); next.delete('album');
      next.set('type', item.type); next.set('provider', item.provider); next.set('id', item.externalId);
      return next;
    });
  }, [setParams]);
  const clearDetail = useCallback(() => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('type'); next.delete('provider'); next.delete('id'); next.delete('album');
      return next;
    });
  }, [setParams]);
  const loadHome = useCallback(async (force = false) => {
    setRefreshing(force);
    setError('');
    try {
      const [base, artists, latest, more] = await Promise.all([
        getJson<HomePayload>('/api/discovery/home'),
        getJson<{ artists?: unknown[] }>('/api/discovery/recommended-artists?limit=36').catch(() => ({ artists: [] })),
        getJson<{ albums?: unknown[] }>('/api/discovery/latest-albums?limit=36').catch(() => ({ albums: [] })),
        getJson<{ albums?: unknown[] }>('/api/discovery/recommended-albums?limit=36').catch(() => ({ albums: [] })),
      ]);
      setHome(base);
      setArtistsForYou(Array.isArray(artists.artists) ? artists.artists.filter(isItem) : []);
      setAlbumsForYou(Array.isArray(latest.albums) ? latest.albums.filter(isItem) : []);
      setMoreFromArtists(Array.isArray(more.albums) ? more.albums.filter(isItem) : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Discover could not be loaded.');
    } finally {
      setLoadingHome(false); setRefreshing(false);
    }
  }, []);
  useEffect(() => { void loadHome(); }, [loadHome]);

  useEffect(() => {
    setInput(query);
    if (!query) { setSearchResults(null); setLoadingSearch(false); return; }
    const controller = new AbortController();
    setLoadingSearch(true); setError('');
    const timer = window.setTimeout(() => {
      const searchParams = new URLSearchParams({ q: query });
      if (filter !== 'all') searchParams.set('type', filter);
      void getJson<SearchPayload>('/api/discovery/search?' + searchParams.toString(), controller.signal)
        .then((data) => setSearchResults(data))
        .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Search failed.'); })
        .finally(() => { if (!controller.signal.aborted) setLoadingSearch(false); });
    }, 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query, filter]);

  useEffect(() => {
    if (!selectedType || !selectedProvider || !selectedId) { setDetail(null); setDetailError(''); return; }
    const controller = new AbortController();
    setLoadingDetail(true); setDetailError(''); setDetail(null);
    void getJson<CatalogueDetail>(`/api/discovery/${encodeURIComponent(selectedType)}s/${encodeURIComponent(selectedProvider)}/${encodeURIComponent(selectedId)}`, controller.signal)
      .then((data) => setDetail(data))
      .catch((cause) => { if (!controller.signal.aborted) setDetailError(cause instanceof Error ? cause.message : 'Catalogue details could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoadingDetail(false); });
    return () => controller.abort();
  }, [selectedType, selectedProvider, selectedId]);

  useEffect(() => {
    if (selectedType !== 'artist' || !selectedProvider || !selectedAlbumId) {
      setSelectedAlbumDetail(null);
      setSelectedAlbumLoading(false);
      return;
    }
    const controller = new AbortController();
    setSelectedAlbumLoading(true);
    void getJson<CatalogueDetail>(`/api/discovery/albums/${encodeURIComponent(selectedProvider)}/${encodeURIComponent(selectedAlbumId)}`, controller.signal)
      .then(setSelectedAlbumDetail)
      .catch(() => { if (!controller.signal.aborted) setSelectedAlbumDetail(null); })
      .finally(() => { if (!controller.signal.aborted) setSelectedAlbumLoading(false); });
    return () => controller.abort();
  }, [selectedType, selectedProvider, selectedAlbumId]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const value = input.trim();
    if (!value) { setParams({}); return; }
    const next = [value, ...recent.filter((term) => term.toLowerCase() !== value.toLowerCase())].slice(0, 8);
    setRecent(next);
    try { window.localStorage.setItem('yimzo_discover_recent', JSON.stringify(next)); } catch { /* storage optional */ }
    setFilter('all');
    setParams({ q: value });
  };
  const clearSearch = () => { setInput(''); setParams({}); };
  const allSearchItems = useMemo(() => {
    if (!searchResults) return [];
    const groups: Array<{ type: Filter; items: DiscoveryItemDto[] }> = [
      { type: 'song', items: searchResults.catalogueSongs || [] },
      { type: 'album', items: searchResults.catalogueAlbums || [] },
      { type: 'artist', items: searchResults.catalogueArtists || [] },
      { type: 'playlist', items: searchResults.cataloguePlaylists || [] },
    ];
    return groups.filter((group) => filter === 'all' || filter === group.type);
  }, [searchResults, filter]);

  const goBackToDiscover = () => { clearDetail(); };
  const isBrowsing = Boolean(selectedType && selectedProvider && selectedId);
  const currentEntity = detail?.entity;

  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 pb-12" data-page="discover">
    <section className="grid gap-4 lg:grid-cols-[minmax(0,42rem)_minmax(0,1fr)] lg:items-start lg:gap-10">
      <form onSubmit={submitSearch} role="search" className="flex min-w-0 items-center gap-2">
        <div className="flex h-12 min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.09] bg-[#14161b] px-4 transition focus-within:border-[var(--yimzo-accent-border)]">
          <Search className="h-[18px] w-[18px] shrink-0 text-zinc-500" />
          <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Search artists, albums and songs…" aria-label="Search artists, albums and songs" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />
          {input && <button type="button" onClick={clearSearch} className="rounded-md p-1 text-zinc-500 hover:text-white" aria-label="Clear search">×</button>}
        </div>
        <button type="submit" disabled={!input.trim()} className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-bold text-[#180d14] transition hover:brightness-110 disabled:opacity-40"><Search className="h-4 w-4" /><span className="hidden sm:inline">Search</span></button>
      </form>
      {recent.length > 0 && <div className="min-w-0"><div className="mb-2 flex items-center justify-between"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-600">Recent searches</p><button type="button" onClick={() => { setRecent([]); try { window.localStorage.removeItem('yimzo_discover_recent'); } catch {} }} className="text-[11px] text-zinc-500 hover:text-white">Clear</button></div><div className="flex flex-wrap gap-2">{recent.slice(0, 6).map((term) => <button key={term} type="button" onClick={() => { setInput(term); setParams({ q: term }); }} className="max-w-full truncate rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/[0.07] hover:text-white">{term}</button>)}</div></div>}
    </section>

    {isBrowsing ? <section className="space-y-6">
      <div className="flex items-center justify-between gap-3"><button type="button" onClick={goBackToDiscover} className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to Discover</button>{currentEntity?.externalUrl && <a href={currentEntity.externalUrl} target="_blank" rel="noreferrer" className="text-xs text-zinc-500 hover:text-white">Open catalogue source ↗</a>}</div>
      {loadingDetail && <div className="flex min-h-56 items-center justify-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading catalogue details…</div>}
      {detailError && <CatalogueEmpty title="Could not load this catalogue item" body={detailError} />}
      {detail && <div className="space-y-7">
        <header className="flex flex-col gap-5 rounded-2xl border border-white/[0.06] bg-[#121419] p-5 sm:flex-row sm:items-end sm:p-7">
          <div className={`h-36 w-36 shrink-0 overflow-hidden bg-white/[0.04] shadow-2xl sm:h-44 sm:w-44 ${detail.entity.type === 'artist' ? 'rounded-full' : 'rounded-xl'}`}><SafeArtwork src={detail.entity.artworkUrl} alt={detail.entity.title} kind={detail.entity.type === 'song' ? 'album' : detail.entity.type} className="h-full w-full object-cover" /></div>
          <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]">{detail.entity.type} · {detail.entity.provider}</p><h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">{detail.entity.title}</h1><p className="mt-2 text-sm text-zinc-400">{detail.entity.subtitle || detail.entity.artist || ''}{detail.entity.releaseYear ? ` · ${detail.entity.releaseYear}` : ''}{detail.entity.trackCount ? ` · ${detail.entity.trackCount} tracks` : ''}{detail.fans ? ` · ${detail.fans.toLocaleString()} fans` : ''}</p>{detail.bio && <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-400">{detail.bio}</p>}</div>
        </header>
        {detail.providerWarnings?.length ? <p className="text-xs text-amber-200/80">{detail.providerWarnings.join(' ')}</p> : null}
        {detail.entity.type === 'artist' ? <>
          <div className="grid gap-6 xl:grid-cols-[minmax(250px,0.85fr)_minmax(280px,1fr)_minmax(320px,1.25fr)]">
            <CatalogueSection title="Popular tracks" subtitle="The artist's most popular songs"><CatalogueTrackRows tracks={detail.tracks.slice(0, 12)} onOpen={(track) => openItem(track)} /></CatalogueSection>
            <CatalogueSection title="Discography" subtitle="Select an album to view its full tracklist">
              {(detail.albums || []).length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-2">{(detail.albums || []).map((album) => <CatalogueArtworkCard key={album.id} item={album} kind="album" onOpen={() => setParams((current) => { const next = new URLSearchParams(current); next.set('album', album.externalId); return next; })} />)}</div> : <CatalogueEmpty title="No albums listed" />}
            </CatalogueSection>
            <CatalogueSection title={selectedAlbumDetail?.entity.title || 'Album tracklist'} subtitle={selectedAlbumDetail ? selectedAlbumDetail.entity.subtitle || 'Selected album' : 'Choose an album from the discography'}>
              {selectedAlbumLoading ? <div className="flex min-h-40 items-center justify-center gap-2 text-xs text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading album…</div> : selectedAlbumDetail ? <CatalogueTrackRows tracks={selectedAlbumDetail.tracks} onOpen={(track) => openItem(track)} /> : <CatalogueEmpty title="Select an album" body="Its songs will appear here." />}
            </CatalogueSection>
          </div>
          {(detail.relatedArtists || []).length > 0 && <CatalogueSection title="Related artists" subtitle="Artists with a similar sound"><CatalogueGrid items={detail.relatedArtists || []} kind="artist" onOpen={openItem} /></CatalogueSection>}
        </> : <CatalogueSection title={detail.entity.type === 'song' ? 'Track information' : 'Tracklist'} subtitle={detail.entity.type === 'playlist' ? 'Tracks in this playlist' : detail.entity.type === 'album' ? 'Album songs in catalogue order' : undefined}><CatalogueTrackRows tracks={detail.tracks} onOpen={(track) => openItem(track)} /></CatalogueSection>}
      </div>}
    </section> : query ? <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--yimzo-accent)]">Finder</p><h1 className="mt-1 text-2xl font-bold text-white">Results for “{query}”</h1><p className="mt-1 text-xs text-zinc-500">{loadingSearch ? 'Searching catalogue…' : 'Browse matching songs, albums, artists and playlists.'}</p></div><div className="flex flex-wrap gap-1.5">{filters.map((item) => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${filter === item.id ? 'bg-[var(--yimzo-accent)] text-[#180d14]' : 'border border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:text-white'}`}>{item.label}</button>)}</div></div>
      {error && <CatalogueEmpty title="Search unavailable" body={error} />}
      {loadingSearch && !searchResults && <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Searching…</div>}
      {searchResults && allSearchItems.every((group) => group.items.length === 0) && <CatalogueEmpty title="No results found" body="Try another artist, album or song title." />}
      {searchResults && allSearchItems.map((group) => group.items.length > 0 ? <CatalogueSection key={group.type} title={group.type === 'song' ? 'Songs' : group.type === 'album' ? 'Albums' : group.type === 'artist' ? 'Artists' : 'Playlists'}>
        {group.type === 'song' ? <CatalogueTrackRows tracks={group.items as CatalogueTrack[]} onOpen={(track) => openItem(track)} /> : <CatalogueGrid items={group.items} kind={group.type as 'album' | 'artist' | 'playlist'} onOpen={openItem} />}
      </CatalogueSection> : null)}
    </section> : <section className="space-y-9">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><Sparkles className="h-3.5 w-3.5" /> Discover</p><h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Discover music</h1><p className="mt-2 text-sm text-zinc-400">Explore artists, albums, songs and playlists from the music catalogue.</p></div><button type="button" onClick={() => void loadHome(true)} disabled={refreshing} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh</button></header>
      {error && <CatalogueEmpty title="Discover data unavailable" body={error} />}
      {loadingHome && !home && <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading recommendations…</div>}
      {home && <>
        {artistsForYou.length > 0 && <CatalogueSection title="Artists for you" subtitle="Artists selected from your listening activity"><CatalogueGrid items={artistsForYou} kind="artist" onOpen={openItem} /></CatalogueSection>}
        <CatalogueSection title="Albums for you" subtitle="New and popular releases from the music catalogue"><CatalogueGrid items={albumsForYou} kind="album" onOpen={openItem} /></CatalogueSection>
        <CatalogueSection title="More from your artists" subtitle="More albums by artists in your listening history"><CatalogueGrid items={moreFromArtists} kind="album" onOpen={openItem} /></CatalogueSection>
        <CatalogueSection title="Playlists for you" subtitle="Curated playlists to explore"><CatalogueGrid items={home.curatedPlaylists || []} kind="playlist" onOpen={openItem} /></CatalogueSection>
        {home.providerWarnings?.length ? <p className="text-xs text-amber-200/80">{home.providerWarnings.join(' ')}</p> : null}
      </>}
    </section>}
  </main>;
}
