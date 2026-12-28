import { z } from 'zod';

export const CreateLibrarySchema = z.object({
  name: z.string().trim().min(1).max(100),
  path: z.string().trim().min(1).max(512),
});
export type CreateLibraryRequest = z.infer<typeof CreateLibrarySchema>;

export const CreatePlaylistSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional().nullable(),
  isPublic: z.boolean().optional().default(false),
});

export const ImportPlaylistSchema = z.object({
  sourceType: z.enum(['spotify', 'youtube']),
  sourceId: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(100),
  artworkUrl: z.string().url().max(2048).optional().nullable(),
});
export type ImportPlaylistRequest = z.infer<typeof ImportPlaylistSchema>;
export type CreatePlaylistRequest = z.infer<typeof CreatePlaylistSchema>;

export const UpdatePlaylistSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  // Cover bytes are uploaded through POST /api/playlists/:id/cover.
  // PATCH accepts null only to clear the existing cover.
  coverUrl: z.null().optional(),
  isPublic: z.boolean().optional(),
});
export type UpdatePlaylistRequest = z.infer<typeof UpdatePlaylistSchema>;

export const AddPlaylistSongsSchema = z.object({
  songIds: z.array(z.number().int().positive()).min(1).max(500),
});
export type AddPlaylistSongsRequest = z.infer<typeof AddPlaylistSongsSchema>;

export const AddImportedPlaylistSongsSchema = z.object({
  items: z.array(z.object({
    songId: z.number().int().positive(),
    sourcePosition: z.number().int().nonnegative(),
  })).min(1).max(500),
});
export type AddImportedPlaylistSongsRequest = z.infer<typeof AddImportedPlaylistSongsSchema>;

export const SharePlaylistSchema = z.object({
  // userIds is retained for older clients; those shares remain view-only.
  userIds: z.array(z.number().int().positive()).max(100).optional(),
  shares: z.array(z.object({
    userId: z.number().int().positive(),
    permission: z.enum(['view', 'edit']).default('view'),
  })).max(100).optional(),
}).superRefine((value, ctx) => {
  if (value.userIds === undefined && value.shares === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Provide userIds or shares' });
  }
  if (value.userIds !== undefined && value.shares !== undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use either userIds or shares, not both' });
  }
  const ids = value.shares?.map((share) => share.userId) ?? value.userIds ?? [];
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Shared user IDs must be unique' });
  }
});
export type SharePlaylistRequest = z.infer<typeof SharePlaylistSchema>;

export const SongFilterQuerySchema = z.object({
  query: z.string().optional(),
  sort: z.enum(['title', 'artist', 'album', 'recent', 'duration']).default('title'),
  order: z.enum(['asc', 'desc']).default('asc'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  // Cursor is an opaque, server-issued keyset bookmark. Offset remains for older clients.
  cursor: z.string().min(1).max(2048).optional(),
  startsWith: z.string().trim().min(1).max(4).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  playlistId: z.coerce.number().int().positive().optional(),
  artistId: z.coerce.number().int().positive().optional(),
  albumId: z.coerce.number().int().positive().optional(),
  favoritesOnly: z.coerce.boolean().optional(),
  audioMode: z.enum(['original', 'instrumental', 'vocal']).optional(),
});
export type SongFilterQuery = z.infer<typeof SongFilterQuerySchema>;

export const InstantSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(100),
  limit: z.coerce.number().int().min(1).max(8).default(8),
});
export type InstantSearchQuery = z.infer<typeof InstantSearchQuerySchema>;

export const InstantSearchSuggestionSchema = z.object({
  type: z.enum(['song', 'artist', 'album']),
  id: z.string().min(1),
  title: z.string(),
  subtitle: z.string(),
  artworkUrl: z.string().nullable(),
});
export type InstantSearchSuggestion = z.infer<typeof InstantSearchSuggestionSchema>;

 
// Keyset page parameters for the large artist and album catalogue lists.
export const CatalogPageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(2048).optional(),
});
export type CatalogPageQuery = z.infer<typeof CatalogPageQuerySchema>;

