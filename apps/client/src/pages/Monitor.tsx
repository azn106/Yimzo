import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowUp, Check, ChevronDown, Clock3, ExternalLink,
  Filter, Info, Link2, MoreHorizontal, Pause, Play, Plus, Radar, RefreshCw,
  Search, Settings2, SlidersHorizontal, Sparkles, UserRound, X,
} from 'lucide-react';

type MonitorTab = 'playlists' | 'artists' | 'wanted';
type Notice = { title: string; body: string } | null;

const tabs: Array<{ id: MonitorTab; label: string; count: string }> = [
  { id: 'playlists', label: 'Playlists', count: '—' },
  { id: 'artists', label: 'Artists', count: '—' },
  { id: 'wanted', label: 'Wanted', count: '—' },
];
const periods = ['7 days', '30 days', '90 days', 'All time'];
const intervals = [
  { value: '60', label: 'Every hour' },
  { value: '360', label: 'Every 6 hours' },
  { value: '720', label: 'Every 12 hours' },
  { value: '1440', label: 'Daily' },
  { value: '10080', label: 'Weekly' },
];
const columnNames = ['Progress', 'Source', 'Interval', 'Last checked', 'Activity', 'Tracks', 'Storage', 'Active'];

function Panel({ children, className = '', ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section {...props} className={`rounded-2xl border border-white/[0.08] bg-[#121416] ${className}`}>{children}</section>;
}
function Metric({ label, value = '—' }: { label: string; value?: string }) {
  return <div className="min-w-[110px]"><p className="text-[10px] font-semibold uppercase tracking-[.08em] text-zinc-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-zinc-300">{value}</p></div>;
}
function PlaceholderNotice({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  if (!notice) return null;
  return <div role="status" className="flex flex-wrap items-start gap-3 rounded-xl border border-[var(--yimzo-accent-border)] bg-[var(--yimzo-accent)]/10 px-4 py-3 text-sm"><Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--yimzo-accent)]"/><div className="min-w-0 flex-1"><p className="font-semibold text-white">{notice.title}</p><p className="mt-0.5 text-xs text-zinc-400">{notice.body}</p></div><button type="button" aria-label="Dismiss notice" onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white"><X className="h-4 w-4"/></button></div>;
}

