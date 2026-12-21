import { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, ArrowUpRight, Check, CheckCircle2, Disc3, Download,
  ExternalLink, Filter, Heart, Link2, ListMusic, MoreHorizontal, Music2,
  Plus, Search, Sparkles, UserRound, Youtube,
} from 'lucide-react';

const filters = ['All', 'New', 'Already in library', 'Unavailable'] as const;
type FilterValue = (typeof filters)[number];

function sourceFor(url: string) {
  const value = url.toLowerCase();
  if (value.includes('spotify')) return 'Spotify';
  if (value.includes('deezer')) return 'Deezer';
  if (value.includes('youtube') || value.includes('youtu.be')) return 'YouTube Music';
  if (value.includes('soundcloud')) return 'SoundCloud';
  return 'Music link';
}

function IntroCard({ icon: Icon, title, body }: { icon: typeof Music2; title: string; body: string }) {
  return <article className="flex gap-3 rounded-2xl border border-white/[0.08] bg-[#141619] p-5">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]"><Icon size={19} /></span>
    <div><h3 className="text-sm font-semibold text-white">{title}</h3><p className="mt-1 text-xs leading-5 text-zinc-500">{body}</p></div>
  </article>;
}

function TrackSkeleton({ index }: { index: number }) {
  return <div className="grid grid-cols-[24px_minmax(0,1fr)_minmax(100px,.7fr)_64px] items-center gap-3 rounded-xl px-3 py-3 hover:bg-white/[0.025]">
    <span className="size-4 rounded border border-white/[0.1]" />
    <div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/[0.045] text-zinc-700"><Music2 size={16} /></span><div className="min-w-0 flex-1"><div className="h-3 w-2/5 animate-pulse rounded bg-white/[0.07]" /><div className="mt-2 h-2.5 w-1/4 animate-pulse rounded bg-white/[0.04]" /></div></div>
    <span className="hidden h-3 w-20 animate-pulse rounded bg-white/[0.05] sm:block" />
    <span className="h-3 w-9 animate-pulse rounded bg-white/[0.05]" />
  </div>;
}

