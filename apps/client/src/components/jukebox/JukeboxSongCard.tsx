import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, MoreVertical, Heart, ListMusic, RefreshCw, Mic, Trash2 } from 'lucide-react';
import LyricBadges from '../LyricBadges';
import { useSongReplacement } from '../../context/ReplacementContext';
import ReplacementBadge from './ReplacementBadge';
import { TrackRow } from '../downtify';

type JukeboxSongCardProps = {
  song: any;
  index?: number;
  isCurrent?: boolean;
  isPlaying?: boolean;
  selectable?: boolean;
  checked?: boolean;
  onToggleSelect?: () => void;
  onPlay?: () => void;
  onOpenLyrics?: (format: 'lrc' | 'elrc') => void;
  /** Standard Jukebox Library actions & Yimzo stem/lyric extensions. */
  onAddToQueue?: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onAddToPlaylist?: () => void;
  onReplaceAudio?: () => void;
  onReplaceInstrumental?: () => void;
  onDeleteSong?: () => void;
  onOpenDetail?: () => void;
  children?: React.ReactNode;
  className?: string;
  showAlbum?: boolean;
  showDuration?: boolean;
  unavailable?: boolean;
  leading?: React.ReactNode;
  artworkTrailing?: React.ReactNode;
  artistContent?: React.ReactNode;
  albumContent?: React.ReactNode;
};

/**
 * Song row backed by official Downtify TrackRow (`SongPlayCell` + 44px `CoverArt`),
 * preserving all Yimzo lyrics, vocal/instrumental replacement, and library actions.
 */