export const SongDtoSchema = z.object({
  id: z.number().int().positive(),
  libraryId: z.number().int().positive(),
  artistId: z.number().int().positive(),
  artist: z.string(),
  artists: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
  albumId: z.number().int().positive().nullable(),
  album: z.string().nullable(),
  title: z.string(),
  duration: z.number().int().nonnegative(),
  variant: z.enum(['original', 'instrumental', 'vocal']),
  hasOriginal: z.boolean(),
  hasInstrumental: z.boolean(),
  hasVocal: z.boolean(),
  separationStatus: z.enum(['none', 'pending', 'queued', 'processing', 'ready', 'failed', 'skipped']),
  separationError: z.string().nullable(),
  separationAttempts: z.number().int().nonnegative(),
  separationRequestedAt: z.string().nullable(),
  separationCompletedAt: z.string().nullable(),
  hasLrc: z.boolean(),
  hasElrc: z.boolean(),
  lrcOffsetMs: z.number().int(),
  elrcOffsetMs: z.number().int(),
  artworkUrl: z.string().nullable(),
  artistArtworkUrl: z.string().nullable().optional(),
  albumArtworkUrl: z.string().nullable().optional(),
  year: z.number().int().nullable().optional(),
  trackNumber: z.number().int().nullable().optional(),
  discNumber: z.number().int().nullable().optional(),
  genre: z.string().nullable().optional(),
  isrc: z.string().nullable().optional(),
  albumArtist: z.string().nullable().optional(),
  activeAssetVersion: z.number().int().positive(),
  createdAt: z.string(),
});
export type SongDto = z.infer<typeof SongDtoSchema>;

export const ArtistDtoSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  artworkPath: z.string().nullable(),
  artworkSource: z.string().nullable().optional(),
  artworkSourceUrl: z.string().nullable().optional(),
  artworkVerified: z.boolean().optional(),
  artworkFetchedAt: z.string().nullable().optional(),
  artworkRefreshAfter: z.string().nullable().optional(),
  artworkLibraryId: z.number().int().nullable().optional(),
  musicbrainzId: z.string().nullable().optional(),
  songCount: z.number().int().nonnegative(),
  artistArtworkUrl: z.string().nullable(),
  artworkUrl: z.string().nullable(),
});
export type ArtistDto = z.infer<typeof ArtistDtoSchema>;

export const AlbumDtoSchema = z.object({
  id: z.number().int().positive(),
  artistId: z.number().int().positive(),
  artistName: z.string(),
  title: z.string(),
  year: z.number().int().nullable(),
  artworkPath: z.string().nullable(),
  songCount: z.number().int().nonnegative(),
  artworkUrl: z.string().nullable(),
});
export type AlbumDto = z.infer<typeof AlbumDtoSchema>;

export const CatalogueItemStateSchema = z.enum([
  'catalogue_only',
  'added_to_library',
  'download_queued',
  'downloading',
  'download_failed',
  'available_locally',
  'processing',
  'ready_for_playback',
]);
export type CatalogueItemState = z.infer<typeof CatalogueItemStateSchema>;

export const DiscoveryProviderSchema = z.enum(['local', 'deezer', 'itunes', 'spotify', 'youtube', 'custom']);
export type DiscoveryProvider = z.infer<typeof DiscoveryProviderSchema>;

export const DiscoveryEntityTypeSchema = z.enum(['song', 'album', 'artist', 'playlist']);
export type DiscoveryEntityType = z.infer<typeof DiscoveryEntityTypeSchema>;

export const ExternalFavoriteSchema = z.object({
  provider: DiscoveryProviderSchema,
  externalId: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().max(300).optional().default(''),
  album: z.string().trim().max(300).optional().nullable(),
  artworkUrl: z.string().trim().max(2048).optional().nullable(),
  duration: z.coerce.number().int().min(0).max(86400).optional().default(0),
  externalUrl: z.string().trim().max(2048).optional().nullable(),
  metadataJson: z.record(z.unknown()).optional().nullable(),
});
export type ExternalFavoriteRequest = z.infer<typeof ExternalFavoriteSchema>;

