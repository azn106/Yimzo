import { resolveArtistArtworkSrc } from '../../lib/catalogue-state';
import { MediaRow, MediaTile } from '../downtify';

type Props = {
  artist: any;
  onOpen: () => void;
  onPlay?: () => void;
  playing?: boolean;
  to?: string;
  layout?: 'grid' | 'list';
  artworkVersion?: number;
  artworkError?: boolean;
  onArtworkError?: () => void;
};

/**
 * Artist card backed by official Downtify round MediaTile (grid) & MediaRow (list).
 */
export default function JukeboxArtistCard({
  artist,
  onOpen,
  onPlay,
  playing = false,
  to,
  layout = 'grid',
  artworkVersion = 0,
  artworkError = false,
  onArtworkError,
}: Props) {
  const name = artist?.name || artist?.title || 'Unknown Artist';
  const artworkSrc = resolveArtistArtworkSrc(artist, artworkVersion);
  const subtitle =
    artist?.songCount !== undefined
      ? `${artist.songCount} songs${artist?.albumCount !== undefined ? ` · ${artist.albumCount} albums` : ''}`
      : artist?.subtitle || 'Artist';

  if (layout === 'list') {
    return (
      <MediaRow
        to={to}
        onOpen={onOpen}
        title={name}
        subtitle={subtitle}
        name={name}
        cover={artworkSrc}
        kind="artist"
        round
        playing={playing}
        playable={Boolean(onPlay)}
        onPlay={onPlay}
        imageError={artworkError}
        onImageError={onArtworkError}
      />
    );
  }

  return (
    <MediaTile
      to={to}
      onOpen={onOpen}
      title={name}
      subtitle={subtitle}
      name={name}
      cover={artworkSrc}
      kind="artist"
      round
      playing={playing}
      playable={Boolean(onPlay)}
      onPlay={onPlay}
      imageError={artworkError}
      onImageError={onArtworkError}
    />
  );
}
