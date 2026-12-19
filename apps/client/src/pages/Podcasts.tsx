import { useState } from 'react';
import { Mic2, Search, ChevronRight, Play, Info } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Podcasts() {
  const [query,setQuery]=useState('');
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcasts">
    <header><h1 className="text-2xl font-bold tracking-tight text-white">Podcasts</h1><p className="mt-1 text-sm text-zinc-400">Find podcasts and manage your subscriptions.</p></header>
    <section className="rounded-2xl border border-white/[0.08] bg-[#121416] p-4 sm:p-5">
      <h2 className="text-base font-semibold text-white">Add a podcast</h2><p className="mt-1 text-sm text-zinc-500">Search for a show or enter its RSS feed URL to preview it before subscribing.</p>
      <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={e=>e.preventDefault()}>
        <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.09] bg-black/10 px-3"><Search className="h-[18px] w-[18px] shrink-0 text-zinc-500"/><span className="sr-only">Podcast name or RSS feed URL</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Podcast name or RSS feed URL" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"/></label>
        <button type="submit" disabled={!query.trim()} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black opacity-60"><Search className="h-4 w-4"/>Find podcast</button>
      </form>
      <p className="mt-3 flex items-start gap-2 text-xs text-zinc-500"><Info className="mt-0.5 h-4 w-4 shrink-0"/>Podcast search and subscription will be connected after the complete page UI has been built.</p>
    </section>
    <section className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6" aria-label="Podcast subscriptions">
      <div className="col-span-full flex min-h-[250px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] px-6 py-12 text-center">
        <div className="grid size-14 place-items-center rounded-2xl bg-white/[0.04]"><Mic2 className="h-7 w-7 text-zinc-500"/></div><h2 className="mt-4 text-sm font-semibold text-zinc-200">No podcasts yet</h2><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Your subscribed shows will appear here with their artwork and episode counts.</p>
      </div>
    </section>
    <div className="sr-only"><Link to="/podcasts/show">Podcast show details</Link><Play/><ChevronRight/></div>
  </main>;
}