export default function JukeboxSongCard({
  song,
  index,
  isCurrent = false,
  isPlaying = false,
  selectable = false,
  checked = false,
  onToggleSelect,
  onPlay,
  onOpenLyrics,
  onAddToQueue,
  isFavorite = false,
  onToggleFavorite,
  onAddToPlaylist,
  onReplaceAudio,
  onReplaceInstrumental,
  onDeleteSong,
  onOpenDetail,
  children,
  className = '',
  showAlbum = true,
  showDuration = true,
  unavailable = false,
  leading,
  artworkTrailing,
  artistContent,
  albumContent,
}: JukeboxSongCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const { audioJob, instrumentalJob } = useSongReplacement(song?.id);

  useEffect(() => {
    if (!menuOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuButtonRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-song-card-menu]')) return;
      setMenuOpen(false);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const title = song?.title || 'Unknown track';
  const artist = song?.artist || 'Unknown Artist';
  const duration = Number(song?.duration || 0);
  const formattedDuration =
    duration > 0
      ? `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`
      : '--:--';
  const artworkSrc =
    song?.artworkUrl || (song?.hasArtwork && song?.id ? `/api/songs/${song.id}/artwork` : null);
  const hasLibraryActions = Boolean(
    onToggleFavorite || onAddToPlaylist || onReplaceAudio || onReplaceInstrumental || onDeleteSong,
  );

  const runAction = (action?: () => void) => {
    setMenuOpen(false);
    action?.();
  };

  const titleBadges = (
    <>
      {!unavailable && (song?.hasLrc || song?.hasElrc) && (
        <LyricBadges hasLrc={song.hasLrc} hasElrc={song.hasElrc} onOpenLyrics={onOpenLyrics} />
      )}
      {audioJob && <ReplacementBadge job={audioJob} />}
      {instrumentalJob && <ReplacementBadge job={instrumentalJob} />}
      {unavailable && (
        <span className="shrink-0 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
          Unavailable
        </span>
      )}
    </>
  );

  const actionControls = (
    <>
      {onAddToQueue && (
        <button
          type="button"
          onClick={onAddToQueue}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          title={`Add ${title} to queue`}
          aria-label={`Add ${title} to queue`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
      {hasLibraryActions && (
        <div className="relative shrink-0">
          <button
            type="button"
            ref={menuButtonRef}
            onClick={(event) => {
              event.stopPropagation();
              const nextOpen = !menuOpen;
              if (nextOpen) {
                const rect = menuButtonRef.current?.getBoundingClientRect();
                if (rect) {
                  const menuHeight = Math.min(240, window.innerHeight * 0.8);
                  const top =
                    rect.bottom + 6 + menuHeight <= window.innerHeight - 8
                      ? rect.bottom + 6
                      : Math.max(8, rect.top - menuHeight - 6);
                  const right = Math.min(window.innerWidth - 8, rect.right);
                  setMenuPosition({ top, left: Math.max(8, right - 208) });
                }
              }
              setMenuOpen(nextOpen);
            }}
            className={`rounded-full p-2 transition-colors ${
              menuOpen
                ? 'bg-white/15 text-[var(--yimzo-accent,#F472B6)]'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
            title="More options"
            aria-label={`More options for ${title}`}
            aria-expanded={menuOpen}
          >
            <MoreVertical className="h-4 w-4" />
          </button>
          {menuOpen &&
            menuPosition &&
            createPortal(
              <div
                style={{
                  position: 'fixed',
                  top: menuPosition.top,
                  left: menuPosition.left,
                  width: 208,
                  maxHeight: '80vh',
                  overflowY: 'auto',
                }}
                data-song-card-menu
                className="z-[9999] rounded-xl border border-solid border-white/10 bg-[#171926] p-1.5 text-left shadow-2xl backdrop-blur-xl"
                onClick={(event) => event.stopPropagation()}
              >
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => runAction(onToggleFavorite)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Heart
                      className={`h-4 w-4 ${
                        isFavorite ? 'fill-[var(--yimzo-accent,#F472B6)] text-[var(--yimzo-accent,#F472B6)]' : 'text-zinc-400'
                      }`}
                    />
                    <span>{isFavorite ? 'Remove from Favourites' : 'Add to Favourites'}</span>
                  </button>
                )}
                {onAddToPlaylist && (
                  <button
                    type="button"
                    onClick={() => runAction(onAddToPlaylist)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <ListMusic className="h-4 w-4 text-zinc-400" />
                    <span>Add to Playlist</span>
                  </button>
                )}
                {onReplaceAudio && (
                  <button
                    type="button"
                    onClick={() => runAction(onReplaceAudio)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <RefreshCw className="h-4 w-4 text-zinc-400" />
                    <span>Replace Audio</span>
                  </button>
                )}
                {onReplaceInstrumental && (
                  <button
                    type="button"
                    onClick={() => runAction(onReplaceInstrumental)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Mic className="h-4 w-4 text-zinc-400" />
                    <span>Replace Instrumental</span>
                  </button>
                )}
                {onDeleteSong && (
                  <>
                    <div className="my-1 border-t border-solid border-white/5" />
                    <button
                      type="button"
                      onClick={() => runAction(onDeleteSong)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="h-4 w-4 text-red-400" />
                      <span>Delete Song</span>
                    </button>
                  </>
                )}
              </div>,
              document.body,
            )}
        </div>
      )}
      {children}
    </>
  );

  return (
    <TrackRow
      as="div"
      index={index}
      title={title}
      subtitle={artistContent ?? artist}
      cover={artworkSrc}
      album={showAlbum && song?.album ? (albumContent ?? song.album) : undefined}
      duration={showDuration ? formattedDuration : undefined}
      selectable={selectable}
      checked={checked}
      onToggleSelect={onToggleSelect}
      playable={Boolean(onPlay && !unavailable)}
      isCurrent={isCurrent}
      isPlaying={isPlaying}
      unavailable={unavailable}
      onPlay={onPlay}
      onOpenDetail={onOpenDetail}
      leading={leading}
      artworkTrailing={artworkTrailing}
      titleBadges={titleBadges}
      actions={hasLibraryActions || onAddToQueue || children ? actionControls : undefined}
      actionsWidthClass="w-auto"
      className={className}
    />
  );
}
