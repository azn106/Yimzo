import React from 'react';
import type { Playlist } from '../../types';
import { MediaRow, MediaTile } from '../downtify';

type Props = {
  playlist: Playlist;
  onOpen: () => void;
  onPlay?: () => void;
  playing?: boolean;
  to?: string;
  layout?: 'grid' | 'list';
  children?: React.ReactNode;
};

/**
 * Playlist card backed by official Downtify MediaTile (with mosaic & rising play) & MediaRow.
 */
export default function JukeboxPlaylistCard({
  playlist,
  onOpen,
  onPlay,
  playing = false,
  to,
  layout = 'grid',
  children,
}: Props) {
  const cover =
    playlist.coverImageUrl && /^(https?:|data:)/i.test(playlist.coverImageUrl)
      ? playlist.coverImageUrl
      : playlist.coverPath || playlist.coverImageUrl
        ? `/api/playlists/${playlist.id}/cover`
        : null;

  const mosaicCovers = Array.isArray(playlist.songs)
    ? playlist.songs
        .map((song) => {
          const withUrl = song as typeof song & { artworkUrl?: string | null };
          return withUrl.artworkUrl || (song.hasArtwork && song.id ? `/api/songs/${song.id}/artwork` : null);
        })
        .filter((u): u is string => Boolean(u))
        .slice(0, 4)
    : [];

  const count = playlist.songCount ?? playlist.songs?.length ?? 0;
  const subtitle = `${count} ${count === 1 ? 'song' : 'songs'}${
    playlist.ownerName ? ` · ${playlist.ownerName}` : ''
  }`;

  if (layout === 'list') {
    return (
      <MediaRow
        to={to}
        onOpen={onOpen}
        title={playlist.name}
        subtitle={subtitle}
        name={playlist.name}
        cover={cover}
        covers={mosaicCovers}
        kind="playlist"
        playing={playing}
        playable={Boolean(onPlay)}
        onPlay={onPlay}
        actions={children}
      />
    );
  }

  return (
    <MediaTile
      to={to}
      onOpen={onOpen}
      title={playlist.name}
      subtitle={subtitle}
      name={playlist.name}
      cover={cover}
      covers={mosaicCovers}
      kind="playlist"
      playing={playing}
      playable={Boolean(onPlay)}
      onPlay={onPlay}
      overlay={children}
    />
  );
}
