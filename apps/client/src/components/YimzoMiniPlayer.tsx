import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  FileText,
  ListMusic,
  Maximize2,
  Music2,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CoverArt, UiEqBars } from './downtify';
import { usePlayback } from '../context/PlaybackContext';

function parseLyricLines(value: string) {
  return value
    .split(/\r?\n/)
    .flatMap((rawLine) => {
      const timestamps = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
      const text = rawLine
        .replace(/\[(?:ar|ti|al|by|re|ve|length|offset):[^\]]*\]/gi, '')
        .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '')
        .replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '')
        .trim();
      if (!text) return [];
      if (!timestamps.length) return [{ time: null as number | null, text }];
      return timestamps.map((match) => ({
        time:
          Number(match[1]) * 60 +
          Number(match[2]) +
          (match[3] ? Number(`0.${match[3]}`) : 0),
        text,
      }));
    })
    .sort((a, b) => (a.time ?? Number.POSITIVE_INFINITY) - (b.time ?? Number.POSITIVE_INFINITY));
}

function timeLabel(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const minutes = Math.floor(value / 60);
  return `${minutes}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}

type NowPlayingPanelTab = 'artwork' | 'lyrics' | 'queue';

export default function YimzoMiniPlayer() {
  const {
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    queue,
    queueIndex,
    isShuffle,
    repeatMode,
    togglePlay,
    previous,
    next,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    jumpToQueueIndex,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
    toggleInstrumental,
    playbackError,
    resume,
  } = usePlayback();

  const [queueOpen, setQueueOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activePanel, setActivePanel] = useState<NowPlayingPanelTab>('lyrics');
  const [lyrics, setLyrics] = useState<{ lrc: string | null; elrc: string | null } | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsError, setLyricsError] = useState('');
  const activeLyricRef = useRef<HTMLParagraphElement>(null);

  const song = currentSong || queue[queueIndex] || queue[0] || null;
  const artworkSrc = song?.hasArtwork ? `/api/songs/${song.id}/artwork` : undefined;
  const progress = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const lyricLines = useMemo(
    () => parseLyricLines(lyrics?.lrc || lyrics?.elrc || ''),
    [lyrics],
  );

  const activeLyricIndex = useMemo(() => {
    let active = -1;
    lyricLines.forEach((line, index) => {
      if (line.time !== null && line.time <= currentTime) active = index;
    });
    return active;
  }, [currentTime, lyricLines]);

  useEffect(() => {
    if (!expanded || activePanel !== 'lyrics' || activeLyricIndex < 0) return;
    activeLyricRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeLyricIndex, expanded, activePanel]);

  useEffect(() => {
    if (!expanded || !song) return;
    let active = true;
    setLyrics(null);
    setLyricsLoading(true);
    setLyricsError('');
    fetch(`/api/songs/${song.id}/lyrics`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            payload?.message || payload?.error || `Lyrics request failed (HTTP ${response.status})`,
          );
        }
        return payload as { lrc?: string | null; elrc?: string | null };
      })
      .then((payload) => {
        if (active) setLyrics({ lrc: payload.lrc || null, elrc: payload.elrc || null });
      })
      .catch((cause) => {
        if (active) {
          setLyricsError(cause instanceof Error ? cause.message : 'Lyrics could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setLyricsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [expanded, song?.id]);

  // Close overlays on Esc + wire player keyboard shortcuts (Downtify shortcuts parity)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (expanded || queueOpen) {
          setExpanded(false);
          setQueueOpen(false);
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        target?.isContentEditable ||
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        tag === 'button' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      if (!currentSong) return;

      if (event.code === 'Space' && !event.repeat) {
        event.preventDefault();
        togglePlay();
      } else if (event.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (event.key.toLowerCase() === 's') {
        toggleShuffle();
      } else if (event.key.toLowerCase() === 'r') {
        cycleRepeat();
      } else if (event.key.toLowerCase() === 'l') {
        setActivePanel('lyrics');
        setExpanded(true);
      } else if (event.key.toLowerCase() === 'q') {
        setQueueOpen((prev) => !prev);
      } else if (event.key === 'ArrowRight') {
        seek(Math.min(duration || 0, currentTime + 5));
      } else if (event.key === 'ArrowLeft') {
        seek(Math.max(0, currentTime - 5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentSong,
    expanded,
    queueOpen,
    duration,
    currentTime,
    togglePlay,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    seek,
  ]);

  if (!song) return null;

  return (
    <>
      {/* Floating glass MiniPlayer capsule (matches Downtify MiniPlayer.vue) */}
      <div className="relative mx-2 mb-2 sm:mx-5 md:mx-6">
        <div className="relative overflow-hidden rounded-[16px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-glass)] shadow-[var(--sh-float)] backdrop-blur-xl md:rounded-[18px]">
          {playbackError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 border-b border-solid border-rose-400/20 bg-rose-400/[0.08] px-3 py-2 text-[11px] text-rose-200"
            >
              <span className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{playbackError}</span>
              </span>
              <button
                type="button"
                onClick={resume}
                className="shrink-0 font-semibold underline underline-offset-2 hover:text-white"
              >
                Retry
              </button>
            </div>
          )}

          {/* Hairline progress indicator on mobile; interactive seekbar below on desktop */}
          <div className="absolute inset-x-3 bottom-0 h-0.5 bg-white/[0.08] md:hidden">
            <div
              className="h-full origin-left bg-[#F472B6] transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex h-16 items-center gap-2 px-2.5 md:grid md:h-[76px] md:grid-cols-[1fr_auto_1fr] md:gap-4 md:px-4">
            {/* Track section */}
            <div className="flex min-w-0 flex-1 items-center gap-2 md:min-w-[200px]">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label="Open now playing"
                className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
              >
                <CoverArt
                  src={artworkSrc}
                  name={song.album || song.title}
                  alt={song.title}
                  kind="song"
                  roundedClass="rounded-[10px]"
                  letterSize={18}
                  iconSize={18}
                  className="size-11 shrink-0 md:size-[52px]"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">
                      {song.title}
                    </span>
                    {isPlaying && <UiEqBars size={10} className="hidden md:inline-flex" />}
                    {song.variant === 'instrumental' && (
                      <span className="hidden rounded-full bg-[#F472B6]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#F472B6] sm:inline">
                        Inst
                      </span>
                    )}
                  </span>
                  <span className="truncate text-xs text-[var(--c-muted,#8b8f98)]">
                    {[song.artist, song.album].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            </div>

            {/* Transport section */}
            <div className="flex shrink-0 items-center justify-center gap-0.5 md:gap-2">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                aria-pressed={isShuffle}
                className={`hidden size-9 items-center justify-center rounded-full transition hover:bg-white/[0.06] md:grid ${
                  isShuffle ? 'text-[#F472B6]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={previous}
                aria-label="Previous track"
                title="Previous track"
                className="grid size-9 place-items-center rounded-full text-zinc-300 transition hover:bg-white/[0.06] hover:text-white"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                title={isPlaying ? 'Pause' : 'Play'}
                className="grid size-11 place-items-center rounded-full bg-[#F472B6] text-[#180d14] shadow-lg shadow-pink-500/20 transition-transform duration-150 hover:scale-105 hover:brightness-110 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                )}
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next track"
                title="Next track"
                className="grid size-9 place-items-center rounded-full text-zinc-300 transition hover:bg-white/[0.06] hover:text-white"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat ${repeatMode}`}
                className={`relative hidden size-9 items-center justify-center rounded-full transition hover:bg-white/[0.06] md:grid ${
                  repeatMode !== 'off' ? 'text-[#F472B6]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Repeat className="h-4 w-4" />
                {repeatMode === 'one' && (
                  <span className="absolute -bottom-0.5 text-[8px] font-bold">1</span>
                )}
              </button>
            </div>

            {/* Utility section */}
            <div className="flex shrink-0 items-center justify-end gap-1 md:gap-1.5">
              <span className="tabular-nums mr-1 hidden text-[11px] text-[var(--c-faint,#5d616a)] lg:inline">
                {timeLabel(currentTime)} / {timeLabel(duration)}
              </span>

              {song.hasInstrumental && (
                <button
                  type="button"
                  onClick={toggleInstrumental}
                  aria-pressed={song.variant === 'instrumental'}
                  title={song.variant === 'instrumental' ? 'Switch to original mix' : 'Switch to instrumental'}
                  className={`hidden h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold transition md:inline-flex ${
                    song.variant === 'instrumental'
                      ? 'bg-[#F472B6]/15 text-[#F472B6]'
                      : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Music2 className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">
                    {song.variant === 'instrumental' ? 'Instrumental' : 'Original'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setActivePanel('lyrics');
                  setExpanded(true);
                }}
                aria-label="Lyrics"
                title="Lyrics (L)"
                className="hidden size-9 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/[0.06] hover:text-white md:grid"
              >
                <FileText className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setQueueOpen(true)}
                aria-label="Open playback queue"
                title="Playback queue (Q)"
                className="relative grid size-9 place-items-center rounded-full text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
              >
                <ListMusic className="h-4 w-4" />
                {queue.length > 0 && (
                  <span className="tabular-nums absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#F472B6] px-1 text-[9px] font-bold text-[#180d14]">
                    {queue.length}
                  </span>
                )}
              </button>

              <div className="hidden items-center gap-1.5 xl:flex">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                >
                  {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  aria-label="Volume"
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={isMuted ? 0 : volume}
                  onChange={(event) => setVolume(Number(event.target.value))}
                  className="h-1 w-20 cursor-pointer accent-[#F472B6]"
                />
              </div>

              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label="Expand now playing"
                title="Now playing"
                className="hidden size-9 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/[0.06] hover:text-white md:grid"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            role="slider"
            tabIndex={0}
            aria-label="Seek playback"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration || 100)}
            aria-valuenow={Math.round(Math.min(currentTime, duration || 100))}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (!rect.width || !duration) return;
              const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
              seek(ratio * duration);
            }}
            onKeyDown={(event) => {
              if (!duration) return;
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                seek(Math.min(duration, currentTime + 5));
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                seek(Math.max(0, currentTime - 5));
              }
            }}
            className="group/scrub absolute inset-x-4 bottom-0 hidden h-2 cursor-pointer items-end md:flex"
          >
            <div className="relative h-[2.5px] w-full rounded-full bg-white/10 transition-[height] duration-150 group-hover/scrub:h-1">
              <div
                className="relative h-full rounded-full bg-[#F472B6]"
                style={{ width: `${progress}%` }}
              >
                <span className="absolute -right-1.5 top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-[#F472B6] opacity-0 shadow transition-opacity group-hover/scrub:opacity-100" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Expanded Now Playing overlay (matches Downtify NowPlaying.vue) */}
      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Now playing"
          className="fixed inset-0 z-[115] flex flex-col overflow-hidden bg-[#07080b] text-white"
        >
          {/* Ambient blurred backdrop from album art or accent */}
          <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
            {artworkSrc ? (
              <img
                src={artworkSrc}
                alt=""
                className="size-full scale-110 object-cover opacity-25 blur-3xl saturate-150"
              />
            ) : (
              <div
                className="size-full opacity-40"
                style={{
                  background:
                    'radial-gradient(circle at 25% 25%, rgba(244,114,182,0.28), transparent 55%)',
                }}
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-[#07080b]/60 via-[#07080b]/75 to-[#07080b]" />
          </div>

          <header className="relative z-10 flex h-14 shrink-0 items-center justify-between px-4 sm:px-8">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Close now playing"
              className="flex size-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <ChevronDown className="h-5 w-5" />
            </button>

            <span className="eyebrow !text-white/60">Now playing</span>

            <div className="flex gap-1 rounded-[12px] bg-white/[0.08] p-1" role="tablist">
              {(
                [
                  { id: 'artwork', label: 'Stage', mobileOnly: true },
                  { id: 'lyrics', label: 'Lyrics', mobileOnly: false },
                  { id: 'queue', label: `Up next (${queue.length})`, mobileOnly: false },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={activePanel === item.id}
                  onClick={() => setActivePanel(item.id)}
                  className={`h-8 rounded-[9px] px-3 text-xs transition-colors ${
                    item.mobileOnly ? 'lg:hidden' : ''
                  } ${
                    activePanel === item.id
                      ? 'bg-white/15 font-semibold text-white'
                      : 'font-medium text-white/65 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </header>

          <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-6 px-5 pb-6 pt-2 lg:grid lg:grid-cols-[minmax(320px,460px)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:px-10">
            {/* Artwork + Track Metadata Stage */}
            <div
              className={`flex flex-col justify-center gap-5 ${
                activePanel !== 'artwork' ? 'max-lg:hidden' : ''
              }`}
            >
              <div className="mx-auto aspect-square w-full max-w-[min(72vw,420px)] lg:max-w-[440px]">
                <CoverArt
                  src={artworkSrc}
                  alt={`${song.title} artwork`}
                  name={song.album || song.title}
                  kind="song"
                  shadow
                  roundedClass="rounded-[20px]"
                  letterSize={120}
                  iconSize={64}
                  className={`size-full shadow-[0_24px_80px_rgba(0,0,0,0.65)] transition-transform duration-500 ${
                    isPlaying ? 'scale-100' : 'scale-[0.96]'
                  }`}
                />
              </div>

              <div className="mx-auto flex w-full max-w-[440px] flex-col gap-1">
                <p className="truncate text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  {song.title}
                </p>
                <p className="truncate text-sm text-white/70">
                  {song.artist}
                  {song.album ? ` · ${song.album}` : ''}
                </p>

                {song.hasInstrumental && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleInstrumental}
                      aria-pressed={song.variant === 'instrumental'}
                      className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                        song.variant === 'instrumental'
                          ? 'bg-[#F472B6] text-[#180d14]'
                          : 'border border-solid border-white/15 bg-white/[0.06] text-white/85 hover:bg-white/[0.12]'
                      }`}
                    >
                      <Music2 className="h-3.5 w-3.5" />
                      {song.variant === 'instrumental' ? 'Instrumental stem' : 'Original mix'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right Panel: Lyrics or Up Next */}
            <div
              className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-solid border-white/10 bg-white/[0.05] p-5 backdrop-blur-xl lg:h-[min(62dvh,540px)] ${
                activePanel === 'artwork' ? 'max-lg:hidden' : ''
              }`}
            >
              {activePanel === 'queue' ? (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="mb-3 flex items-center justify-between border-b border-solid border-white/10 pb-3">
                    <div>
                      <p className="text-sm font-semibold text-white">Up next</p>
                      <p className="text-xs text-white/55">{queue.length} tracks in queue</p>
                    </div>
                    {queue.length > 0 && (
                      <button
                        type="button"
                        onClick={clearQueue}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/65 hover:bg-white/10 hover:text-rose-300"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                    {queue.length === 0 ? (
                      <p className="py-12 text-center text-xs text-white/55">Your queue is empty.</p>
                    ) : (
                      queue.map((track, index) => {
                        const isItemCurrent = index === queueIndex;
                        return (
                          <div
                            key={`${track.id}-${index}`}
                            className={`flex h-14 items-center gap-3 rounded-[10px] px-2.5 ${
                              isItemCurrent ? 'bg-white/10' : 'hover:bg-white/[0.06]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => jumpToQueueIndex(index)}
                              className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            >
                              <CoverArt
                                src={track.hasArtwork ? `/api/songs/${track.id}/artwork` : undefined}
                                name={track.album || track.title}
                                kind="song"
                                roundedClass="rounded-[6px]"
                                letterSize={12}
                                iconSize={14}
                                className="size-10 shrink-0"
                              />
                              <span className="min-w-0 flex-1">
                                <span
                                  className={`block truncate text-sm font-semibold ${
                                    isItemCurrent ? 'text-[#F472B6]' : 'text-white'
                                  }`}
                                >
                                  {track.title}
                                </span>
                                <span className="block truncate text-xs text-white/55">
                                  {track.artist}
                                </span>
                              </span>
                            </button>
                            {isItemCurrent && <UiEqBars size={12} playing={isPlaying} />}
                            <button
                              type="button"
                              aria-label={`Remove ${track.title} from queue`}
                              onClick={() => removeFromQueue(index)}
                              className="grid size-8 shrink-0 place-items-center rounded-lg text-white/45 hover:bg-white/10 hover:text-rose-300"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="mb-3 flex items-center justify-between border-b border-solid border-white/10 pb-3">
                    <p className="text-sm font-semibold text-white">Lyrics</p>
                    {lyrics?.lrc && (
                      <span className="rounded-full bg-[#F472B6]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F472B6]">
                        Synced
                      </span>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                    {lyricsLoading ? (
                      <p className="py-12 text-center text-sm text-white/55">Loading lyrics…</p>
                    ) : lyricsError ? (
                      <p role="alert" className="py-6 text-sm text-rose-300">
                        {lyricsError}
                      </p>
                    ) : lyrics?.elrc || lyrics?.lrc ? (
                      <div className="space-y-3 text-base leading-relaxed sm:text-lg">
                        {lyricLines.map((line, index) => (
                          <p
                            key={index}
                            ref={index === activeLyricIndex ? activeLyricRef : null}
                            aria-current={index === activeLyricIndex ? 'true' : undefined}
                            className={`transition-colors duration-200 ${
                              index === activeLyricIndex
                                ? 'font-bold text-[#F472B6]'
                                : 'text-white/55'
                            }`}
                          >
                            {line.text}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="py-12 text-center text-sm text-white/55">
                        No lyrics are available for this song yet.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Transport Footer */}
          <footer className="relative z-10 mx-auto w-full max-w-[1400px] shrink-0 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 lg:px-10">
            <div className="flex items-center gap-3">
              <span className="tabular-nums w-12 text-xs text-white/65">
                {timeLabel(currentTime)}
              </span>
              <input
                aria-label="Seek playback"
                type="range"
                min="0"
                max={duration || 100}
                step="0.5"
                value={Math.min(currentTime, duration || 100)}
                onChange={(event) => seek(Number(event.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-[#F472B6]"
              />
              <span className="tabular-nums w-12 text-right text-xs text-white/65">
                {timeLabel(duration)}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between gap-4">
              <div className="hidden flex-1 items-center gap-2 lg:flex">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"
                >
                  {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  aria-label="Volume"
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={isMuted ? 0 : volume}
                  onChange={(event) => setVolume(Number(event.target.value))}
                  className="h-1 w-28 cursor-pointer accent-[#F472B6]"
                />
              </div>

              <div className="flex flex-1 items-center justify-between lg:flex-none lg:justify-center lg:gap-7">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label="Toggle shuffle"
                  aria-pressed={isShuffle}
                  className={`rounded-full p-2.5 transition ${
                    isShuffle ? 'text-[#F472B6]' : 'text-white/55 hover:text-white'
                  }`}
                >
                  <Shuffle className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={previous}
                  aria-label="Previous track"
                  className="rounded-full p-2.5 text-white/85 hover:bg-white/10"
                >
                  <SkipBack className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="grid size-16 place-items-center rounded-full bg-[#F472B6] text-[#180d14] shadow-xl shadow-pink-500/25 transition hover:scale-105"
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" />
                  ) : (
                    <Play className="ml-1 h-7 w-7 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={next}
                  aria-label="Next track"
                  className="rounded-full p-2.5 text-white/85 hover:bg-white/10"
                >
                  <SkipForward className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={cycleRepeat}
                  aria-label={`Repeat ${repeatMode}`}
                  className={`relative rounded-full p-2.5 transition ${
                    repeatMode !== 'off' ? 'text-[#F472B6]' : 'text-white/55 hover:text-white'
                  }`}
                >
                  <Repeat className="h-5 w-5" />
                  {repeatMode === 'one' && (
                    <span className="absolute bottom-1 right-1 text-[9px] font-bold">1</span>
                  )}
                </button>
              </div>

              <div className="hidden flex-1 justify-end lg:flex">
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    setQueueOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-solid border-white/15 px-3.5 py-2 text-xs font-semibold text-white/80 hover:bg-white/10"
                >
                  <ListMusic className="h-4 w-4" /> Queue ({queue.length})
                </button>
              </div>
            </div>
          </footer>
        </div>
      )}

      {/* Queue Drawer */}
      {queueOpen && (
        <div className="fixed inset-0 z-[120] flex justify-end bg-black/65 backdrop-blur-sm">
          <button
            type="button"
            aria-label="Close playback queue"
            onClick={() => setQueueOpen(false)}
            className="absolute inset-0"
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-solid border-white/10 bg-[#121419] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-solid border-white/[0.08] pb-4">
              <div>
                <p className="text-sm font-bold text-white">Playback queue</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">{queue.length} tracks</p>
              </div>
              <div className="flex items-center gap-2">
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={clearQueue}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-zinc-500 hover:bg-white/[0.06] hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQueueOpen(false)}
                  aria-label="Close queue"
                  className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto py-3">
              {queue.length === 0 ? (
                <p className="py-12 text-center text-xs text-zinc-500">Your queue is empty.</p>
              ) : (
                queue.map((track, index) => (
                  <div
                    key={`${track.id}-${index}`}
                    className={`flex items-center gap-3 rounded-[10px] px-2 py-2 ${
                      index === queueIndex
                        ? 'bg-[#F472B6]/10 ring-1 ring-inset ring-[#F472B6]/25'
                        : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <CoverArt
                      src={track.hasArtwork ? `/api/songs/${track.id}/artwork` : undefined}
                      name={track.album || track.title}
                      kind="song"
                      roundedClass="rounded-[6px]"
                      letterSize={12}
                      iconSize={14}
                      className="size-10 shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        jumpToQueueIndex(index);
                        setQueueOpen(false);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p
                        className={`truncate text-xs font-semibold ${
                          index === queueIndex ? 'text-[#F472B6]' : 'text-zinc-100'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-zinc-500">{track.artist}</p>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <div className="flex flex-col">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveQueueItem(index, index - 1)}
                          aria-label={`Move ${track.title} up`}
                          className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-20"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === queue.length - 1}
                          onClick={() => moveQueueItem(index, index + 1)}
                          aria-label={`Move ${track.title} down`}
                          className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-20"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromQueue(index)}
                        aria-label={`Remove ${track.title} from queue`}
                        className="rounded-lg p-2 text-zinc-500 hover:bg-rose-400/10 hover:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
