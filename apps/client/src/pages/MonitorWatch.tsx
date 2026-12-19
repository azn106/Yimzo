import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, RefreshCw, Music2, Info, Activity, AlertTriangle, HardDrive, ListMusic, Play, Plus, Archive, Trash2, CheckSquare, X } from 'lucide-react';

const tiles=[['Songs','—'],['Downloaded','—'],['Linked','—'],['Unique storage','—'],['Shared files','—'],['Watch status','—']];
export default function MonitorWatch() {
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="monitor-watch">
    <Link to="/monitor" className="inline-flex w-fit items-center gap-2 text-[13px] font-medium text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4"/>Monitor</Link>
    <header className="flex flex-wrap items-center gap-4">
      <div className="grid size-16 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#171a1d] sm:size-20"><ListMusic className="h-8 w-8 text-zinc-500"/></div>
      <div className="min-w-0 flex-1"><h1 className="truncate text-2xl font-bold tracking-tight text-white">Monitored item</h1><p className="mt-1 text-sm text-zinc-500">Watch details and activity</p></div>
      <div className="flex flex-wrap gap-2"><button disabled className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-400 opacity-60"><ArrowUpRight className="h-4 w-4"/>Open source</button><button disabled className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-sm text-zinc-400 opacity-60"><RefreshCw className="h-4 w-4"/>Check now</button></div>
    </header>
    <div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-zinc-400">Source details pending</span><span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-zinc-500">Status unavailable</span><span className="min-w-0 truncate font-mono text-zinc-600">Source URL will appear here</span></div>
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{tiles.map(([label,value])=><div key={label} className="min-w-0 rounded-2xl border border-white/[0.08] bg-[#121416] px-4 py-3"><p className="truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-zinc-500">{value}</p></div>)}</section>
    <section className="rounded-2xl border border-white/[0.08] bg-[#121416] p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-semibold text-white">Activity</h2><p className="mt-1 text-sm text-zinc-500">New songs discovered over time.</p></div><div className="flex gap-1 rounded-xl border border-white/[0.08] p-1">{['7 days','30 days','90 days','All time'].map((x,i)=><button key={x} disabled className={`rounded-lg px-2.5 py-1.5 text-xs ${i===1?'bg-white/[0.1] text-white':'text-zinc-600'}`}>{x}</button>)}</div></div><div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"><div><p className="text-4xl font-bold text-zinc-500">—</p><p className="text-sm text-zinc-500">New songs in this period</p><div className="mt-5 grid grid-cols-3 gap-3">{['Per day','Per week','Trend'].map(x=><div key={x}><p className="text-xs text-zinc-600">{x}</p><p className="mt-1 font-semibold text-zinc-500">—</p></div>)}</div></div><div className="flex h-32 items-end gap-1 rounded-xl bg-black/10 px-3 pb-3 pt-5">{Array.from({length:30},(_,i)=><span key={i} className="h-2 flex-1 rounded-t bg-white/[0.06]"/>)}</div></div></section>
    <section className="rounded-2xl border border-white/[0.08] bg-[#121416] p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-white"><HardDrive className="h-4 w-4 text-zinc-500"/>Source breakdown</h2><p className="mt-3 text-sm text-zinc-500">Provider statistics will appear here.</p></section>
    <section className="rounded-2xl border border-white/[0.08] bg-[#121416] p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-white"><AlertTriangle className="h-4 w-4 text-zinc-500"/>Failed items</h2><p className="mt-3 text-sm text-zinc-500">No failure data is connected yet.</p></section>
    <section className="flex flex-col gap-3 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-semibold text-white">Songs</h2><p className="mt-1 text-[13px] text-zinc-500">Every track discovered by this monitor, with status filters and library actions.</p></div>
        <div className="flex items-center gap-2"><label className="sr-only" htmlFor="watch-song-search">Search monitored songs</label><input id="watch-song-search" disabled placeholder="Search songs…" className="h-9 w-48 rounded-xl border border-white/[0.08] bg-[#121416] px-3 text-xs text-zinc-500 placeholder:text-zinc-600 disabled:opacity-60"/><button disabled className="h-9 rounded-xl border border-white/[0.08] px-3 text-xs text-zinc-600">Sort: Recently added</button></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{['All','Downloaded','Linked','Missing','Failed'].map((x,i)=><button key={x} disabled className={`rounded-lg px-3 py-2 text-xs font-medium ${i===0?'bg-white/[0.1] text-zinc-300':'border border-white/[0.07] text-zinc-600'}`}>{x}<span className="ml-1.5 text-zinc-600">—</span></button>)}</div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-[#121416] p-2">
        <span className="mr-auto px-2 text-xs text-zinc-500">0 selected</span>
        <button disabled className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-600"><CheckSquare size={13}/>Select all</button>
        <button disabled className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-600"><X size={13}/>Clear</button>
        <button disabled className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-600"><Play size={13}/>Play</button>
        <button disabled className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-600"><Plus size={13}/>Enqueue</button>
        <button disabled className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-zinc-600"><Archive size={13}/>Add to playlist</button>
        <button disabled className="rounded-lg px-2.5 py-2 text-xs text-zinc-600">ZIP</button>
        <button disabled className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-rose-400/50"><Trash2 size={13}/>Delete</button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121416]">
        <div className="hidden grid-cols-[minmax(0,1fr)_110px_110px_120px_44px] items-center gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600 md:grid"><span>Track</span><span>Status</span><span>Source</span><span>Added</span><span/></div>
        <div className="flex min-h-[210px] flex-col items-center justify-center px-6 py-10 text-center"><Music2 className="h-8 w-8 text-zinc-600"/><h3 className="mt-3 text-sm font-semibold text-zinc-300">No songs to display</h3><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Tracks will appear here when this monitor has discovered songs. Filters, selection and bulk actions are shown above and will be connected during the backend-linking stage.</p></div>
      </div>
    </section>
    <p className="flex items-start gap-2 text-xs text-zinc-600"><Info className="mt-0.5 h-4 w-4 shrink-0"/>This page is a UI-only reproduction. Monitor data and actions are not connected.</p>
  </main>;
}
