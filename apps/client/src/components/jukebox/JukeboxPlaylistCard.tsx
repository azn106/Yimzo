import React from 'react';
import { Play } from 'lucide-react';
import { Playlist } from '../../types';
import SafeArtwork from './SafeArtwork';

type Props = {
  playlist: Playlist;
  onOpen: () => void;
  onPlay?: () => void;
  layout?: 'grid' | 'list';
  children?: React.ReactNode;
};

export default function JukeboxPlaylistCard({
  playlist,
  onOpen,
  onPlay,
  layout = 'grid',
  children,
}: Props) {
  const cover =
    playlist.coverImageUrl && /^(https?:|data:)/i.test(playlist.coverImageUrl)
      ? playlist.coverImageUrl
      : playlist.coverPath || playlist.coverImageUrl
        ? `/api/playlists/${playlist.id}/cover`
        : null;

  return (
    <div
      className={`group relative min-w-0 overflow-hidden border border-white/5 bg-[#141622] transition hover:border-white/20 hover:bg-[#1A1C2C] ${
        layout === 'list' ? 'flex items-center gap-3 rounded-xl p-2.5' : 'flex flex-col rounded-2xl p-3'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open playlist ${playlist.name}`}
        className={`min-w-0 text-left focus-visible:outline-none ${
          layout === 'list' ? 'flex flex-1 items-center gap-3' : 'w-full'
        }`}
      >
        <span
          className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/5 bg-[#1C1E2D] ${
            layout === 'list' ? 'h-14 w-14' : 'mb-3 aspect-square w-full'
          }`}
        >
          <SafeArtwork src={cover} kind="playlist" iconClassName="h-10 w-10 text-zinc-500" />
        </span>
        <span className={`min-w-0 ${layout === 'grid' ? 'block w-full' : 'flex-1'}`}>
          <span className="block truncate text-sm font-semibold text-white transition-colors group-hover:text-[var(--accent)]">
            {playlist.name}
          </span>
          <span className="mt-0.5 block truncate text-xs text-zinc-400">
            {playlist.songCount || playlist.songs?.length || 0} songs
          </span>
          <span className="mt-1 block truncate text-[11px] text-zinc-500">
            {playlist.ownerName || 'Your playlist'}
          </span>
        </span>
      </button>
      {onPlay && (
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play playlist ${playlist.name}`}
          title="Play in Room"
          className={`absolute flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-lg transition hover:scale-105 ${
            layout === 'list' ? 'right-16 top-1/2 -translate-y-1/2' : 'bottom-16 right-5'
          }`}
        >
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        </button>
      )}
      {children && (
        <div className={`shrink-0 ${layout === 'list' ? 'ml-auto' : 'absolute right-2 top-2'}`}>
          {children}
        </div>
      )}
    </div>
  );
}
