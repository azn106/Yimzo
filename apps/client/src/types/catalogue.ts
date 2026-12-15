export type CatalogueItemState =
  | 'catalogue_only'
  | 'added_to_library'
  | 'download_queued'
  | 'downloading'
  | 'download_failed'
  | 'available_locally'
  | 'processing'
  | 'ready_for_playback';

export type DiscoveryProvider = 'local' | 'deezer' | 'itunes' | 'spotify' | 'youtube' | 'custom';

export type DiscoveryEntityType = 'song' | 'album' | 'artist' | 'playlist';

export interface SongDto {
  id: number;
  libraryId: number | null;
  artistId: number;
  artist: string;
  artists: Array<{ id: number; name: string }>;
  albumId: number | null;
  album: string | null;
  title: string;
  duration: number;
  variant: 'original' | 'instrumental' | 'vocal';
  hasOriginal: boolean;
  hasInstrumental: boolean;
  hasVocal?: boolean;
  separationStatus: string;
  separationError: string | null;
  separationAttempts?: number;
  separationRequestedAt?: string | null;
  separationCompletedAt?: string | null;
  hasLrc: boolean;
  hasElrc: boolean;
  lrcOffsetMs: number;
  elrcOffsetMs: number;
  artworkUrl: string | null;
  artistArtworkUrl?: string | null;
  albumArtworkUrl?: string | null;
  year?: number | null;
  trackNumber?: number | null;
  discNumber?: number | null;
  genre?: string | null;
  isrc?: string | null;
  albumArtist?: string | null;
  activeAssetVersion: number;
  createdAt: string;
}

export interface DiscoveryItemDto {
  id: string;
  type: DiscoveryEntityType;
  provider: DiscoveryProvider;
  externalId: string;
  title: string;
  subtitle: string;
  artist?: string;
  artists?: string[];
  album?: string | null;
  artworkUrl: string | null;
  duration?: number;
  releaseYear?: number | null;
  isrc?: string | null;
  versionTag?: string | null;
  externalUrl?: string | null;
  previewUrl?: string | null;
  trackCount?: number;
  state: CatalogueItemState;
  inLibrary: boolean;
  libraryEntryId?: number | null;
  localSongId?: number | null;
  localArtistId?: number | null;
  localAlbumId?: number | null;
  localPlaylistId?: number | null;
  matchConfidence?: number | null;
  matchReason?: string | null;
  downloadJobId?: string | null;
  downloadError?: string | null;
  hasOriginal?: boolean;
  hasInstrumental?: boolean;
  hasVocal?: boolean;
}

export interface LibraryEntryDto {
  id: number;
  userId: number;
  entryType: DiscoveryEntityType;
  provider: DiscoveryProvider;
  externalId: string;
  songId: number | null;
  manualOverrideSongId: number | null;
  downloadJobId: string | null;
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  duration: number;
  isrc: string | null;
  versionTag: string | null;
  releaseYear: number | null;
  matchConfidence: number | null;
  state: CatalogueItemState;
  localSong?: SongDto | null;
  createdAt: string;
  updatedAt: string;
}
