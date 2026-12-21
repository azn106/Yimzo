import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Album, ArrowDownWideNarrow, ChevronDown, Download, Grid2X2,
  HardDrive, List, ListMusic, Music2, Plus, RefreshCw, Search, Shuffle,
  Trash2, Users, Video, WandSparkles, Play, X, Link2, Globe2, Share2,
} from 'lucide-react';

type Tab = 'albums' | 'artists' | 'playlists' | 'tracks' | 'videos';
const tabs: { id: Tab; label: string; icon: typeof Music2 }[] = [
  { id: 'albums', label: 'Albums', icon: Album },
  { id: 'artists', label: 'Artists', icon: Users },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'tracks', label: 'Tracks', icon: Music2 },
  { id: 'videos', label: 'Videos', icon: Video },
];
const examples = [
  { title: 'Everything In Its Right Place', artist: 'Radiohead', album: 'Kid A', format: 'FLAC', duration: '4:11' },
  { title: 'No Surprises', artist: 'Radiohead', album: 'OK Computer', format: 'MP3', duration: '3:49' },
  { title: 'Weird Fishes/Arpeggi', artist: 'Radiohead', album: 'In Rainbows', format: 'FLAC', duration: '5:18' },
  { title: 'Reckoner', artist: 'Radiohead', album: 'In Rainbows', format: 'FLAC', duration: '4:50' },
  { title: 'Karma Police', artist: 'Radiohead', album: 'OK Computer', format: 'MP3', duration: '4:21' },
  { title: 'Jigsaw Falling Into Place', artist: 'Radiohead', album: 'In Rainbows', format: 'FLAC', duration: '4:09' },
];
const collections = [
  { title: 'In Rainbows', subtitle: 'Radiohead · 2007 · 10 tracks', icon: Album },
  { title: 'OK Computer', subtitle: 'Radiohead · 1997 · 12 tracks', icon: Album },
  { title: 'Kid A', subtitle: 'Radiohead · 2000 · 10 tracks', icon: Album },
  { title: 'Radiohead', subtitle: '6 albums · 42 tracks', icon: Users },
  { title: 'Weekend Mix', subtitle: '18 tracks · Updated recently', icon: ListMusic },
  { title: 'Late Night', subtitle: '12 tracks · Personal playlist', icon: ListMusic },
];

function ActionButton({ children, onClick, primary = false, disabled = false }: {
  children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean;
}) {
  return <button type="button" onClick={onClick} disabled={disabled}
    className={`inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${primary ? 'bg-[var(--yimzo-accent)] text-black hover:brightness-110' : 'border border-white/[0.09] text-zinc-300 hover:bg-white/[0.05]'}`}>
    {children}
  </button>;
}

