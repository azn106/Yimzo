import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle, ArrowUpRight, Clock3, Disc3, Headphones, Music2, Search as SearchIcon,
  Sparkles, Users, Video, X,
} from 'lucide-react';

type Filter = 'all' | 'songs' | 'albums' | 'artists' | 'videos';
const filters: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' }, { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums' }, { id: 'artists', label: 'Artists' },
  { id: 'videos', label: 'Videos' },
];
const tips = [
  { icon: Music2, title: 'Find songs', body: 'Search by track title, artist, album or a line you remember from the song.', tone: 'bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]' },
  { icon: Disc3, title: 'Explore albums', body: 'Find albums and browse their track listings, release details and artwork.', tone: 'bg-sky-400/10 text-sky-300' },
  { icon: Users, title: 'Discover artists', body: 'Find artists and explore their releases, popular tracks and related music.', tone: 'bg-violet-400/10 text-violet-300' },
];

function SearchBox({ value, onChange, onSubmit, compact = false }: {
  value: string; onChange: (value: string) => void; onSubmit: (event: React.FormEvent) => void; compact?: boolean;
}) {
  return (
    <form onSubmit={onSubmit} className={'flex items-center gap-3 rounded-xl border border-white/[0.09] bg-[#141619] px-4 transition-colors focus-within:border-[var(--yimzo-accent)]/60 ' + (compact ? 'h-11' : 'h-14')}>
      <SearchIcon className="h-5 w-5 shrink-0 text-zinc-500" />
      <input value={value} onChange={event => onChange(event.target.value)} placeholder="Search songs, artists, albums or music videos…" aria-label="Search music" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />
      {value && <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="grid size-7 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-white/[0.07] hover:text-white"><X size={15} /></button>}
      <button type="submit" disabled={!value.trim()} className="rounded-lg bg-[var(--yimzo-accent)] px-4 py-2 text-xs font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">Search</button>
    </form>
  );
}

function PlaceholderRows({ count = 5 }: { count?: number }) {
  return <div className="flex flex-col">{Array.from({ length: count }, (_, index) => (
    <div key={index} className="group flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-white/[0.035]">
      <div className="size-11 shrink-0 animate-pulse rounded-lg bg-white/[0.055]" />
      <div className="min-w-0 flex-1"><div className="h-3 w-2/5 animate-pulse rounded bg-white/[0.075]" /><div className="mt-2 h-2.5 w-1/4 animate-pulse rounded bg-white/[0.045]" /></div>
      <div className="hidden h-2.5 w-12 animate-pulse rounded bg-white/[0.04] sm:block" />
      <div className="size-8 rounded-full border border-white/[0.06]" />
    </div>
  ))}</div>;
}

function PlaceholderCards({ count = 6, round = false }: { count?: number; round?: boolean }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
    {Array.from({ length: count }, (_, index) => <article key={index} className="min-w-0 rounded-xl p-2 transition-colors hover:bg-white/[0.035]">
      <div className={'aspect-square animate-pulse bg-white/[0.055] ' + (round ? 'rounded-full' : 'rounded-xl')} />
      <div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-white/[0.075]" />
      <div className="mt-2 h-2.5 w-1/2 animate-pulse rounded bg-white/[0.045]" />
    </article>)}
  </div>;
}

