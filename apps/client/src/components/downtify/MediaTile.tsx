import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { CoverArt, type CoverArtKind } from './CoverArt';
import { UiEqBars } from './DowntifyUi';

export interface MediaTileProps {
  to?: string;
  onOpen?: () => void;
  title: string;
  subtitle?: string;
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
  badge?: ReactNode;
  overlay?: ReactNode;
  imageError?: boolean;
  onImageError?: () => void;
  className?: string;
}

/**
 * Exact TypeScript/TSX port of official Downtify `components/library/MediaTile.vue`.
 * Uses the shared `.tile` lift-on-hover and `.tile-play` rising pink play button.
 */
export function MediaTile({
  to,
  onOpen,
  title,
  subtitle = '',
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
  badge,
  overlay,
  imageError,
  onImageError,
  className = '',
}: MediaTileProps) {
  const coverNode = (
    <CoverArt
      src={cover}
      fallback={fallback}
      covers={covers}
      name={name || title}
      alt={title}
      kind={kind}
      round={round}
      symbol={symbol}
      shadow
      letterSize={round ? 40 : 56}
      externalError={imageError}
      onImageError={onImageError}
      className="aspect-square w-full"
    >
      {playing && (
        <span className="absolute left-2.5 top-2.5 flex h-6 items-center gap-1.5 rounded-full bg-black/55 px-2 text-[11px] font-semibold text-white backdrop-blur">
          <UiEqBars size={10} />
          Playing
        </span>
      )}
      {badge}
    </CoverArt>
  );

  const labelNode = (
    <>
      <span className="w-full truncate text-sm font-semibold text-[var(--c-text,#ecedef)]">
        {title}
      </span>
      {subtitle && (
        <span className="w-full truncate text-[13px] text-[var(--c-muted,#8b8f98)]">
          {subtitle}
        </span>
      )}
    </>
  );

  return (
    <article className={`tile group relative flex min-w-0 flex-col gap-2.5 ${className}`}>
      {to ? (
        <Link to={to} onClick={onOpen} className="relative block" aria-label={title}>
          {coverNode}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          aria-label={title}
          className="relative block w-full text-left focus-visible:outline-none"
        >
          {coverNode}
        </button>
      )}

      {playable && onPlay && (
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play ${title}`}
          className={`tile-play absolute flex size-11 items-center justify-center rounded-full bg-[var(--yimzo-accent,#F472B6)] text-[#180d14] shadow-[0_8px_24px_rgba(244,114,182,0.4)] hover:scale-105 ${
            round ? 'bottom-[4.25rem] right-1' : 'bottom-[4.25rem] right-3'
          }`}
        >
          <Play size={16} className="ml-0.5 fill-current" />
        </button>
      )}

      {overlay && <div className="absolute right-2 top-2">{overlay}</div>}

      {to ? (
        <Link
          to={to}
          onClick={onOpen}
          className={`flex min-w-0 flex-col gap-0.5 ${round ? 'items-center text-center' : ''}`}
        >
          {labelNode}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className={`flex min-w-0 flex-col gap-0.5 text-left focus-visible:outline-none ${round ? 'items-center text-center' : ''}`}
        >
          {labelNode}
        </button>
      )}
    </article>
  );
}

export default MediaTile;
