import type { ReactNode } from 'react';
import { Library, Music2, Pencil } from 'lucide-react';
import { CoverArt, hueFor, type CoverArtKind } from './CoverArt';
import { UiButton, UiEmpty, UiSkeleton, UiSkeletonRows } from './DowntifyUi';

export interface CollectionHeroProps {
  title: string;
  kicker?: string;
  name?: string;
  cover?: string | null;
  coverFallback?: string | null;
  covers?: Array<string | null | undefined>;
  kind?: CoverArtKind;
  symbol?: boolean;
  round?: boolean;
  banner?: string | null;
  photoEditable?: boolean;
  bannerEditable?: boolean;
  onEditPhoto?: () => void;
  onEditBanner?: () => void;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/**
 * Exact TypeScript/TSX port of official Downtify `components/library/CollectionHero.vue`.
 */
export function CollectionHero({
  title,
  kicker = '',
  name,
  cover,
  coverFallback,
  covers,
  kind = 'album',
  symbol = false,
  round = false,
  banner,
  photoEditable = false,
  bannerEditable = false,
  onEditPhoto,
  onEditBanner,
  subtitle,
  actions,
  className = '',
}: CollectionHeroProps) {
  const tint = `oklch(0.45 0.08 ${hueFor(name || title)} / 0.55)`;

  return (
    <header
      className={`relative isolate -mx-4 -mt-6 flex flex-col justify-end overflow-hidden sm:-mx-6 sm:-mt-8 lg:-mx-10 ${
        banner ? 'min-h-[300px] sm:min-h-[380px] lg:min-h-[440px]' : ''
      } ${className}`}
    >
      {banner && (
        <img
          src={banner}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 -z-20 size-full object-cover object-[center_20%]"
        />
      )}
      <div
        aria-hidden="true"
        className={`absolute inset-0 -z-10 ${banner ? '' : 'opacity-70'}`}
        style={{
          background: banner
            ? 'linear-gradient(180deg, rgba(11,12,14,0.05) 0%, rgba(11,12,14,0.55) 65%, rgba(11,12,14,0.92) 100%)'
            : `linear-gradient(180deg, ${tint} 0%, transparent 100%)`,
        }}
      />

      {bannerEditable && onEditBanner && (
        <button
          type="button"
          onClick={onEditBanner}
          title="Edit artist art"
          aria-label="Edit artist art"
          className="absolute right-4 top-4 z-10 flex size-10 items-center justify-center rounded-full border border-solid border-white/15 bg-black/55 text-white backdrop-blur transition-colors hover:bg-black/70"
        >
          <Pencil size={16} />
        </button>
      )}

      <div className="mr-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-6 pt-6 sm:px-6 md:flex-row md:items-end md:gap-8 md:pt-10 lg:px-10">
        {!banner && (
          <div className="group/cover relative size-48 shrink-0 self-center sm:size-56 md:self-auto lg:size-[232px]">
            <CoverArt
              src={cover}
              fallback={coverFallback}
              covers={covers}
              name={name || title}
              alt={title}
              kind={kind}
              round={round}
              symbol={symbol}
              shadow
              letterSize={96}
              iconSize={64}
              roundedClass="rounded-[16px]"
              className="size-full shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
            />
            {photoEditable && onEditPhoto && (
              <button
                type="button"
                onClick={onEditPhoto}
                className={`absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition-all duration-200 group-hover/cover:bg-black/45 group-hover/cover:opacity-100 ${
                  round ? 'rounded-full' : 'rounded-[16px]'
                }`}
              >
                <span className="flex items-center gap-2 text-base font-semibold">
                  <Pencil size={17} />
                  Edit photo
                </span>
              </button>
            )}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-3 max-md:items-center max-md:text-center">
          {kicker && (
            <span
              className={`eyebrow ${banner ? '!text-white/70' : '!text-[var(--c-text-3,#b5b8bf)]'}`}
            >
              {kicker}
            </span>
          )}
          <h1
            className={`text-display line-clamp-2 text-balance break-words text-4xl font-bold leading-[1.05] sm:text-5xl xl:text-[64px] ${
              banner ? 'text-white' : 'text-[var(--c-text,#ecedef)]'
            }`}
          >
            {title}
          </h1>
          {subtitle && (
            <p className={`text-[15px] ${banner ? 'text-white/75' : 'text-[var(--c-text-3,#b5b8bf)]'}`}>
              {subtitle}
            </p>
          )}
          {actions && (
            <div className="mt-3 flex flex-wrap items-center gap-2.5 max-md:justify-center">
              {actions}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/**
 * Exact TypeScript/TSX port of official Downtify `components/library/DetailState.vue`.
 */
export function DetailState({
  loaded,
  found,
  missingTitle = 'Item not found',
  missingBody = 'It may have been removed from the catalogue or library.',
  onBack,
  backLabel = 'Back to library',
  children,
}: {
  loaded: boolean;
  found: boolean;
  missingTitle?: string;
  missingBody?: string;
  onBack?: () => void;
  backLabel?: string;
  children: ReactNode;
}) {
  if (!loaded) {
    return (
      <div className="flex flex-col gap-8 pt-4" aria-busy="true">
        <div className="flex flex-col gap-8 md:flex-row md:items-end">
          <UiSkeleton className="size-48 self-center !rounded-[16px] sm:size-56 md:self-auto lg:size-[232px]" />
          <div className="flex flex-1 flex-col gap-3">
            <UiSkeleton className="h-3 w-24" />
            <UiSkeleton className="h-12 w-2/3" />
            <UiSkeleton className="h-4 w-1/2" />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <UiSkeleton className="size-14 !rounded-full" />
          <UiSkeleton className="size-10 !rounded-full" />
          <UiSkeleton className="size-10 !rounded-full" />
        </div>
        <UiSkeletonRows count={6} />
      </div>
    );
  }

  if (!found) {
    return (
      <div className="pt-4">
        <UiEmpty icon={<Music2 size={24} />} title={missingTitle} body={missingBody}>
          {onBack && (
            <UiButton icon={<Library size={16} />} onClick={onBack}>
              {backLabel}
            </UiButton>
          )}
        </UiEmpty>
      </div>
    );
  }

  return <>{children}</>;
}

export default CollectionHero;
