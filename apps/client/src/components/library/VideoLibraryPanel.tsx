import { useEffect, useMemo, useState } from 'react';
import { Clapperboard, Play, Search, Shuffle, X, Clock3, Film } from 'lucide-react';

type LibraryVideo = {
  songId: number;
  title: string;
  artist: string;
  album?: string | null;
  duration?: number;
  artworkUrl?: string | null;
  fileUrl: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
};

async function loadVideos(): Promise<LibraryVideo[]> {
  const response = await fetch('/api/library/videos', { credentials: 'include', headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || 'Video library could not be loaded.');
  return Array.isArray(payload?.videos) ? payload.videos : [];
}

function durationLabel(value?: number): string {
  if (!value || !Number.isFinite(value)) return '—';
  const seconds = Math.floor(value);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  return bytes >= 1024 * 1024 * 1024
    ? (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB'
    : (bytes / (1024 * 1024)).toFixed(0) + ' MB';
}

export default function VideoLibraryPanel({ refreshToken = 0 }: { refreshToken?: number }) {
  const [videos, setVideos] = useState<LibraryVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name' | 'artist'>('recent');
  const [active, setActive] = useState<LibraryVideo | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void loadVideos()
      .then(items => { if (!cancelled) setVideos(items); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Video library could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refreshToken]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...videos]
      .filter(video => !needle || [video.title, video.artist, video.album].some(value => String(value || '').toLowerCase().includes(needle)))
      .sort((left, right) => sort === 'name'
        ? left.title.localeCompare(right.title)
        : sort === 'artist'
          ? left.artist.localeCompare(right.artist) || left.title.localeCompare(right.title)
          : right.modifiedAt.localeCompare(left.modifiedAt));
  }, [videos, query, sort]);

  const playNext = () => {
    if (!active) return;
    const index = filtered.findIndex(video => video.songId === active.songId);
    setActive(index >= 0 && index + 1 < filtered.length ? filtered[index + 1] : null);
  };

  return <div className="flex flex-col gap-6">
    {error && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] px-4 py-3 text-xs text-rose-300">{error}</p>}
    {loading ? <div className="grid min-h-64 place-items-center rounded-2xl border border-white/[0.08] bg-[#141619] text-xs text-zinc-500">Loading saved videos…</div>
      : videos.length === 0 ? <section className="relative isolate flex min-h-[300px] flex-col justify-end overflow-hidden rounded-2xl border border-white/[0.08] bg-[#17191d] p-6 sm:min-h-[360px] sm:p-8"><div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_85%_20%,rgba(244,114,182,.16),transparent_48%),linear-gradient(100deg,rgba(0,0,0,.72),transparent)]"/><Clapperboard className="mb-auto h-8 w-8 text-[var(--yimzo-accent)]"/><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Your collection</p><h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">No saved music videos</h2><p className="mt-2 max-w-xl text-sm text-zinc-400">Videos named alongside a song as “-video” (MP4, MKV, WebM or MOV) appear here automatically. Files remain in their registered music library.</p></section>
      : <>
        {filtered.length > 0 && <section className="relative isolate flex min-h-[260px] flex-col justify-end overflow-hidden rounded-2xl border border-white/[0.08] bg-[#17191d] p-6 sm:min-h-[340px] sm:p-8">
          {filtered[0].artworkUrl && <img src={filtered[0].artworkUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-30 blur-sm"/>}
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/90 via-black/65 to-black/20"/>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--yimzo-accent)]">Latest saved video</p>
          <h2 className="mt-2 max-w-2xl text-2xl font-bold text-white sm:text-4xl">{filtered[0].title}</h2>
          <p className="mt-2 text-sm text-zinc-300">{filtered[0].artist}{filtered[0].album ? ' · ' + filtered[0].album : ''}</p>
          <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => setActive(filtered[0])} className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--yimzo-accent)] px-5 text-xs font-bold text-[#180d14]"><Play size={14} fill="currentColor"/>Play</button><button type="button" onClick={() => setActive(filtered[Math.floor(Math.random() * filtered.length)])} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/20 bg-black/30 px-5 text-xs font-semibold text-white"><Shuffle size={14}/>Shuffle all</button></div>
        </section>}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-xl border border-white/[0.09] bg-[#141619] px-3 sm:max-w-xs"><Search size={15} className="text-zinc-500"/><input aria-label="Filter videos" value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter videos…" className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-zinc-600"/></label>
          <select aria-label="Sort videos" value={sort} onChange={event => setSort(event.target.value as typeof sort)} className="h-10 rounded-xl border border-white/[0.09] bg-[#141619] px-3 text-xs text-zinc-300"><option value="recent">Recently added</option><option value="name">Name</option><option value="artist">Artist</option></select>
          <span className="ml-auto text-xs text-zinc-500">{filtered.length} videos</span>
        </div>
        {filtered.length === 0 ? <div className="rounded-2xl border border-dashed border-white/[0.1] px-6 py-16 text-center text-xs text-zinc-500">No videos match this filter.</div> : <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {filtered.map(video => <article key={video.songId} className="group min-w-0">
            <button type="button" onClick={() => setActive(video)} className="relative block w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#1b1d22] text-left">
              <div className="aspect-video">{video.artworkUrl ? <img src={video.artworkUrl} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center"><Film className="h-9 w-9 text-zinc-600"/></div>}</div>
              <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-1 text-[10px] tabular-nums text-white">{'Song ' + durationLabel(video.duration)}</span>
              <span className="absolute inset-0 grid place-items-center bg-black/0 transition-colors group-hover:bg-black/35"><span className="grid size-11 scale-90 place-items-center rounded-full bg-[var(--yimzo-accent)] text-[#180d14] opacity-0 transition-all group-hover:scale-100 group-hover:opacity-100"><Play size={17} fill="currentColor"/></span></span>
            </button>
            <div className="mt-2 min-w-0"><p className="truncate text-sm font-semibold text-zinc-200">{video.title}</p><p className="mt-0.5 truncate text-xs text-zinc-500">{video.artist}</p><p className="mt-1 flex items-center gap-1 text-[10px] text-zinc-600"><Clock3 size={10}/>{sizeLabel(video.sizeBytes)}</p></div>
          </article>)}
        </section>}
      </>}
    {active && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 p-3 sm:p-8" role="dialog" aria-modal="true" aria-label={'Playing ' + active.title}>
      <div className="flex max-h-full w-full max-w-6xl flex-col gap-3">
        <div className="flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-white">{active.title}</p><p className="truncate text-xs text-zinc-400">{active.artist}</p></div><button type="button" onClick={() => setActive(null)} aria-label="Close video" className="grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"><X size={18}/></button></div>
        <video key={active.songId} src={active.fileUrl} controls autoPlay playsInline onEnded={playNext} className="max-h-[78vh] w-full rounded-xl bg-black"/>
        <p className="text-center text-[11px] text-zinc-500">Saved in your registered library · {sizeLabel(active.sizeBytes)}</p>
      </div>
    </div>}
  </div>;
}
