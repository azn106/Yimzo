import { useState } from 'react';
import { Mic2, Search, ChevronRight, Play, Info, CheckCircle2, Clock3, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Podcasts() {
  const [query,setQuery]=useState('');
  const [preview,setPreview]=useState(false);
  const [retention,setRetention]=useState('10');
  const [interval,setInterval]=useState('24');
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcasts">
    <header><h1 className="text-2xl font-bold tracking-tight text-white">Podcasts</h1><p className="mt-1 text-sm text-zinc-400">Find podcasts and manage your subscriptions.</p></header>
    <section className="rounded-2xl border border-white/[0.08] bg-[#121416] p-4 sm:p-5">
      <h2 className="text-base font-semibold text-white">Add a podcast</h2><p className="mt-1 text-sm text-zinc-500">Search for a show or enter its RSS feed URL to preview it before subscribing.</p>
      <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={e=>{e.preventDefault();setPreview(Boolean(query.trim()));}}>
        <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.09] bg-black/10 px-3"><Search className="h-[18px] w-[18px] shrink-0 text-zinc-500"/><span className="sr-only">Podcast name or RSS feed URL</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Podcast name or RSS feed URL" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"/></label>
        <button type="submit" disabled={!query.trim()} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black disabled:opacity-40"><Search className="h-4 w-4"/>Find podcast</button>
      </form>
      <p className="mt-3 flex items-start gap-2 text-xs text-zinc-500"><Info className="mt-0.5 h-4 w-4 shrink-0"/>Podcast search and subscription will be connected after the complete page UI has been built.</p>      {preview && <div className="mt-5 border-t border-white/[0.07] pt-4"><div className="flex items-center gap-3"><div className="grid size-14 place-items-center rounded-xl bg-white/[0.05] text-zinc-500"><Mic2 size={22}/></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-white">{query}</p><p className="text-xs text-zinc-500">Podcast preview · episode count pending</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-zinc-400">Keep episodes<select value={retention} onChange={e=>setRetention(e.target.value)} className="mt-2 h-10 w-full rounded-xl border border-white/[0.09] bg-[#0d0f11] px-3 text-xs text-white"><option value="0">All episodes</option><option value="1">Latest 1</option><option value="3">Latest 3</option><option value="5">Latest 5</option><option value="10">Latest 10</option><option value="25">Latest 25</option></select></label><label className="text-xs text-zinc-400">Check interval<select value={interval} onChange={e=>setInterval(e.target.value)} className="mt-2 h-10 w-full rounded-xl border border-white/[0.09] bg-[#0d0f11] px-3 text-xs text-white"><option value="6">Every 6 hours</option><option value="12">Every 12 hours</option><option value="24">Daily</option><option value="72">Every 3 days</option><option value="168">Weekly</option></select></label></div><div className="mt-4 flex gap-2"><button disabled className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-black disabled:opacity-40"><Plus size={14}/>Subscribe</button><button type="button" onClick={()=>setPreview(false)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] px-4 text-xs text-zinc-400"><X size={14}/>Cancel</button></div></div>}
    </section>
    <section className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6" aria-label="Podcast subscriptions">
      <div className="col-span-full flex min-h-[250px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] px-6 py-12 text-center">
        <div className="grid size-14 place-items-center rounded-2xl bg-white/[0.04]"><Mic2 className="h-7 w-7 text-zinc-500"/></div><h2 className="mt-4 text-sm font-semibold text-zinc-200">No podcasts yet</h2><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Your subscribed shows will appear here with their artwork and episode counts.</p>
      </div>
    </section>
    <div className="sr-only"><Link to="/podcasts/show?id=preview">Podcast show details</Link><Play/><ChevronRight/><CheckCircle2/><Clock3/></div>
  </main>;
}
