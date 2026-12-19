import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowUp, Clock3, Filter, Info, Link2, MoreHorizontal,
  Pause, Play, Plus, Radar, RefreshCw, Search, SlidersHorizontal, UserRound,
} from 'lucide-react';

type MonitorTab = 'playlists' | 'artists' | 'wanted';

const tabLabels: Array<{ id: MonitorTab; label: string }> = [
  { id: 'playlists', label: 'Playlists' },
  { id: 'artists', label: 'Artists' },
  { id: 'wanted', label: 'Wanted' },
];

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-white/[0.08] bg-[#121416] ${className}`}>{children}</section>;
}

function Metric({ label }: { label: string }) {
  return <div className="min-w-[105px]"><p className="text-[10px] font-semibold uppercase tracking-[.08em] text-zinc-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-zinc-500">—</p></div>;
}

export default function Monitor() {
  const params = useParams();
  const navigate = useNavigate();
  const requestedTab = params.tab as MonitorTab | undefined;
  const [tab, setTab] = useState<MonitorTab>(requestedTab && ['playlists','artists','wanted'].includes(requestedTab) ? requestedTab : 'playlists');
  useEffect(() => { if (requestedTab && ['playlists','artists','wanted'].includes(requestedTab)) setTab(requestedTab); else if (!requestedTab) setTab('playlists'); }, [requestedTab]);
  const [addInput, setAddInput] = useState('');
  const [interval, setInterval] = useState('6');
  const [selectionMode, setSelectionMode] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('30 days');
  const [status, setStatus] = useState('All');

  const isWanted = tab === 'wanted';
  const changeTab = (next: MonitorTab) => { setTab(next); navigate(next === 'playlists' ? '/monitor' : '/monitor/' + next, { replace: true }); };
  const heading = tab === 'artists' ? 'Artists' : 'Playlists';
  const placeholder = tab === 'artists' ? 'Artist name or Spotify artist link' : 'Paste a playlist URL';
  const explainer = tab === 'artists'
    ? 'Follow artists to watch for new releases and keep their music up to date.'
    : 'Follow playlists to check for new tracks and keep your library in sync.';

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="monitor">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h1 className="text-2xl font-bold tracking-tight text-white">Monitor</h1><p className="mt-1 text-sm text-zinc-400">Watch playlists and artists for new music.</p></div>
        <div className="flex flex-wrap items-center gap-2"><button type="button" disabled className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm font-medium text-zinc-500 opacity-60" title="Monitor actions will be connected in the integration stage"><RefreshCw className="h-4 w-4"/>Check all</button><button type="button" disabled className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-500 opacity-60"><Pause className="h-4 w-4"/>Pause queue</button><button type="button" disabled className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-500 opacity-60"><Play className="h-4 w-4"/>Resume queue</button></div>
      </header>

      <div className="flex items-center gap-1 border-b border-white/[0.08]" role="tablist" aria-label="Monitor categories">
        {tabLabels.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => changeTab(item.id)} className={`relative -mb-px px-4 py-3 text-sm font-medium transition ${tab === item.id ? 'border-b-2 border-[var(--yimzo-accent)] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}>{item.label}</button>)}
      </div>

      {!isWanted && <Panel className="p-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-3 px-3"><Link2 className="h-[18px] w-[18px] shrink-0 text-zinc-500"/><span className="sr-only">{placeholder}</span><input value={addInput} onChange={event => setAddInput(event.target.value)} placeholder={placeholder} className="h-full min-w-0 flex-1 bg-transparent text-sm text-zinc-200 outline-none placeholder:text-zinc-500" /></label>
          <div className="flex gap-2 px-1 pb-1 sm:p-0"><label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-400"><Clock3 className="h-4 w-4"/><select value={interval} onChange={event => setInterval(event.target.value)} className="bg-transparent outline-none"><option value="1">Every hour</option><option value="6">Every 6 hours</option><option value="12">Every 12 hours</option><option value="24">Daily</option><option value="168">Weekly</option></select></label><button type="button" disabled={!addInput.trim()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black disabled:opacity-40"><Plus className="h-4 w-4"/>Add {heading.slice(0,-1)}</button></div>
        </div>
      </Panel>}

      {tab === 'artists' && <Panel className="px-4 py-3"><div className="flex flex-wrap items-center gap-x-5 gap-y-3"><span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Release filters</span>{['Albums','Singles','EPs','Compilations'].map(label => <label key={label} className="flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" defaultChecked className="accent-[var(--yimzo-accent)]"/>{label}</label>)}<span className="ml-auto flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" className="accent-[var(--yimzo-accent)]"/>New releases only</span></div></Panel>}

      {!isWanted && <p className="-mt-3 flex items-start gap-2 text-[13px] text-zinc-500"><Info className="mt-0.5 h-4 w-4 shrink-0"/>{explainer}</p>}

      {isWanted ? <section className="flex flex-col gap-3"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-white">Wanted releases</h2><p className="mt-1 text-sm text-zinc-500">New releases from monitored artists that are not yet in your library.</p></div><div className="flex flex-wrap items-center gap-2"><label className="flex h-10 w-full items-center gap-2 rounded-xl border border-white/[0.09] bg-[#121416] px-3 sm:w-64"><Search className="h-4 w-4 text-zinc-500"/><span className="sr-only">Filter wanted releases</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter releases" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500"/></label><button type="button" disabled className="h-10 rounded-xl border border-white/[0.08] px-3 text-xs text-zinc-500 opacity-60">Sort: Newest</button></div></div><Panel className="flex min-h-[260px] flex-col items-center justify-center px-6 py-12 text-center"><Radar className="h-9 w-9 text-zinc-600"/><h2 className="mt-4 text-base font-semibold text-white">No wanted releases</h2><p className="mt-1 max-w-md text-sm text-zinc-500">New releases missing from your library will appear here after monitored artists are checked.</p></Panel></section> : <>
        <Panel className="flex flex-wrap items-center gap-x-8 gap-y-4 px-4 py-4">
          <div className="relative grid size-24 shrink-0 place-items-center rounded-full border-[9px] border-white/[0.07]"><span className="text-xl font-semibold text-zinc-500">—</span></div>
          <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[.08em] text-zinc-500">{tab === 'artists' ? 'Artist monitoring progress' : 'Playlist monitoring progress'}</p><div className="mt-3 flex flex-wrap gap-x-7 gap-y-2">{['Complete','Pending','Failed'].map(x=><div key={x} className="flex items-center gap-2 text-[13px] text-zinc-400"><span className="size-2 rounded-full bg-zinc-600"/>{x}<strong className="font-semibold text-zinc-500">—</strong></div>)}</div><p className="mt-3 text-[13px] text-zinc-500">Progress information will appear when monitoring is connected.</p></div>
        </Panel>

        <Panel className="flex flex-wrap items-center gap-x-7 gap-y-4 px-4 py-3">
          <Metric label="Monitored"/><Metric label="Tracks found"/><Metric label="Added to library"/><Metric label="Last 30 days"/>
          <div className="ml-auto flex items-center gap-1 rounded-xl border border-white/[0.08] p-1">{['7 days','30 days','90 days','All time'].map(value=><button key={value} type="button" onClick={()=>setPeriod(value)} className={`rounded-lg px-2.5 py-1.5 text-xs ${period===value?'bg-white/[0.1] text-white':'text-zinc-500 hover:text-zinc-200'}`}>{value}</button>)}</div>
        </Panel>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 w-full items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#121416] px-3 sm:w-72"><Filter className="h-4 w-4 text-zinc-500"/><span className="sr-only">Filter monitored items</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Filter monitored items" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500"/></label>
          <div className="flex items-center gap-1">{['All','Active','Paused','Needs attention'].map(value=><button key={value} type="button" onClick={()=>setStatus(value)} className={`rounded-lg px-3 py-2 text-xs font-medium ${status===value?'bg-white/[0.1] text-white':'text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200'}`}>{value}</button>)}</div>
          <div className="ml-auto flex items-center gap-2"><div className="relative"><button type="button" onClick={() => setColumnsOpen(value => !value)} className="inline-flex h-9 items-center gap-2 rounded-lg px-2 text-xs text-zinc-400 hover:bg-white/[0.04]"><SlidersHorizontal className="h-4 w-4"/>Columns</button>{columnsOpen && <div className="absolute right-0 top-10 z-10 w-48 rounded-xl border border-white/10 bg-[#191b1f] p-3 shadow-xl"><p className="mb-2 text-xs font-semibold text-white">Visible columns</p>{["Progress","Source","Interval","Last checked","Tracks","Activity","Storage","Active"].map(label=><label key={label} className="flex items-center gap-2 py-1 text-xs text-zinc-400"><input type="checkbox" defaultChecked className="accent-[var(--yimzo-accent)]"/>{label}</label>)}</div>}</div><button type="button" disabled className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.08] px-3 text-xs text-zinc-500 opacity-60">Sort: Date added<ArrowDown className="h-3.5 w-3.5"/></button><button type="button" onClick={() => setSelectionMode(value => !value)} className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs ${selectionMode ? "border-[var(--yimzo-accent-border)] text-[var(--yimzo-accent)]" : "border-white/[0.08] text-zinc-400"}`}>Select</button></div>
        </div>

        {selectionMode && <Panel className="flex flex-wrap items-center gap-2 p-3"><span className="mr-auto text-xs font-semibold text-zinc-300">Selection mode · 0 selected</span>{["Pause","Resume","Check now","Change interval","Stop monitoring"].map(action=><button key={action} disabled className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-zinc-600">{action}</button>)}</Panel>}
        <Panel className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(220px,2fr)_minmax(90px,.8fr)_minmax(100px,.8fr)_minmax(110px,.9fr)_minmax(100px,.8fr)_minmax(110px,.9fr)_minmax(90px,.7fr)_minmax(100px,.8fr)_minmax(70px,.5fr)_36px] items-center gap-4 border-b border-white/[0.08] px-4 py-3 text-[10px] font-semibold uppercase tracking-[.07em] text-zinc-500 lg:grid">
            <span>{tab === 'artists' ? 'Artist' : 'Playlist'}</span><span>Progress</span><span>Source</span><span>Check interval</span><span>Last checked</span><span>Activity</span><span>Tracks</span><span>Storage</span><span>Active</span><span/>
          </div>
          <div className="flex min-h-[190px] flex-col items-center justify-center px-6 py-10 text-center"><Search className="h-7 w-7 text-zinc-600"/><h2 className="mt-3 text-sm font-semibold text-zinc-300">No monitored {tab === 'artists' ? 'artists' : 'playlists'} yet</h2><p className="mt-1 max-w-sm text-xs text-zinc-500">Add a {tab === 'artists' ? 'name or artist link' : 'playlist URL'} above to start monitoring. The live monitoring controls will be connected in a later integration step.</p></div>
        </Panel>
      </>}
      {tab === "artists" && <Panel className="p-4"><div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold text-white">Artist suggestions</h2><p className="mt-1 text-xs text-zinc-500">Suggested artists to add to your monitor list.</p></div><UserRound className="text-zinc-500"/></div><div className="mt-4 flex min-h-16 items-center justify-center text-xs text-zinc-600">Suggestions will appear when artist discovery is connected.</div></Panel>}
    </main>
  );
}
