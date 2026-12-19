import { useMemo, useState } from 'react';
import { Clock3, Search as SearchIcon, Music2, Disc3, Users, Video, AlertCircle } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';

type Filter = 'all' | 'songs' | 'albums' | 'artists' | 'videos';
const filters: {id:Filter;label:string}[] = [{id:'all',label:'All'},{id:'songs',label:'Songs'},{id:'albums',label:'Albums'},{id:'artists',label:'Artists'},{id:'videos',label:'Videos'}];
const tips = [
  {icon:Music2,title:'Find songs',body:'Search by track title, artist, album or a line you remember from the song.'},
  {icon:Disc3,title:'Explore albums',body:'Find albums and browse their track listings and artwork.'},
  {icon:Users,title:'Discover artists',body:'Search artists to explore their releases and popular tracks.'},
];
export default function SearchPage() {
  const { query = '' } = useParams();
  const navigate = useNavigate();
  const [filter,setFilter] = useState<Filter>('all');
  const [recent,setRecent] = useState<string[]>([]);
  const [term,setTerm] = useState(query);
  const normalized = query.trim();
  const shown = useMemo(() => filter === 'all' ? filters : filters.filter(x=>x.id===filter),[filter]);
  const submit = (event: React.FormEvent) => { event.preventDefault(); const value=term.trim(); if(value){setRecent(old=>[value,...old.filter(x=>x!==value)].slice(0,10));navigate('/search/'+encodeURIComponent(value));} };
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="search">
    {!normalized ? <>
      <header><h1 className="text-2xl font-bold tracking-tight text-white">Search</h1><p className="mt-1 text-sm text-zinc-400">Find songs, albums, artists and music videos.</p></header>
      <form onSubmit={submit} className="flex h-12 items-center gap-3 rounded-xl border border-white/[0.09] bg-[#141619] px-4"><SearchIcon className="h-5 w-5 shrink-0 text-zinc-500"/><input value={term} onChange={e=>setTerm(e.target.value)} placeholder="What do you want to listen to?" aria-label="Search music" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"/><button className="rounded-lg bg-[var(--yimzo-accent)] px-4 py-2 text-sm font-semibold text-black" type="submit">Search</button></form>
      <section className="grid gap-4 md:grid-cols-3">{tips.map(t=>{const Icon=t.icon;return <article key={t.title} className="flex flex-col gap-2 rounded-2xl border border-white/[0.08] bg-[#121416] p-5"><span className="flex size-10 items-center justify-center rounded-xl bg-white/[0.06] text-[var(--yimzo-accent)]"><Icon size={20}/></span><h2 className="mt-1 text-[15px] font-semibold text-white">{t.title}</h2><p className="text-[13px] leading-5 text-zinc-400">{t.body}</p></article>;})}</section>
      {recent.length>0 && <section className="flex flex-col gap-3"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-white">Recent searches</h2><button onClick={()=>setRecent([])} className="text-[13px] font-semibold text-zinc-400 hover:text-white">Clear</button></div><div className="flex flex-wrap gap-2">{recent.map(x=><button key={x} onClick={()=>{setTerm(x);navigate('/search/'+encodeURIComponent(x));}} className="flex h-9 items-center gap-2 rounded-full bg-white/[0.06] px-3.5 text-sm text-zinc-300 hover:bg-white/[0.1]"><Clock3 size={14}/>{x}</button>)}</div></section>}
    </> : <>
      <header><h1 className="text-2xl font-bold tracking-tight text-white">Results for “{normalized}”</h1><p className="mt-1 text-sm text-zinc-400">Search results will appear here when catalogue search is connected.</p></header>
      <form onSubmit={submit} className="flex h-11 items-center gap-3 rounded-xl border border-white/[0.09] bg-[#141619] px-3"><SearchIcon className="h-4 w-4 text-zinc-500"/><input value={term} onChange={e=>setTerm(e.target.value)} aria-label="Search music" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none"/><button type="submit" className="text-sm font-semibold text-[var(--yimzo-accent)]">Search</button></form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter results">{shown.map(x=><button key={x.id} onClick={()=>setFilter(x.id)} className={'rounded-full px-4 py-2 text-sm font-medium '+(filter===x.id?'bg-[var(--yimzo-accent)] text-black':'bg-white/[0.06] text-zinc-400 hover:text-white')}>{x.label}</button>)}</div>
      <section className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] px-6 py-12 text-center"><span className="grid size-14 place-items-center rounded-2xl bg-white/[0.04]"><AlertCircle className="h-7 w-7 text-zinc-500"/></span><h2 className="mt-4 text-sm font-semibold text-zinc-200">Search is not connected yet</h2><p className="mt-1 max-w-md text-xs leading-5 text-zinc-500">This page follows Downtify’s search layout. Catalogue fetching and result actions will be connected after the full page UI is in place.</p></section>
      <div className="sr-only"><Video/></div>
    </>}
  </main>;
}
