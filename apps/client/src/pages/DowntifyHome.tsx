import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Disc3, Download, FileMusic, Headphones, Link2, ListMusic, Music2, Search, Sparkles, Youtube, Radio, Clock3, Library, RefreshCw } from 'lucide-react';

type HomeEntry = {
  id?: string | number;
  title: string;
  subtitle: string;
  image?: string | null;
  route?: string;
  status?: string;
};

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' ? value as Record<string, any> : {};
}

function asItems(payload: unknown, keys: string[]): HomeEntry[] {
  const root = asRecord(payload);
  let items: unknown[] = [];
  for (const key of keys) {
    if (Array.isArray(root[key])) { items = root[key]; break; }
  }
  return items.map((value, index) => {
    const item = asRecord(value);
    const title = String(item.title ?? item.name ?? item.song?.name ?? item.song?.title ?? item.album?.title ?? 'Untitled');
    const subtitle = String(item.artist ?? item.artistName ?? item.subtitle ?? item.song?.artist ?? item.album?.artist ?? item.description ?? '');
    return {
      id: item.id ?? item.songId ?? item.externalId ?? index,
      title,
      subtitle,
      image: item.coverUrl ?? item.artworkUrl ?? item.cover ?? item.imageUrl ?? item.song?.coverUrl ?? item.album?.coverUrl ?? null,
      route: item.route ?? (item.id ? '/song/' + item.id : undefined),
    };
  });
}

function countFrom(payload: unknown, keys: string[]): number | null {
  const root = asRecord(payload);
  for (const key of keys) {
    const value = root[key] ?? root.counts?.[key] ?? root.totals?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

function Shelf({ title, subtitle, icon: Icon, entries, loading, error, action, onSelect }: {
  title: string; subtitle: string; icon: typeof Music2; entries: HomeEntry[];
  loading: boolean; error: string; action?: () => void; onSelect: (entry: HomeEntry) => void;
}) {
  return (
    <section className="flex flex-col gap-4" aria-label={title} aria-busy={loading}>
      <div className="flex items-end justify-between gap-3">
        <div><h2 className="text-xl font-semibold tracking-tight text-white">{title}</h2><p className="mt-1 text-xs text-zinc-500">{subtitle}</p></div>
        <button type="button" onClick={action} disabled={!action} className="inline-flex items-center text-xs font-semibold text-[var(--yimzo-accent)] transition-colors hover:text-white disabled:cursor-default disabled:text-zinc-600">See all <ArrowUpRight className="ml-1 size-3" /></button>
      </div>
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="min-w-0 rounded-xl border border-white/[0.06] bg-[#121416]/70 p-2.5"><div className="aspect-square animate-pulse rounded-lg bg-white/[0.05]" /><div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-white/[0.08]" /><div className="mt-2 h-2.5 w-1/2 animate-pulse rounded bg-white/[0.05]" /></div>)}
        </div>
      ) : entries.length ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
          {entries.slice(0, 6).map((entry, index) => <button key={String(entry.id ?? index)} type="button" onClick={() => onSelect(entry)} className="min-w-0 rounded-xl border border-white/[0.06] bg-[#121416]/70 p-2.5 text-left transition-colors hover:border-[var(--yimzo-accent)]/40">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-white/[0.035]">{entry.image ? <img src={entry.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Icon className="size-7 text-zinc-700" />}</div>
            <p className="mt-3 truncate text-sm font-medium text-zinc-200">{entry.title}</p><p className="mt-1 truncate text-xs text-zinc-500">{entry.subtitle || ' '}</p>
          </button>)}
        </div>
      ) : <p className="rounded-xl border border-dashed border-white/[0.08] px-4 py-8 text-center text-xs text-zinc-500">{error || 'Nothing here yet.'}</p>}
    </section>
  );
}

