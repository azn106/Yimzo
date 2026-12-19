import { useState } from 'react';
import { ListMusic, Music2, Pause, Play, SkipBack, SkipForward, Trash2, X } from 'lucide-react';
import { usePlayback } from '../context/PlaybackContext';

function timeLabel(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const minutes = Math.floor(value / 60);
  return minutes + ':' + String(Math.floor(value % 60)).padStart(2, '0');
}

export default function YimzoMiniPlayer() {
  const { currentSong, isPlaying, currentTime, duration, queue, queueIndex, togglePlay, previous, next, seek, jumpToQueueIndex, removeFromQueue, clearQueue } = usePlayback();
  const [queueOpen, setQueueOpen] = useState(false);
  const song = currentSong || queue[queueIndex] || queue[0] || null;
  if (!song) return null;
  const progress = duration > 0 ? Math.min(100, Math.max(0, currentTime / duration * 100)) : 0;

  return <>
    <div className="relative mx-2 mb-2 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#17191f]/95 shadow-2xl shadow-black/30 backdrop-blur-xl sm:mx-5 md:mx-6">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-white/[0.06]"><div className="h-full bg-[#1AD05C] transition-[width] duration-300" style={{ width: progress + '%' }} /></div>
      <div className="flex min-h-[68px] items-center gap-2 px-2.5 py-2 sm:gap-4 sm:px-4">
        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]">
          {song.hasArtwork ? <img src={'/api/songs/' + song.id + '/artwork'} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center"><Music2 className="h-5 w-5 text-zinc-500" /></div>}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-white sm:text-sm">{song.title}</p>
          <p className="mt-0.5 truncate text-[10px] text-zinc-500 sm:text-xs">{song.artist}{song.album ? ' · ' + song.album : ''}</p>
        </div>
        <span className="hidden shrink-0 text-[10px] tabular-nums text-zinc-500 sm:block">{timeLabel(currentTime)} / {timeLabel(duration)}</span>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
          <button type="button" onClick={previous} aria-label="Previous track" title="Previous track" className="grid h-9 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"><SkipBack className="h-4 w-4" /></button>
          <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause' : 'Play'} className="grid h-10 w-10 place-items-center rounded-full bg-[#1AD05C] text-[#1a0d15] shadow-lg shadow-emerald-500/15 transition hover:brightness-110">{isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}</button>
          <button type="button" onClick={next} aria-label="Next track" title="Next track" className="grid h-9 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"><SkipForward className="h-4 w-4" /></button>
          <button type="button" onClick={() => setQueueOpen(true)} aria-label="Open playback queue" title="Playback queue" className="relative ml-1 grid h-9 w-9 place-items-center rounded-lg border border-white/[0.08] text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"><ListMusic className="h-4 w-4" />{queue.length > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#1AD05C] px-1 text-[9px] font-bold text-[#1a0d15]">{queue.length}</span>}</button>
        </div>
      </div>
      <input aria-label="Seek playback" type="range" min="0" max={duration || 100} step="0.5" value={Math.min(currentTime, duration || 100)} onChange={(event) => seek(Number(event.target.value))} className="absolute inset-x-0 bottom-0 h-1 w-full cursor-pointer appearance-none bg-transparent opacity-0 transition-opacity hover:opacity-100 focus:opacity-100 accent-[#1AD05C]" />
    </div>
    {queueOpen && <div className="fixed inset-0 z-[120] flex justify-end bg-black/65 backdrop-blur-sm">
      <button type="button" aria-label="Close playback queue" onClick={() => setQueueOpen(false)} className="absolute inset-0" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#121419] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4"><div><p className="text-sm font-bold text-white">Playback queue</p><p className="mt-1 text-[11px] text-zinc-500">{queue.length} tracks</p></div><div className="flex items-center gap-2">{queue.length > 0 && <button type="button" onClick={clearQueue} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-zinc-500 hover:bg-white/[0.06] hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" />Clear</button>}<button type="button" onClick={() => setQueueOpen(false)} aria-label="Close queue" className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4" /></button></div></div>
        <div className="flex-1 space-y-1 overflow-y-auto py-3">{queue.length === 0 ? <p className="py-12 text-center text-xs text-zinc-500">Your queue is empty.</p> : queue.map((track, index) => <div key={track.id + '-' + index} className={'flex items-center gap-3 rounded-xl px-2 py-2 ' + (index === queueIndex ? 'bg-[#1AD05C]/10 ring-1 ring-inset ring-[#1AD05C]/20' : 'hover:bg-white/[0.04]')}><button type="button" onClick={() => { jumpToQueueIndex(index); setQueueOpen(false); }} className="min-w-0 flex-1 text-left"><p className="truncate text-xs font-semibold text-zinc-100">{track.title}</p><p className="mt-0.5 truncate text-[10px] text-zinc-500">{track.artist}</p></button><button type="button" onClick={() => removeFromQueue(index)} aria-label={'Remove ' + track.title + ' from queue'} className="rounded-lg p-2 text-zinc-500 hover:bg-rose-400/10 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button></div>)}</div>
      </aside>
    </div>}
  </>;
}
