import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowUpRight, Check,
  CheckSquare, Download, HardDrive, Info, ListMusic,
  Music2, Play, Plus, RefreshCw, Search, SlidersHorizontal, Trash2, UserRound, X,
} from 'lucide-react';

type Period = '7 days' | '30 days' | '90 days' | 'All time';
type TrackFilter = 'All' | 'Downloaded' | 'Linked' | 'Missing' | 'Failed';

const periods: Period[] = ['7 days', '30 days', '90 days', 'All time'];
const filters: TrackFilter[] = ['All', 'Downloaded', 'Linked', 'Missing', 'Failed'];
const bars = [18, 24, 12, 34, 27, 42, 30, 48, 36, 56, 43, 32, 61, 45, 70, 52, 38, 64, 49, 76, 58, 44, 68, 54, 82, 63, 47, 72, 56, 88];

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-white/[0.08] bg-[#121416] ${className}`}>{children}</section>;
}

function Metric({ label, value = '—', hint, tone = '' }: { label: string; value?: string; hint?: string; tone?: string }) {
  return <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-[#121416] px-4 py-3">
    <p className="truncate text-[10px] font-semibold uppercase tracking-[.08em] text-zinc-500">{label}</p>
    <p className={`mt-1 text-xl font-semibold tabular-nums ${tone || 'text-zinc-300'}`}>{value}</p>
    {hint && <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>}
  </div>;
}

export default function MonitorWatch() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const [period, setPeriod] = useState<Period>('30 days');
  const [filter, setFilter] = useState<TrackFilter>('All');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('Recently added');
  const [selected, setSelected] = useState(false);
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const watchName = searchParams.get('name') || 'Monitored item';
  const isArtist = searchParams.get('kind') === 'artist';

  const chartBars = useMemo(() => bars.map((height, index) => ({ height, index })), []);
  const actionNotice = (action: string) => setNotice(`${action} will be connected during the backend-linking phase.`);
  const runCheck = () => {
    setChecking(true);
    setNotice('Check now will be connected during the backend-linking phase.');
    window.setTimeout(() => setChecking(false), 500);
  };
  const previewState = searchParams.get('preview');

  if (previewState === 'loading') {
    return <main data-page="monitor-watch" aria-busy="true" className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10">
      <div className="h-4 w-24 animate-pulse rounded bg-white/[0.07]" />
      <div className="flex items-center gap-4">
        <div className="size-16 animate-pulse rounded-xl bg-white/[0.07] sm:size-20" />
        <div className="flex-1 space-y-3"><div className="h-7 w-56 animate-pulse rounded bg-white/[0.07]" /><div className="h-4 w-40 animate-pulse rounded bg-white/[0.05]" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-2xl border border-white/[0.06] bg-[#121416]" />)}</div>
      <div className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-[#121416]" />
      <div className="h-48 animate-pulse rounded-2xl border border-white/[0.06] bg-[#121416]" />
      <p className="sr-only">Loading monitor watch details</p>
    </main>;
  }

  if (previewState === 'not-found') {
    return <main data-page="monitor-watch" className="mx-auto flex min-h-[65vh] w-full max-w-[1680px] flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
      <div className="grid size-16 place-items-center rounded-2xl border border-white/[0.08] bg-[#121416]"><Activity className="h-8 w-8 text-[var(--yimzo-accent)]" /></div>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-white">Watch not found</h1>
      <p className="mt-2 max-w-md text-sm leading-6 text-zinc-500">This monitored item may have been removed or the link may be invalid.</p>
      <Link to="/monitor" className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black transition hover:brightness-110"><ArrowLeft className="h-4 w-4" />Back to Monitor</Link>
    </main>;
  }

  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="monitor-watch">
    <Link to="/monitor" className="inline-flex w-fit items-center gap-2 text-[13px] font-medium text-zinc-400 transition hover:text-white"><ArrowLeft className="h-4 w-4"/>Monitor</Link>

    <header className="flex flex-wrap items-center gap-4">
      <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#171a1d] sm:size-20">
        {isArtist ? <UserRound className="h-8 w-8 text-zinc-500"/> : <ListMusic className="h-8 w-8 text-zinc-500"/>}
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-2xl font-bold tracking-tight text-white">{watchName}</h1>
        <p className="mt-1 text-sm text-zinc-400">Watch details and activity · Monitor #{id || '—'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => actionNotice('Open in library')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-300 transition hover:bg-white/[0.05]"><ListMusic className="h-4 w-4"/>Open in library</button>
        <button type="button" onClick={() => actionNotice('Open source')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-300 transition hover:bg-white/[0.05]"><ArrowUpRight className="h-4 w-4"/>Open source</button>
        <button type="button" onClick={runCheck} disabled={checking} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-300 transition hover:bg-white/[0.05] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`}/>Check now</button>
      </div>
    </header>

    <div className="-mt-3 flex min-w-0 flex-wrap items-center gap-2 text-xs">
      <span className="rounded-full border border-white/[0.08] bg-white/[0.05] px-2.5 py-1 text-zinc-400">Source details pending</span>
      <span className="rounded-full border border-white/[0.08] bg-white/[0.05] px-2.5 py-1 text-zinc-400">#{id || '—'}</span>
      <span className="rounded-full border border-amber-400/15 bg-amber-400/[0.06] px-2.5 py-1 text-amber-300/80">Status unavailable</span>
      <span className="min-w-0 truncate font-mono text-zinc-600">Source URL will appear here</span>
    </div>

    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-label="Watch summary">
      <Metric label="Songs" value="—" hint="Total tracks"/>
      <Metric label="Downloaded" value="—" tone="text-[var(--yimzo-accent)]"/>
      <Metric label="Linked" value="—"/>
      <Metric label="Unique storage" value="—"/>
      <Metric label="Shared files" value="—"/>
      <Metric label="Watch status" value="—"/>
    </section>

    <Panel className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-base font-semibold text-white">Activity</h2><p className="mt-1 text-sm text-zinc-500">New songs discovered over time.</p></div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-white/[0.08] p-1" aria-label="Activity period">
          {periods.map(value => <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)} className={`rounded-lg px-2.5 py-1.5 text-xs transition ${period === value ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]' : 'text-zinc-500 hover:text-zinc-200'}`}>{value}</button>)}
        </div>
      </div>
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="min-w-0">
          <p className="text-4xl font-bold tabular-nums text-zinc-200">—</p>
          <p className="text-sm text-zinc-500">New songs in this period</p>
          <dl className="mt-5 grid grid-cols-3 gap-3">
            {['Per day','Per week','Per month'].map(label => <div key={label}><dt className="text-xs text-zinc-500">{label}</dt><dd className="mt-1 font-semibold text-zinc-300">—</dd></div>)}
          </dl>
          <p className="mt-4 flex items-center gap-2 text-sm font-medium text-zinc-400"><Activity className="h-4 w-4 text-[var(--yimzo-accent)]"/>Trend data pending</p>
          <p className="mt-2 text-xs text-zinc-500">Period growth, linked tracks and initial imports will be summarized here.</p>
        </div>
        <div className="min-w-0">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[.08em] text-zinc-500">Songs added · {period}</p>
          <div className="flex h-32 items-end gap-1 rounded-xl border border-white/[0.04] bg-black/10 px-3 pb-3 pt-5" role="img" aria-label="Activity chart placeholder">
            {chartBars.map(bar => <span key={bar.index} className="min-w-0 flex-1 rounded-t-sm bg-[var(--yimzo-accent)]/25 transition-colors hover:bg-[var(--yimzo-accent)]/60" style={{height: `${bar.height}%`}}/>)}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-zinc-600"><span>Earlier</span><span>Most recent</span></div>
        </div>
      </div>
    </Panel>

    <Panel className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-semibold text-white"><HardDrive className="h-4 w-4 text-zinc-500"/>Source breakdown</h2><p className="mt-1 text-xs text-zinc-500">Where the monitored tracks were matched or downloaded from.</p></div><span className="text-xs text-zinc-600">Provider statistics pending</span></div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {['Deezer','YouTube','Spotify','Other providers'].map(name => <div key={name} className="min-w-0"><div className="flex items-center justify-between gap-3 text-xs"><span className="text-zinc-400">{name}</span><span className="tabular-nums text-zinc-500">—</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full w-[3%] rounded-full bg-[var(--yimzo-accent)]/50"/></div></div>)}
      </div>
    </Panel>

    <Panel className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-semibold text-white"><AlertTriangle className="h-4 w-4 text-amber-400/70"/>Failed items</h2><p className="mt-1 text-xs text-zinc-500">Tracks that could not be matched or added on previous checks.</p></div><button type="button" onClick={() => actionNotice('Clear failure history')} className="inline-flex h-8 items-center gap-2 rounded-lg px-2.5 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><X className="h-3.5 w-3.5"/>Clear history</button></div>
      <div className="mt-4 flex min-h-20 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] px-4 py-5 text-center"><Check className="h-5 w-5 text-zinc-600"/><p className="mt-2 text-xs text-zinc-500">No failure data is connected yet.</p></div>
    </Panel>

    {isArtist && <Panel className="p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-white">Artist releases</h2><p className="mt-1 text-xs text-zinc-500">Recent and upcoming releases from this artist.</p></div><span className="text-xs text-zinc-600">Release data pending</span></div><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"><div className="rounded-xl border border-white/[0.07] bg-black/10 p-3"><div className="aspect-square rounded-lg bg-white/[0.04]"/><p className="mt-2 truncate text-xs font-medium text-zinc-300">Latest release</p><p className="mt-1 text-[11px] text-zinc-600">Artwork pending</p></div><div className="rounded-xl border border-white/[0.07] bg-black/10 p-3"><div className="aspect-square rounded-lg bg-white/[0.04]"/><p className="mt-2 truncate text-xs font-medium text-zinc-300">Upcoming release</p><p className="mt-1 text-[11px] text-zinc-600">Date pending</p></div></div></Panel>}

    <section className="flex flex-col gap-3 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-semibold text-white">Songs</h2><p className="mt-1 text-[13px] text-zinc-500">Every track discovered by this monitor, with status filters and library actions.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-full items-center gap-2 rounded-xl border border-white/[0.08] bg-[#121416] px-3 sm:w-56"><Search className="h-4 w-4 text-zinc-500"/><span className="sr-only">Search monitored songs</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search songs…" className="h-full min-w-0 flex-1 bg-transparent text-xs text-zinc-200 outline-none placeholder:text-zinc-600"/></label>
          <label className="flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] bg-[#121416] px-3 text-xs text-zinc-400"><span className="text-zinc-500">Sort</span><select aria-label="Sort monitored songs" value={sort} onChange={event => setSort(event.target.value)} className="bg-transparent outline-none"><option>Recently added</option><option>Title</option><option>Artist</option><option>Source</option><option>Status</option></select></label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter monitored songs">
        {filters.map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => {setFilter(value);setSelected(false);}} className={`rounded-lg px-3 py-2 text-xs font-medium transition ${filter === value ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]' : 'border border-white/[0.07] text-zinc-500 hover:text-zinc-200'}`}>{value}<span className="ml-1.5 text-zinc-600">—</span></button>)}
      </div>
      <Panel className="flex flex-wrap items-center gap-2 p-2">
        <span className="mr-auto px-2 text-xs text-zinc-500">{selected ? '1 selected' : '0 selected'}</span>
        <button type="button" onClick={() => setSelected(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><CheckSquare className="h-3.5 w-3.5"/>Select all</button>
        <button type="button" onClick={() => setSelected(false)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><X className="h-3.5 w-3.5"/>Clear</button>
        <button type="button" onClick={() => actionNotice('Play selected songs')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><Play className="h-3.5 w-3.5"/>Play</button>
        <button type="button" onClick={() => actionNotice('Enqueue selected songs')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><Plus className="h-3.5 w-3.5"/>Enqueue</button>
        <button type="button" onClick={() => actionNotice('Add selected songs to playlist')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><ListMusic className="h-3.5 w-3.5"/>Add to playlist</button>
        <button type="button" onClick={() => actionNotice('Download selected ZIP')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.05]"><Download className="h-3.5 w-3.5"/>ZIP</button>
        <button type="button" onClick={() => actionNotice('Delete selected songs')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-rose-300/70 transition hover:bg-rose-400/[0.06]"><Trash2 className="h-3.5 w-3.5"/>Delete</button>
      </Panel>
      {notice && <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/[0.06] px-3 py-2.5 text-xs text-zinc-300"><span>{notice}</span><button type="button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X className="h-4 w-4 text-zinc-500"/></button></div>}
      <Panel className="overflow-hidden">
        <div className="hidden grid-cols-[minmax(0,1fr)_110px_110px_120px_44px] items-center gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600 md:grid"><span>Track</span><span>Status</span><span>Source</span><span>Added</span><span/></div>
        <div className="flex min-h-[230px] flex-col items-center justify-center px-6 py-10 text-center"><Music2 className="h-8 w-8 text-zinc-600"/><h3 className="mt-3 text-sm font-semibold text-zinc-300">No songs to display</h3><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">{query ? 'No songs match this search.' : `Tracks from this monitored item will appear here. The ${filter.toLowerCase()} filter and bulk actions are ready for the backend phase.`}</p></div>
      </Panel>
    </section>

    <Panel className="p-4">
      <button type="button" onClick={() => setShowDiagnostics(value => !value)} aria-expanded={showDiagnostics} className="flex w-full items-center justify-between gap-3 text-left"><span className="flex items-center gap-2 text-sm font-semibold text-zinc-300"><SlidersHorizontal className="h-4 w-4 text-zinc-500"/>Diagnostics and watch details</span><span className="text-xs text-zinc-500">{showDiagnostics ? 'Hide' : 'Show'}</span></button>
      {showDiagnostics && <div className="mt-4 grid gap-3 border-t border-white/[0.07] pt-4 sm:grid-cols-2 lg:grid-cols-3"><div><p className="text-[10px] uppercase tracking-wider text-zinc-600">Watch ID</p><p className="mt-1 font-mono text-xs text-zinc-400">{id || '—'}</p></div><div><p className="text-[10px] uppercase tracking-wider text-zinc-600">Watch type</p><p className="mt-1 text-xs text-zinc-400">{isArtist ? 'Artist' : 'Playlist'}</p></div><div><p className="text-[10px] uppercase tracking-wider text-zinc-600">Last checked</p><p className="mt-1 text-xs text-zinc-400">Not connected</p></div><div className="sm:col-span-2 lg:col-span-3"><p className="text-[10px] uppercase tracking-wider text-zinc-600">Source URL</p><p className="mt-1 break-all font-mono text-xs text-zinc-500">Will be supplied by the monitor service.</p></div></div>}
    </Panel>
    <p className="flex items-start gap-2 text-xs text-zinc-600"><Info className="mt-0.5 h-4 w-4 shrink-0"/>This page reproduces the Downtify watch detail layout. Monitor data and actions remain UI-only until the backend-linking phase.</p>
  </main>;
}
