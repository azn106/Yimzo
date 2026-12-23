import { Download, Heart, MoreHorizontal, Music2, Play, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import SafeArtwork from './SafeArtwork';
import type { DiscoveryItemDto } from '../../types/catalogue';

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
function statePresentation(state: DiscoveryItemDto['state']) {
  if (state === 'ready_for_playback' || state === 'available_locally') return { label: 'Available on server', style: 'border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-300' };
  if (state === 'processing' || state === 'download_queued') return { label: state === 'processing' ? 'Processing' : 'Queued', style: 'border-amber-300/20 bg-amber-300/[0.07] text-amber-200' };
  if (state === 'downloading') return { label: 'Downloading', style: 'border-sky-300/20 bg-sky-300/[0.07] text-sky-200' };
  if (state === 'download_failed') return { label: 'Download failed', style: 'border-rose-300/20 bg-rose-300/[0.07] text-rose-200' };
  if (state === 'added_to_library') return { label: 'In library', style: 'border-violet-300/20 bg-violet-300/[0.07] text-violet-200' };
  return { label: 'Not on server', style: 'border-white/[0.07] bg-white/[0.025] text-zinc-500' };
}
export function CatalogueArtworkCard({ item, kind, onOpen, rank }: {
  item: DiscoveryItemDto; kind?: 'artist' | 'album' | 'playlist'; onOpen: () => void; rank?: number;
}) {
  const type = kind ?? (item.type === 'song' ? 'album' : item.type);
  const status = statePresentation(item.state);
  return <button type="button" onClick={onOpen} className="group min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--yimzo-accent)]">
    <div className={`relative aspect-square w-full overflow-hidden bg-white/[0.035] ${type === 'artist' ? 'rounded-full' : 'rounded-xl'}`}>
      <SafeArtwork src={item.artworkUrl} alt={item.title} kind={type} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.035]" />
      {rank != null && <span className="absolute left-2.5 top-2.5 rounded-full bg-black/65 px-2 py-1 text-[11px] font-bold text-white backdrop-blur">{rank}</span>}
      <span className="pointer-events-none absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
    </div>
    <span className={`mt-2 block truncate text-sm font-semibold text-zinc-100 group-hover:text-[var(--yimzo-accent)] ${type === 'artist' ? 'text-center' : ''}`}>{item.title}</span>
    <span className={`mt-0.5 block truncate text-xs text-zinc-500 ${type === 'artist' ? 'text-center' : ''}`}>{item.subtitle || item.artist || (type === 'artist' ? 'Artist' : '')}</span>
    <span className={`mt-2 inline-flex max-w-full truncate rounded-full border px-2 py-1 text-[9px] font-semibold ${status.style}`} title={status.label}>{status.label}</span>
  </button>;
}
export function CatalogueGrid({ items, kind, onOpen, ranked = false }: {
  items: DiscoveryItemDto[]; kind: 'artist' | 'album' | 'playlist'; onOpen: (item: DiscoveryItemDto) => void; ranked?: boolean;
}) {
  if (!items.length) return <p className="py-5 text-sm text-zinc-500">No catalogue results available.</p>;
  return <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
    {items.map((item, index) => <CatalogueArtworkCard key={item.id} item={item} kind={kind} rank={ranked ? index + 1 : undefined} onOpen={() => onOpen(item)} />)}
  </div>;
}
export function CatalogueTrackRows({ tracks, onOpen, onPlay, onDownload, downloadingTrackId, onToggleFavorite, playlists, onAddToPlaylist, onRemoveFromLibrary }: {
  tracks: CatalogueTrack[];
  onOpen?: (track: CatalogueTrack) => void;
  onPlay?: (track: CatalogueTrack) => void;
  onDownload?: (track: CatalogueTrack) => void;
  downloadingTrackId?: string;
  onToggleFavorite?: (track: CatalogueTrack) => void;
  playlists?: Array<{ id: number; name: string; canEdit?: boolean }>;
  onAddToPlaylist?: (track: CatalogueTrack, playlistId: number) => void;
  onRemoveFromLibrary?: (track: CatalogueTrack) => void;
}) {
  if (!tracks.length) return <p className="py-6 text-sm text-zinc-500">No tracks found.</p>;
  return <div className="divide-y divide-white/[0.055]">
    {tracks.map((track, index) => {
      const status = statePresentation(track.state);
      return <div key={track.id} className="group flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-white/[0.035]">
        <span className="w-5 shrink-0 text-right text-xs tabular-nums text-zinc-600">{track.trackNumber ?? index + 1}</span>
        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-white/[0.04]"><SafeArtwork src={track.artworkUrl} alt={track.title} kind="album" className="h-full w-full object-cover" /></div>
        <button type="button" onClick={() => onOpen?.(track)} className="min-w-0 flex-1 text-left" disabled={!onOpen}>
          <span className="block truncate text-sm font-medium text-zinc-100">{track.title}</span>
          <span className="mt-0.5 block truncate text-xs text-zinc-500">{track.artist || track.subtitle}{track.album ? ` · ${track.album}` : ''}</span>
        </button>
        {track.state && <span className={`hidden rounded-full border px-2 py-1 text-[9px] sm:inline-flex ${status.style}`}>{status.label}</span>}
        <span className="w-10 shrink-0 text-right text-xs tabular-nums text-zinc-600">{formatTrackDuration(track.duration)}</span>
        {track.localSongId ? (
          <button type="button" disabled={!onPlay} onClick={() => onPlay?.(track)} title="Play from your Yimzo library" aria-label={`Play ${track.title}`} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#180d14] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"><Play className="h-3.5 w-3.5" /><span>Play</span></button>
        ) : (
          <button type="button" disabled={!onDownload || downloadingTrackId === track.id || ['ready_for_playback', 'available_locally', 'processing', 'download_queued', 'downloading'].includes(track.state)} onClick={() => onDownload?.(track)} title={downloadingTrackId === track.id ? 'Adding to download queue' : 'Download to your Yimzo server'} aria-label={`Download ${track.title}`} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--yimzo-accent-border)] px-3 text-xs font-semibold text-[var(--yimzo-accent)] transition hover:bg-[var(--yimzo-accent)]/10 disabled:cursor-not-allowed disabled:opacity-40"><Download className={`h-3.5 w-3.5 ${downloadingTrackId === track.id ? 'animate-pulse' : ''}`} /><span>{downloadingTrackId === track.id ? 'Queueing' : 'Download'}</span></button>
        )}
        <details className="relative shrink-0">
          <summary role="button" aria-label={`More options for ${track.title}`} title="More options" className="grid h-8 w-8 cursor-pointer list-none place-items-center rounded-full text-zinc-400 transition hover:bg-white/[0.07] hover:text-white [&::-webkit-details-marker]:hidden"><MoreHorizontal className="h-4 w-4" /></summary>
          <div role="menu" aria-label={`Options for ${track.title}`} className="absolute right-0 top-9 z-30 min-w-44 rounded-xl border border-white/10 bg-[#1b1d23] p-1.5 shadow-2xl">
            <button type="button" role="menuitem" disabled={!onToggleFavorite} onClick={(event) => { onToggleFavorite?.(track); const details = event.currentTarget.closest('details'); if (details) details.open = false; }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.07] disabled:opacity-40"><Heart className="h-3.5 w-3.5" /> Add/remove favourite</button>
            <div className="my-1 border-t border-white/[0.07]" />
            <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Add to playlist</p>
            {playlists?.filter((playlist) => playlist.canEdit !== false).map((playlist) => <button key={playlist.id} type="button" role="menuitem" onClick={(event) => { onAddToPlaylist?.(track, playlist.id); const details = event.currentTarget.closest('details'); if (details) details.open = false; }} className="block w-full truncate rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.07]">{playlist.name}</button>)}
            {(!playlists || playlists.filter((playlist) => playlist.canEdit !== false).length === 0) && <p className="px-3 py-2 text-xs text-zinc-500">No editable playlists</p>}
            {track.libraryEntryId != null && onRemoveFromLibrary && <>
              <div className="my-1 border-t border-white/[0.07]" />
              <button type="button" role="menuitem" onClick={(event) => { onRemoveFromLibrary(track); const details = event.currentTarget.closest('details'); if (details) details.open = false; }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-400/[0.08]"><Trash2 className="h-3.5 w-3.5" /> Remove from library</button>
            </>}
          </div>
        </details>
      </div>;
    })}
  </div>;
}
export function CatalogueSection({ title, subtitle, children, action }: {
  title: string; subtitle?: string; children: ReactNode; action?: ReactNode;
}) {
  return <section className="flex flex-col gap-4">
    <div className="flex items-end justify-between gap-3">
      <div><h2 className="text-xl font-semibold tracking-tight text-white">{title}</h2>{subtitle && <p className="mt-1 text-[13px] text-zinc-500">{subtitle}</p>}</div>
      {action}
    </div>
    {children}
  </section>;
}
export function CatalogueEmpty({ title, body }: { title: string; body?: string }) {
  return <div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 text-center"><Music2 className="h-7 w-7 text-zinc-600" /><p className="mt-3 text-sm font-semibold text-zinc-300">{title}</p>{body && <p className="mt-1 max-w-md text-xs leading-5 text-zinc-500">{body}</p>}</div>;
}
