import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Disc3, Download, FileMusic, Headphones, Link2, ListMusic, Music2, Search, Sparkles, Youtube, Radio, Clock3, Library } from 'lucide-react';

function Shelf({ title, subtitle, icon: Icon, action }: { title: string; subtitle: string; icon: typeof Music2; action?: () => void }) {
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <div className="flex items-end justify-between gap-3">
        <div><h2 className="text-xl font-semibold tracking-tight text-white">{title}</h2><p className="mt-1 text-xs text-zinc-500">{subtitle}</p></div>
        <button type="button" onClick={action} disabled={!action} className="inline-flex items-center text-xs font-semibold text-[var(--yimzo-accent)] transition-colors hover:text-white disabled:cursor-default disabled:text-zinc-600">See all <ArrowUpRight className="ml-1 size-3" /></button>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <article key={i} className="min-w-0 rounded-xl border border-white/[0.06] bg-[#121416]/70 p-2.5">
            <div className="flex aspect-square items-center justify-center rounded-lg bg-white/[0.035]"><Icon className="size-7 text-zinc-700" /></div>
            <div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-white/[0.08]" />
            <div className="mt-2 h-2.5 w-1/2 animate-pulse rounded bg-white/[0.05]" />
          </article>
        ))}
      </div>
      <p className="text-center text-xs text-zinc-600">Your {title.toLowerCase()} will appear here.</p>
    </section>
  );
}

export default function DowntifyHome() {
  const [text, setText] = useState('');
  const [showImportHint, setShowImportHint] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }, []);
  const link = /^(https?:\\/\\/)?(open\\.spotify\\.com|music\\.youtube\\.com|deezer\\.com|soundcloud\\.com)/i.test(text.trim());
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    navigate(link ? '/link?url=' + encodeURIComponent(text.trim()) : '/search/' + encodeURIComponent(text.trim()));
  };

  return (
    <main className="mx-auto flex max-w-[1680px] flex-col gap-9 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="home">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="relative isolate flex flex-col gap-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] p-6 sm:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-72 rounded-full bg-[var(--yimzo-accent)]/[0.1] blur-3xl" />
          <div><h1 className="text-3xl font-bold tracking-tight text-white sm:text-[32px]">{greeting}.</h1><p className="mt-2 text-[15px] text-zinc-400">Your music, all in one place. Search for music or paste a link to get started.</p></div>
          <form onSubmit={submit} className="relative flex flex-col gap-2 sm:flex-row">
            <label className={'flex h-14 min-w-0 flex-1 items-center gap-3 rounded-[14px] border bg-[#0d0f11] px-4 transition-colors focus-within:border-[var(--yimzo-accent)] ' + (link ? 'border-[var(--yimzo-accent)]/60' : 'border-white/[0.09]')}>
              <span className={link ? 'text-[var(--yimzo-accent)]' : 'text-zinc-500'}>{link ? <Link2 size={20} /> : <Search size={20} />}</span>
              <span className="sr-only">Search or paste music link</span>
              <input value={text} onChange={event => setText(event.target.value)} placeholder="Search songs, artists, albums or paste a link…" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600" />
            </label>
            <button type="submit" disabled={!text.trim()} className="inline-flex h-14 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">{link ? <Download size={17} /> : <Search size={17} />}{link ? 'Open link' : 'Search'}</button>
          </form>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5"><Music2 size={14} />Spotify</span><span className="flex items-center gap-1.5"><Youtube size={14} />YouTube Music</span><span className="flex items-center gap-1.5"><Radio size={14} />Deezer</span><span className="flex items-center gap-1.5"><Headphones size={14} />SoundCloud</span>
            <button type="button" onClick={() => { setShowImportHint(true); fileRef.current?.click(); }} className="flex items-center gap-1.5 transition-colors hover:text-white"><FileMusic size={14} />Import CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={() => setShowImportHint(true)} />
          </div>
          {showImportHint && <p role="status" className="text-xs text-zinc-500">CSV import will be connected during the backend phase.</p>}
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#141619] p-6">
          <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-white">Your library</h2><button type="button" onClick={() => navigate('/library')} className="text-xs font-semibold text-[var(--yimzo-accent)] hover:text-white">Open library</button></div>
          <dl className="grid grid-cols-2 gap-5">
            {[['Tracks', Music2], ['Albums', Disc3], ['Artists', Headphones], ['Playlists', ListMusic]].map(([label, Icon]) => { const ItemIcon = Icon as typeof Music2; return <div key={label as string} className="flex flex-col gap-1"><dt className="flex items-center gap-2 text-xs text-zinc-500"><ItemIcon size={14} />{label as string}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-white">—</dd></div>; })}
          </dl>
          <div className="mt-auto flex items-center gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-zinc-600"><Library size={13} />Library totals appear here when connected.</div>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Shelf title="Jump back in" subtitle="Pick up where you left off" icon={Clock3} />
        <Shelf title="Your favourites" subtitle="Your favourite music and collections" icon={Sparkles} />
      </div>
      <Shelf title="Recently added" subtitle="The latest additions to your library" icon={Disc3} action={() => navigate('/library/albums')} />
      <Shelf title="Playlists" subtitle="Your playlists and shared collections" icon={ListMusic} action={() => navigate('/library/playlists')} />

      <section className="flex flex-col gap-4">
        <div><h2 className="text-xl font-semibold tracking-tight text-white">Get started with Yimzo</h2><p className="mt-1 text-xs text-zinc-500">Your music workflow, all in one place.</p></div>
        <div className="grid gap-3 md:grid-cols-3">
          {[{ n: '01', title: 'Find music', body: 'Search the catalogue or paste a music link.', icon: Search }, { n: '02', title: 'Build your library', body: 'Bring tracks, albums and playlists together.', icon: Library }, { n: '03', title: 'Listen your way', body: 'Play originals, switch to instrumentals and follow lyrics.', icon: Headphones }].map(item => <article key={item.n} className="rounded-2xl border border-dashed border-white/[0.09] bg-[#141619]/50 p-5"><p className="text-xs font-bold text-[var(--yimzo-accent)]">{item.n}</p><item.icon className="mt-3 size-5 text-zinc-500" /><h3 className="mt-3 text-sm font-semibold text-white">{item.title}</h3><p className="mt-1 text-xs leading-5 text-zinc-500">{item.body}</p></article>)}
        </div>
      </section>
    </main>
  );
}
