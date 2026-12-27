import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { CoverArt, type CoverArtKind } from './CoverArt';
import { UiEqBars } from './DowntifyUi';

export interface MediaRowProps {
  to?: string;
  onOpen?: () => void;
  title: string;
  subtitle?: string;
  aside?: string;
  name?: string;
  cover?: string | null;
  fallback?: string | null;
  covers?: Array<string | null | undefined>;
  kind?: CoverArtKind;
  round?: boolean;
  symbol?: boolean;
  playing?: boolean;
  playable?: boolean;
  onPlay?: () => void;
  meta?: ReactNode;
  actions?: ReactNode;
  imageError?: boolean;
  onImageError?: () => void;
  className?: string;
}

/**
 * Exact TypeScript/TSX port of official Downtify `components/library/MediaRow.vue`.
 */
export function MediaRow({
  to,
  onOpen,
  title,
  subtitle = '',
  aside,
  name,
  cover,
  fallback,
  covers,
  kind = 'album',
  round = false,
  symbol = false,
  playing = false,
  playable = false,
  onPlay,
  meta,
  actions,
  imageError,
  onImageError,
  className = '',
}: MediaRowProps) {
  const lead = (
    <>
      <CoverArt
        src={cover}
        fallback={fallback}
        covers={covers}
        name={name || title}
        alt={title}
        kind={kind}
        round={round}
        symbol={symbol}
        roundedClass="rounded-[8px]"
        letterSize={20}
        iconSize={20}
        externalError={imageError}
        onImageError={onImageError}
        className="size-[52px]"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] font-semibold text-[var(--c-text,#ecedef)]">
            {title}
          </span>
          {playing && <UiEqBars size={10} />}
        </span>
        {subtitle && (
          <span className="truncate text-[13px] text-[var(--c-muted,#8b8f98)]">
            {subtitle}
          </span>
        )}
      </span>
    </>
  );

  return (
    <div
      className={`group flex h-[72px] items-center gap-4 rounded-[12px] px-3 transition-colors hover:bg-[var(--c-surface,#141518)] ${className}`}
    >
      {to ? (
        <Link to={to} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-4">
          {lead}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-4 text-left focus-visible:outline-none"
        >
          {lead}
        </button>
      )}

      {meta && <div className="hidden min-w-0 items-center gap-2 md:flex">{meta}</div>}

      {aside && (
        <span className="tabular hidden w-24 text-right text-[13px] text-[var(--c-muted,#8b8f98)] sm:block">
          {aside}
        </span>
      )}

      <div className="flex shrink-0 items-center gap-1">
        {actions}
        {playable && onPlay && (
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${title}`}
            className="flex size-8 items-center justify-center rounded-full text-[var(--c-text-3,#b5b8bf)] opacity-100 transition-opacity hover:bg-white/10 hover:text-white lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
          >
            <Play size={14} className="ml-0.5 fill-current" />
          </button>
        )}
      </div>
    </div>
  );
}

export default MediaRow;
