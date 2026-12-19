import { useEffect, useMemo, useState } from 'react';
import { ChartNoAxesCombined, Disc3, Loader2, Music2, RefreshCw, Users } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CatalogueEmpty, CatalogueGrid, CatalogueSection, CatalogueTrackRows, type CatalogueTrack } from '../components/jukebox/CatalogueUi';
import type { DiscoveryItemDto } from '../types/catalogue';

type ChartData = {
  trendingTracks: CatalogueTrack[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  providerWarnings?: string[];
};
type Tab = 'tracks' | 'albums' | 'artists' | 'playlists';
const tabs: Array<{ id: Tab; label: string; icon: typeof Music2 }> = [
  { id: 'tracks', label: 'Tracks', icon: Music2 },
  { id: 'albums', label: 'Albums', icon: Disc3 },
  { id: 'artists', label: 'Artists', icon: Users },
  { id: 'playlists', label: 'Playlists', icon: ChartNoAxesCombined },
];
async function loadCharts(signal: AbortSignal): Promise<ChartData> {
  const response = await fetch('/api/discovery/home', { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Charts request failed (HTTP ${response.status})`);
  return {
    trendingTracks: Array.isArray(payload?.trendingTracks) ? payload.trendingTracks : [],
    popularAlbums: Array.isArray(payload?.popularAlbums) ? payload.popularAlbums : [],
    featuredArtists: Array.isArray(payload?.featuredArtists) ? payload.featuredArtists : [],
    curatedPlaylists: Array.isArray(payload?.curatedPlaylists) ? payload.curatedPlaylists : [],
    providerWarnings: Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : [],
  };
}
export default function Charts() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const rawTab = params.get('tab') || 'tracks';
  const tab: Tab = tabs.some((item) => item.id === rawTab) ? rawTab as Tab : 'tracks';
  const [data, setData] = useState<ChartData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const setTab = (value: Tab) => setParams((current) => { const next = new URLSearchParams(current); next.set('tab', value); return next; });
  const refresh = () => {
    const controller = new AbortController();
    setRefreshing(true); setError('');
    void loadCharts(controller.signal).then(setData).catch((cause) => setError(cause instanceof Error ? cause.message : 'Charts could not be loaded.')).finally(() => setRefreshing(false));
    return () => controller.abort();
  };
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void loadCharts(controller.signal).then(setData).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Charts could not be loaded.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  const active = useMemo(() => {
    if (!data) return [];
    if (tab === 'albums') return data.popularAlbums;
    if (tab === 'artists') return data.featuredArtists;
    if (tab === 'playlists') return data.curatedPlaylists;
    return [];
  }, [data, tab]);
  const openItem = (item: DiscoveryItemDto) => navigate('/catalogue?type=' + encodeURIComponent(item.type) + '&provider=' + encodeURIComponent(item.provider) + '&id=' + encodeURIComponent(item.externalId));
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-7 pb-12" data-page="charts">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><ChartNoAxesCombined className="h-3.5 w-3.5" /> Music charts</p><h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Charts</h1><p className="mt-2 text-sm text-zinc-400">Explore the most popular tracks, albums, artists and playlists.</p></div>
      <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh charts</button>
    </header>
    <nav aria-label="Chart categories" className="flex gap-6 overflow-x-auto border-b border-white/[0.08] pb-3">
      {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined} className={`relative inline-flex shrink-0 items-center gap-2 px-1 py-1 text-sm font-semibold transition ${tab === id ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'}`}><Icon className="h-4 w-4" />{label}{tab === id && <span className="absolute -bottom-3 left-0 right-0 h-0.5 rounded-full bg-[var(--yimzo-accent)]" />}</button>)}
    </nav>
    {error && <CatalogueEmpty title="Charts are unavailable" body={error} />}
    {loading && !data && <div className="flex min-h-56 items-center justify-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading charts…</div>}
    {data && <>
      {data.providerWarnings?.length ? <p role="status" className="text-xs text-amber-200/80">{data.providerWarnings.join(' ')}</p> : null}
      {tab === 'tracks' ? <CatalogueSection title="Trending tracks" subtitle="Deezer global track chart"><CatalogueTrackRows tracks={data.trendingTracks} onOpen={(track) => openItem(track)} /></CatalogueSection>
      : <CatalogueSection title={tab === 'albums' ? 'Trending albums' : tab === 'artists' ? 'Trending artists' : 'Trending playlists'} subtitle="Deezer global chart"><CatalogueGrid items={active} kind={tab === 'albums' ? 'album' : tab === 'artists' ? 'artist' : 'playlist'} onOpen={openItem} /></CatalogueSection>}
    </>}

  </main>;
}
