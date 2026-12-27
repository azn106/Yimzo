import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Disc3, ListMusic, Mic, Music2 } from 'lucide-react';

export type CoverArtKind = 'artist' | 'album' | 'playlist' | 'song';

export interface CoverArtProps {
  src?: string | null;
  fallback?: string | null;
  covers?: Array<string | null | undefined>;
  alt?: string;
  name?: string;
  kind?: CoverArtKind;
  round?: boolean;
  roundedClass?: string;
  shadow?: boolean;
  letterSize?: number;
  iconSize?: number;
  symbol?: boolean;
  className?: string;
  iconClassName?: string;
  externalError?: boolean;
  onImageError?: () => void;
  children?: ReactNode;
}

function isSafeImageSrc(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function hueFor(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return (hash + 330) % 360;
}

export function initialsFor(name?: string): string {
  const cleaned = (name || '').trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

/**
 * Exact TypeScript/TSX port of official Downtify `components/ui/CoverArt.vue`.
 * - Sends `referrerPolicy="no-referrer"` to prevent Google/YTM CDN hotlink 429s.
 * - Renders deterministic `oklch` tint + watermark initials (bottom-left on
 *   square tiles, centered on circular/symbol tiles) when art is missing/fails.
 * - Supports 2x2 / 3-tile playlist mosaics when `src` is absent.
 * - Supports optional secondary `fallback` image before dropping to initials.
 */
export function CoverArt({
  src,
  fallback,
  covers,
  alt = '',
  name = '',
  kind = 'album',
  round = false,
  roundedClass = 'rounded-[12px]',
  shadow = false,
  letterSize = 48,
  iconSize = 24,
  symbol = false,
  className = '',
  iconClassName = '',
  externalError = false,
  onImageError,
  children,
}: CoverArtProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(externalError);
  const [usingFallback, setUsingFallback] = useState(false);
  const [ready, setReady] = useState(false);

  const safeSrc = useMemo(() => isSafeImageSrc(src), [src]);
  const safeFallback = useMemo(() => isSafeImageSrc(fallback), [fallback]);
  const mosaic = useMemo(() => {
    if (symbol || safeSrc) return [];
    return (covers || []).map(isSafeImageSrc).filter((u): u is string => Boolean(u));
  }, [covers, safeSrc, symbol]);

  const imageSrc = useMemo(() => {
    if (symbol) return null;
    if (usingFallback) return safeFallback;
    return safeSrc || mosaic[0] || null;
  }, [mosaic, safeFallback, safeSrc, symbol, usingFallback]);

  useEffect(() => {
    setFailed(externalError);
    setUsingFallback(false);
    const el = imgRef.current;
    setReady(Boolean(el && el.complete && el.naturalWidth > 0));
  }, [src, fallback, externalError, imageSrc]);

  const letters = symbol ? '' : initialsFor(name || alt);
  const showFallback = mosaic.length < 2 && (!imageSrc || failed);

  const placeholderBg = symbol
    ? 'linear-gradient(135deg, oklch(0.5 0.17 305), oklch(0.62 0.14 245))'
    : `oklch(0.42 0.07 ${hueFor(name || alt || kind)})`;

  const FallbackIcon =
    kind === 'artist' ? Mic : kind === 'playlist' ? ListMusic : kind === 'song' ? Music2 : Disc3;

  const radiusClass = round ? 'rounded-full' : roundedClass;

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-[var(--c-surface-2,#1a1b1f)] ${radiusClass} ${
        shadow ? 'shadow-[var(--sh-cover,0_10px_30px_rgb(0_0_0/0.35))]' : ''
      } ${className}`}
      style={showFallback ? { background: placeholderBg } : undefined}
    >
      {mosaic.length >= 2 ? (
        <div className="grid size-full grid-cols-2 grid-rows-2">
          {mosaic.slice(0, 4).map((url, idx) => (
            <img
              key={`${url}-${idx}`}
              src={url}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className={`size-full min-h-0 min-w-0 object-cover ${
                idx === 0 && mosaic.length === 3 ? 'row-span-2' : ''
              }`}
            />
          ))}
        </div>
      ) : (
        imageSrc &&
        !failed && (
          <img
            ref={imgRef}
            src={imageSrc}
            alt={alt || name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setReady(true)}
            onError={() => {
              if (safeFallback && !usingFallback) {
                setUsingFallback(true);
                setReady(false);
                return;
              }
              setFailed(true);
              onImageError?.();
            }}
            className={`size-full object-cover transition-opacity duration-300 ${
              ready ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )
      )}

      {showFallback && (
        <div
          className={`absolute inset-0 flex ${
            round || symbol ? 'items-center justify-center' : 'items-end justify-start p-[8%]'
          }`}
        >
          {letters ? (
            <span
              className="select-none font-bold leading-none tracking-tight text-white/25"
              style={{ fontSize: `${letterSize}px` }}
            >
              {letters}
            </span>
          ) : (
            <FallbackIcon
              size={iconSize}
              className={iconClassName || (symbol ? 'text-white/90' : 'text-white/35')}
            />
          )}
        </div>
      )}

      {children}
    </div>
  );
}

export default CoverArt;