export const DiscoveryItemDtoSchema = z.object({
  id: z.string(),
  type: DiscoveryEntityTypeSchema,
  provider: DiscoveryProviderSchema,
  externalId: z.string(),
  title: z.string(),
  subtitle: z.string(),
  artist: z.string().optional(),
  artists: z.array(z.string()).optional(),
  isExplicit: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  artistUrls: z.record(z.string(), z.string().url()).optional(),
  albumUrl: z.string().url().nullable().optional(),
  releaseType: z.string().nullable().optional(),
  album: z.string().nullable().optional(),
  artworkUrl: z.string().nullable(),
  duration: z.number().int().nonnegative().optional(),
  releaseYear: z.number().int().nullable().optional(),
  isrc: z.string().nullable().optional(),
  versionTag: z.string().nullable().optional(),
  externalUrl: z.string().nullable().optional(),
  previewUrl: z.string().nullable().optional(),
  trackCount: z.number().int().nonnegative().optional(),
  state: CatalogueItemStateSchema,
  inLibrary: z.boolean(),
  libraryEntryId: z.number().int().positive().nullable().optional(),
  localSongId: z.number().int().positive().nullable().optional(),
  localArtistId: z.number().int().positive().nullable().optional(),
  localAlbumId: z.number().int().positive().nullable().optional(),
  localPlaylistId: z.number().int().positive().nullable().optional(),
  matchConfidence: z.number().int().min(0).max(100).nullable().optional(),
  matchReason: z.string().nullable().optional(),
  downloadJobId: z.string().nullable().optional(),
  downloadError: z.string().nullable().optional(),
  hasOriginal: z.boolean().optional(),
  hasInstrumental: z.boolean().optional(),
  hasVocal: z.boolean().optional(),
});
export type DiscoveryItemDto = z.infer<typeof DiscoveryItemDtoSchema>;