export default function DowntifyHome() {
  const [text, setText] = useState('');
  const [showImportHint, setShowImportHint] = useState(false);
  const [summary, setSummary] = useState<unknown>(null);
  const [albums, setAlbums] = useState<HomeEntry[]>([]);
  const [playlists, setPlaylists] = useState<HomeEntry[]>([]);
  const [favorites, setFavorites] = useState<HomeEntry[]>([]);
  const [recent, setRecent] = useState<HomeEntry[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const loadHome = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const requests = await Promise.allSettled([
      fetch('/api/library/summary', { credentials: 'include' }),
      fetch('/api/albums?limit=6', { credentials: 'include' }),
      fetch('/api/playlists', { credentials: 'include' }),
      fetch('/api/favorites', { credentials: 'include' }),
      fetch('/api/stats?limit=6', { credentials: 'include' }),
      fetch('/api/downloader/jobs', { credentials: 'include' }),
    ]);
    const names = ['library summary', 'recent albums', 'playlists', 'favourites', 'listening history', 'downloads'];
    const values: unknown[] = [];
    const failures: string[] = [];
    await Promise.all(requests.map(async (result, index) => {
      if (result.status === 'rejected') { failures.push(names[index]); values[index] = null; return; }
      try {
        if (!result.value.ok) throw new Error(String(result.value.status));
        values[index] = await result.value.json();
      } catch { failures.push(names[index]); values[index] = null; }
    }));
    setSummary(values[0]);
    setAlbums(asItems(values[1], ['albums', 'items']));
    setPlaylists(asItems(values[2], ['playlists', 'items']));
    setFavorites(asItems(values[3], ['favorites', 'items', 'songs']));
    setRecent(asItems(values[4], ['recentListens', 'recent', 'items']));
    setJobs(asItems(values[5], ['jobs', 'items']).map((entry, index) => ({ ...entry, status: asRecord(asRecord(values[5]).jobs?.[index]).status })));
    if (failures.length === names.length) setLoadError('Home data could not be loaded. Check your connection and try again.');
    else if (failures.length) setLoadError('Some Home data could not be loaded: ' + failures.join(', ') + '.');
    setLoading(false);
  }, []);

  useEffect(() => { void loadHome(); }, [loadHome]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }, []);
  const link = /^(https?:\/\/)?(open\.spotify\.com|music\.youtube\.com|deezer\.com|soundcloud\.com)/i.test(text.trim());
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    navigate(link ? '/link?url=' + encodeURIComponent(text.trim()) : '/search/' + encodeURIComponent(text.trim()));
  };
  const selectEntry = (entry: HomeEntry) => {
    if (entry.route) navigate(entry.route);
    else if (entry.id !== undefined) navigate('/song/' + encodeURIComponent(String(entry.id)));
  };
  const stat = (keys: string[]) => countFrom(summary, keys);
  const activeJobs = jobs.filter(job => ['queued', 'downloading', 'processing', 'pending'].includes(String(job.status ?? '').toLowerCase()));

  return (
    <main className="mx-auto flex max-w-[1680px] flex-col gap-9 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="home">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="relative isolate flex flex-col gap-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] p-6 sm:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-72 rounded-full bg-[var(--yimzo-accent)]/[0.1] blur-3xl" />
          <div><h1 className="text-3xl font-bold tracking-tight text-white sm:text-[32px]">{greeting}.</h1><p className="mt-2 text-[15px] text-zinc-400">Your music, all in one place. Search for music or paste a link to get started.</p></div>
          <form onSubmit={submit} className="relative flex flex-col gap-2 sm:flex-row">
            <label className={'flex h-14 min-w-0 flex-1 items-center gap-3 rounded-[14px] border bg-[#0d0f11] px-4 transition-colors focus-within:border-[var(--yimzo-accent)] ' + (link ? 'border-[var(--yimzo-accent)]/60' : 'border-white/[0.09]')}>
              <span className={link ? 'text-[var(--yimzo-accent)]' : 'text-zinc-500'}>{link ? <Link2 size={20} /> : <Search size={20} />}</span><span className="sr-only">Search or paste music link</span>
              <input value={text} onChange={event => setText(event.target.value)} placeholder="Search songs, artists, albums or paste a link…" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />
            </label>
            <button type="submit" disabled={!text.trim()} className="inline-flex h-14 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">{link ? <Download size={17} /> : <Search size={17} />}{link ? 'Open link' : 'Search'}</button>
          </form>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5"><Music2 size={14} />Spotify</span><span className="flex items-center gap-1.5"><Youtube size={14} />YouTube Music</span><span className="flex items-center gap-1.5"><Radio size={14} />Deezer</span><span className="flex items-center gap-1.5"><Headphones size={14} />SoundCloud</span>
            <button type="button" onClick={() => { setShowImportHint(true); fileRef.current?.click(); }} className="flex items-center gap-1.5 transition-colors hover:text-white"><FileMusic size={14} />Import CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={() => setShowImportHint(true)} />
          </div>
          {showImportHint && <p role="status" className="text-xs text-zinc-500">CSV import still needs a Yimzo-compatible CSV download workflow; no import has been started.</p>}
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#141619] p-6">
          <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-white">{activeJobs.length ? 'Downloading' : 'Your library'}</h2><button type="button" onClick={() => navigate(activeJobs.length ? '/download' : '/library')} className="text-xs font-semibold text-[var(--yimzo-accent)] hover:text-white">{activeJobs.length ? 'Open downloads' : 'Open library'}</button></div>
          {activeJobs.length ? <div className="space-y-3">{activeJobs.slice(0, 3).map((job, index) => <div key={String(job.id ?? index)} className="flex items-center gap-3"><Download size={16} className="text-[var(--yimzo-accent)]" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-white">{job.title}</p><p className="text-[11px] text-zinc-500">{job.status || 'Queued'}</p></div></div>)}</div> : <dl className="grid grid-cols-2 gap-5">
            {[[ 'Tracks', Music2, ['tracks', 'trackCount', 'songs'] ], [ 'Albums', Disc3, ['albums', 'albumCount'] ], [ 'Artists', Headphones, ['artists', 'artistCount'] ], [ 'Playlists', ListMusic, ['playlists', 'playlistCount'] ]].map(([label, Icon, keys]) => { const ItemIcon = Icon as typeof Music2; const value = stat(keys as string[]); return <div key={label as string} className="flex flex-col gap-1"><dt className="flex items-center gap-2 text-xs text-zinc-500"><ItemIcon size={14} />{label as string}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-white">{loading || value === null ? '—' : value.toLocaleString()}</dd></div>; })}
          </dl>}
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-zinc-600"><span className="flex items-center gap-2"><Library size={13} />{loadError || (loading ? 'Loading your library…' : 'Live library data')}</span><button type="button" onClick={() => void loadHome()} aria-label="Refresh Home data" className="text-zinc-400 hover:text-white"><RefreshCw size={13}/></button></div>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Shelf title="Jump back in" subtitle="Pick up where you left off" icon={Clock3} entries={recent} loading={loading} error="No recent listening history yet." onSelect={selectEntry} />
        <Shelf title="Your favourites" subtitle="Your favourite music and collections" icon={Sparkles} entries={favorites} loading={loading} error="Your favourites will appear here." onSelect={selectEntry} />
      </div>
      <Shelf title="Recently added" subtitle="The latest additions to your library" icon={Disc3} entries={albums} loading={loading} error="No albums are available yet." action={() => navigate('/library/albums')} onSelect={selectEntry} />
      <Shelf title="Playlists" subtitle="Your playlists and shared collections" icon={ListMusic} entries={playlists} loading={loading} error="Your playlists will appear here." action={() => navigate('/library/playlists')} onSelect={selectEntry} />

      <section className="flex flex-col gap-4">
        <div><h2 className="text-xl font-semibold tracking-tight text-white">Get started with Yimzo</h2><p className="mt-1 text-xs text-zinc-500">Your music workflow, all in one place.</p></div>
        <div className="grid gap-3 md:grid-cols-3">
          {[{ n: '01', title: 'Find music', body: 'Search the catalogue or paste a music link.', icon: Search }, { n: '02', title: 'Build your library', body: 'Bring tracks, albums and playlists together.', icon: Library }, { n: '03', title: 'Listen your way', body: 'Play originals, switch to instrumentals and follow lyrics.', icon: Headphones }].map(item => <article key={item.n} className="rounded-2xl border border-dashed border-white/[0.09] bg-[#141619]/50 p-5"><p className="text-xs font-bold text-[var(--yimzo-accent)]">{item.n}</p><item.icon className="mt-3 size-5 text-zinc-500" /><h3 className="mt-3 text-sm font-semibold text-white">{item.title}</h3><p className="mt-1 text-xs leading-5 text-zinc-500">{item.body}</p></article>)}
        </div>
      </section>
    </main>
  );
}
