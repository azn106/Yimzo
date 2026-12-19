import { useEffect, useMemo, useRef, useState } from 'react';
import { ListMusic, Music2, Pause, Play, SkipBack, SkipForward, Trash2, X, Shuffle, Repeat, Volume2, VolumeX, AlertCircle, ChevronDown, ChevronUp, FileText } from 'lucide-react';
import { usePlayback } from '../context/PlaybackContext';

function parseLyricLines(value: string) {
  return value.split(/\r?\n/).flatMap((rawLine) => {
    const timestamps = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
    const text = rawLine
      .replace(/\[(?:ar|ti|al|by|re|ve|length|offset):[^\]]*\]/gi, '')
      .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '')
      .replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '')
      .trim();
    if (!text) return [];
    if (!timestamps.length) return [{ time: null as number | null, text }];
    return timestamps.map((match) => ({
      time: Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number('0.' + match[3]) : 0),
      text,
    }));
  }).sort((a, b) => (a.time ?? Number.POSITIVE_INFINITY) - (b.time ?? Number.POSITIVE_INFINITY));
}
function timeLabel(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const minutes = Math.floor(value / 60);
  return minutes + ':' + String(Math.floor(value % 60)).padStart(2, '0');
}

export default function YimzoMiniPlayer() {
  const { currentSong, isPlaying, currentTime, duration, volume, isMuted, queue, queueIndex, isShuffle, repeatMode, togglePlay, previous, next, seek, setVolume, toggleMute, toggleShuffle, cycleRepeat, jumpToQueueIndex, removeFromQueue, moveQueueItem, clearQueue, toggleInstrumental, playbackError, resume } = usePlayback();
  const [queueOpen, setQueueOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lyrics, setLyrics] = useState<{ lrc: string | null; elrc: string | null } | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsError, setLyricsError] = useState('');
  const song = currentSong || queue[queueIndex] || queue[0] || null;
  const progress = duration > 0 ? Math.min(100, Math.max(0, currentTime / duration * 100)) : 0;
  const lyricLines = useMemo(() => parseLyricLines(lyrics?.lrc || lyrics?.elrc || ''), [lyrics]);
  const activeLyricIndex = useMemo(() => {
    let active = -1;
    lyricLines.forEach((line, index) => {
      if (line.time !== null && line.time <= currentTime) active = index;
    });
    return active;
  }, [currentTime, lyricLines]);
  const activeLyricRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!expanded || !lyricsOpen || activeLyricIndex < 0) return;
    activeLyricRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeLyricIndex, expanded, lyricsOpen]);

  useEffect(() => {
    if (!expanded || !lyricsOpen || !song) return;
    let active = true;
    setLyrics(null);
    setLyricsLoading(true);
    setLyricsError('');
    fetch('/api/songs/' + song.id + '/lyrics', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload?.message || payload?.error || `Lyrics request failed (HTTP ${response.status})`);
        return payload as { lrc?: string | null; elrc?: string | null };
      })
      .then((payload) => { if (active) setLyrics({ lrc: payload.lrc || null, elrc: payload.elrc || null }); })
      .catch((cause) => { if (active) setLyricsError(cause instanceof Error ? cause.message : 'Lyrics could not be loaded.'); })
      .finally(() => { if (active) setLyricsLoading(false); });
    return () => { active = false; };
  }, [expanded, lyricsOpen, song?.id]);

  useEffect(() => {
    if (!expanded && !queueOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setExpanded(false); setQueueOpen(false); setLyricsOpen(false); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, queueOpen]);

  useEffect(() => {
    const onPlaybackShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (event.code !== 'Space' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button' || target?.isContentEditable) return;
      if (!currentSong) return;
      event.preventDefault();
      togglePlay();
    };
    window.addEventListener('keydown', onPlaybackShortcut);
    return () => window.removeEventListener('keydown', onPlaybackShortcut);
  }, [currentSong, togglePlay]);

  if (!song) return null;

  return <>
    <div className="relative mx-2 mb-2 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#17191f]/95 shadow-2xl shadow-black/30 backdrop-blur-xl sm:mx-5 md:mx-6">
      {playbackError && <div role="alert" className="flex items-center justify-between gap-3 border-b border-rose-400/20 bg-rose-400/[0.08] px-3 py-2 text-[11px] text-rose-200"><span className="flex min-w-0 items-center gap-2"><AlertCircle className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{playbackError}</span></span><button type="button" onClick={resume} className="shrink-0 font-semibold underline underline-offset-2 hover:text-white">Retry</button></div>}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-white/[0.06]"><div className="h-full bg-[#1AD05C] transition-[width] duration-300" style={{ width: progress + '%' }} /></div>
      <div className="flex min-h-[68px] items-center gap-2 px-2.5 py-2 sm:gap-4 sm:px-4">
        <button type="button" onClick={() => setExpanded(true)} aria-label="Open now playing" className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]">
          {song.hasArtwork ? <img src={'/api/songs/' + song.id + '/artwork'} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center"><Music2 className="h-5 w-5 text-zinc-500" /></div>}
        </button>
        <button type="button" onClick={() => setExpanded(true)} className="min-w-0 flex-1 text-left">
          <p className="truncate text-xs font-bold text-white sm:text-sm">{song.title}</p>
          <p className="mt-0.5 truncate text-[10px] text-zinc-500 sm:text-xs">{song.artist}{song.album ? ' · ' + song.album : ''}</p>
        </button>
        <span className="hidden shrink-0 text-[10px] tabular-nums text-zinc-500 sm:block">{timeLabel(currentTime)} / {timeLabel(duration)}</span>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
          <button type="button" onClick={previous} aria-label="Previous track" title="Previous track" className="grid h-9 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"><SkipBack className="h-4 w-4" /></button>
          <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause' : 'Play'} className="grid h-10 w-10 place-items-center rounded-full bg-[#1AD05C] text-[#1a0d15] shadow-lg shadow-emerald-500/15 transition hover:brightness-110">{isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}</button>
          <button type="button" onClick={next} aria-label="Next track" title="Next track" className="grid h-9 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"><SkipForward className="h-4 w-4" /></button>
          <button type="button" onClick={() => setQueueOpen(true)} aria-label="Open playback queue" title="Playback queue" className="relative ml-1 grid h-9 w-9 place-items-center rounded-lg border border-white/[0.08] text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"><ListMusic className="h-4 w-4" />{queue.length > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#1AD05C] px-1 text-[9px] font-bold text-[#1a0d15]">{queue.length}</span>}</button>
        </div>
      </div>
      <input aria-label="Seek playback" type="range" min="0" max={duration || 100} step="0.5" value={Math.min(currentTime, duration || 100)} onChange={(event) => seek(Number(event.target.value))} className="absolute inset-x-0 bottom-0 h-1.5 w-full cursor-pointer appearance-none bg-white/10 opacity-100 accent-[#1AD05C] touch-pan-y" />
    </div>

    {expanded && <div className="fixed inset-0 z-[115] flex flex-col overflow-y-auto bg-[#0b0e12] text-white">
      <div className="flex items-center justify-between px-4 py-4 sm:px-8">
        <button type="button" onClick={() => setExpanded(false)} aria-label="Close now playing" className="rounded-full p-2 text-zinc-400 hover:bg-white/[0.07] hover:text-white"><ChevronDown className="h-6 w-6" /></button>
        <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Now playing</span>
        <button type="button" onClick={() => { setExpanded(false); setQueueOpen(true); }} aria-label="Open queue" className="rounded-full p-2 text-zinc-400 hover:bg-white/[0.07] hover:text-white"><ListMusic className="h-5 w-5" /></button>
      </div>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 pb-10">
        <div className="mx-auto aspect-square w-full max-w-[min(72vw,440px)] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] shadow-2xl shadow-black/40">
          {song.hasArtwork ? <img src={'/api/songs/' + song.id + '/artwork'} alt={song.title + ' artwork'} className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center"><Music2 className="h-24 w-24 text-zinc-600" /></div>}
        </div>
        <div className="mt-8 min-w-0"><p className="truncate text-2xl font-bold sm:text-3xl">{song.title}</p><p className="mt-2 truncate text-sm text-zinc-400">{song.artist}{song.album ? ' · ' + song.album : ''}</p></div>
        <div className="mt-8"><input aria-label="Seek playback" type="range" min="0" max={duration || 100} step="0.5" value={Math.min(currentTime, duration || 100)} onChange={(event) => seek(Number(event.target.value))} className="h-1.5 w-full cursor-pointer accent-[#1AD05C]" /><div className="mt-2 flex justify-between text-[11px] tabular-nums text-zinc-500"><span>{timeLabel(currentTime)}</span><span>{timeLabel(duration)}</span></div></div>
        <div className="mt-7 flex items-center justify-between">
          <button type="button" onClick={toggleShuffle} aria-label="Toggle shuffle" className={isShuffle ? 'rounded-full p-3 text-[#1AD05C]' : 'rounded-full p-3 text-zinc-500 hover:text-white'}><Shuffle className="h-5 w-5" /></button>
          <button type="button" onClick={previous} aria-label="Previous track" className="rounded-full p-3 text-zinc-200 hover:bg-white/[0.06]"><SkipBack className="h-7 w-7" /></button>
          <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} className="grid h-16 w-16 place-items-center rounded-full bg-[#1AD05C] text-[#07120b] shadow-lg shadow-emerald-500/20">{isPlaying ? <Pause className="h-7 w-7" /> : <Play className="ml-1 h-7 w-7" />}</button>
          <button type="button" onClick={next} aria-label="Next track" className="rounded-full p-3 text-zinc-200 hover:bg-white/[0.06]"><SkipForward className="h-7 w-7" /></button>
          <button type="button" onClick={cycleRepeat} aria-label={'Repeat ' + repeatMode} className={repeatMode !== 'off' ? 'rounded-full p-3 text-[#1AD05C]' : 'rounded-full p-3 text-zinc-500 hover:text-white'}><Repeat className="h-5 w-5" /><span className="block text-[9px]">{repeatMode === 'off' ? '' : repeatMode === 'one' ? '1' : 'ALL'}</span></button>
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          {song.hasInstrumental && <button type="button" onClick={toggleInstrumental} aria-pressed={song.variant === 'instrumental'} className={song.variant === 'instrumental' ? 'inline-flex items-center gap-2 rounded-xl bg-[#1AD05C]/10 px-3 py-2 text-xs font-semibold text-[#1AD05C]' : 'inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-zinc-400 hover:bg-white/[0.05] hover:text-white'}><Music2 className="h-4 w-4" />{song.variant === 'instrumental' ? 'Instrumental' : 'Original'}</button>}
          <button type="button" onClick={() => setLyricsOpen((open) => !open)} aria-expanded={lyricsOpen} className={lyricsOpen ? 'inline-flex items-center gap-2 rounded-xl bg-[#1AD05C]/10 px-3 py-2 text-xs font-semibold text-[#1AD05C]' : 'inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-zinc-400 hover:bg-white/[0.05] hover:text-white'}><FileText className="h-4 w-4" /> {lyricsOpen ? 'Hide lyrics' : 'Show lyrics'}</button>
          <button type="button" onClick={() => { setExpanded(false); setQueueOpen(true); }} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-zinc-400 hover:bg-white/[0.05] hover:text-white"><ListMusic className="h-4 w-4" /> Up next</button>
        </div>
        {lyricsOpen && <section aria-label="Song lyrics" className="mt-4 max-h-64 overflow-y-auto rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
          <div className="mb-3 flex items-center justify-between"><p className="text-xs font-bold text-white">Lyrics</p>{lyrics?.lrc && <span className="rounded-full bg-[#1AD05C]/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-[#1AD05C]">Timed lyrics</span>}</div>
          {lyricsLoading ? <p className="py-5 text-center text-xs text-zinc-500">Loading lyrics…</p> : lyricsError ? <p role="alert" className="py-3 text-xs text-rose-300">{lyricsError}</p> : (lyrics?.elrc || lyrics?.lrc) ? <div className="space-y-2 text-sm leading-6 text-zinc-300">{lyricLines.map((line, index) => <p key={index} ref={index === activeLyricIndex ? activeLyricRef : null} aria-current={index === activeLyricIndex ? 'true' : undefined} className={index === activeLyricIndex ? 'font-semibold text-[#1AD05C]' : 'text-zinc-400'}>{line.text}</p>)}</div> : <p className="py-5 text-center text-xs text-zinc-500">No lyrics are available for this song yet.</p>}
        </section>}
        <div className="mt-8 flex items-center gap-3 text-zinc-500"><button type="button" onClick={toggleMute} aria-label={isMuted ? 'Unmute' : 'Mute'} className="rounded-lg p-2 hover:bg-white/[0.06] hover:text-white">{isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button><input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={isMuted ? 0 : volume} onChange={(event) => setVolume(Number(event.target.value))} className="h-1 flex-1 cursor-pointer accent-[#1AD05C]" /><span className="w-8 text-right text-[10px] tabular-nums">{Math.round((isMuted ? 0 : volume) * 100)}%</span></div>
      </div>
    </div>}
    {queueOpen && <div className="fixed inset-0 z-[120] flex justify-end bg-black/65 backdrop-blur-sm">
      <button type="button" aria-label="Close playback queue" onClick={() => setQueueOpen(false)} className="absolute inset-0" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#121419] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4"><div><p className="text-sm font-bold text-white">Playback queue</p><p className="mt-1 text-[11px] text-zinc-500">{queue.length} tracks</p></div><div className="flex items-center gap-2">{queue.length > 0 && <button type="button" onClick={clearQueue} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-zinc-500 hover:bg-white/[0.06] hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" />Clear</button>}<button type="button" onClick={() => setQueueOpen(false)} aria-label="Close queue" className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4" /></button></div></div>
        <div className="flex-1 space-y-1 overflow-y-auto py-3">{queue.length === 0 ? <p className="py-12 text-center text-xs text-zinc-500">Your queue is empty.</p> : queue.map((track, index) => <div key={track.id + '-' + index} className={'flex items-center gap-3 rounded-xl px-2 py-2 ' + (index === queueIndex ? 'bg-[#1AD05C]/10 ring-1 ring-inset ring-[#1AD05C]/20' : 'hover:bg-white/[0.04]')}><button type="button" onClick={() => { jumpToQueueIndex(index); setQueueOpen(false); }} className="min-w-0 flex-1 text-left"><p className="truncate text-xs font-semibold text-zinc-100">{track.title}</p><p className="mt-0.5 truncate text-[10px] text-zinc-500">{track.artist}</p></button><div className="flex shrink-0 items-center gap-0.5"><div className="flex flex-col"><button type="button" disabled={index === 0} onClick={() => moveQueueItem(index, index - 1)} aria-label={'Move ' + track.title + ' up'} className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-20"><ChevronUp className="h-3.5 w-3.5" /></button><button type="button" disabled={index === queue.length - 1} onClick={() => moveQueueItem(index, index + 1)} aria-label={'Move ' + track.title + ' down'} className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-20"><ChevronDown className="h-3.5 w-3.5" /></button></div><button type="button" onClick={() => removeFromQueue(index)} aria-label={'Remove ' + track.title + ' from queue'} className="rounded-lg p-2 text-zinc-500 hover:bg-rose-400/10 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button></div></div>)}</div>
      </aside>
    </div>}
  </>;
}
