import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mic2, Play, Download, MoreHorizontal, Clock3, CalendarDays, Info, Check, Settings2, ChevronDown, ToggleLeft } from 'lucide-react';

export default function PodcastShow() {
  const [params]=useSearchParams();
  const showName=params.get('name') || 'Podcast show';
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcast-show">
    <Link to="/podcasts" className="inline-flex w-fit items-center gap-2 text-sm text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4"/>Podcasts</Link>
    <section className="flex flex-col gap-5 sm:flex-row sm:items-end">
      <div className="grid aspect-square w-40 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-[#171a1d] sm:w-52"><Mic2 className="h-16 w-16 text-zinc-600"/></div>
      <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Podcast show</p><h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">{showName}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-500">Show description and publisher details will appear here when podcast data is connected.</p><p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500"><span>Publisher details pending</span><span className="text-zinc-700">·</span><span>0 episodes</span></p><div className="mt-4 flex flex-wrap items-center gap-2">
        <button disabled className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black disabled:opacity-40"><Play className="h-4 w-4"/>Play downloaded</button>
        <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-400"><Settings2 size={14}/><span>Keep</span><select disabled defaultValue="10" aria-label="Episode retention" className="bg-transparent text-zinc-400 outline-none"><option value="0">All episodes</option><option value="1">Latest 1</option><option value="3">Latest 3</option><option value="5">Latest 5</option><option value="10">Latest 10</option><option value="25">Latest 25</option></select><ChevronDown size={13}/></label>
        <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-400"><input type="checkbox" disabled defaultChecked className="accent-[var(--yimzo-accent)]"/>Subscribed</label>
        <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-500"><input type="checkbox" disabled defaultChecked className="accent-[var(--yimzo-accent)]"/><span>Active</span></label><button disabled aria-label="More podcast options" className="grid size-10 place-items-center rounded-xl border border-white/[0.09] text-zinc-500"><MoreHorizontal className="h-4 w-4"/></button>
      </div></div>
    </section>
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.08] bg-[#121416] px-4 py-3 text-xs text-zinc-500"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4"/>Episodes</span><span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4"/>Keep latest episodes</span><span className="ml-auto inline-flex items-center gap-1.5"><Info className="h-4 w-4"/>Podcast integration pending</span></div>
    <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121416]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3"><div><h2 className="text-sm font-semibold text-white">Episodes</h2><p className="mt-1 text-[11px] text-zinc-500">Newest episodes first</p></div><span className="text-xs text-zinc-500">0 episodes</span></div>
      <div className="flex min-h-48 flex-col items-center justify-center px-6 py-12 text-center"><span className="grid size-12 place-items-center rounded-2xl bg-white/[0.04] text-zinc-500"><Mic2 size={22}/></span><h3 className="mt-3 text-sm font-semibold text-zinc-300">No episodes to display</h3><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">The episode list will show downloaded and available episodes, with playback, download status and per-episode menus.</p></div>
      <div className="border-t border-white/[0.06] px-4 py-3 text-center text-[11px] text-zinc-600">Episode playback, download status and controls are UI-only until integration.</div>
    </section>
    <span className="sr-only"><Download/><Check/><Info/><ToggleLeft/></span>
  </main>;
}
