import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle, ArrowUpRight, Check, CheckCircle2, Download,
  Gauge, ListMusic, Pause, RefreshCw, Search, Trash2, Upload,
  Youtube, Eye, Music2,
} from 'lucide-react';

const tabs = [
  { label: 'In progress', path: 'active', count: 0 },
  { label: 'Queued', path: 'queued', count: 0 },
  { label: 'Completed', path: 'done', count: 0 },
  { label: 'Failed', path: 'failed', count: 0 },
  { label: 'Still missing', path: 'missing', count: 0 },
  { label: 'All', path: 'all', count: 0 },
] as const;

function Panel({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5">
    <h2 className="text-sm font-semibold text-white">{title}</h2>
    {description && <p className="mt-1 text-xs leading-5 text-zinc-500">{description}</p>}
    <div className="mt-4">{children}</div>
  </section>;
}

export default function QueuePage() {
  const params = useParams();
  const navigate = useNavigate();
  const requested = tabs.find(item => item.path === params.tab)?.path || 'active';
  const [tab, setTab] = useState(requested);
  const [bySource, setBySource] = useState(false);
  const [notice, setNotice] = useState('');
  const [showExclusions, setShowExclusions] = useState(false);

  useEffect(() => setTab(requested), [requested]);
  const changeTab = (next: typeof tabs[number]['path']) => {
    setTab(next);
    navigate(next === 'active' ? '/queue' : '/queue/' + next, { replace: true });
  };
  const placeholderAction = (name: string) => setNotice(name + ' will be connected during the backend phase.');

  return <main className="mx-auto flex max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="queue">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[var(--yimzo-accent)]">Downloads</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Download queue</h1><p className="mt-1 text-sm text-zinc-400">Track active downloads, failures and completed jobs.</p><p className="mt-2 text-xs text-zinc-600">0 active <span className="px-1">·</span> 0 queued <span className="px-1">·</span> 0 failed</p></div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => placeholderAction('Pause queue')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><Pause size={14}/>Pause queue</button>
        <button onClick={() => placeholderAction('Retry failed')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><RefreshCw size={14}/>Retry failed</button>
        <button onClick={() => placeholderAction('Clear completed')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><CheckCircle2 size={14}/>Clear completed</button>
        <button onClick={() => placeholderAction('Clear all')} className="inline-flex size-9 items-center justify-center rounded-xl border border-rose-400/20 text-rose-300 hover:bg-rose-400/10" aria-label="Clear all queue items"><Trash2 size={15}/></button>
      </div>
    </header>

    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#141619] p-4">
      <div className="flex min-w-0 items-start gap-3"><span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]"><Gauge size={17}/></span><div><h2 className="text-sm font-semibold text-white">Queue controls</h2><p className="mt-1 text-xs text-zinc-500">Queue is ready. Pause, focus and memory-protection status will appear here.</p></div></div>
      <span className="rounded-full border border-white/[0.08] px-3 py-1.5 text-[11px] text-zinc-500">Queue status unavailable in UI preview</span>
    </section>

    {notice && <p role="status" className="rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/5 px-4 py-3 text-xs text-zinc-300">{notice}</p>}

    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <section className="flex min-w-0 flex-col gap-3">
        <nav className="flex flex-wrap gap-1.5 rounded-2xl border border-white/[0.07] bg-[#111315] p-2" aria-label="Queue filters">
          {tabs.map(item => <button key={item.path} onClick={() => changeTab(item.path)} aria-pressed={tab === item.path} className={'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ' + (tab === item.path ? 'bg-[var(--yimzo-accent)] text-black' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200')}>{item.label}<span className={tab === item.path ? 'text-black/60' : 'text-zinc-600'}>{item.count}</span></button>)}
        </nav>

        {tab === 'failed' && <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4"><label className="flex cursor-pointer items-center gap-3"><input type="checkbox" checked={bySource} onChange={event => setBySource(event.target.checked)} className="size-4 accent-[var(--yimzo-accent)]"/><span className="text-sm font-semibold text-white">Group failures by source</span></label><p className="mt-1 pl-7 text-xs text-zinc-500">Show which providers were tried and why each attempt failed.</p>{bySource && <div className="mt-4 rounded-xl border border-dashed border-white/[0.08] p-4 text-xs text-zinc-500">Source breakdown will appear when queue data is connected.</div>}</div>}

        {tab === 'missing' && <Panel title="Still missing" description="Tracks that have not yet been found by an available source."><div className="flex items-center gap-3 rounded-xl border border-dashed border-white/[0.08] px-4 py-6"><Search size={18} className="text-zinc-600"/><p className="text-xs text-zinc-500">Missing-track results will appear when queue data is connected.</p></div></Panel>}

        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-4 sm:px-5">
            <div><h2 className="text-sm font-semibold text-white">{tabs.find(item => item.path === tab)?.label} downloads</h2><p className="mt-1 text-xs text-zinc-500">Queue items, progress and source details.</p></div><span className="rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[11px] tabular-nums text-zinc-500">0 items</span>
          </div>
          <div className="hidden grid-cols-[minmax(0,1fr)_100px_100px_100px_32px] items-center gap-3 border-b border-white/[0.06] px-5 py-2.5 text-[10px] font-bold uppercase tracking-wider text-zinc-600 md:grid"><span>Track</span><span>Status</span><span>Source</span><span>Progress</span><span/></div>
          <div className="flex min-h-64 flex-col items-center justify-center px-5 py-10 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-white/[0.04] text-[var(--yimzo-accent)]">{tab === 'failed' ? <AlertCircle size={23}/> : tab === 'done' ? <Check size={23}/> : tab === 'missing' ? <Search size={23}/> : <Download size={23}/>}</span>
            <h3 className="mt-4 text-sm font-semibold text-white">{tab === 'failed' ? 'No failed downloads' : tab === 'done' ? 'No completed downloads' : tab === 'queued' ? 'Nothing waiting in the queue' : tab === 'missing' ? 'No missing tracks' : tab === 'all' ? 'Your queue is empty' : 'No active downloads'}</h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Queue items will appear here when downloads are added. No sample jobs are shown in this UI preview.</p>
            <button onClick={() => navigate('/search')} className="mt-4 inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-black"><Search size={14}/>Find music</button>
          </div>
        </section>

        <Panel title="Download sources" description="Completed jobs grouped by provider."><div className="flex items-center justify-between rounded-xl bg-white/[0.025] px-3 py-3 text-xs text-zinc-500"><span>No sources recorded yet</span><span className="tabular-nums">0</span></div></Panel>
      </section>

      <aside className="flex flex-col gap-4 xl:sticky xl:top-24">
        <Panel title="Download exclusions" description="Rules that prevent selected content from entering the queue."><button onClick={() => setShowExclusions(value => !value)} aria-expanded={showExclusions} className="flex w-full items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-3 text-xs text-zinc-400 hover:text-white"><span className="flex items-center gap-2"><Eye size={14}/> {showExclusions ? 'Hide exclusion rules' : 'View exclusion rules'}</span><span>{showExclusions ? '−' : '+'}</span></button>{showExclusions && <p className="mt-3 text-xs text-zinc-500">No exclusion rules loaded. Rule management will be connected in the backend phase.</p>}</Panel>
        <Panel title="Playlist downloads" description="Batch progress for playlist imports."><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-white/[0.04] text-zinc-500"><ListMusic size={16}/></span><div><p className="text-xs font-semibold text-zinc-300">No active playlist batches</p><p className="mt-1 text-[11px] text-zinc-600">0 tracks downloaded</p></div></div><div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full w-0 rounded-full bg-[var(--yimzo-accent)]"/></div></Panel>
        <Panel title="Slskd misses" description="Unmatched downloads from completed source searches."><div className="flex items-center gap-2 text-xs text-zinc-500"><AlertCircle size={14}/>No misses loaded</div></Panel>
        <Panel title="Watched collections" description="New tracks waiting from monitored sources."><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-white/[0.04] text-zinc-500"><Eye size={16}/></span><p className="text-xs text-zinc-500">No watch activity available.</p></div></Panel>
        <Panel title="Import queue" description="Import tracks from a CSV file."><button onClick={() => placeholderAction('CSV import')} className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-white/[0.12] px-3 py-5 text-xs text-zinc-500 hover:border-[var(--yimzo-accent)]/40 hover:text-zinc-300"><Upload size={18}/><span className="font-semibold">Choose CSV file</span><span className="text-[11px] text-zinc-600">CSV import will be enabled during backend linking.</span></button></Panel>
        <Panel title="YouTube upgrade" description="Upgrade low-quality audio sources when better versions become available."><div className="flex items-center gap-2 text-xs text-zinc-500"><Youtube size={15}/>Upgrade tools will be available here.</div><button onClick={() => navigate('/youtube-upgrade')} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--yimzo-accent)]">View upgrade settings <ArrowUpRight size={12}/></button></Panel>
      </aside>
    </div>
    <p className="rounded-xl border border-dashed border-white/[0.09] px-4 py-3 text-xs text-zinc-600"><Music2 size={14} className="mr-2 inline text-[var(--yimzo-accent)]"/>Queue controls and job data are visual placeholders in this UI phase. Backend linking will be done later, one page at a time.</p>
  </main>;
}
