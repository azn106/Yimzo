import type { ReactNode } from 'react';
import { Check, Loader2, Pause, Play } from 'lucide-react';
import { CoverArt } from './CoverArt';
import { UiEqBars } from './DowntifyUi';

export interface TrackRowProps {
  as?: 'li' | 'div';
  index?: number;
  title: string;
  subtitle: ReactNode;
  cover?: string | null;
  album?: ReactNode;
  duration?: string;
  checked?: boolean;
  selectable?: boolean;
  onToggleSelect?: () => void;
  playable?: boolean;
  isCurrent?: boolean;
  isPlaying?: boolean;
  loading?: boolean;
  unavailable?: boolean;
  onPlay?: () => void;
  onOpenDetail?: () => void;
  leading?: ReactNode;
  showCover?: boolean;
  artworkTrailing?: ReactNode;
  titleBadges?: ReactNode;
  meta?: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
  actionsWidthClass?: string;
  className?: string;
}

/**
 * Exact TypeScript/TSX port of Downtify's selectable track row
 * (`SongPlayCell.vue` + `CoverArt.vue` + `TrackList.vue` / `LinkView.vue`).
 * Provides consistent 64px row rhythm, checkbox border, rank/play/eq hover cell,
 * 44px rounded-[8px] cover art, album column, tabular duration, meta & action slots.
 */
export function TrackRow({
  as = 'li',
  index,
  title,
  subtitle,
  cover,
  album,
  duration,
  checked = false,
  selectable = false,
  onToggleSelect,
  playable = false,
  isCurrent = false,
  isPlaying = false,
  loading = false,
  unavailable = false,
  onPlay,
  onOpenDetail,
  leading,
  showCover = true,
  artworkTrailing,
  titleBadges,
  meta,
  extra,
  actions,
  actionsWidthClass,
  className = '',
}: TrackRowProps) {
  const Tag = as;
  const hasLeadNumber = typeof index === 'number';
  const showPlayCell = hasLeadNumber || Boolean(leading) || playable;

  return (
    <Tag
      className={`group flex min-h-16 items-center gap-3 rounded-[12px] px-2 py-1.5 transition-colors sm:px-3 ${
        checked
          ? 'bg-[var(--yimzo-accent,#F472B6)]/[0.08]'
          : isCurrent
            ? 'bg-[var(--c-surface,#141518)]'
            : 'hover:bg-white/[0.04]'
      } ${className}`}
    >
      {selectable && (
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Select ${title}`}
          onClick={onToggleSelect}
          className={`flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border border-solid transition-colors ${
            checked
              ? 'border-[var(--yimzo-accent,#F472B6)] bg-[var(--yimzo-accent,#F472B6)] text-[#1a0d15]'
              : 'border-zinc-600 bg-white/[0.03] text-transparent hover:border-zinc-300'
          }`}
        >
          {checked && <Check size={12} strokeWidth={3} />}
        </button>
      )}

      {/* SongPlayCell */}
      {showPlayCell && (
        <div
          className={`flex shrink-0 items-center justify-center text-[13px] text-[var(--c-faint,#5d616a)] ${
            leading ? 'min-w-6' : 'w-6'
          } ${playable ? '' : 'max-sm:hidden'}`}
        >
          {isCurrent ? (
            <button
              type="button"
              onClick={onPlay}
              disabled={!onPlay || unavailable}
              aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
              className="grid size-7 place-items-center rounded-full hover:bg-white/10 disabled:opacity-50"
            >
              {isPlaying ? (
                <UiEqBars size={12} playing />
              ) : (
                <span className="group-hover:hidden">
                  <UiEqBars size={12} playing={false} />
                </span>
              )}
              {!isPlaying && onPlay && (
                <Play size={14} className="hidden fill-current text-[var(--yimzo-accent,#F472B6)] group-hover:block" />
              )}
            </button>
          ) : loading ? (
            <Loader2 size={14} className="animate-spin text-white" />
          ) : (
            <>
              <span className={`tabular-nums max-sm:hidden ${playable ? 'group-hover:hidden' : ''}`}>
                {leading ?? (hasLeadNumber ? index + 1 : '•')}
              </span>
              {playable && onPlay && !unavailable && (
                <button
                  type="button"
                  aria-label={`Play ${title}`}
                  onClick={onPlay}
                  className="text-white hover:text-[var(--yimzo-accent,#F472B6)] sm:hidden sm:group-hover:block"
                >
                  <Play size={14} className="ml-0.5 fill-current" />
                </button>
              )}
            </>
          )}
        </div>
      )}

      {showCover && (
        <button
          type="button"
          disabled={!onPlay || unavailable}
          onClick={onPlay}
          aria-label={onPlay ? `${isPlaying ? 'Pause' : 'Play'} ${title}` : title}
          className="group/cover relative shrink-0 disabled:cursor-default"
        >
          <CoverArt
            src={cover}
            alt={title}
            name={title}
            kind="song"
            roundedClass="rounded-[8px]"
            letterSize={16}
            iconSize={18}
            className="size-11"
          />
          {onPlay && !unavailable && (
            <span
              className={`absolute inset-0 flex items-center justify-center rounded-[8px] bg-black/55 transition-opacity ${
                isCurrent && isPlaying ? 'opacity-100' : 'opacity-0 group-hover/cover:opacity-100'
              }`}
            >
              {isCurrent && isPlaying ? (
                <Pause size={15} className="fill-current text-[var(--yimzo-accent,#F472B6)]" />
              ) : (
                <Play size={15} className="ml-0.5 fill-current text-white" />
              )}
            </span>
          )}
        </button>
      )}

      {artworkTrailing}

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          {onOpenDetail ? (
            <button
              type="button"
              onClick={onOpenDetail}
              title={title}
              className={`truncate text-left text-sm font-semibold hover:underline ${
                unavailable
                  ? 'italic text-zinc-500'
                  : isCurrent
                    ? 'text-[var(--yimzo-accent,#F472B6)]'
                    : 'text-[var(--c-text,#ecedef)]'
              }`}
            >
              {title}
            </button>
          ) : (
            <p
              title={title}
              className={`truncate text-sm font-semibold ${
                unavailable
                  ? 'italic text-zinc-500'
                  : isCurrent
                    ? 'text-[var(--yimzo-accent,#F472B6)]'
                    : 'text-[var(--c-text,#ecedef)]'
              }`}
            >
              {title}
            </p>
          )}
          {titleBadges}
        </div>
        <div className="truncate text-[13px] text-[var(--c-muted,#8b8f98)]">{subtitle}</div>
      </div>

      {album !== undefined && album !== null && album !== '' && (
        <div className="hidden w-[22%] shrink-0 truncate text-[13px] text-[var(--c-faint,#5d616a)] lg:block">
          {album}
        </div>
      )}

      {meta}
      {extra}

      {duration !== undefined && (
        <span className="tabular-nums hidden w-12 shrink-0 text-right text-[13px] text-[var(--c-faint,#5d616a)] sm:block">
          {duration}
        </span>
      )}

      {actions && (
        <div className={`flex shrink-0 items-center justify-end gap-1 ${actionsWidthClass ?? 'w-[104px] sm:w-28'}`}>
          {actions}
        </div>
      )}
    </Tag>
  );
}

export default TrackRow;
