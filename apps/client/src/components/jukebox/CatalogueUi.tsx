import { ArrowUpRight, CheckCircle2, Disc3, Download, Heart, Loader2, MoreHorizontal, Music2, Play, Sparkles, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DiscoveryItemDto } from '../../types/catalogue';
import { MediaTile, TrackRow, UiEmpty } from '../downtify';

export type CatalogueTrack = DiscoveryItemDto & {
  duration?: number;
  previewUrl?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
};

export type CatalogueDetail = {
  entity: DiscoveryItemDto;
  tracks: CatalogueTrack[];
  albums?: DiscoveryItemDto[];
  relatedArtists?: DiscoveryItemDto[];
  bio?: string | null;
  fans?: number | null;
  providerWarnings?: string[];
};

export function formatTrackDuration(seconds?: number | null) {
  if (!seconds || !Number.isFinite(seconds)) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/**
 * Tile card for catalogue discovery/search/detail sections backed by Downtify `MediaTile`.
 * Omits permanent bottom pills; renders optional subtle rank or provider/transfer overlay badges
 * matching official Downtify `DiscoverView` / `HomeView`.
 */
export function CatalogueArtworkCard({
  item,
  kind,
  onOpen,
  onPlay,
  playing = false,
  rank,
  onDownload,
  downloading = false,
  subtitle: subtitleOverride,
}: {
  item: DiscoveryItemDto;
  kind?: 'artist' | 'album' | 'playlist';
  onOpen: () => void;
  onPlay?: () => void;
  playing?: boolean;
  rank?: number;
  onDownload?: () => void;
  downloading?: boolean;
  subtitle?: string;
}) {
  const type = kind ?? (item.type === 'song' ? 'album' : item.type);
  const subtitle = subtitleOverride ?? (item.subtitle || item.artist || (type === 'artist' ? 'Artist' : ''));
  const isBusy =
    item.state === 'downloading' || item.state === 'processing' || item.state === 'download_queued';
  const isLocal = item.state === 'ready_for_playback' || item.state === 'available_locally';

  const badge =
    rank != null || isBusy || isLocal || (type === 'album' && Boolean(item.releaseType)) ? (
      <>
        {type === 'album' && item.releaseType && (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            {item.releaseType}
          </span>
        )}
        {rank != null && (
          <span className="tabular-nums absolute left-2.5 top-2.5 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur">
            #{rank}
          </span>
        )}
        {isBusy && (
          <span
            title={item.state === 'downloading' ? 'Downloading' : item.state === 'processing' ? 'Processing' : 'Queued'}
            className="absolute bottom-2.5 left-2.5 flex size-7 items-center justify-center rounded-full bg-black/60 text-[var(--yimzo-accent,#F472B6)] backdrop-blur"
          >
            <Loader2 size={14} className="animate-spin" />
          </span>
        )}
        {!isBusy && isLocal && item.provider !== 'local' && (
          <span
            title="On server"
            className="absolute bottom-2.5 left-2.5 flex size-7 items-center justify-center rounded-full bg-black/60 text-emerald-400 backdrop-blur"
          >
            <CheckCircle2 size={14} />
          </span>
        )}
      </>
    ) : undefined;

  return (
    <div className="group relative min-w-0">
      <MediaTile
        onOpen={onOpen}
        title={item.title}
        subtitle={subtitle}
        name={item.title}
        cover={item.artworkUrl}
        kind={type}
        round={type === 'artist'}
        playing={playing}
        playable={Boolean(onPlay)}
        onPlay={onPlay}
        badge={badge}
      />
      {type === 'album' && onDownload && (
        <button
          type="button"
          disabled={downloading}
          onClick={(event) => { event.stopPropagation(); onDownload(); }}
          title={downloading ? 'Queueing album download' : 'Download album'}
          aria-label={downloading ? `Queueing ${item.title}` : `Download ${item.title}`}
          className="absolute right-3 bottom-[4.25rem] z-10 inline-flex size-10 items-center justify-center rounded-full bg-[var(--yimzo-accent,#F472B6)] text-[#180d14] shadow-lg transition hover:scale-105 disabled:opacity-60"
        >
          {downloading ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
        </button>
      )}
    </div>
  );
}

export function CatalogueGrid({
  items,
  kind,
  onOpen,
  onPlay,
  ranked = false,
}: {
  items: DiscoveryItemDto[];
  kind: 'artist' | 'album' | 'playlist';
  onOpen: (item: DiscoveryItemDto) => void;
  onPlay?: (item: DiscoveryItemDto) => void;
  ranked?: boolean;
}) {
  if (!items.length) {
    return <p className="py-5 text-sm text-[var(--c-muted,#8b8f98)]">No catalogue results available.</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
      {items.map((item, index) => (
        <CatalogueArtworkCard
          key={item.id}
          item={item}
          kind={kind}
          rank={ranked ? index + 1 : undefined}
          onOpen={() => onOpen(item)}
          onPlay={onPlay ? () => onPlay(item) : undefined}
        />
      ))}
    </div>
  );
}

export function CatalogueTrackRows({
  tracks,
  onOpen,
  onPlay,
  onDownload,
  downloadingTrackId,
  onToggleFavorite,
  playlists,
  onAddToPlaylist,
  onRemoveFromLibrary,
  showCover = true,
  showAlbum = true,
  currentSongId,
  currentExternalVideoId,
  isPlaying = false,
  searchParity = false,
  onSimilar,
}: {
  tracks: CatalogueTrack[];
  onOpen?: (track: CatalogueTrack) => void;
  onPlay?: (track: CatalogueTrack) => void;
  onDownload?: (track: CatalogueTrack) => void;
  downloadingTrackId?: string;
  onToggleFavorite?: (track: CatalogueTrack) => void;
  playlists?: Array<{ id: number; name: string; canEdit?: boolean }>;
  onAddToPlaylist?: (track: CatalogueTrack, playlistId: number) => void;
  onRemoveFromLibrary?: (track: CatalogueTrack) => void;
  showCover?: boolean;
  showAlbum?: boolean;
  currentSongId?: number | null;
  currentExternalVideoId?: string;
  isPlaying?: boolean;
  searchParity?: boolean;
  onSimilar?: (track: CatalogueTrack) => void;
}) {
  if (!tracks.length) {
    return <p className="py-6 text-sm text-[var(--c-muted,#8b8f98)]">No tracks found.</p>;
  }

  return (
    <ul className="flex flex-col">
      {tracks.map((track, index) => {
        const isQueuedOrBusy =
          downloadingTrackId === track.id ||
          ['ready_for_playback', 'available_locally', 'processing', 'download_queued', 'downloading'].includes(
            track.state,
          );
        const externalVideoId = /^[A-Za-z0-9_-]{11}$/.test(track.externalId) ? track.externalId : '';
        const isPlayableLocal = Boolean((track.localSongId || externalVideoId) && onPlay);
        const isCurrent = externalVideoId
          ? currentExternalVideoId === externalVideoId
          : Boolean(currentSongId && track.localSongId === currentSongId);

        return (
          <TrackRow
            key={track.id}
            index={track.trackNumber ? track.trackNumber - 1 : index}
            title={track.title}
            subtitle={
              <>
                {(track.artists?.length ? track.artists : [track.artist || track.subtitle || ''].filter(Boolean))
                  .map((artist, artistIndex) => (
                    <span key={`${track.id}-artist-${artistIndex}`}>
                      {artistIndex > 0 ? ', ' : ''}
                      {track.artistUrls?.[artist] ? (
                        <a
                          href={`/link?url=${encodeURIComponent(track.artistUrls[artist])}`}
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                          className="hover:text-[var(--c-text,#ecedef)] hover:underline"
                        >
                          {artist}
                        </a>
                      ) : artist}
                    </span>
                  ))}
                {showAlbum && track.album && (
                  <span className="lg:hidden">
                    {' · '}
                    {track.albumUrl ? (
                      <a
                        href={`/link?url=${encodeURIComponent(track.albumUrl)}`}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        className="hover:text-[var(--c-text,#ecedef)] hover:underline"
                      >
                        {track.album}
                      </a>
                    ) : track.album}
                  </span>
                )}
              </>
            }
            cover={track.artworkUrl}
            showCover={showCover}
            album={showAlbum && track.album ? (
              track.albumUrl ? (
                <a
                  href={`/link?url=${encodeURIComponent(track.albumUrl)}`}
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => event.stopPropagation()}
                  className="hover:text-[var(--c-text,#ecedef)] hover:underline"
                >
                  {track.album}
                </a>
              ) : track.album
            ) : undefined}
            duration={formatTrackDuration(track.duration)}
            titleBadges={track.isExplicit ? (
              <span title="Explicit" aria-label="Explicit" className="inline-flex h-4 min-w-4 items-center justify-center rounded-[3px] bg-white/10 px-1 text-[10px] font-bold text-[var(--c-muted,#8b8f98)]">E</span>
            ) : undefined}
            extra={track.externalUrl?.startsWith('https://') ? (
              <a
                href={track.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open source"
                aria-label={`Open source for ${track.title}`}
                onClick={(event) => event.stopPropagation()}
                className="hidden size-8 items-center justify-center rounded-full text-[var(--c-faint,#5d616a)] hover:bg-white/[0.07] hover:text-[var(--c-text,#ecedef)] sm:flex lg:opacity-0 lg:group-hover:opacity-100"
              >
                <ArrowUpRight size={16} />
              </a>
            ) : undefined}
            playable={isPlayableLocal}
            unavailable={track.isAvailable === false && !isPlayableLocal}
            isCurrent={isCurrent}
            isPlaying={isCurrent && isPlaying}
            onPlay={isPlayableLocal ? () => onPlay?.(track) : undefined}
            onOpenDetail={onOpen ? () => onOpen(track) : undefined}
            actionsWidthClass="w-auto"
            actions={searchParity ? (
              <div className="flex items-center gap-1.5">
                {onSimilar && (
                  <button
                    type="button"
                    onClick={() => onSimilar(track)}
                    title={`Find tracks similar to ${track.title}`}
                    aria-label={`Find tracks similar to ${track.title}`}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-[var(--c-faint,#8b8f98)] transition hover:bg-white/[0.07] hover:text-[var(--c-text,#ecedef)]"
                  >
                    <Sparkles size={16} />
                  </button>
                )}
                <button
                  type="button"
                  disabled={!onDownload || isQueuedOrBusy}
                  onClick={() => onDownload?.(track)}
                  title={downloadingTrackId === track.id ? 'Adding to download queue' :
                    track.localSongId || track.state === 'available_locally' || track.state === 'ready_for_playback' ? 'Already in your library' : 'Download to your server'}
                  aria-label={track.localSongId || track.state === 'available_locally' || track.state === 'ready_for_playback'
                    ? `In library ${track.title}`
                    : `Download ${track.title}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-solid border-[var(--yimzo-accent-border)] px-3 text-xs font-semibold text-[var(--yimzo-accent,#F472B6)] transition hover:bg-[var(--yimzo-accent,#F472B6)]/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {downloadingTrackId === track.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> :
                    track.localSongId || track.state === 'available_locally' || track.state === 'ready_for_playback' ? <CheckCircle2 size={14} /> :
                    track.state === 'downloading' || track.state === 'processing' || track.state === 'download_queued' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> :
                    <Download size={14} />}
                  <span className="max-sm:hidden">
                    {downloadingTrackId === track.id ? 'Queueing' :
                      track.localSongId || track.state === 'available_locally' || track.state === 'ready_for_playback' ? 'In library' :
                      track.state === 'downloading' ? 'Downloading' :
                      track.state === 'processing' ? 'Processing' :
                      track.state === 'download_queued' ? 'Queued' : 'Download'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                {track.localSongId ? (
                  <button
                    type="button"
                    disabled={!onPlay}
                    onClick={() => onPlay?.(track)}
                    title="Play from your Yimzo library"
                    aria-label={`Play ${track.title}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--yimzo-accent,#F472B6)] px-3 text-xs font-bold text-[#180d14] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span className="max-sm:hidden">Play</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!onDownload || isQueuedOrBusy}
                    onClick={() => onDownload?.(track)}
                    title={
                      downloadingTrackId === track.id
                        ? 'Adding to download queue'
                        : 'Download to your Yimzo server'
                    }
                    aria-label={`Download ${track.title}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-solid border-[var(--yimzo-accent-border)] px-3 text-xs font-semibold text-[var(--yimzo-accent,#F472B6)] transition hover:bg-[var(--yimzo-accent,#F472B6)]/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {downloadingTrackId === track.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : track.state === 'available_locally' || track.state === 'ready_for_playback' ? (
                      <Disc3 className="h-3.5 w-3.5" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span className="max-sm:hidden">
                      {downloadingTrackId === track.id
                        ? 'Queueing'
                        : track.state === 'downloading'
                          ? 'Downloading'
                          : track.state === 'download_queued'
                            ? 'Queued'
                            : track.state === 'processing'
                              ? 'Processing'
                              : 'Download'}
                    </span>
                  </button>
                )}

                <details className="relative shrink-0">
                  <summary
                    role="button"
                    aria-label={`More options for ${track.title}`}
                    title="More options"
                    className="grid size-8 cursor-pointer list-none place-items-center rounded-full text-zinc-400 transition hover:bg-white/[0.07] hover:text-white [&::-webkit-details-marker]:hidden"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </summary>
                  <div
                    role="menu"
                    aria-label={`Options for ${track.title}`}
                    className="absolute right-0 top-9 z-30 min-w-44 rounded-xl border border-solid border-white/10 bg-[#1b1d23] p-1.5 shadow-2xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!onToggleFavorite}
                      onClick={(event) => {
                        onToggleFavorite?.(track);
                        const details = event.currentTarget.closest('details');
                        if (details) details.open = false;
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.07] disabled:opacity-40"
                    >
                      <Heart className="h-3.5 w-3.5" /> Add/remove favourite
                    </button>
                    <div className="my-1 border-t border-solid border-white/[0.07]" />
                    <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      Add to playlist
                    </p>
                    {playlists
                      ?.filter((playlist) => playlist.canEdit !== false)
                      .map((playlist) => (
                        <button
                          key={playlist.id}
                          type="button"
                          role="menuitem"
                          onClick={(event) => {
                            onAddToPlaylist?.(track, playlist.id);
                            const details = event.currentTarget.closest('details');
                            if (details) details.open = false;
                          }}
                          className="block w-full truncate rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.07]"
                        >
                          {playlist.name}
                        </button>
                      ))}
                    {(!playlists || playlists.filter((playlist) => playlist.canEdit !== false).length === 0) && (
                      <p className="px-3 py-2 text-xs text-zinc-500">No editable playlists</p>
                    )}
                    {track.libraryEntryId != null && onRemoveFromLibrary && (
                      <>
                        <div className="my-1 border-t border-solid border-white/[0.07]" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={(event) => {
                            onRemoveFromLibrary(track);
                            const details = event.currentTarget.closest('details');
                            if (details) details.open = false;
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-400/[0.08]"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove from library
                        </button>
                      </>
                    )}
                  </div>
                </details>
              </div>
            )}
          />
        );
      })}
    </ul>
  );
}

export function CatalogueSection({
  title,
  subtitle,
  children,
  action,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-display text-xl font-semibold tracking-tight text-[var(--c-text,#ecedef)]">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-1 text-[13px] text-[var(--c-muted,#8b8f98)]">{subtitle}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CatalogueEmpty({ title, body }: { title: string; body?: string }) {
  return <UiEmpty icon={<Music2 size={24} />} title={title} body={body} />;
}