export default function Monitor() {
  const params = useParams();
  const navigate = useNavigate();
  const requestedTab = params.tab as MonitorTab | undefined;
  const validTab = (value?: string): value is MonitorTab => value === 'playlists' || value === 'artists' || value === 'wanted';
  const [tab, setTab] = useState<MonitorTab>(validTab(requestedTab) ? requestedTab : 'playlists');
  const [addInput, setAddInput] = useState('');
  const [interval, setInterval] = useState('360');
  const [period, setPeriod] = useState('30 days');
  const [query, setQuery] = useState('');
  const [wantedQuery, setWantedQuery] = useState('');
  const [status, setStatus] = useState('All');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<string[]>(columnNames);
  const [releaseTypes, setReleaseTypes] = useState(['Albums', 'Singles', 'EPs', 'Compilations']);
  const [newOnly, setNewOnly] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [sort, setSort] = useState('Date added');
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    setTab(validTab(requestedTab) ? requestedTab : 'playlists');
  }, [requestedTab]);

  const isWanted = tab === 'wanted';
  const heading = tab === 'artists' ? 'Artist' : 'Playlist';
  const placeholder = tab === 'artists' ? 'Artist name or Spotify artist link' : 'Paste a playlist URL';
  const explainer = tab === 'artists'
    ? 'Follow artists to watch for new releases and keep their music up to date.'
    : 'Follow playlists to check for new tracks and keep your library in sync.';
  const changeTab = (next: MonitorTab) => {
    setTab(next);
    setQuery('');
    setWantedQuery('');
    setStatus('All');
    setSelectionMode(false);
    setSelected(false);
    navigate(next === 'playlists' ? '/monitor' : `/monitor/${next}`, { replace: true });
  };
  const showNotice = (title: string, body = 'This control is part of the UI preview. Its live monitoring action will be connected during the backend-linking phase.') => setNotice({ title, body });
  const filteredPlaceholder = useMemo(() => query.trim().length > 0, [query]);

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="monitor">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-white">Monitor</h1>
          <p className="mt-1 text-sm text-zinc-400">Watch playlists and artists for new music.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isWanted && <button type="button" onClick={() => showNotice('Check all queued', 'All active monitored playlists and artists will be checked when monitoring is connected.')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-sm font-medium text-zinc-300 transition hover:border-[var(--yimzo-accent-border)] hover:text-white"><RefreshCw className="h-4 w-4"/>Check all</button>}
          <button type="button" onClick={() => showNotice('Queue paused', 'Queue controls will be connected during the backend-linking phase.')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-sm text-zinc-300 transition hover:bg-white/[0.04]"><Pause className="h-4 w-4"/>Pause queue</button>
          <button type="button" onClick={() => showNotice('Queue resumed', 'Queue controls will be connected during the backend-linking phase.')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-sm text-zinc-300 transition hover:bg-white/[0.04]"><Play className="h-4 w-4"/>Resume queue</button>
        </div>
      </header>

      <PlaceholderNotice notice={notice} onClose={() => setNotice(null)}/>

      <div className="flex items-center gap-1 border-b border-white/[0.08]" role="tablist" aria-label="Monitor categories">
        {tabs.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => changeTab(item.id)} className={`relative -mb-px inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition ${tab === item.id ? 'border-[var(--yimzo-accent)] text-white' : 'border-transparent text-zinc-500 hover:text-zinc-200'}`}>{item.label}<span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${tab === item.id ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]' : 'bg-white/[0.05] text-zinc-500'}`}>{item.count}</span></button>)}
      </div>

      {!isWanted && <Panel className="p-2">
        <form onSubmit={event => { event.preventDefault(); if (addInput.trim()) showNotice(`Add ${heading.toLowerCase()} requested`, 'The URL/name entry, interval and artist release preferences are ready. Saving a watch will be connected in the backend phase.'); }} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-3 px-3"><Link2 className="h-[18px] w-[18px] shrink-0 text-zinc-500"/><span className="sr-only">{placeholder}</span><input value={addInput} onChange={event => setAddInput(event.target.value)} placeholder={placeholder} className="h-full min-w-0 flex-1 bg-transparent text-sm text-zinc-200 outline-none placeholder:text-zinc-500"/></label>
          <div className="flex flex-wrap gap-2 px-1 pb-1 sm:p-0">
            <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-400"><Clock3 className="h-4 w-4"/><span className="sr-only">Check interval</span><select aria-label="Check interval" value={interval} onChange={event => setInterval(event.target.value)} className="max-w-[145px] bg-transparent outline-none">{intervals.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <button type="submit" disabled={!addInput.trim()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"><Plus className="h-4 w-4"/>{tab === 'artists' ? 'Watch artist' : 'Watch playlist'}</button>
          </div>
        </form>
      </Panel>}

      {tab === 'artists' && <Panel className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Release filters</span>
          {['Albums', 'Singles', 'EPs', 'Compilations'].map(label=><label key={label} className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={releaseTypes.includes(label)} onChange={event=>setReleaseTypes(current=>event.target.checked?[...current,label]:current.filter(value=>value!==label))} className="size-4 accent-[var(--yimzo-accent)]"/>{label}</label>)}
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={newOnly} onChange={event=>setNewOnly(event.target.checked)} className="size-4 accent-[var(--yimzo-accent)]"/>New releases only</label>
        </div>
      </Panel>}

      {!isWanted && <p className="-mt-3 flex items-start gap-2 text-[13px] text-zinc-500"><Info className="mt-0.5 h-4 w-4 shrink-0"/>{explainer}</p>}

      {isWanted ? <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-white">Wanted releases</h2><p className="mt-1 text-sm text-zinc-500">New releases from monitored artists that are not yet in your library.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 w-full items-center gap-2 rounded-xl border border-white/[0.09] bg-[#121416] px-3 sm:w-64"><Search className="h-4 w-4 text-zinc-500"/><span className="sr-only">Filter wanted releases</span><input value={wantedQuery} onChange={event=>setWantedQuery(event.target.value)} placeholder="Filter releases" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500"/></label>
            <button type="button" onClick={()=>setSort(value=>value==='Newest'?'Oldest':'Newest')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs text-zinc-300">Sort: {sort === 'Newest' ? 'Newest' : 'Oldest'}<ArrowDown className="h-3.5 w-3.5"/></button>
          </div>
        </div>
        <Panel className="flex min-h-[260px] flex-col items-center justify-center px-6 py-12 text-center">
          {wantedQuery ? <Search className="h-9 w-9 text-zinc-600"/> : <Radar className="h-9 w-9 text-zinc-600"/>}
          <h2 className="mt-4 text-base font-semibold text-white">{wantedQuery ? 'No matching wanted releases' : 'No wanted releases'}</h2>
          <p className="mt-1 max-w-md text-sm text-zinc-500">{wantedQuery ? 'Try another artist or release title.' : 'New releases missing from your library will appear here after monitored artists are checked.'}</p>
          {wantedQuery && <button type="button" onClick={()=>setWantedQuery('')} className="mt-4 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.04]">Clear search</button>}
        </Panel>
      </section> : <>
        <Panel className="flex flex-wrap items-center gap-x-8 gap-y-4 px-4 py-4" aria-label="Monitoring progress summary">
          <div className="relative grid size-24 shrink-0 place-items-center rounded-full border-[9px] border-white/[0.07]"><div className="absolute inset-0 rounded-full border-[9px] border-[var(--yimzo-accent)]/35 border-r-transparent border-b-transparent -rotate-45"/><span className="text-xl font-semibold text-zinc-400">—</span></div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[.08em] text-zinc-500">{tab === 'artists' ? 'Artist monitoring progress' : 'Playlist monitoring progress'}</p>
            <div className="mt-3 flex flex-wrap gap-x-7 gap-y-2">{['Complete','Pending','Failed'].map((label,index)=><div key={label} className="flex items-center gap-2 text-[13px] text-zinc-400"><span className={`size-2 rounded-full ${index===0?'bg-emerald-400/70':index===1?'bg-amber-400/70':'bg-rose-400/70'}`}/>{label}<strong className="font-semibold text-zinc-400">—</strong></div>)}</div>
            <p className="mt-3 text-[13px] text-zinc-500">Progress information will appear when monitoring is connected.</p>
          </div>
        </Panel>

        <Panel className="flex flex-wrap items-center gap-x-7 gap-y-4 px-4 py-3">
          <Metric label="Monitored"/><Metric label={tab==='artists'?'Releases found':'Tracks found'}/><Metric label="Added to library"/><Metric label="Last 30 days"/>
          <div className="ml-auto flex items-center gap-1 rounded-xl border border-white/[0.08] p-1" role="group" aria-label="Monitoring statistics period">{periods.map(value=><button key={value} type="button" aria-pressed={period===value} onClick={()=>setPeriod(value)} className={`rounded-lg px-2.5 py-1.5 text-xs transition ${period===value?'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]':'text-zinc-500 hover:text-zinc-200'}`}>{value}</button>)}</div>
        </Panel>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 w-full items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#121416] px-3 sm:w-72"><Filter className="h-4 w-4 text-zinc-500"/><span className="sr-only">Filter monitored items</span><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Filter monitored items" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500"/></label>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Monitor status filters">{['All','Paused','Can’t read','Songs failing'].map(value=><button key={value} type="button" aria-pressed={status===value} onClick={()=>setStatus(value)} className={`rounded-lg px-3 py-2 text-xs font-medium transition ${status===value?'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]':'text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200'}`}>{value}</button>)}</div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative">
              <button type="button" aria-expanded={columnsOpen} onClick={()=>setColumnsOpen(value=>!value)} className="inline-flex h-9 items-center gap-2 rounded-lg px-2 text-xs text-zinc-400 hover:bg-white/[0.04]"><SlidersHorizontal className="h-4 w-4"/>Columns<ChevronDown className="h-3 w-3"/></button>
              {columnsOpen && <div className="absolute right-0 top-10 z-20 w-52 rounded-xl border border-white/10 bg-[#191b1f] p-3 shadow-xl"><p className="mb-2 text-xs font-semibold text-white">Visible columns</p>{columnNames.map(label=><label key={label} className="flex cursor-pointer items-center gap-2 py-1.5 text-xs text-zinc-400"><input type="checkbox" checked={visibleColumns.includes(label)} onChange={event=>setVisibleColumns(current=>event.target.checked?[...current,label]:current.filter(value=>value!==label))} className="accent-[var(--yimzo-accent)]"/>{label}</label>)}<button type="button" onClick={()=>setVisibleColumns(columnNames)} className="mt-2 w-full rounded-lg border border-white/10 py-1.5 text-xs text-zinc-300">Reset columns</button></div>}
            </div>
            <label className="flex h-9 items-center gap-2 rounded-lg border border-white/[0.08] px-2.5 text-xs text-zinc-400"><span className="sr-only">Sort monitored items</span><select aria-label="Sort monitored items" value={sort} onChange={event=>setSort(event.target.value)} className="bg-transparent outline-none"><option>Date added</option><option>Name</option><option>Last checked</option><option>Interval</option><option>Track count</option><option>Activity</option><option>Storage</option></select><button type="button" aria-label="Toggle sort direction" onClick={()=>setSortDirection(value=>value==='desc'?'asc':'desc')}>{sortDirection==='desc'?<ArrowDown className="h-3.5 w-3.5"/>:<ArrowUp className="h-3.5 w-3.5"/>}</button></label>
            <button type="button" aria-pressed={selectionMode} onClick={()=>{setSelectionMode(value=>!value);setSelected(false);}} className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs transition ${selectionMode?'border-[var(--yimzo-accent-border)] bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]':'border-white/[0.08] text-zinc-400 hover:text-white'}`}>{selectionMode?<X className="h-3.5 w-3.5"/>:<Check className="h-3.5 w-3.5"/>}{selectionMode?'Done':'Select'}</button>
          </div>
        </div>

        {selectionMode && <Panel className="sticky top-[76px] z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-[var(--yimzo-accent-border)] bg-[#171719]/95 p-3 shadow-xl backdrop-blur-xl" role="toolbar" aria-label="Monitor bulk actions">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-300"><input type="checkbox" checked={selected} onChange={event=>setSelected(event.target.checked)} className="size-4 accent-[var(--yimzo-accent)]"/>Select all shown</label>
          <span className="text-sm font-semibold tabular-nums text-zinc-300">{selected?'1':'0'} selected</span>
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
            <label className="flex h-9 items-center gap-2 rounded-lg border border-white/10 px-2.5 text-xs text-zinc-400"><Clock3 className="h-3.5 w-3.5"/><select aria-label="Bulk check interval" defaultValue="" onChange={()=>showNotice('Bulk interval selected')} className="bg-transparent outline-none"><option value="" disabled>Change interval</option>{intervals.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            {['Pause','Resume','Check now','Stop monitoring'].map(action=><button key={action} type="button" disabled={!selected} onClick={()=>showNotice(`${action} selected watches`)} className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.04] disabled:cursor-not-allowed disabled:opacity-35">{action}</button>)}
          </div>
        </Panel>}

        <Panel className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(220px,2fr)_minmax(90px,.8fr)_minmax(100px,.8fr)_minmax(110px,.9fr)_minmax(100px,.8fr)_minmax(110px,.9fr)_minmax(90px,.7fr)_minmax(100px,.8fr)_minmax(70px,.5fr)_36px] items-center gap-4 border-b border-white/[0.08] px-4 py-3 text-[10px] font-semibold uppercase tracking-[.07em] text-zinc-500 xl:grid">
            <span>{tab==='artists'?'Artist':'Playlist'}</span>{visibleColumns.map(label=><span key={label}>{label}</span>)}<span/>
          </div>
          <div className="flex min-h-[210px] flex-col items-center justify-center px-6 py-10 text-center">
            {filteredPlaceholder || status!=='All' ? <Search className="h-8 w-8 text-zinc-600"/> : <Radar className="h-8 w-8 text-zinc-600"/>}
            <h2 className="mt-3 text-sm font-semibold text-zinc-200">{filteredPlaceholder || status!=='All' ? 'No matching monitored items' : `No monitored ${tab==='artists'?'artists':'playlists'} yet`}</h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">{filteredPlaceholder || status!=='All' ? 'Try adjusting your search or status filter.' : `Add a ${tab==='artists'?'name or artist link':'playlist URL'} above to start monitoring. Your monitored items and their activity will appear here.`}</p>
            {(filteredPlaceholder || status!=='All') && <button type="button" onClick={()=>{setQuery('');setStatus('All');}} className="mt-4 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.04]">Clear filters</button>}
          </div>
        </Panel>
      </>}

      {tab === 'artists' && <Panel className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-white">Artist suggestions</h2><p className="mt-1 text-xs text-zinc-500">Discover artists you may want to follow for new releases.</p></div><button type="button" onClick={()=>showNotice('Artist suggestions', 'Suggestions will be populated when artist discovery is connected.')} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.04]"><Sparkles className="h-3.5 w-3.5"/>Refresh suggestions</button></div>
        <div className="mt-4 flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.08] text-xs text-zinc-500"><UserRound className="h-5 w-5 text-zinc-600"/>Artist suggestions will appear here</div>
      </Panel>}
    </main>
  );
}
