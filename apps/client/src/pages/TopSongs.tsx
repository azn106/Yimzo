import { useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Check, CheckCircle2, Download, ExternalLink, ListMusic, Music2, Play, Search, Sparkles, UserRound } from 'lucide-react';

type Track = { id: number; title: string; artist: string; album: string; duration: string; plays: string; available: boolean };
const tracks: Track[] = [
  { id: 1, title: 'Everything In Its Right Place', artist: 'Radiohead', album: 'Kid A', duration: '4:11', plays: '128M', available: true },
  { id: 2, title: 'No Surprises', artist: 'Radiohead', album: 'OK Computer', duration: '3:49', plays: '412M', available: false },
  { id: 3, title: 'Karma Police', artist: 'Radiohead', album: 'OK Computer', duration: '4:21', plays: '356M', available: true },
  { id: 4, title: 'Weird Fishes / Arpeggi', artist: 'Radiohead', album: 'In Rainbows', duration: '5:18', plays: '184M', available: false },
  { id: 5, title: 'Jigsaw Falling Into Place', artist: 'Radiohead', album: 'In Rainbows', duration: '4:09', plays: '96M', available: false },
  { id: 6, title: 'Creep', artist: 'Radiohead', album: 'Pablo Honey', duration: '3:56', plays: '1.1B', available: true },
  { id: 7, title: 'High and Dry', artist: 'Radiohead', album: 'The Bends', duration: '4:17', plays: '230M', available: false },
  { id: 8, title: 'Fake Plastic Trees', artist: 'Radiohead', album: 'The Bends', duration: '4:50', plays: '208M', available: true },
];
type Filter = 'all' | 'available' | 'missing';
export default function TopSongs() {
  const [params] = useSearchParams();
  const sourceUrl = params.get('url') || '';
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const visible = useMemo(() => tracks.filter(track => (filter === 'all' || (filter === 'available' ? track.available : !track.available)) && (track.title + track.artist + track.album).toLowerCase().includes(query.toLowerCase())), [filter, query]);
  const toggle = (id: number) => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  const allVisibleSelected = visible.length > 0 && visible.every(track => selected.includes(track.id));
  const selectVisible = () => setSelected(current => allVisibleSelected ? current.filter(id => !visible.some(track => track.id === id)) : [...new Set([...current, ...visible.map(track => track.id)])]);
  const action = (label: string) => setNotice(label + ' will be connected during the backend phase.');
  const missingCount = tracks.filter(track => !track.available).length;
  return <main data-page="top-songs" className="mx-auto flex w-full max-w-[1680px] flex-col gap-7 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10">
    <Link to="/link" className="inline-flex w-fit items-center gap-2 text-xs text-zinc-500 hover:text-white"><ArrowLeft size={14}/>Back to link import</Link>
    <header className="flex flex-col gap-6 rounded-2xl border border-white/[0.08] bg-[#141619] p-5 sm:flex-row sm:items-end sm:p-8">
      <div className="grid size-40 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-[#1b1e21] text-[var(--yimzo-accent)]"><UserRound size={56}/></div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[var(--yimzo-accent)]"><Sparkles size={13}/>Spotify · Top songs</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-5xl">Top songs of Radiohead</h1>
        <p className="mt-3 text-sm text-zinc-400">8 ranked tracks <span className="px-1.5 text-zinc-700">·</span> 34 min total <span className="px-1.5 text-zinc-700">·</span> Popular tracks from this artist</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button onClick={() => action('Download new songs')} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-black"><Download size={15}/>Download new ({missingCount})</button>
          <button onClick={() => action('Download all songs')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-4 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><Download size={14}/>Download all</button>
          <button onClick={() => action('Open source artist')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04]"><ExternalLink size={14}/>Open source</button>
        </div>
      </div>
    </header>
    {sourceUrl && <p className="truncate text-xs text-zinc-600">Source: {sourceUrl}</p>}
    {notice && <p role="status" className="rounded-xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/5 px-4 py-3 text-xs text-zinc-300">{notice}</p>}
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-xl font-bold text-white">Popular tracks</h2><p className="mt-1 text-xs text-zinc-500">Select tracks to download or add to a playlist.</p></div>
        <label className="relative block w-full sm:w-64"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600"/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter top songs" aria-label="Filter top songs" className="h-10 w-full rounded-xl border border-white/[0.09] bg-[#141619] pl-9 pr-3 text-xs text-white outline-none placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]"/></label>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter top songs by availability">
        {([{id:'all',label:'All tracks'},{id:'available',label:'In library'},{id:'missing',label:'Not downloaded'}] as const).map(item => <button key={item.id} onClick={() => setFilter(item.id)} aria-pressed={filter === item.id} className={'rounded-full px-3 py-2 text-xs font-semibold ' + (filter === item.id ? 'bg-[var(--yimzo-accent)] text-black' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200')}>{item.label}</button>)}
        <span className="ml-auto text-xs tabular-nums text-zinc-500">{selected.length} selected</span>
        <button onClick={() => action('Download selected tracks')} disabled={!selected.length} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 disabled:opacity-40"><Download size={13}/>Download selected</button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
        <div className="grid grid-cols-[28px_34px_minmax(0,1fr)_minmax(90px,.7fr)_60px] items-center gap-3 border-b border-white/[0.07] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-zinc-600"><button onClick={selectVisible} aria-label="Select visible tracks" aria-pressed={allVisibleSelected} className="text-left">{allVisibleSelected ? <Check size={14}/> : '□'}</button><span>#</span><span>Track</span><span className="hidden sm:block">Album</span><span className="text-right">Time</span></div>
        {visible.map((track, index) => <div key={track.id} className="grid grid-cols-[28px_34px_minmax(0,1fr)_minmax(90px,.7fr)_60px] items-center gap-3 border-b border-white/[0.045] px-4 py-3 last:border-0 hover:bg-white/[0.025]">
          <button role="checkbox" aria-checked={selected.includes(track.id)} aria-label={'Select ' + track.title} onClick={() => toggle(track.id)} className={'grid size-4 place-items-center rounded border ' + (selected.includes(track.id) ? 'border-[var(--yimzo-accent)] bg-[var(--yimzo-accent)] text-black' : 'border-white/[0.16] text-transparent')}>{selected.includes(track.id) && <Check size={11}/>}</button>
          <span className="text-xs tabular-nums text-zinc-600">{index + 1}</span>
          <div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/[0.045] text-zinc-500"><Music2 size={16}/></span><div className="min-w-0"><p className="truncate text-xs font-semibold text-zinc-200">{track.title}</p><p className="mt-1 truncate text-[11px] text-zinc-600">{track.artist} · {track.plays} plays</p></div></div>
          <span className="hidden truncate text-xs text-zinc-500 sm:block">{track.album}</span>
          <span className="text-right text-xs tabular-nums text-zinc-500">{track.duration}</span>
          <span className="sr-only">{track.available ? 'Available in library' : 'Not downloaded'}</span>
        </div>)}
        {!visible.length && <div className="p-10 text-center"><Music2 className="mx-auto text-zinc-600" size={24}/><p className="mt-3 text-sm font-semibold text-zinc-300">No tracks match</p><p className="mt-1 text-xs text-zinc-600">Try another filter or search term.</p></div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-600"><span>{visible.length} of {tracks.length} tracks · {tracks.filter(track => track.available).length} in library</span><button onClick={() => action('Create playlist from top songs')} className="inline-flex items-center gap-2 hover:text-[var(--yimzo-accent)]"><ListMusic size={14}/>Create playlist from selection<ArrowUpRight size={12}/></button></div>
    </section>
    <p className="rounded-xl border border-dashed border-white/[0.09] px-4 py-3 text-xs text-zinc-600"><CheckCircle2 size={14} className="mr-2 inline text-[var(--yimzo-accent)]"/>Top-song metadata and actions are visual placeholders in this UI phase. Backend linking will be done later, one page at a time.</p>
  </main>;
}
