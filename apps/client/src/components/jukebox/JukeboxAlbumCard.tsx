import { resolveAlbumArtworkSrc } from '../../lib/catalogue-state';
import { MediaRow, MediaTile } from '../downtify';

type Props = {
  album: any;
  onOpen: () => void;
  onPlay?: () => void;
  playing?: boolean;
  to?: string;
  layout?: 'grid' | 'list';
};

/**
 * Album card backed by official Downtify MediaTile (grid) & MediaRow (list) primitives.
 */
export default function JukeboxAlbumCard({
  album,
  onOpen,
  onPlay,
  playing = false,
  to,
  layout = 'grid',
}: Props) {
  const title = album?.title || 'Unknown Album';
  const artworkSrc = resolveAlbumArtworkSrc(album);
  const artistLabel = album?.artist || album?.artistName || album?.subtitle || 'Unknown Artist';
  const trackCount = album?.songCount ?? album?.trackCount ?? album?.songs?.length;
  const year = album?.year || album?.releaseYear || '';
  const subtitle = [artistLabel, year].filter(Boolean).join(' · ');

  if (layout === 'list') {
    return (
      <MediaRow
        to={to}
        onOpen={onOpen}
        title={title}
        subtitle={subtitle}
        aside={typeof trackCount === 'number' ? `${trackCount} tracks` : undefined}
        name={title}
        cover={artworkSrc}
        kind="album"
        playing={playing}
        playable={Boolean(onPlay)}
        onPlay={onPlay}
      />
    );
  }

  return (
    <MediaTile
      to={to}
      onOpen={onOpen}
      title={title}
      subtitle={subtitle}
      name={title}
      cover={artworkSrc}
      kind="album"
      playing={playing}
      playable={Boolean(onPlay)}
      onPlay={onPlay}
    />
  );
}
