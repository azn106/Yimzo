import type { CatalogueItemState } from '../types/catalogue.ts';

export interface CatalogueStateVisual {
  label: string;
  textClass: string;
  dotClass: string;
  isPlayable: boolean;
  isActive: boolean;
}

const STATE_VISUALS: Record<CatalogueItemState, CatalogueStateVisual> = {
  catalogue_only: {
    label: 'Catalogue',
    textClass: 'text-zinc-400',
    dotClass: 'bg-zinc-500',
    isPlayable: false,
    isActive: false,
  },
  added_to_library: {
    label: 'In Library',
    textClass: 'text-zinc-200',
    dotClass: 'bg-zinc-300',
    isPlayable: false,
    isActive: false,
  },
  download_queued: {
    label: 'Queued',
    textClass: 'text-amber-300',
    dotClass: 'bg-amber-400',
    isPlayable: false,
    isActive: true,
  },
  downloading: {
    label: 'Downloading',
    textClass: 'text-sky-300',
    dotClass: 'bg-sky-400',
    isPlayable: false,
    isActive: true,
  },
  download_failed: {
    label: 'Failed',
    textClass: 'text-red-400',
    dotClass: 'bg-red-400',
    isPlayable: false,
    isActive: false,
  },
  available_locally: {
    label: 'Local',
    textClass: 'text-emerald-300',
    dotClass: 'bg-emerald-400',
    isPlayable: true,
    isActive: false,
  },
  processing: {
    label: 'Processing Stems',
    textClass: 'text-violet-300',
    dotClass: 'bg-violet-400',
    isPlayable: true,
    isActive: true,
  },
  ready_for_playback: {
    label: 'Ready',
    textClass: 'text-emerald-400',
    dotClass: 'bg-emerald-400',
    isPlayable: true,
    isActive: false,
  },
};

export function getCatalogueStateVisual(state?: CatalogueItemState | null): CatalogueStateVisual {
  if (!state) return STATE_VISUALS.catalogue_only;
  return STATE_VISUALS[state] ?? STATE_VISUALS.catalogue_only;
}

export function resolveArtistArtworkSrc(
  artist: { artistArtworkUrl?: string | null; artworkUrl?: string | null } | null | undefined,
  version = 0,
): string | null {
  const baseUrl = artist?.artistArtworkUrl ?? artist?.artworkUrl ?? null;
  if (!baseUrl || typeof baseUrl !== 'string') return null;
  const trimmed = baseUrl.trim();
  if (!trimmed) return null;
  if (version > 0) {
    const sep = trimmed.includes('?') ? '&' : '?';
    return `${trimmed}${sep}v=${version}`;
  }
  return trimmed;
}

export function resolveAlbumArtworkSrc(
  album: { id?: number | null; artworkUrl?: string | null; artworkPath?: string | null; hasArtwork?: boolean } | null | undefined,
): string | null {
  if (album?.artworkUrl && typeof album.artworkUrl === 'string' && album.artworkUrl.trim()) {
    return album.artworkUrl.trim();
  }
  if (album?.id && (album?.artworkPath || album?.hasArtwork)) {
    return `/api/albums/${album.id}/artwork`;
  }
  return null;
}

export function formatDurationSeconds(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}
