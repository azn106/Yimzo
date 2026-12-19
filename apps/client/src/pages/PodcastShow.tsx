import { Link } from 'react-router-dom';
import { ArrowLeft, Mic2, Play, Download, MoreHorizontal, Clock3, CalendarDays, Info } from 'lucide-react';

export default function PodcastShow() {
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcast-show">
    <Link to="/podcasts" className="inline-flex w-fit items-center gap-2 text-sm text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4"/>Podcasts</Link>
    <section className="flex flex-col gap-5 sm:flex-row sm:items-end">
      <div className="grid aspect-square w-40 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-[#171a1d] sm:w-52"><Mic2 className="h-16 w-16 text-zinc-600"/></div>
      <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Podcast</p><h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">Podcast show</h1><p className="mt-2 text-sm text-zinc-500">Show description and publisher information will appear here.</p><div className="mt-4 flex flex-wrap items-center gap-2"><button disabled className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black opacity-60"><Play className="h-4 w-4"/>Play downloaded</button><button disabled className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-sm text-zinc-400 opacity-60"><MoreHorizontal className="h-4 w-4"/>More</button></div></div>
    </section>
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.08] bg-[#121416] px-4 py-3 text-xs text-zinc-500"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4"/>Episodes</span><span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4"/>Retention settings</span><span className="ml-auto inline-flex items-center gap-1.5"><Info className="h-4 w-4"/>Podcast integration pending</span></div>
    <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121416]">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3"><h2 className="text-sm font-semibold text-white">Episodes</h2><span className="text-xs text-zinc-500">Newest first</span></div>
      <div className="flex min-h-[220px] flex-col items-center justify-center px-6 py-12 text-center"><Mic2 className="h-8 w-8 text-zinc-600"/><h3 className="mt-3 text-sm font-semibold text-zinc-300">No episodes to display</h3><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Episode details, playback status, download controls and per-episode menus will be displayed here once connected.</p></div>
    </section>
    <span className="sr-only"><Download/></span>
  </main>;
}
