import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mic2, Play, Download, MoreHorizontal, Clock3, CalendarDays, Info, Check, Settings2, ChevronDown } from 'lucide-react';

export default function PodcastShow() {
  const [params]=useSearchParams();
  const showName=params.get('name') || 'Podcast show';
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcast-show">
    <Link to="/podcasts" className="inline-flex w-fit items-center gap-2 text-sm text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4"/>Podcasts</Link>
    <section className="flex flex-col gap-5 sm:flex-row sm:items-end">
      <div className="grid aspect-square w-40 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-[#171a1d] sm:w-52"><Mic2 className="h-16 w-16 text-zinc-600"/></div>
      <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Podcast</p><h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">{showName}</h1><p className="mt-2 text-sm text-zinc-500">Show description and publisher information will appear here.</p><div className="mt-4 flex flex-wrap items-center gap-2"><button disabled className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black disabled:opacity-40"><Play className="h-4 w-4"/>Play downloaded</button><label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-400"><Settings2 size={14}/><select disabled className="bg-transparent text-zinc-400 outline-none"><option>Keep latest 10</option><option>All episodes</option></select><ChevronDown size={13}/></label><button disabled className="grid size-10 place-items-center rounded-xl border border-white/[0.09] text-zinc-500"><MoreHorizontal className="h-4 w-4"/></button></div></div>
    </section>
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.08] bg-[#121416] px-4 py-3 text-xs text-zinc-500"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4"/>Episodes</span><span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4"/>Retention settings</span><span className="ml-auto inline-flex items-center gap-1.5"><Info className="h-4 w-4"/>Podcast integration pending</span></div>
    <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121416]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3"><div><h2 className="text-sm font-semibold text-white">Episodes</h2><p className="mt-1 text-[11px] text-zinc-500">Newest episodes first</p></div><span className="text-xs text-zinc-500">0 episodes</span></div>
      <ul className="divide-y divide-white/[0.06]">
        {[1,2,3,4].map((n)=><li key={n} className="flex items-center gap-3 px-4 py-3"><button disabled className="grid size-9 shrink-0 place-items-center rounded-full bg-white/[0.05] text-zinc-500"><Download size={15}/></button><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-zinc-300">Episode {n}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-600"><span>Published date</span><span>·</span><span>Duration</span></p></div><span className="hidden items-center gap-1 text-[11px] text-zinc-600 sm:inline-flex"><Clock3 size={12}/>Not downloaded</span><button disabled aria-label="Episode options" className="grid size-8 place-items-center rounded-lg text-zinc-600"><MoreHorizontal size={16}/></button></li>)}
      </ul>
      <div className="border-t border-white/[0.06] px-4 py-3 text-center text-[11px] text-zinc-600">Episode playback, download status and controls are UI-only until integration.</div>
    </section>
    <span className="sr-only"><Download/><Check/><Info/></span>
  </main>;
}
