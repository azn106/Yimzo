import { resolveAlbumArtworkSrc } from '../../lib/catalogue-state';
import SafeArtwork from './SafeArtwork';

type Props = { album: any; onOpen: () => void; layout?: 'grid' | 'list' };

export default function JukeboxAlbumCard({ album, onOpen, layout = 'grid' }: Props) {
  const artworkSrc = resolveAlbumArtworkSrc(album);
  const artistLabel = album?.artist || album?.artistName || album?.subtitle || 'Unknown Artist';
  const trackCount = album?.songCount ?? album?.trackCount ?? album?.songs?.length ?? 0;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open album ${album?.title || 'Unknown Album'}`}
      className={`group min-w-0 w-full text-left transition hover:border-white/20 hover:bg-[#1A1C2C] focus-visible:outline-none ${
        layout === 'list'
          ? 'flex items-center gap-3 rounded-xl border border-white/5 bg-[#141622] p-2.5'
          : 'flex flex-col rounded-xl p-2 hover:bg-white/[0.04] sm:p-3'
      }`}
    >
      <span
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/5 bg-[#1A1C2C] ${
          layout === 'list' ? 'h-14 w-14' : 'mb-3 aspect-square w-full'
        }`}
      >
        <SafeArtwork
          src={artworkSrc}
          kind="album"
          iconClassName="h-10 w-10 text-zinc-500 transition-colors group-hover:text-[var(--accent)]"
        />
      </span>
      <span className={`min-w-0 flex-1 ${layout === 'grid' ? 'w-full' : ''}`}>
        <span className="block truncate text-sm font-semibold text-white transition-colors group-hover:text-[var(--accent)]">
          {album?.title || 'Unknown Album'}
        </span>
        <span className="mt-0.5 block truncate text-xs text-zinc-400">{artistLabel}</span>
        <span className="mt-1 block truncate text-[11px] text-zinc-500">
          {album?.year || album?.releaseYear || 'Album'} • {trackCount} Tracks
        </span>
      </span>
    </button>
  );
}