export default function LibraryPage() {
  const params = useParams();
  const navigate = useNavigate();
  const tab = (tabs.some((item) => item.id === params.tab) ? params.tab : 'albums') as Tab;
  const [query, setQuery] = useState('');
  const [format, setFormat] = useState('All formats');
  const [sort, setSort] = useState('Recently added');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState<'create' | 'import' | 'share' | null>(null);
  const [showShared, setShowShared] = useState(true);
  const change = (next: Tab) => { setSelected([]); setQuery(''); navigate(next === 'albums' ? '/library' : '/library/' + next, { replace: true }); };
  const filtered = useMemo(() => examples.filter((item) => {
    const matches = [item.title, item.artist, item.album].some((value) => value.toLowerCase().includes(query.toLowerCase()));
    return matches && (tab !== 'tracks' || format === 'All formats' || item.format === format);
  }), [query, format, tab]);
  const placeholder = (label: string) => setNotice(label + ' will be connected during the backend phase.');
  const toggleSelected = (title: string) => setSelected((current) => current.includes(title) ? current.filter((item) => item !== title) : [...current, title]);
  const isCollectionTab = tab === 'albums' || tab === 'artists' || tab === 'playlists';

  return <main className="mx-auto flex max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="library">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[var(--yimzo-accent)]">Your collection</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Library</h1><p className="mt-1 text-sm text-zinc-400">Your saved music, organised in one place.</p><p className="mt-2 text-xs text-zinc-600">0 tracks <span className="px-1">·</span> 0 albums <span className="px-1">·</span> 0 artists <span className="px-1">·</span> 0 B</p></div>
      <div className="flex flex-wrap gap-2">
        {tab === 'playlists' && <ActionButton primary onClick={() => setModal('import')}><Link2 size={14}/>Import playlist</ActionButton>}
        {tab === 'playlists' && <ActionButton primary onClick={() => setModal('create')}><Plus size={14}/>Create playlist</ActionButton>}
        <ActionButton onClick={() => placeholder('Upgrade')}><WandSparkles size={14}/>Upgrade</ActionButton>
        <ActionButton onClick={() => navigate('/storage')}><HardDrive size={14}/>Storage</ActionButton>
        <ActionButton onClick={() => navigate('/trash')}><Trash2 size={14}/>Trash</ActionButton>
        <button type="button" aria-label="Refresh library" onClick={() => placeholder('Refresh library')} className="grid size-9 place-items-center rounded-xl border border-white/[0.09] text-zinc-400 hover:bg-white/[0.05]"><RefreshCw size={14}/></button>
      </div>
    </header>

    <nav className="flex gap-1 overflow-x-auto border-b border-white/[0.08]" role="tablist" aria-label="Library categories">
      {tabs.map((item) => { const Icon = item.icon; return <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => change(item.id)} className={'-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold ' + (tab === item.id ? 'border-[var(--yimzo-accent)] text-white' : 'border-transparent text-zinc-500 hover:text-zinc-200')}><Icon size={16}/>{item.label}</button>; })}
    </nav>

    {tab === 'videos' ? <section className="relative isolate flex min-h-[260px] flex-col justify-end overflow-hidden rounded-2xl border border-white/[0.08] bg-[#17191d] p-6 sm:min-h-[340px] sm:p-8">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_85%_20%,rgba(244,114,182,.16),transparent_48%),linear-gradient(100deg,rgba(0,0,0,.72),transparent)]"/>
      <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Your collection</p><h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">Your video library</h2><p className="mt-2 max-w-xl text-sm text-zinc-400">Watch saved music videos and pick up where you left off.</p>
      <div className="mt-5 flex gap-2"><ActionButton primary onClick={() => placeholder('Play latest')}><Play size={14}/>Play latest</ActionButton><ActionButton onClick={() => placeholder('Shuffle videos')}><Shuffle size={14}/>Shuffle all</ActionButton></div>
    </section> : <div className="flex flex-wrap items-center gap-2">
      <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-xl border border-white/[0.09] bg-[#141619] px-3 sm:max-w-xs"><Search size={15} className="text-zinc-500"/><input aria-label="Filter library" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={'Filter ' + tab + '…'} className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-zinc-600"/></label>
      {tab === 'tracks' && <div className="flex gap-1" role="group" aria-label="Filter by audio format">{['All formats','FLAC','MP3'].map((item) => <button key={item} type="button" aria-pressed={format === item} onClick={() => setFormat(item)} className={'rounded-lg px-3 py-2 text-[11px] font-semibold ' + (format === item ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]' : 'text-zinc-500 hover:bg-white/[0.04]')}>{item}</button>)}</div>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] bg-[#141619] px-3 text-xs text-zinc-500"><ArrowDownWideNarrow size={14}/><span className="sr-only">Sort library</span><select aria-label="Sort library" value={sort} onChange={(event) => setSort(event.target.value)} className="bg-transparent text-zinc-300 outline-none"><option>Recently added</option><option>Name</option><option>Artist</option><option>Release date</option><option>Track count</option></select></label>
        {isCollectionTab && <div className="flex rounded-xl border border-white/[0.09] bg-[#141619] p-1"><button type="button" onClick={() => setView('grid')} aria-label="Grid view" aria-pressed={view === 'grid'} className={'grid size-8 place-items-center rounded-lg ' + (view === 'grid' ? 'bg-white/[0.1] text-white' : 'text-zinc-600')}><Grid2X2 size={15}/></button><button type="button" onClick={() => setView('list')} aria-label="List view" aria-pressed={view === 'list'} className={'grid size-8 place-items-center rounded-lg ' + (view === 'list' ? 'bg-white/[0.1] text-white' : 'text-zinc-600')}><List size={15}/></button></div>}
      </div>
    </div>}

    {tab === 'tracks' && <div className="flex flex-wrap items-center gap-2"><ActionButton primary onClick={() => placeholder('Play all')}><Play size={14}/>Play all</ActionButton><ActionButton onClick={() => placeholder('Shuffle library')}><Shuffle size={14}/>Shuffle</ActionButton><span className="ml-auto text-xs text-zinc-500">{filtered.length} tracks</span></div>}

    {tab === 'tracks' && selected.length > 0 && <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--yimzo-accent)]/25 bg-[var(--yimzo-accent)]/[0.06] p-3" aria-label="Selected tracks actions">
      <span className="mr-auto text-xs font-semibold text-white">{selected.length} selected</span><ActionButton onClick={() => placeholder('Play selected')}><Play size={13}/>Play</ActionButton><ActionButton onClick={() => placeholder('Add selected to playlist')}><Plus size={13}/>Add to playlist</ActionButton><ActionButton onClick={() => placeholder('Download selected')}><Download size={13}/>Download ZIP</ActionButton><button type="button" aria-label="Clear selection" onClick={() => setSelected([])} className="grid size-9 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.05]"><X size={15}/></button>
    </section>}

    {tab === 'tracks' ? <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
      <div className="grid grid-cols-[32px_minmax(0,1fr)_minmax(0,.8fr)_76px_54px] gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-zinc-600"><span/><span>Track</span><span className="hidden sm:block">Album</span><span>Format</span><span className="text-right">Time</span></div>
      {filtered.map((item, index) => <div key={item.title} className="grid grid-cols-[32px_minmax(0,1fr)_minmax(0,.8fr)_76px_54px] items-center gap-3 border-b border-white/[0.05] px-4 py-3 last:border-0 hover:bg-white/[0.025]">
        <input type="checkbox" aria-label={'Select ' + item.title} checked={selected.includes(item.title)} onChange={() => toggleSelected(item.title)} className="accent-[var(--yimzo-accent)]"/>
        <div className="flex min-w-0 items-center gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-zinc-500"><Music2 size={17}/></div><div className="min-w-0"><p className="truncate text-xs font-semibold text-zinc-200">{item.title}</p><p className="truncate text-[11px] text-zinc-500">{item.artist}</p></div></div>
        <span className="hidden truncate text-xs text-zinc-500 sm:block">{item.album}</span><span className="text-[10px] font-semibold text-zinc-500">{item.format}</span><span className="text-right text-[11px] tabular-nums text-zinc-600">{item.duration}</span>
      </div>)}
      {filtered.length === 0 && <div className="p-12 text-center text-sm text-zinc-500">No tracks match your filter.</div>}
    </section> : tab === 'videos' ? <section className="flex flex-col gap-3"><div className="flex items-center justify-between"><h2 className="text-xl font-semibold text-white">Continue watching</h2><span className="text-xs text-zinc-600">Recently played</span></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[1,2,3].map((item) => <div key={item} className="overflow-hidden rounded-xl border border-dashed border-white/[0.1] bg-[#141619]"><div className="grid aspect-video place-items-center text-zinc-700"><Video size={25}/></div><div className="p-3"><div className="h-2 w-2/3 rounded bg-white/[0.06]"/><div className="mt-2 h-2 w-1/3 rounded bg-white/[0.04]"/></div></div>)}</div></section> : <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto text-xl font-semibold text-white">Your {tab}</h2><span className="text-xs text-zinc-600">0 items</span></div>
      {view === 'grid' ? <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">{collections.filter((item) => tab === 'albums' ? item.icon === Album : tab === 'artists' ? item.icon === Users : item.icon === ListMusic).filter((item) => (item.title + item.subtitle).toLowerCase().includes(query.toLowerCase())).map((item) => { const Icon = item.icon; return <article key={item.title} className="group min-w-0"><div className="relative aspect-square overflow-hidden rounded-xl border border-white/[0.07] bg-[#1b1d22]"><div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_20%,rgba(244,114,182,.15),transparent_55%)]"/><div className="relative grid h-full place-items-center text-zinc-600"><Icon size={38}/></div><button type="button" aria-label={'More options for ' + item.title} onClick={() => setModal(tab === 'playlists' ? 'share' : null)} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-black/60 text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100 focus:opacity-100"><ChevronDown size={16}/></button><button type="button" aria-label={'Play ' + item.title} onClick={() => placeholder('Play ' + item.title)} className="absolute bottom-3 right-3 grid size-10 place-items-center rounded-full bg-[var(--yimzo-accent)] text-black shadow-lg"><Play size={15}/></button></div><p className="mt-2 truncate text-sm font-semibold text-zinc-200">{item.title}</p><p className="mt-0.5 truncate text-xs text-zinc-500">{item.subtitle}</p></article>; })}</div> : <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">{collections.filter((item) => tab === 'albums' ? item.icon === Album : tab === 'artists' ? item.icon === Users : item.icon === ListMusic).filter((item) => (item.title + item.subtitle).toLowerCase().includes(query.toLowerCase())).map((item) => { const Icon = item.icon; return <div key={item.title} className="flex items-center gap-3 border-b border-white/[0.05] p-3 last:border-0"><div className="grid size-11 place-items-center rounded-lg bg-white/[0.05] text-zinc-500"><Icon size={18}/></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-zinc-200">{item.title}</p><p className="truncate text-[11px] text-zinc-500">{item.subtitle}</p></div><button type="button" aria-label={'More options for ' + item.title} onClick={() => setModal('share')} className="grid size-9 place-items-center rounded-lg text-zinc-500 hover:bg-white/[0.05]"><ChevronDown size={16}/></button></div>; })}</div>}
      {tab === 'playlists' && <div className="grid gap-3 rounded-2xl border border-white/[0.08] bg-[#141619] p-4 sm:grid-cols-2"><button type="button" onClick={() => setModal('import')} className="flex items-center gap-3 rounded-xl border border-dashed border-white/[0.1] p-4 text-left hover:bg-white/[0.03]"><Link2 size={19} className="text-[var(--yimzo-accent)]"/><span><b className="block text-xs text-zinc-200">Saved links</b><small className="text-[11px] text-zinc-500">Import and keep music links</small></span></button><button type="button" onClick={() => setShowShared(!showShared)} className="flex items-center gap-3 rounded-xl border border-dashed border-white/[0.1] p-4 text-left hover:bg-white/[0.03]"><Globe2 size={19} className="text-[var(--yimzo-accent)]"/><span><b className="block text-xs text-zinc-200">Shared playlists</b><small className="text-[11px] text-zinc-500">Playlists shared with you and public collections</small></span><span className="ml-auto text-xs text-zinc-500">{showShared ? 'Hide' : 'Show'}</span></button></div>}
      {tab === 'playlists' && showShared && <div className="grid gap-3 sm:grid-cols-2"><section className="rounded-xl border border-white/[0.08] bg-[#141619] p-4"><h3 className="text-sm font-semibold text-white">Shared with you</h3><p className="mt-1 text-xs text-zinc-500">Playlists shared by other listeners will appear here.</p><div className="mt-4 flex items-center gap-2 text-xs text-zinc-600"><Share2 size={14}/>No shared playlists yet</div></section><section className="rounded-xl border border-white/[0.08] bg-[#141619] p-4"><h3 className="text-sm font-semibold text-white">Public playlists</h3><p className="mt-1 text-xs text-zinc-500">Discover public playlists and collections you follow.</p><div className="mt-4 flex items-center gap-2 text-xs text-zinc-600"><Globe2 size={14}/>No public playlists loaded</div></section></div>}
    </section>}

    {notice && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/[0.06] px-4 py-3 text-xs text-zinc-300"><span>{notice}</span><button type="button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={14}/></button></div>}
    {modal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => setModal(null)}><section role="dialog" aria-modal="true" aria-labelledby="library-modal-title" className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#17191d] p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between"><h2 id="library-modal-title" className="text-base font-bold text-white">{modal === 'create' ? 'Create playlist' : modal === 'import' ? 'Import playlist' : 'Playlist options'}</h2><button type="button" aria-label="Close dialog" onClick={() => setModal(null)} className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06]"><X size={16}/></button></div><p className="mt-3 text-sm text-zinc-400">{modal === 'create' ? 'Playlist creation will be connected during the backend phase.' : modal === 'import' ? 'Paste a playlist link to preview and import it. Link processing will be connected during the backend phase.' : 'Sharing and playlist management actions will be connected during the backend phase.'}</p>{modal === 'import' && <input aria-label="Playlist URL" placeholder="Paste playlist URL…" className="mt-4 h-10 w-full rounded-xl border border-white/[0.1] bg-black/20 px-3 text-sm text-white outline-none placeholder:text-zinc-600"/>}<div className="mt-5 flex justify-end"><ActionButton primary onClick={() => setModal(null)}>Close</ActionButton></div></section></div>}
  </main>;
}
