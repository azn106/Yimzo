import { useMemo, useState } from 'react';
import { ArrowLeft, Command, Keyboard, Search, X, Info } from 'lucide-react';
import { Link } from 'react-router-dom';

type Shortcut = { keys: string[]; mac: string[]; action: string; category: string };
const shortcuts: Shortcut[] = [
  { keys: ['Space'], mac: ['Space'], action: 'Play or pause the current track', category: 'Playback' },
  { keys: ['Ctrl', 'Right'], mac: ['⌘', '→'], action: 'Next track', category: 'Playback' },
  { keys: ['Ctrl', 'Left'], mac: ['⌘', '←'], action: 'Previous track', category: 'Playback' },
  { keys: ['Ctrl', '↑'], mac: ['⌘', '↑'], action: 'Increase volume', category: 'Playback' },
  { keys: ['Ctrl', '↓'], mac: ['⌘', '↓'], action: 'Decrease volume', category: 'Playback' },
  { keys: ['M'], mac: ['M'], action: 'Mute or unmute', category: 'Playback' },
  { keys: ['Ctrl', 'K'], mac: ['⌘', 'K'], action: 'Focus search', category: 'Navigation' },
  { keys: ['G', 'D'], mac: ['G', 'D'], action: 'Go to Discover', category: 'Navigation' },
  { keys: ['G', 'L'], mac: ['G', 'L'], action: 'Go to Library', category: 'Navigation' },
  { keys: ['G', 'Q'], mac: ['G', 'Q'], action: 'Open Queue', category: 'Navigation' },
  { keys: ['Esc'], mac: ['Esc'], action: 'Close dialog or menu', category: 'General' },
  { keys: ['?'], mac: ['?'], action: 'Show keyboard shortcuts', category: 'General' },
];
const categories = ['All shortcuts', 'Playback', 'Navigation', 'General'];
function Key({ children }: { children: string }) {
  return <kbd className="inline-flex min-w-7 items-center justify-center rounded-md border border-white/[0.12] bg-[#202126] px-2 py-1 text-[11px] font-semibold text-zinc-200 shadow-[0_2px_0_rgba(255,255,255,0.06)]">{children}</kbd>;
}
export default function KeyboardShortcutsPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All shortcuts');
  const [platform, setPlatform] = useState<'Windows / Linux' | 'Mac'>('Windows / Linux');
  const filtered = useMemo(() => shortcuts.filter(item =>
    (category === 'All shortcuts' || item.category === category) &&
    (item.action.toLowerCase().includes(query.toLowerCase()) || item.category.toLowerCase().includes(query.toLowerCase()) || [...item.keys, ...item.mac].join(' ').toLowerCase().includes(query.toLowerCase()))
  ), [category, query]);
  const groups = categories.slice(1).map(name => ({ name, items: filtered.filter(item => item.category === name) })).filter(group => group.items.length);
  return <main data-page="keyboard-shortcuts" className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><Keyboard size={14}/> Help & shortcuts</p><h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">Keyboard shortcuts</h1><p className="mt-2 max-w-2xl text-sm text-zinc-400">Use quick key combinations to move around Yimzo and control playback.</p></div>
      <Link to="/settings" className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs font-semibold text-zinc-400 hover:text-white"><ArrowLeft size={14}/>Back to Settings</Link>
    </header>
    <section className="rounded-2xl border border-[var(--yimzo-accent)]/20 bg-[var(--yimzo-accent)]/[0.06] p-4 sm:p-5">
      <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]"><Command size={18}/></span><div><h2 className="text-sm font-bold text-white">Shortcuts at a glance</h2><p className="mt-1 text-xs leading-5 text-zinc-400">Shortcuts are available when you are not typing in a text field. Some combinations may be reserved by your browser or operating system.</p></div></div>
    </section>
    <section className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-white">Find a shortcut</h2><p className="mt-1 text-xs text-zinc-500">Search by action, category or key.</p></div><div className="flex rounded-xl bg-white/[0.04] p-1" aria-label="Keyboard layout"><button type="button" onClick={()=>setPlatform('Windows / Linux')} aria-pressed={platform==='Windows / Linux'} className={'rounded-lg px-3 py-2 text-xs font-semibold '+(platform==='Windows / Linux'?'bg-[var(--yimzo-accent)] text-[#190d14]':'text-zinc-500 hover:text-white')}>Windows / Linux</button><button type="button" onClick={()=>setPlatform('Mac')} aria-pressed={platform==='Mac'} className={'rounded-lg px-3 py-2 text-xs font-semibold '+(platform==='Mac'?'bg-[var(--yimzo-accent)] text-[#190d14]':'text-zinc-500 hover:text-white')}>Mac</button></div></div>
      <label className="flex h-11 items-center gap-2 rounded-xl border border-white/[0.09] bg-[#0d0f11] px-3 focus-within:border-[var(--yimzo-accent)]"><Search size={15} className="shrink-0 text-zinc-500"/><span className="sr-only">Search shortcuts</span><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search shortcuts…" className="h-full min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-zinc-600"/>{query&&<button type="button" aria-label="Clear search" onClick={()=>setQuery('')} className="text-zinc-500 hover:text-white"><X size={15}/></button>}</label>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Shortcut categories">{categories.map(item=><button type="button" key={item} onClick={()=>setCategory(item)} aria-pressed={category===item} className={'rounded-full border px-3 py-2 text-[11px] font-semibold transition '+(category===item?'border-[var(--yimzo-accent)]/40 bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]':'border-white/[0.08] text-zinc-500 hover:text-white')}>{item}</button>)}</div>
    </section>
    <div className="flex flex-col gap-4">{groups.map(group=><section key={group.name} className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]"><div className="border-b border-white/[0.07] px-4 py-3 sm:px-5"><h2 className="text-sm font-bold text-white">{group.name}</h2></div><div className="divide-y divide-white/[0.05]">{group.items.map(item=><div key={item.action} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"><span className="text-xs text-zinc-300">{item.action}</span><div className="flex items-center gap-1.5">{(platform==='Mac'?item.mac:item.keys).map((key,index)=><Key key={index}>{key}</Key>)}</div></div>)}</div></section>)}
    {groups.length===0&&<div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] px-4 text-center"><Search size={22} className="mb-3 text-zinc-600"/><p className="text-sm font-semibold text-white">No shortcuts found</p><p className="mt-1 text-xs text-zinc-500">Try another search or choose a different category.</p><button type="button" onClick={()=>{setQuery('');setCategory('All shortcuts');}} className="mt-3 text-xs font-semibold text-[var(--yimzo-accent)] hover:underline">Clear filters</button></div>}</div>
    <p className="flex items-start gap-2 text-[11px] leading-5 text-zinc-600"><Info size={14} className="mt-0.5 shrink-0 text-[var(--yimzo-accent)]"/>This is the keyboard shortcut reference. Shortcut actions will be connected and verified during the functionality phase.</p>
  </main>;
}
