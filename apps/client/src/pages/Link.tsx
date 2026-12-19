import { useState } from 'react';
import { ArrowUpRight, Disc3, Link2, Music2, Search, Sparkles, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function LinkPage() {
  const [url,setUrl]=useState('');
  const navigate=useNavigate();
  const submit=(event:React.FormEvent)=>{event.preventDefault();const value=url.trim();if(value)navigate('/link?url='+encodeURIComponent(value));};
  return <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="link">
    <header className="flex flex-col gap-1"><h1 className="text-2xl font-bold tracking-tight text-white">Open a music link</h1><p className="text-sm text-zinc-400">Paste a Spotify, YouTube Music, Deezer or supported music link to view its tracks and releases.</p></header>
    <section className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#141619] p-6 sm:p-8">
      <div className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-[var(--yimzo-accent)]/[0.08] blur-3xl"/>
      <div className="relative flex flex-col gap-5">
        <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-[var(--yimzo-accent)]/[0.12] text-[var(--yimzo-accent)]"><Link2 size={21}/></span><div><h2 className="text-lg font-semibold text-white">Paste a link</h2><p className="text-xs text-zinc-500">Album, artist, playlist or track</p></div></div>
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row"><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…" aria-label="Music URL" className="h-12 min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#0c0e10] px-4 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]"/><button type="submit" disabled={!url.trim()} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-black disabled:cursor-not-allowed disabled:opacity-40"><Search size={16}/>Open link</button></form>
        <p className="text-xs text-zinc-500">Link resolution and download actions will be connected after the complete page UI is recreated.</p>
      </div>
    </section>
    <section className="grid gap-4 md:grid-cols-3">{[{icon:Music2,title:'Tracks',body:'Review tracks from a shared music link.'},{icon:Disc3,title:'Albums and releases',body:'Browse an artist’s releases and album tracklists.'},{icon:Users,title:'Artists and playlists',body:'Explore artist pages and playlist contents.'}].map(item=>{const Icon=item.icon;return <article key={item.title} className="flex gap-3 rounded-2xl border border-white/[0.08] bg-[#121416] p-5"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-[var(--yimzo-accent)]"><Icon size={19}/></span><div><h3 className="text-sm font-semibold text-white">{item.title}</h3><p className="mt-1 text-xs leading-5 text-zinc-500">{item.body}</p></div></article>;})}</section>
    <div className="flex items-center gap-2 text-xs text-zinc-600"><Sparkles size={14}/>Downtify-style link detail experience · Yimzo integration pending <ArrowUpRight size={13}/></div>
  </main>;
}
