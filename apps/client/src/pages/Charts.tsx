import { useEffect, useState } from 'react';
import { ChartNoAxesCombined, Disc3, Loader2, Music2, RefreshCw, Users } from 'lucide-react';
import { ItemGrid, TrackList, type CatalogueTrack } from './DiscoveryCatalogue';
import type { DiscoveryItemDto } from '../types/catalogue';

type Home = {
  trendingTracks: CatalogueTrack[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  providerWarnings: string[];
};
type Tab = 'tracks' | 'albums' | 'artists' | 'playlists';
const tabs: Array<{ id: Tab; label: string; icon: typeof Music2 }> = [
  { id: 'tracks', label: 'Tracks', icon: Music2 },
  { id: 'albums', label: 'Albums', icon: Disc3 },
  { id: 'artists', label: 'Artists', icon: Users },
  { id: 'playlists', label: 'Playlists', icon: ChartNoAxesCombined },
];
function isItem(value: unknown): value is DiscoveryItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<DiscoveryItemDto>;
  return typeof item.id === 'string' && typeof item.title === 'string' && typeof item.type === 'string' && typeof item.provider === 'string';
}
export default function Charts() {
  const [tab, setTab] = useState<Tab>('tracks');
  const [home, setHome] = useState<Home | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/discovery/home', { credentials: 'include', headers: { Accept: 'application/json' } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Charts request failed (HTTP ${response.status})`);
      setHome({
        trendingTracks: Array.isArray(payload?.trendingTracks) ? payload.trendingTracks.filter(isItem) as CatalogueTrack[] : [],
        popularAlbums: Array.isArray(payload?.popularAlbums) ? payload.popularAlbums.filter(isItem) : [],
        featuredArtists: Array.isArray(payload?.featuredArtists) ? payload.featuredArtists.filter(isItem) : [],
        curatedPlaylists: Array.isArray(payload?.curatedPlaylists) ? payload.curatedPlaylists.filter(isItem) : [],
        providerWarnings: Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : [],
      });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Charts could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  return (
    <main className="space-y-8 pb-12" data-page="charts">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><ChartNoAxesCombined className="h-3.5 w-3.5" /> Music charts</p><h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Charts</h1><p className="mt-2 text-sm text-zinc-400">Explore what is trending across tracks, albums, artists and playlists.</p></div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh charts</button>
      </header>
      <nav aria-label="Chart categories" className="flex flex-wrap gap-2 border-b border-white/[0.08] pb-3">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${tab === id ? 'bg-[var(--yimzo-accent)] text-[#180d14]' : 'border border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:bg-white/[0.07] hover:text-white'}`}><Icon className="h-4 w-4" />{label}</button>)}
      </nav>
      {error && <div role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200">{error}<button type="button" onClick={() => void load()} className="ml-3 underline">Retry</button></div>}
      {home?.providerWarnings?.length ? <p className="rounded-xl border border-amber-300/15 bg-amber-300/[0.05] px-4 py-3 text-xs text-amber-100/80">{home.providerWarnings.join(' ')}</p> : null}
      {loading && !home ? <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading charts…</div> : home ? <section className="space-y-4">
        {tab === 'tracks' && <><div><h2 className="text-xl font-bold text-white">Trending tracks</h2><p className="mt-1 text-xs text-zinc-500">Ranked songs from the external music catalogue.</p></div><TrackList tracks={home.trendingTracks} /></>}
        {tab === 'albums' && <><div><h2 className="text-xl font-bold text-white">Trending albums</h2><p className="mt-1 text-xs text-zinc-500">Albums listeners are exploring.</p></div><ItemGrid items={home.popularAlbums} kind="album" /></>}
        {tab === 'artists' && <><div><h2 className="text-xl font-bold text-white">Trending artists</h2><p className="mt-1 text-xs text-zinc-500">Artists gaining attention.</p></div><ItemGrid items={home.featuredArtists} kind="artist" /></>}
        {tab === 'playlists' && <><div><h2 className="text-xl font-bold text-white">Trending playlists</h2><p className="mt-1 text-xs text-zinc-500">Playlists from the external music catalogue.</p></div><ItemGrid items={home.curatedPlaylists} kind="playlist" /></>}
      </section> : null}
    </main>
  );
}
