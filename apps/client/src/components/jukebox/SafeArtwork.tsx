import { useEffect, useState } from 'react';
import { Disc, ListMusic, Mic, Music } from 'lucide-react';

type ArtworkKind = 'artist' | 'album' | 'playlist' | 'song';

export interface SafeArtworkProps {
  src: string | null | undefined;
  alt?: string;
  kind?: ArtworkKind;
  className?: string;
  iconClassName?: string;
  externalError?: boolean;
  onError?: () => void;
}

export default function SafeArtwork({
  src,
  alt = '',
  kind = 'album',
  className = 'h-full w-full',
  iconClassName = 'h-8 w-8 text-zinc-500',
  externalError = false,
  onError,
}: SafeArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const FallbackIcon =
    kind === 'artist'
      ? Mic
      : kind === 'playlist'
        ? ListMusic
        : kind === 'song'
          ? Music
          : Disc;

  const canRenderImg = Boolean(src && src.trim() && !failed && !externalError);

  return (
    <span className={`relative flex items-center justify-center overflow-hidden bg-[#1A1C2C] ${className}`}>
      <FallbackIcon className={iconClassName} />
      {canRenderImg && (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover yk-artwork-image"
          onError={() => {
            setFailed(true);
            onError?.();
          }}
        />
      )}
    </span>
  );
}
