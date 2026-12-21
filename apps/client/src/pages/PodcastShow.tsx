import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, CalendarDays, Check, ChevronDown, Clock3, Download, Info,
  Mic2, MoreHorizontal, Pause, Play, Settings2, SlidersHorizontal,
} from 'lucide-react';

type Episode = {
  id: string;
  title: string;
  published: string;
  duration: string;
  downloaded: boolean;
  played: boolean;
  resume?: string;
};

const initialEpisodes: Episode[] = [
  { id: 'ep-1', title: 'The story everyone is talking about', published: 'Today', duration: '32 min', downloaded: true, played: false, resume: '12:48' },
  { id: 'ep-2', title: 'What happens next? A closer look', published: 'Yesterday', duration: '28 min', downloaded: false, played: false },
  { id: 'ep-3', title: 'The week in review', published: '2 days ago', duration: '41 min', downloaded: true, played: true },
];

const retentionOptions = [
  { value: '0', label: 'All episodes' },
  { value: '1', label: 'Latest 1' },
  { value: '3', label: 'Latest 3' },
  { value: '5', label: 'Latest 5' },
  { value: '10', label: 'Latest 10' },
  { value: '25', label: 'Latest 25' },
];

export default function PodcastShow() {
  const [params] = useSearchParams();
  const showName = params.get('name') || 'Podcast show';
  const [episodes, setEpisodes] = useState(initialEpisodes);
  const [retention, setRetention] = useState('10');
  const [active, setActive] = useState(true);
  const [subscribed, setSubscribed] = useState(true);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<'all' | 'downloaded' | 'unplayed'>('all');
  const downloadedCount = episodes.filter((episode) => episode.downloaded).length;
  const visibleEpisodes = useMemo(() => episodes.filter((episode) => {
    if (filter === 'downloaded') return episode.downloaded;
    if (filter === 'unplayed') return !episode.played;
    return true;
  }), [episodes, filter]);

  const announce = (message: string) => setNotice(message);
  const togglePlayed = (id: string) => {
    setEpisodes((current) => current.map((episode) => episode.id === id ? { ...episode, played: !episode.played } : episode));
    announce('Episode status updated in this UI preview.');
  };
  const toggleDownload = (id: string) => {
    setEpisodes((current) => current.map((episode) => episode.id === id ? { ...episode, downloaded: !episode.downloaded } : episode));
    announce('Episode download status updated in this UI preview.');
  };

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcast-show">
      <Link to="/podcasts" className="inline-flex w-fit items-center gap-2 text-sm text-zinc-400 transition-colors hover:text-white"><ArrowLeft className="h-4 w-4" />Podcasts</Link>

      <section className="flex flex-col gap-5 sm:flex-row sm:items-end">
        <div className="grid aspect-square w-40 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/[0.08] bg-[#171a1d] text-zinc-600 shadow-xl sm:w-52">
          <Mic2 className="h-16 w-16" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--yimzo-accent)]">Podcast show</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">{showName}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-400">A preview of this podcast show. Publisher information and the full show description will appear here when podcast data is connected.</p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500"><span>Podcast publisher</span><span className="text-zinc-700">·</span><span>{episodes.length} episodes</span><span className="text-zinc-700">·</span><span>{downloadedCount} downloaded</span></p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { setPlayingId(playingId ? null : episodes.find((episode) => episode.downloaded)?.id ?? null); announce(playingId ? 'Playback paused in this UI preview.' : 'Playing downloaded episodes in this UI preview.'); }} disabled={!downloadedCount} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">{playingId ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{playingId ? 'Pause' : 'Play downloaded'}</button>
            <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-400"><Settings2 className="h-3.5 w-3.5" /><span>Keep</span><select aria-label="Episode retention" value={retention} onChange={(event) => { setRetention(event.target.value); announce('Episode retention updated in this UI preview.'); }} className="max-w-28 bg-transparent text-zinc-300 outline-none">{retentionOptions.map((option) => <option key={option.value} value={option.value} className="bg-[#17191c]">{option.label}</option>)}</select><ChevronDown className="h-3 w-3" /></label>
            <button type="button" aria-pressed={subscribed} onClick={() => { setSubscribed(!subscribed); announce(subscribed ? 'Subscription paused in this UI preview.' : 'Subscription resumed in this UI preview.'); }} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-300"><Check className="h-3.5 w-3.5 text-[var(--yimzo-accent)]" />{subscribed ? 'Subscribed' : 'Subscribe'}</button>
            <button type="button" aria-pressed={active} onClick={() => { setActive(!active); announce(active ? 'Automatic updates paused in this UI preview.' : 'Automatic updates enabled in this UI preview.'); }} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs text-zinc-300"><span className={`size-2 rounded-full ${active ? 'bg-[var(--yimzo-accent)]' : 'bg-zinc-600'}`} />{active ? 'Active' : 'Paused'}</button>
            <button type="button" aria-label="More podcast options" onClick={() => announce('Podcast options: unsubscribe and keep or remove downloaded episodes — UI preview.')} className="grid size-10 place-items-center rounded-xl border border-white/[0.09] text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-white"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
        </div>
      </section>

      {notice && <div role="status" className="rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/5 px-4 py-3 text-sm text-zinc-300">{notice}</div>}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.08] bg-[#121416] px-4 py-3 text-xs text-zinc-500">
        <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" />{episodes.length} episodes</span>
        <span className="inline-flex items-center gap-1.5"><Download className="h-4 w-4" />{downloadedCount} downloaded</span>
        <span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4" />Newest episodes first</span>
        <span className="ml-auto inline-flex items-center gap-1.5"><Info className="h-4 w-4" />UI preview</span>
      </div>

      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121416]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-4 sm:px-5">
          <div><h2 className="text-base font-semibold text-white">Episodes</h2><p className="mt-1 text-xs text-zinc-500">Browse, play and manage episodes from this show.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="podcast-episode-filter">Filter episodes</label>
            <select id="podcast-episode-filter" aria-label="Filter episodes" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="h-9 rounded-lg border border-white/[0.09] bg-[#17191c] px-3 text-xs text-zinc-300 outline-none focus:border-[var(--yimzo-accent)]/60"><option value="all">All episodes</option><option value="downloaded">Downloaded</option><option value="unplayed">Unplayed</option></select>
            <button type="button" onClick={() => announce('Episode list sorting options will be connected in the backend phase.')} className="grid size-9 place-items-center rounded-lg border border-white/[0.09] text-zinc-400 hover:bg-white/[0.05]" aria-label="Episode list options"><SlidersHorizontal className="h-4 w-4" /></button>
          </div>
        </div>
        {visibleEpisodes.length ? <ul className="divide-y divide-white/[0.06]">
          {visibleEpisodes.map((episode) => <li key={episode.id} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.025] sm:px-5">
            {episode.downloaded ? <button type="button" aria-label={playingId === episode.id ? `Pause ${episode.title}` : `Play ${episode.title}`} onClick={() => { setPlayingId(playingId === episode.id ? null : episode.id); announce(playingId === episode.id ? 'Episode paused in this UI preview.' : 'Episode playback started in this UI preview.'); }} className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--yimzo-accent)] text-black">{playingId === episode.id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</button> : <button type="button" aria-label={`Download ${episode.title}`} onClick={() => toggleDownload(episode.id)} className="grid size-10 shrink-0 place-items-center rounded-full border border-white/[0.1] text-zinc-400 hover:border-[var(--yimzo-accent)]/50 hover:text-[var(--yimzo-accent)]"><Download className="h-4 w-4" /></button>}
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-zinc-100">{episode.title}</p><p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500"><span>{episode.published}</span><span>·</span><span>{episode.duration}</span>{episode.played && <span className="inline-flex items-center gap-1 text-[var(--yimzo-accent)]"><Check className="h-3 w-3" />Played</span>}{episode.resume && !episode.played && <span>Resume at {episode.resume}</span>}</p></div>
            <span className="hidden rounded-full bg-white/[0.04] px-2 py-1 text-[10px] text-zinc-500 sm:inline-flex">{episode.downloaded ? 'Downloaded' : 'Not downloaded'}</span>
            <button type="button" aria-label={`More options for ${episode.title}`} onClick={() => announce(`Episode options for “${episode.title}”: mark ${episode.played ? 'unplayed' : 'played'}, and manage download — UI preview.`)} className="grid size-9 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-white/[0.06] hover:text-white"><MoreHorizontal className="h-4 w-4" /></button>
          </li>)}
        </ul> : <div className="flex min-h-48 flex-col items-center justify-center px-6 py-12 text-center"><span className="grid size-12 place-items-center rounded-2xl bg-white/[0.04] text-zinc-500"><Mic2 className="h-6 w-6" /></span><h3 className="mt-3 text-sm font-semibold text-zinc-300">No episodes match this filter</h3><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Choose another episode filter to see more from this show.</p></div>}
        <div className="border-t border-white/[0.06] px-4 py-3 text-center text-[11px] text-zinc-600">Playback, downloads, subscription settings and episode actions are UI-only placeholders until backend linking.</div>
      </section>
    </main>
  );
}