export default function LinkPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const initial = params.get('url') || '';
  const [url, setUrl] = useState(initial);
  const [filter, setFilter] = useState<FilterValue>('All');
  const [selected, setSelected] = useState<number[]>([]);
  const [notice, setNotice] = useState('');
  const resolved = Boolean(initial);
  const source = sourceFor(initial);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (url.trim()) navigate('/link?url=' + encodeURIComponent(url.trim()));
  };
  const toggleSelected = (index: number) => {
    setSelected(current => current.includes(index) ? current.filter(item => item !== index) : [...current, index]);
  };
  const placeholderAction = (label: string) => setNotice(label + ' will be connected during the backend phase.');

  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-7 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="link">
    {!resolved ? <>
      <header className="flex flex-col gap-1">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Import from a link</p>
        <h1 className="text-3xl font-bold tracking-tight text-white">Open a music link</h1>
        <p className="text-sm text-zinc-400">Bring a track, album, artist or playlist into your Yimzo catalogue.</p>
      </header>
      <section className="relative isolate overflow-hidden rounded-2xl border border-white/[0.09] bg-[#141619] p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 -z-10 size-64 rounded-full bg-[var(--yimzo-accent)]/[0.08] blur-3xl" />
        <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]"><Link2 size={21} /></span><div><h2 className="text-lg font-semibold text-white">Paste a link</h2><p className="text-xs text-zinc-500">Spotify, YouTube Music, Deezer or SoundCloud</p></div></div>
        <form onSubmit={submit} className="mt-5 flex flex-col gap-2 sm:flex-row">
          <input value={url} onChange={event => setUrl(event.target.value)} placeholder="https://…" aria-label="Music URL" className="h-12 min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#0c0e10] px-4 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]" />
          <button type="submit" disabled={!url.trim()} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-black disabled:opacity-40"><Search size={16} />Open link</button>
        </form>
        <p className="mt-3 text-xs text-zinc-600">Link preview and import actions are UI placeholders until backend linking.</p>
      </section>
      <section className="grid gap-4 md:grid-cols-3" aria-label="Supported link types">
        <IntroCard icon={Music2} title="Tracks and albums" body="Preview shared tracks, albums and their complete tracklists." />
        <IntroCard icon={Disc3} title="Artists and releases" body="Explore artist profiles and browse their available releases." />
        <IntroCard icon={UserRound} title="Playlists" body="Review playlist contents and choose what belongs in your library." />
      </section>
      <section className="rounded-2xl border border-dashed border-white/[0.09] bg-[#121416]/60 p-5"><div className="flex items-center gap-3"><Sparkles size={18} className="text-[var(--yimzo-accent)]" /><div><h2 className="text-sm font-semibold text-white">How link importing works</h2><p className="mt-1 text-xs text-zinc-500">Paste a supported URL to preview its collection, check server availability and select tracks for download.</p></div></div></section>
    </> : <>
      <Link to="/search" className="inline-flex w-fit items-center gap-2 text-xs text-zinc-500 hover:text-white"><ArrowLeft size={14} />Back to search</Link>
      <section className="flex flex-col gap-5 rounded-2xl border border-white/[0.08] bg-[#141619] p-5 sm:flex-row sm:items-end sm:p-7">
        <div className="grid size-40 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-[#1a1d20] text-[var(--yimzo-accent)]"><Disc3 size={48} /></div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">{source} · Link preview</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Music collection</h1>
          <p className="mt-2 break-all text-xs text-zinc-500">{initial}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button onClick={() => placeholderAction('Download new')} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-black"><Download size={15} />Download new</button>
            <button onClick={() => placeholderAction('Download all')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><Download size={14} />Download all</button>
            <button onClick={() => placeholderAction('Save playlist')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><ListMusic size={14} />Save playlist</button>
            <button onClick={() => placeholderAction('Save link')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><Heart size={14} />Save link</button>
            <button onClick={() => placeholderAction('More link options')} aria-label="More link options" className="grid size-10 place-items-center rounded-xl border border-white/[0.09] text-zinc-400 hover:text-white"><MoreHorizontal size={16} /></button>
            <a href={initial} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-xl border border-white/[0.09] text-zinc-400 hover:text-white" aria-label="Open source"><ExternalLink size={15} /></a>
          </div>
        </div>
      </section>
      {notice && <p role="status" className="rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/5 px-4 py-3 text-xs text-zinc-300">{notice}</p>}
      <section className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-wrap gap-1" role="group" aria-label="Filter link tracks">
          {filters.map(item => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)} className={'rounded-full px-3 py-2 text-xs font-semibold transition-colors ' + (filter === item ? 'bg-[var(--yimzo-accent)] text-black' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200')}>{item}</button>)}
        </div>
        <span className="ml-auto text-xs tabular-nums text-zinc-500">{selected.length} selected</span>
        <button onClick={() => placeholderAction('Download selected tracks')} disabled={!selected.length} className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs font-semibold text-zinc-300 disabled:cursor-not-allowed disabled:text-zinc-700"><Plus size={13} className="mr-1 inline" />Download selected</button>
      </section>
      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
        <div className="grid grid-cols-[24px_minmax(0,1fr)_minmax(100px,.7fr)_64px] gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-zinc-600"><span /><span>Track</span><span className="hidden sm:block">Availability</span><span className="text-right">Time</span></div>
        {Array.from({ length: 5 }, (_, index) => <div key={index} className="border-b border-white/[0.04] last:border-0">
          <div className="grid grid-cols-[24px_minmax(0,1fr)_minmax(100px,.7fr)_64px] items-center gap-3 px-4 py-3">
            <button type="button" role="checkbox" aria-checked={selected.includes(index)} aria-label={'Select placeholder track ' + (index + 1)} onClick={() => toggleSelected(index)} className={'grid size-4 place-items-center rounded border ' + (selected.includes(index) ? 'border-[var(--yimzo-accent)] bg-[var(--yimzo-accent)] text-black' : 'border-white/[0.16] text-transparent')}>{selected.includes(index) && <Check size={12} />}</button>
            <div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/[0.045] text-zinc-600"><Music2 size={16} /></span><div className="min-w-0 flex-1"><p className="text-xs font-medium text-zinc-300">Track details pending</p><p className="mt-1 text-[11px] text-zinc-600">Artist and album metadata</p></div></div>
            <span className="hidden items-center gap-1.5 text-[11px] text-zinc-600 sm:flex"><span className="size-1.5 rounded-full bg-zinc-600" />Awaiting check</span>
            <span className="text-right text-[11px] tabular-nums text-zinc-600">—:—</span>
          </div>
        </div>)}
      </section>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-600"><Link to="/link/top-songs" className="inline-flex items-center gap-1.5 hover:text-white"><Sparkles size={13} />Top songs of artist<ArrowUpRight size={12} /></Link><span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} />Server availability</span><span className="inline-flex items-center gap-1.5"><Youtube size={13} />Supported music sources</span></div>
      <section className="flex items-start gap-3 rounded-xl border border-dashed border-white/[0.09] bg-[#121416]/60 p-4"><AlertCircle size={16} className="mt-0.5 shrink-0 text-zinc-500" /><div><p className="text-xs font-semibold text-zinc-300">Link resolver is not connected yet</p><p className="mt-1 text-xs leading-5 text-zinc-500">This page is ready for catalogue integration. Track metadata, artwork, availability checks and import actions will be wired after the UI phase.</p></div></section>
    </>}
  </main>;
}
