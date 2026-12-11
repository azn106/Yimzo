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
  userIds: z.array(z.number().int().positive()).max(100),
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
  separationStatus: z.enum(['none', 'pending', 'queued', 'processing', 'ready', 'failed', 'skipped']).optional(),
  separationError: z.string().nullable().optional(),
  separationAttempts: z.number().int().nonnegative().optional(),
  separationRequestedAt: z.string().nullable().optional(),
  separationCompletedAt: z.string().nullable().optional(),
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