export const LibraryEntryDtoSchema = z.object({
  id: z.number().int().positive(),
  userId: z.number().int().positive(),
  entryType: DiscoveryEntityTypeSchema,
  provider: DiscoveryProviderSchema,
  externalId: z.string(),
  songId: z.number().int().positive().nullable(),
  manualOverrideSongId: z.number().int().positive().nullable(),
  downloadJobId: z.string().nullable(),
  title: z.string(),
  artist: z.string(),
  album: z.string().nullable(),
  artworkUrl: z.string().nullable(),
  duration: z.number().int().nonnegative(),
  isrc: z.string().nullable(),
  versionTag: z.string().nullable(),
  releaseYear: z.number().int().nullable(),
  matchConfidence: z.number().int().min(0).max(100).nullable(),
  state: CatalogueItemStateSchema,
  localSong: SongDtoSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LibraryEntryDto = z.infer<typeof LibraryEntryDtoSchema>;

export const CreateLibraryEntrySchema = z.object({
  entryType: DiscoveryEntityTypeSchema,
  provider: DiscoveryProviderSchema,
  externalId: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().max(300).optional().default(''),
  album: z.string().trim().max(300).optional().nullable(),
  artworkUrl: z.string().trim().max(2048).optional().nullable(),
  duration: z.coerce.number().int().min(0).max(86400).optional().default(0),
  isrc: z.string().trim().max(64).optional().nullable(),
  versionTag: z.string().trim().max(120).optional().nullable(),
  releaseYear: z.coerce.number().int().min(1900).max(2100).optional().nullable(),
  externalUrl: z.string().trim().max(2048).optional().nullable(),
  songId: z.coerce.number().int().positive().optional().nullable(),
  downloadJobId: z.string().trim().max(128).optional().nullable(),
  metadataJson: z.record(z.unknown()).optional().nullable(),
});
export type CreateLibraryEntryRequest = z.infer<typeof CreateLibraryEntrySchema>;

export const MatchCorrectionSchema = z.object({
  songId: z.coerce.number().int().positive().nullable(),
});
export type MatchCorrectionRequest = z.infer<typeof MatchCorrectionSchema>;

export const DownloadCollectionTrackSchema = z.object({
  provider: DiscoveryProviderSchema.optional(),
  externalId: z.string().trim().min(1).max(255).optional(),
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().min(1).max(300),
  artists: z.array(z.string().trim().min(1).max(200)).optional(),
  album: z.string().trim().max(300).optional().nullable(),
  artworkUrl: z.string().trim().max(2048).optional().nullable(),
  duration: z.coerce.number().int().min(0).max(86400).optional().default(0),
  trackNumber: z.coerce.number().int().positive().optional().nullable(),
  discNumber: z.coerce.number().int().positive().optional().nullable(),
  releaseYear: z.coerce.number().int().min(1900).max(2100).optional().nullable(),
  isrc: z.string().trim().max(64).optional().nullable(),
  versionTag: z.string().trim().max(120).optional().nullable(),
  spotifyUrl: z.string().trim().max(2048).optional().nullable(),
  youtubeUrl: z.string().trim().max(2048).optional().nullable(),
});

export const DownloadCollectionSchema = z.object({
  sourceApp: z.enum(['yimzo']).optional(),
  collectionType: z.enum(['album', 'playlist', 'artist', 'song']),
  provider: DiscoveryProviderSchema,
  externalId: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().max(300).optional().default(''),
  artworkUrl: z.string().trim().max(2048).optional().nullable(),
  tracks: z.array(DownloadCollectionTrackSchema).min(1).max(200),
  saveCollectionToLibrary: z.boolean().optional().default(true),
  createLocalPlaylist: z.boolean().optional().default(false),
  targetPlaylistId: z.coerce.number().int().positive().optional(),
});
export type DownloadCollectionRequest = z.infer<typeof DownloadCollectionSchema>;

export const UpdateSongMetadataSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  artist: z.string().trim().min(1).max(300).optional(),
  artists: z.array(z.string().trim().min(1).max(200)).min(1).max(20).optional(),
  album: z.string().trim().max(300).nullable().optional(),
  albumArtist: z.string().trim().max(300).nullable().optional(),
  trackNumber: z.coerce.number().int().min(1).max(999).nullable().optional(),
  discNumber: z.coerce.number().int().min(1).max(99).nullable().optional(),
  year: z.coerce.number().int().min(1900).max(2100).nullable().optional(),
  releaseDate: z.string().trim().max(32).nullable().optional(),
  genre: z.string().trim().max(120).nullable().optional(),
  isrc: z.string().trim().max(64).nullable().optional(),
  writeTags: z.boolean().optional().default(true),
});
export type UpdateSongMetadataRequest = z.infer<typeof UpdateSongMetadataSchema>;

export const UpdateSongVisibilitySchema = z.object({
  isHidden: z.boolean(),
});
export type UpdateSongVisibilityRequest = z.infer<typeof UpdateSongVisibilitySchema>;

export const ArtworkSourceUrlSchema = z.object({
  url: z.string().trim().url().max(2048),
});
export type ArtworkSourceUrlRequest = z.infer<typeof ArtworkSourceUrlSchema>;

export const CopyPlaylistSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
});
export type CopyPlaylistRequest = z.infer<typeof CopyPlaylistSchema>;

export const BatchFavoritesSchema = z.object({
  add: z.array(z.coerce.number().int().positive()).max(500).optional(),
  remove: z.array(z.coerce.number().int().positive()).max(500).optional(),
  songIds: z.array(z.coerce.number().int().positive()).max(1000).optional(),
});
export type BatchFavoritesRequest = z.infer<typeof BatchFavoritesSchema>;

export const BlockedArtistRequestSchema = z.object({
  artist: z.string().trim().min(1).max(200),
});
export type BlockedArtistRequest = z.infer<typeof BlockedArtistRequestSchema>;

export const RecordListenSchema = z.object({
  playId: z.string().trim().min(1).max(128).optional(),
  songId: z.coerce.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().min(1).max(300),
  album: z.string().trim().max(300).nullable().optional(),
  genre: z.string().trim().max(120).nullable().optional(),
  durationSeconds: z.coerce.number().int().min(0).max(86400).default(0),
  playedAt: z.string().datetime().optional(),
});
export type RecordListenRequest = z.infer<typeof RecordListenSchema>;

