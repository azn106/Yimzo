import { useState } from 'react';
import { Mic2, Search, Info, Rss } from 'lucide-react';

export default function Podcasts() {
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(false);

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcasts">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-white">Podcasts</h1>
        <p className="mt-1 text-sm text-zinc-400">Find podcasts and manage your subscriptions.</p>
      </header>

      <section className="rounded-2xl border border-white/[0.08] bg-[#121416] p-4 sm:p-5">
        <h2 className="text-base font-semibold text-white">Add a podcast</h2>
        <p className="mt-1 text-sm text-zinc-500">Find a show by name or paste its RSS feed URL. Review the show before adding it to your subscriptions.</p>
        <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={event => { event.preventDefault(); setSearched(Boolean(query.trim())); }}>
          <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.09] bg-black/10 px-3">
            <Search className="h-[18px] w-[18px] shrink-0 text-zinc-500" />
            <span className="sr-only">Podcast name or RSS feed URL</span>
            <input value={query} onChange={event => { setQuery(event.target.value); setSearched(false); }} placeholder="Podcast name or RSS feed URL" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500" />
          </label>
          <button type="submit" disabled={!query.trim()} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black disabled:opacity-40">
            <Search className="h-4 w-4" />Find podcast
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-2">
          <p className="flex items-start gap-2 text-xs text-zinc-500"><Info className="mt-0.5 h-4 w-4 shrink-0" />Podcast search and subscription actions will be connected when this page is selected for integration.</p>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600"><Rss className="h-3.5 w-3.5" />RSS feed URLs supported</span>
        </div>
        {searched && (
          <div className="mt-4 border-t border-white/[0.07] pt-4" role="status">
            <div className="flex min-h-24 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.09] px-5 py-6 text-center">
              <Search className="h-5 w-5 text-zinc-600" />
              <p className="mt-2 text-sm font-medium text-zinc-300">Podcast search is not connected</p>
              <p className="mt-1 max-w-md text-xs leading-5 text-zinc-500">Search matches and the selected-show preview will appear here after this page is linked. No placeholder show is created from the search text.</p>
            </div>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-label="Podcast subscriptions">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-white">Your podcasts</h2>
            <p className="mt-1 text-sm text-zinc-500">Subscribed shows and their latest episodes.</p>
          </div>
          <span className="text-xs text-zinc-600">Subscriptions</span>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          <div className="col-span-full flex min-h-[250px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] px-6 py-12 text-center">
            <div className="grid size-14 place-items-center rounded-2xl bg-white/[0.04]"><Mic2 className="h-7 w-7 text-zinc-500" /></div>
            <h2 className="mt-4 text-sm font-semibold text-zinc-200">No podcasts yet</h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Your subscribed shows will appear here with their artwork, author and episode counts. Add a show above to get started.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
