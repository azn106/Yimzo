import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Info,
  Mic2,
  MoreHorizontal,
  Play,
  Rss,
  Search,
  Settings2,
  X,
} from 'lucide-react';

type PodcastShow = {
  id: string;
  name: string;
  author: string;
  description: string;
  episodes: number;
  downloaded: number;
};

const retentionOptions = [
  { value: '0', label: 'Keep all episodes' },
  { value: '1', label: 'Keep latest 1' },
  { value: '3', label: 'Keep latest 3' },
  { value: '5', label: 'Keep latest 5' },
  { value: '10', label: 'Keep latest 10' },
  { value: '25', label: 'Keep latest 25' },
];

const intervalOptions = [
  { value: '60', label: 'Every hour' },
  { value: '180', label: 'Every 3 hours' },
  { value: '360', label: 'Every 6 hours' },
  { value: '720', label: 'Every 12 hours' },
  { value: '1440', label: 'Daily' },
];

export default function Podcasts() {
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(false);
  const [preview, setPreview] = useState<PodcastShow | null>(null);
  const [retention, setRetention] = useState('10');
  const [interval, setInterval] = useState('360');
  const [shows, setShows] = useState<PodcastShow[]>([]);
  const [notice, setNotice] = useState('');

  const findPodcast = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!query.trim()) return;
    setSearched(true);
    setPreview(null);
    setNotice('');
  };

  const openPreview = () => {
    const name = query.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    setPreview({
      id: 'podcast-preview',
      name: name.includes('/') ? 'Podcast feed preview' : name,
      author: 'Publisher details will be supplied by the feed',
      description: 'This is a UI preview. Show artwork, publisher information and the episode list will be populated when podcast search is connected.',
      episodes: 24,
      downloaded: 0,
    });
  };

  const subscribe = () => {
    if (!preview) return;
    const show = { ...preview, id: `podcast-${shows.length + 1}` };
    setShows((current) => [...current, show]);
    setPreview(null);
    setQuery('');
    setSearched(false);
    setNotice(`${show.name} added in this UI preview. Subscription actions will be connected in the backend phase.`);
  };

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="podcasts">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--yimzo-accent)]">Your audio library</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Podcasts</h1>
          <p className="mt-1 text-sm text-zinc-400">Discover shows, manage subscriptions and keep your episodes close.</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-400">
          <Mic2 className="h-3.5 w-3.5" /> {shows.length} {shows.length === 1 ? 'subscription' : 'subscriptions'}
        </div>
      </header>

      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121416]">
        <div className="border-b border-white/[0.07] px-4 py-4 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]"><Rss className="h-[18px] w-[18px]" /></span>
            <div>
              <h2 className="text-base font-semibold text-white">Add a podcast</h2>
              <p className="mt-0.5 text-xs text-zinc-500">Search by show name or paste an RSS feed URL.</p>
            </div>
          </div>
          <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={findPodcast}>
            <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.09] bg-black/10 px-3 focus-within:border-[var(--yimzo-accent)]/60">
              <Search className="h-[18px] w-[18px] shrink-0 text-zinc-500" />
              <span className="sr-only">Podcast name or RSS feed URL</span>
              <input value={query} onChange={(event) => { setQuery(event.target.value); setSearched(false); setPreview(null); }} placeholder="Podcast name or RSS feed URL" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500" />
              {query && <button type="button" aria-label="Clear podcast search" onClick={() => { setQuery(''); setSearched(false); setPreview(null); }} className="text-zinc-500 hover:text-white"><X className="h-4 w-4" /></button>}
            </label>
            <button type="submit" disabled={!query.trim()} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-5 text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40">
              <Search className="h-4 w-4" /> Find podcast
            </button>
          </form>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-xs text-zinc-500"><Info className="h-4 w-4 shrink-0" /> Search and subscription actions are UI-only until backend linking.</p>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600"><Rss className="h-3.5 w-3.5" /> RSS feeds supported</span>
          </div>

          {searched && (
            <div className="mt-4 border-t border-white/[0.07] pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Search preview</p>
              <button type="button" onClick={openPreview} className="flex w-full items-center gap-3 rounded-xl border border-white/[0.07] p-3 text-left transition-colors hover:bg-white/[0.04]">
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-zinc-500"><Mic2 className="h-6 w-6" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">{query.trim()}</span>
                  <span className="mt-0.5 block truncate text-xs text-zinc-500">Podcast show · UI preview result</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500" />
              </button>
            </div>
          )}

          {preview && (
            <div role="region" className="mt-4 flex flex-col gap-4 border-t border-white/[0.07] pt-4" aria-label="Podcast preview">
              <div className="flex items-center gap-3">
                <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-zinc-500"><Mic2 className="h-7 w-7" /></div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-white">{preview.name}</p>
                  <p className="truncate text-xs text-zinc-500">{preview.author} · {preview.episodes} episodes</p>
                </div>
                <span className="rounded-full bg-white/[0.05] px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Preview</span>
              </div>
              <p className="max-w-3xl text-sm leading-6 text-zinc-400">{preview.description}</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.09] px-3 text-xs text-zinc-400">
                  <Settings2 className="h-3.5 w-3.5" /><span>Keep</span>
                  <select aria-label="Episode retention" value={retention} onChange={(event) => setRetention(event.target.value)} className="max-w-32 bg-transparent text-zinc-300 outline-none">{retentionOptions.map((option) => <option key={option.value} value={option.value} className="bg-[#17191c]">{option.label}</option>)}</select>
                </label>
                <label className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.09] px-3 text-xs text-zinc-400">
                  <Clock3 className="h-3.5 w-3.5" /><span>Check for new episodes</span>
                  <select aria-label="Podcast refresh interval" value={interval} onChange={(event) => setInterval(event.target.value)} className="max-w-32 bg-transparent text-zinc-300 outline-none">{intervalOptions.map((option) => <option key={option.value} value={option.value} className="bg-[#17191c]">{option.label}</option>)}</select>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={subscribe} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-sm font-semibold text-black"><Mic2 className="h-4 w-4" /> Subscribe</button>
                <button type="button" onClick={() => setPreview(null)} className="h-10 rounded-xl px-4 text-sm font-medium text-zinc-400 hover:bg-white/[0.05] hover:text-white">Cancel</button>
              </div>
            </div>
          )}
        </div>
      </section>

      {notice && <div role="status" className="rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/5 px-4 py-3 text-sm text-zinc-300">{notice}</div>}

      <section className="flex flex-col gap-4" aria-label="Podcast subscriptions">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-white">Your podcasts</h2>
            <p className="mt-1 text-sm text-zinc-500">Subscribed shows and their latest episodes.</p>
          </div>
          <span className="text-xs text-zinc-600">{shows.length} {shows.length === 1 ? 'show' : 'shows'}</span>
        </div>
        {shows.length ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {shows.map((show) => (
              <article key={show.id} className="group min-w-0">
                <Link to={`/podcasts/show?id=${encodeURIComponent(show.id)}&name=${encodeURIComponent(show.name)}`} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--yimzo-accent)]">
                  <div className="relative grid aspect-square place-items-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#171a1d] text-zinc-600 transition-colors group-hover:bg-[#202326]">
                    <Mic2 className="h-12 w-12" />
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-2 py-1 text-[10px] text-zinc-300">{show.episodes} episodes</span>
                  </div>
                  <p className="mt-2 truncate text-sm font-semibold text-white">{show.name}</p>
                  <p className="mt-0.5 truncate text-xs text-zinc-500">{show.author}</p>
                </Link>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] text-zinc-600">{show.downloaded} downloaded</span>
                  <button type="button" aria-label={`More options for ${show.name}`} onClick={() => setNotice(`Show management for ${show.name} will be connected in the backend phase.`)} className="grid size-7 place-items-center rounded-lg text-zinc-500 hover:bg-white/[0.06] hover:text-white"><MoreHorizontal className="h-4 w-4" /></button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="flex min-h-[250px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] px-6 py-12 text-center">
            <div className="grid size-14 place-items-center rounded-2xl bg-white/[0.04]"><Mic2 className="h-7 w-7 text-zinc-500" /></div>
            <h3 className="mt-4 text-sm font-semibold text-zinc-200">No podcasts yet</h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Your subscribed shows will appear here with their artwork, publisher and episode counts. Find a podcast above to get started.</p>
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-xs text-zinc-500">
        <CalendarDays className="h-4 w-4" /> Episode schedules and download status
        <span className="ml-auto inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[var(--yimzo-accent)]" /> UI phase</span>
      </div>
      <span className="sr-only"><Play /><MoreHorizontal /></span>
    </main>
  );
}