export default function SearchPage() {
  const { query = '' } = useParams();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [recent, setRecent] = useState<string[]>([]);
  const [term, setTerm] = useState(query);

  useEffect(() => { setTerm(query); setFilter('all'); }, [query]);
  const normalized = query.trim();
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const value = term.trim();
    if (value) {
      setRecent(old => [value, ...old.filter(item => item.toLowerCase() !== value.toLowerCase())].slice(0, 10));
      navigate('/search/' + encodeURIComponent(value));
    }
  };
  const visibleFilters = useMemo(() => filters, []);

  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="search">
    {!normalized ? <>
      <header className="flex flex-col gap-1">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Your catalogue</p>
        <h1 className="text-3xl font-bold tracking-tight text-white">Search</h1>
        <p className="text-sm text-zinc-400">Find songs, albums, artists and music videos across your music sources.</p>
      </header>
      <SearchBox value={term} onChange={setTerm} onSubmit={submit} />
      <section className="grid gap-4 md:grid-cols-3" aria-label="Search tips">
        {tips.map(tip => { const Icon = tip.icon; return <article key={tip.title} className="flex flex-col gap-2 rounded-2xl border border-white/[0.08] bg-[#141619] p-5">
          <span className={'flex size-10 items-center justify-center rounded-[10px] ' + tip.tone}><Icon size={20} /></span>
          <h2 className="mt-1 text-[15px] font-semibold text-white">{tip.title}</h2>
          <p className="text-[13px] leading-5 text-zinc-400">{tip.body}</p>
        </article>; })}
      </section>
      {recent.length > 0 && <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold text-white">Recent searches</h2><p className="mt-1 text-xs text-zinc-500">Pick up where you left off.</p></div><button type="button" onClick={() => setRecent([])} className="text-[13px] font-semibold text-zinc-500 hover:text-white">Clear history</button></div>
        <div className="flex flex-wrap gap-2">{recent.map(item => <button key={item} type="button" onClick={() => { setTerm(item); navigate('/search/' + encodeURIComponent(item)); }} className="flex h-9 items-center gap-2 rounded-full bg-white/[0.055] px-3.5 text-sm text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white"><Clock3 size={14} className="text-zinc-500" />{item}</button>)}</div>
      </section>}
      <section className="rounded-2xl border border-dashed border-white/[0.09] bg-[#121416]/50 p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-white/[0.045] text-[var(--yimzo-accent)]"><Sparkles size={19} /></span><div><h2 className="text-sm font-semibold text-white">Search your way</h2><p className="mt-1 text-xs text-zinc-500">Use a song, artist, album or video title to start exploring.</p></div></div>
      </section>
    </> : <>
      <header className="flex flex-col gap-4">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Search results</p><h1 className="mt-1 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl">Results for “{normalized}”</h1><p className="mt-1 text-sm text-zinc-500">Browse matching songs, albums, artists and videos.</p></div>
        <SearchBox value={term} onChange={setTerm} onSubmit={submit} compact />
        <div className="flex gap-2 overflow-x-auto border-b border-white/[0.08] pb-3" role="group" aria-label="Filter results">
          {visibleFilters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={'shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-colors ' + (filter === item.id ? 'bg-[var(--yimzo-accent)] text-black' : 'bg-white/[0.055] text-zinc-400 hover:bg-white/[0.09] hover:text-white')}>{item.label}{item.id !== 'all' && <span className={'ml-2 ' + (filter === item.id ? 'text-black/60' : 'text-zinc-600')}>—</span>}</button>)}
        </div>
      </header>
      <div className="flex flex-col gap-8">
        {(filter === 'all' || filter === 'songs') && <section className="flex flex-col gap-3" aria-label="Songs">
          <div className="flex items-center justify-between"><div><h2 className="text-xl font-semibold tracking-tight text-white">Songs</h2><p className="mt-1 text-xs text-zinc-500">Tracks matching your search.</p></div><span className="text-xs text-zinc-600">0 results</span></div>
          <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#141619]/70"><div className="hidden grid-cols-[40px_minmax(0,1fr)_minmax(100px,.7fr)_72px] gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-zinc-600 sm:grid"><span>#</span><span>Title</span><span>Album</span><span className="text-right">Time</span></div><PlaceholderRows /></div>
        </section>}
        {(filter === 'all' || filter === 'albums') && <section className="flex flex-col gap-3" aria-label="Albums"><div className="flex items-center justify-between"><div><h2 className="text-xl font-semibold tracking-tight text-white">Albums</h2><p className="mt-1 text-xs text-zinc-500">Releases from across the catalogue.</p></div><span className="text-xs text-zinc-600">0 results</span></div><PlaceholderCards /></section>}
        {(filter === 'all' || filter === 'artists') && <section className="flex flex-col gap-3" aria-label="Artists"><div className="flex items-center justify-between"><div><h2 className="text-xl font-semibold tracking-tight text-white">Artists</h2><p className="mt-1 text-xs text-zinc-500">Artists related to your search.</p></div><span className="text-xs text-zinc-600">0 results</span></div><PlaceholderCards round /></section>}
        {(filter === 'all' || filter === 'videos') && <section className="flex flex-col gap-3" aria-label="Videos"><div className="flex items-center justify-between"><div><h2 className="text-xl font-semibold tracking-tight text-white">Music videos</h2><p className="mt-1 text-xs text-zinc-500">Official videos and live performances.</p></div><span className="text-xs text-zinc-600">0 results</span></div><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <article key={index} className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#141619]"><div className="aspect-video animate-pulse bg-white/[0.055]" /><div className="p-3"><div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.075]" /><div className="mt-2 h-2.5 w-1/2 animate-pulse rounded bg-white/[0.045]" /></div></article>)}</div></section>}
      </div>
      <section className="flex items-start gap-3 rounded-xl border border-dashed border-white/[0.09] bg-[#121416]/60 p-4"><AlertCircle size={16} className="mt-0.5 shrink-0 text-zinc-500" /><div><p className="text-xs font-semibold text-zinc-300">Catalogue search is not connected yet</p><p className="mt-1 text-xs leading-5 text-zinc-500">This is the complete search layout. Live catalogue results, artwork and song actions will be connected in the backend phase.</p></div></section>
    </>}
  </main>;
}
