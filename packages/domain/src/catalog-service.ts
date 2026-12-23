import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import * as mm from 'music-metadata';
import {
  formatArtistDisplay,
  matchSong,
  parseArtists,
  isLrcContentValid,
} from '@yimsta/shared';
import { isPathWithinRoot, matchesSidecarLyricStem, parseLyricSidecarFilename } from './library-paths.js';
import { detectArtistArtworkFormat, saveArtistArtworkAtomic } from './artist-artwork.js';
import { writeMp3Tags } from './mp3-tagging.js';
import type {
  AlbumDto,
  ArtistDto,
  BatchFavoritesRequest,
  SongDto,
  SongFilterQuery,
  UpdateSongMetadataRequest,
} from '@yimsta/contracts';
import type { MediaAssetRecord } from '@yimsta/db';
import type {
  AlbumRecord,
  ArtistRecord,
  BlockedArtistRecord,
  ExternalFavoriteRecord,
  LibraryEntryRecord,
  LibraryRecord,
  ListenEventRecord,
  LyricAssetRecord,
  LyricRecord,
  MediaVariant,
  PlaylistRecord,
  SeparationStatus,
  SongRecord,
} from '@yimsta/db';

export function resolveArtistArtworkUrl(
  artist: Pick<ArtistRecord, 'id' | 'artworkPath' | 'artworkVerified'> | null | undefined,
): string | null {
  if (!artist || !artist.artworkPath || !artist.artworkPath.trim()) return null;
  if (artist.artworkVerified !== true) return null;
  return `/api/artists/${artist.id}/artwork`;
}

function detectArtworkMime(data: Buffer): string | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.flac',
  '.m4a',
  '.mp4',
  '.aac',
  '.ogg',
  '.oga',
  '.opus',
  '.wav',
  '.wave',
  '.wma',
  '.aiff',
  '.aif',
  '.webm',
]);

export function cleanSongTitle(rawTitle: string): string {
  if (!rawTitle) return '';
  let title = rawTitle.trim();
  title = title.replace(
    /\s*[\(\[\{]\s*(?:official\s+)?(?:instrumental|inst\.?|karaoke|backing\s+version|backing\s+track|backing|vocals?|vocal|acapella|acappella)\s*(?:version|track)?\s*[\)\]\}]\s*$/gi,
    '',
  );
  title = title.replace(
    /\s*-\s*(?:official\s+)?(?:instrumental|inst\.?|karaoke|backing\s+version|backing\s+track|backing|vocals?|vocal|acapella|acappella)\s*(?:version|track)?\s*$/gi,
    '',
  );
  title = title.replace(/\s*\((instrumental|karaoke|vocals|backing version|backing)\)\s*/gi, '');
  return title.trim() || rawTitle.trim();
}

export function normalizeSongTitle(title: string): string {
  return cleanSongTitle(title).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function detectAudioVariant(
  baseName: string,
  title?: string,
): 'original' | 'instrumental' | 'vocal' {
  const lowerBase = baseName.toLowerCase();
  const lowerTitle = (title || '').toLowerCase();
  const isInst = (t: string) =>
    /\b(instrumental|karaoke|backing)\b/i.test(t) ||
    /[\(\[\{_\-\s](inst|inst\.)[\)\]\}_\-\s]/i.test(t) ||
    /[\(\[\{_\-\s](inst|inst\.)\s*$/i.test(t) ||
    /^inst[\-_\s]/i.test(t) ||
    t.endsWith('(inst)') ||
    t.endsWith('[inst]') ||
    t.endsWith('_inst') ||
    t.endsWith('-inst');
  const isVoc = (t: string) => /\b(vocals?|acapella|acappella)\b/i.test(t);
  if (isInst(lowerBase) || isInst(lowerTitle)) return 'instrumental';
  if (isVoc(lowerBase) || isVoc(lowerTitle)) return 'vocal';
  return 'original';
}

export interface CatalogRepositoryPort {
  listLibraries(): Promise<LibraryRecord[]>;
  findLibraryById(id: number): Promise<LibraryRecord | null>;
  findLibraryByPath(libPath: string): Promise<LibraryRecord | null>;
  createLibrary(name: string, libPath: string): Promise<LibraryRecord>;
  deleteLibrary(id: number): Promise<boolean>;
  updateLibraryScanTimestamp(id: number, at: Date): Promise<void>;

  getOrCreateArtist(name: string): Promise<ArtistRecord>;
  updateArtistMetadata(
    id: number,
    patch: Partial<Pick<ArtistRecord, 'artworkPath' | 'artworkSource' | 'artworkSourceUrl' | 'artworkVerified' | 'artworkFetchedAt' | 'artworkRefreshAfter' | 'artworkLibraryId' | 'musicbrainzId'>>,
  ): Promise<ArtistRecord | null>;
  getOrCreateAlbum(params: {
    artistId: number;
    title: string;
    year?: number | null;
    artworkPath?: string | null;
  }): Promise<AlbumRecord>;
  updateAlbumMetadata(
    albumId: number,
    patch: Partial<Pick<AlbumRecord, 'title' | 'year' | 'artworkPath'>>,
  ): Promise<AlbumRecord | null>;
  listArtists(): Promise<Array<ArtistRecord & { songCount: number }>>;
  getArtistById(id: number): Promise<ArtistRecord | null>;
  listAlbums(): Promise<Array<AlbumRecord & { artistName: string; songCount: number }>>;
  listRecentAlbums?(limit: number): Promise<Array<AlbumRecord & { artistName: string; songCount: number; artistArtworkPath?: string | null; artistArtworkVerified?: boolean }>>;
  listArtistsPage(filter: { limit: number; afterName?: string; afterId?: number }): Promise<{ rows: Array<ArtistRecord & { songCount: number }>; total: number }>;
  listAlbumsPage(filter: { limit: number; afterTitle?: string; afterId?: number }): Promise<{ rows: Array<AlbumRecord & { artistName: string; songCount: number; artistArtworkPath?: string | null; artistArtworkVerified?: boolean }>; total: number }>;

  searchInstant?(query: string, limit: number): Promise<Array<{
    type: 'song' | 'artist' | 'album'; id: string; title: string; subtitle: string; artworkUrl: string | null;
  }>>;
  listSongs(filter?: {
    playlistId?: number;
    artistId?: number;
    albumId?: number;
    favoritesForUserId?: number;
  }): Promise<SongRecord[]>;
  listSongsPage?(filter: {
    playlistId?: number;
    artistId?: number;
    albumId?: number;
    favoritesForUserId?: number;
    query?: string;
    startsWith?: string;
    audioMode?: MediaVariant;
    sort: 'title' | 'artist' | 'album' | 'recent' | 'duration';
    order: 'asc' | 'desc';
    limit: number;
    offset?: number;
    cursorValue?: string | number;
    cursorId?: number;
  }): Promise<{ rows: SongRecord[]; total: number }>;
  findSongById(id: number): Promise<SongRecord | null>;
  findSongsByIds(ids: number[]): Promise<SongRecord[]>;
  deleteSong(id: number): Promise<boolean>;
  findSongsByLibrary(libraryId: number): Promise<SongRecord[]>;
  listSongsForSeparation?(statuses?: SeparationStatus[]): Promise<SongRecord[]>;
  listRecentSeparationSongs?(limit?: number): Promise<SongRecord[]>;
  upsertSongFromScan(params: {
    libraryId: number;
    primaryArtistId: number;
    artistIds: number[];
    albumId: number | null;
    title: string;
    normalizedTitle: string;
    audioPath: string;
    isInstrumental?: boolean;
    variant?: MediaVariant;
    duration: number;
    fileSize: number;
    format: string;
    year?: number | null;
    trackNumber?: number | null;
    discNumber?: number | null;
    genre?: string | null;
    albumArtist?: string | null;
    releaseDate?: string | null;
    isrc?: string | null;
    metadataProvenance?: string | null;
    artworkPath?: string | null;
  }): Promise<SongRecord>;
  updateSongPathsAndVersion(
    songId: number,
    patch: Partial<SongRecord>,
  ): Promise<SongRecord | null>;
  updateSongMetadata(
    songId: number,
    patch: {
      title?: string;
      normalizedTitle?: string;
      artistId?: number;
      artistIds?: number[];
      albumId?: number | null;
      trackNumber?: number | null;
      discNumber?: number | null;
      year?: number | null;
      genre?: string | null;
      albumArtist?: string | null;
      releaseDate?: string | null;
      isrc?: string | null;
    },
  ): Promise<SongRecord | null>;
  setSongHidden(songId: number, isHidden: boolean): Promise<SongRecord | null>;
  listHiddenSongs(): Promise<SongRecord[]>;
  getSongArtists(songId: number): Promise<ArtistRecord[]>;
  getAlbumById(albumId: number): Promise<AlbumRecord | null>;
  getLyricsBySongId(songId: number): Promise<LyricRecord | null>;
  getSongArtistsForSongs?(songIds: number[]): Promise<Map<number, ArtistRecord[]>>;
  getAlbumsByIds?(albumIds: number[]): Promise<Map<number, AlbumRecord>>;
  getLyricsBySongIds?(songIds: number[]): Promise<Map<number, LyricRecord>>;
  upsertLyricsPaths(params: {
    songId: number;
    lrcPath?: string | null;
    elrcPath?: string | null;
    source?: string | null;
  }): Promise<LyricRecord>;
  listLyricAssets(songId: number): Promise<LyricAssetRecord[]>;
  reconcileLocalLyricAsset(params: {
    songId: number;
    format: 'lrc' | 'elrc' | 'txt';
    language?: string;
    filePath: string;
    checksum: string;
    source?: string | null;
  }): Promise<LyricAssetRecord>;
  deactivateMissingLocalLyricAssets(songId: number, presentPaths: string[]): Promise<number>;
  deactivateLyricAssetsByFormat(songId: number, format: 'lrc' | 'elrc' | 'txt'): Promise<number>;
  deactivateAllLyricAssets(songId: number): Promise<number>;

  listPlaylistsForUser(userId: number): Promise<Array<PlaylistRecord & { songCount: number; shared: boolean }>>;
  findPlaylistById(id: number): Promise<PlaylistRecord | null>;
  findImportedPlaylist(userId: number, sourceType: string, sourceId: string): Promise<PlaylistRecord | null>;
  getPlaylistWithSongs(playlistId: number, userId: number): Promise<{
    playlist: PlaylistRecord;
    songIds: number[];
    songOccurrences?: Array<{ id: number; songId: number; position: number }>;
    sharedUserIds: number[];
    sharedUsers: Array<{ userId: number; permission: 'view' | 'edit' }>;
  } | null>;
  createPlaylist(
    userId: number,
    name: string,
    description?: string | null,
    isPublic?: boolean,
    source?: { sourceType: string; sourceId: string },
  ): Promise<PlaylistRecord>;
  copyPlaylist(sourcePlaylistId: number, userId: number, newName?: string): Promise<PlaylistRecord | null>;
  updatePlaylist(playlistId: number, userId: number, patch: { name?: string; description?: string | null; coverPath?: string | null; isPublic?: boolean }): Promise<PlaylistRecord | null>;
  deletePlaylist(playlistId: number, userId: number): Promise<boolean>;
  addSongsToPlaylist(playlistId: number, userId: number, songIds: number[]): Promise<void>;
  addImportedSongsToPlaylist(
    playlistId: number,
    userId: number,
    items: Array<{ songId: number; sourcePosition: number }>,
  ): Promise<void>;
  removeSongFromPlaylist(playlistId: number, userId: number, songId: number): Promise<void>;
  removePlaylistOccurrence(playlistId: number, userId: number, occurrenceId: number): Promise<void>;
  reorderPlaylistOccurrences(playlistId: number, userId: number, orders: Array<{ playlistSongId: number; position: number }>): Promise<void>;
  sharePlaylist(
    playlistId: number,
    userId: number,
    targetUsers: Array<{ userId: number; permission: 'view' | 'edit' }>,
  ): Promise<void>;

  addFavorite(userId: number, songId: number): Promise<void>;
  removeFavorite(userId: number, songId: number): Promise<void>;
  clearFavorites(userId: number): Promise<number>;
  listFavoriteSongIds(userId: number): Promise<number[]>;
  listExternalFavorites(userId: number): Promise<ExternalFavoriteRecord[]>;
  upsertExternalFavorite(params: Omit<ExternalFavoriteRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<ExternalFavoriteRecord>;
  removeExternalFavorite(userId: number, provider: string, externalId: string): Promise<boolean>;

  listLibraryEntries?(userId: number): Promise<LibraryEntryRecord[]>;
  findLibraryEntryById?(id: number, userId: number): Promise<LibraryEntryRecord | null>;
  findLibraryEntryByExternalKey?(
    userId: number,
    entryType: LibraryEntryRecord['entryType'],
    provider: string,
    externalId: string,
  ): Promise<LibraryEntryRecord | null>;
  upsertLibraryEntry?(params: {
    userId: number;
    entryType: LibraryEntryRecord['entryType'];
    provider: string;
    externalId: string;
    songId?: number | null;
    manualOverrideSongId?: number | null;
    downloadJobId?: string | null;
    title: string;
    artist?: string;
    album?: string | null;
    artworkUrl?: string | null;
    duration?: number;
    isrc?: string | null;
    versionTag?: string | null;
    releaseYear?: number | null;
    matchConfidence?: number | null;
    metadataJson?: Record<string, unknown> | null;
  }): Promise<LibraryEntryRecord>;
  deleteLibraryEntry?(userId: number, id: number): Promise<boolean>;
  setLibraryEntryMatchOverride?(
    userId: number,
    entryId: number,
    songId: number | null,
    matchConfidence?: number | null,
  ): Promise<LibraryEntryRecord | null>;

  listBlockedArtists?(userId: number): Promise<BlockedArtistRecord[]>;
  addBlockedArtist?(params: {
    userId: number;
    artistName: string;
    normalizedName: string;
  }): Promise<BlockedArtistRecord[]>;
  removeBlockedArtist?(userId: number, normalizedName: string): Promise<BlockedArtistRecord[]>;

  recordListenEvent?(params: {
    id: string;
    userId: number;
    songId: number | null;
    title: string;
    artist: string;
    album: string | null;
    genre: string | null;
    durationSeconds: number;
    playedAt: Date;
  }): Promise<{ entry: ListenEventRecord; duplicate: boolean; totalRecorded: number }>;
  listListenEvents?(userId: number, opts?: { since?: Date; until?: Date; limit?: number }): Promise<ListenEventRecord[]>;
  clearListenEvents?(userId: number): Promise<number>;
}

export interface CanonicalImportMetadata {
  title?: string;
  artist?: string;
  artists?: string[];
  album?: string;
  albumArtist?: string | null;
  duration?: number;
  trackNumber?: number | null;
  discNumber?: number | null;
  genre?: string | null;
  year?: number | null;
  releaseDate?: string | null;
  isrc?: string | null;
  provenance?: string | null;
  artworkBuffer?: Buffer;
  artworkMime?: string;
}

export class CatalogService {
  constructor(
    private readonly repo: CatalogRepositoryPort,
    private readonly artworkDir: string,
  ) {}

  async saveArtworkBuffer(data: Buffer, mime?: string): Promise<string> {
    await fs.mkdir(this.artworkDir, { recursive: true });
    let ext = 'jpg';
    const fmt = (detectArtworkMime(data) || mime || '').toLowerCase();
    if (fmt.includes('png')) ext = 'png';
    else if (fmt.includes('webp')) ext = 'webp';

    const sha = crypto.createHash('sha256').update(data).digest('hex');
    const filename = `${sha}.${ext}`;
    const target = path.join(this.artworkDir, filename);
    if (!fsSync.existsSync(target)) {
      await fs.writeFile(target, data);
    }
    return filename;
  }

  async resolveArtworkFile(artworkPath: string): Promise<string | null> {
    const safeBase = path.basename(artworkPath);
    const full = path.resolve(this.artworkDir, safeBase);
    if (!full.startsWith(path.resolve(this.artworkDir))) return null;
    return fsSync.existsSync(full) ? full : null;
  }

  async resolveArtistArtworkFile(artist: ArtistRecord): Promise<string | null> {
    if (!artist.artworkPath) return null;
    if (!artist.artworkLibraryId) {
      // Only old hash-based filenames belong to the shared artwork cache. A relative
      // artist-folder path must never fall back to a same-named cache file.
      if (artist.artworkPath.includes('/') || artist.artworkPath.includes('\\')) return null;
      return this.resolveArtworkFile(artist.artworkPath);
    }
    const library = await this.repo.findLibraryById(artist.artworkLibraryId);
    if (!library || path.isAbsolute(artist.artworkPath)) return null;
    const resolved = path.resolve(library.path, artist.artworkPath);
    if (!(await isPathWithinRoot(resolved, library.path))) return null;
    try {
      const stat = await fs.stat(resolved);
      return stat.isFile() ? resolved : null;
    } catch {
      return null;
    }
  }

  async toSongDtos(songs: SongRecord[]): Promise<SongDto[]> {
    if (songs.length === 0) return [];
    const { getSongArtistsForSongs, getAlbumsByIds, getLyricsBySongIds } = this.repo;
    if (!getSongArtistsForSongs || !getAlbumsByIds || !getLyricsBySongIds) {
      return Promise.all(songs.map((song) => this.toSongDto(song)));
    }

    const songIds = songs.map((song) => song.id);
    const albumIds = [...new Set(songs.flatMap((song) => song.albumId ? [song.albumId] : []))];
    const [artistsBySong, albumsById, lyricsBySong] = await Promise.all([
      getSongArtistsForSongs.call(this.repo, songIds),
      getAlbumsByIds.call(this.repo, albumIds),
      getLyricsBySongIds.call(this.repo, songIds),
    ]);

    return Promise.all(songs.map((song) => this.toSongDto(song, {
      artistRows: artistsBySong.get(song.id) ?? [],
      album: song.albumId ? albumsById.get(song.albumId) ?? null : null,
      lyric: lyricsBySong.get(song.id) ?? null,
    })));
  }

  async toSongDto(
    song: SongRecord,
    metadata?: { artistRows: ArtistRecord[]; album: AlbumRecord | null; lyric: LyricRecord | null },
  ): Promise<SongDto> {
    const artistRows = metadata?.artistRows ?? await this.repo.getSongArtists(song.id);
    const album = metadata ? metadata.album : song.albumId ? await this.repo.getAlbumById(song.albumId) : null;
    const lyric = metadata ? metadata.lyric : await this.repo.getLyricsBySongId(song.id);

    const hasLrc = Boolean(
      (lyric?.lrcPath && fsSync.existsSync(lyric.lrcPath)) ||
        (lyric?.elrcPath && fsSync.existsSync(lyric.elrcPath)),
    );
    const hasElrc = Boolean(lyric?.elrcPath && fsSync.existsSync(lyric.elrcPath));

    return {
      id: song.id,
      libraryId: song.libraryId,
      artistId: song.artistId,
      artist: formatArtistDisplay(artistRows),
      artists: artistRows.map((a) => ({ id: a.id, name: a.name })),
      albumId: song.albumId,
      album: album?.title ?? null,
      title: song.title,
      duration: song.duration,
      variant: song.variant,
      hasOriginal: Boolean(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)),
      hasInstrumental: Boolean(song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath)),
      hasVocal: Boolean(song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath)),
      separationStatus: song.separationStatus ?? 'none',
      separationError: song.separationError ?? null,
      separationAttempts: song.separationAttempts ?? 0,
      separationRequestedAt: song.separationRequestedAt?.toISOString() ?? null,
      separationCompletedAt: song.separationCompletedAt?.toISOString() ?? null,
      hasLrc,
      hasElrc,
      lrcOffsetMs: song.lrcOffsetMs,
      elrcOffsetMs: song.elrcOffsetMs,
      // A song artwork URL is a universal fallback endpoint: it serves the song
      // cover first, then album art, then artist art. This also keeps Now Playing
      // and Android media-session metadata on one stable artwork URL.
      artworkUrl: song.artworkPath || album?.artworkPath || artistRows.some((artist) => Boolean(resolveArtistArtworkUrl(artist)))
        ? `/api/songs/${song.id}/artwork`
        : null,
      artistArtworkUrl: resolveArtistArtworkUrl(artistRows[0]),
      albumArtworkUrl: album?.artworkPath ? `/api/albums/${album.id}/artwork` : null,
      year: song.year ?? null,
      trackNumber: song.trackNumber ?? null,
      discNumber: song.discNumber ?? null,
      genre: song.genre ?? null,
      isrc: song.isrc ?? null,
      albumArtist: song.albumArtist ?? null,
      activeAssetVersion: song.activeAssetVersion,
      createdAt: song.createdAt.toISOString(),
    };
  }

  toArtistDto(artist: ArtistRecord & { songCount?: number }): ArtistDto {
    const artistArtworkUrl = resolveArtistArtworkUrl(artist);
    return {
      id: artist.id,
      name: artist.name,
      artworkPath: artist.artworkPath ?? null,
      artworkSource: artist.artworkSource ?? null,
      artworkSourceUrl: artist.artworkSourceUrl ?? null,
      artworkVerified: Boolean(artist.artworkVerified),
      artworkFetchedAt: artist.artworkFetchedAt ? artist.artworkFetchedAt.toISOString() : null,
      artworkRefreshAfter: artist.artworkRefreshAfter ? artist.artworkRefreshAfter.toISOString() : null,
      artworkLibraryId: artist.artworkLibraryId ?? null,
      musicbrainzId: artist.musicbrainzId ?? null,
      songCount: artist.songCount ?? 0,
      artistArtworkUrl,
      artworkUrl: artistArtworkUrl,
    };
  }

  toAlbumDto(
    album: AlbumRecord & {
      artistName?: string;
      songCount?: number;
      artistArtworkPath?: string | null;
      artistArtworkVerified?: boolean;
    },
    artistOverride?: ArtistRecord | null,
  ): AlbumDto {
    const hasArtistFallback = artistOverride
      ? Boolean(resolveArtistArtworkUrl(artistOverride))
      : Boolean(album.artistArtworkPath && album.artistArtworkVerified === true);
    return {
      id: album.id,
      artistId: album.artistId,
      artistName: album.artistName ?? artistOverride?.name ?? 'Unknown Artist',
      title: album.title,
      year: album.year ?? null,
      artworkPath: album.artworkPath ?? null,
      songCount: album.songCount ?? 0,
      artworkUrl: album.artworkPath || hasArtistFallback
        ? `/api/albums/${album.id}/artwork`
        : null,
    };
  }

  async getArtistDetail(id: number): Promise<{
    artist: ArtistDto;
    albums: AlbumDto[];
    songs: SongDto[];
  } | null> {
    const artist = await this.repo.getArtistById(id);
    if (!artist) return null;
    const [rawSongs, rawAlbums] = await Promise.all([
      this.repo.listSongs({ artistId: id }),
      this.repo.listAlbums(),
    ]);
    const availableSongs = rawSongs.filter((song) =>
      Boolean(song.mainAudioPath || song.instrumentalAudioPath || song.vocalAudioPath),
    );
    const songs = await this.toSongDtos(availableSongs);
    const linkedAlbumIds = new Set(availableSongs.map((song) => song.albumId).filter((aid): aid is number => Boolean(aid)));
    const artistAlbums = rawAlbums
      .filter((album) => album.artistId === id || linkedAlbumIds.has(album.id))
      .map((album) => this.toAlbumDto(album, album.artistId === id ? artist : undefined));
    return {
      artist: this.toArtistDto({ ...artist, songCount: songs.length }),
      albums: artistAlbums,
      songs,
    };
  }

  async getAlbumDetail(id: number): Promise<{
    album: AlbumDto;
    artist: ArtistDto | null;
    songs: SongDto[];
  } | null> {
    const album = await this.repo.getAlbumById(id);
    if (!album) return null;
    const [artist, rawSongs] = await Promise.all([
      this.repo.getArtistById(album.artistId),
      this.repo.listSongs({ albumId: id }),
    ]);
    const availableSongs = rawSongs.filter((song) =>
      Boolean(song.mainAudioPath || song.instrumentalAudioPath || song.vocalAudioPath),
    );
    const songs = await this.toSongDtos(availableSongs);
    const sortedSongs = [...songs].sort((a, b) =>
      (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
      (a.trackNumber ?? 9999) - (b.trackNumber ?? 9999) ||
      a.id - b.id,
    );
    return {
      album: this.toAlbumDto({ ...album, artistName: artist?.name ?? 'Unknown Artist', songCount: sortedSongs.length }, artist),
      artist: artist ? this.toArtistDto(artist) : null,
      songs: sortedSongs,
    };
  }

  async querySongs(filter: SongFilterQuery, userId?: number): Promise<{ items: SongDto[]; total: number; nextCursor: string | null }> {
    if (this.repo.listSongsPage) {
      type CursorPayload = { version: 1; sort: SongFilterQuery['sort']; order: SongFilterQuery['order']; filterKey: string; value: string | number; id: number };
      const filterKey = crypto.createHash('sha256').update(JSON.stringify({
        playlistId: filter.playlistId ?? null,
        artistId: filter.artistId ?? null,
        albumId: filter.albumId ?? null,
        favoritesOnly: Boolean(filter.favoritesOnly),
        favoritesUserId: filter.favoritesOnly ? userId ?? null : null,
        audioMode: filter.audioMode ?? null,
        query: filter.query?.trim() ?? '',
        startsWith: filter.startsWith?.trim().toLowerCase() ?? '',
      })).digest('base64url');
      let cursor: CursorPayload | undefined;
      if (filter.cursor) {
        try {
          const decoded = JSON.parse(Buffer.from(filter.cursor, 'base64url').toString('utf8')) as Partial<CursorPayload>;
          if (
            decoded.version !== 1 ||
            decoded.sort !== filter.sort ||
            decoded.order !== filter.order ||
            decoded.filterKey !== filterKey ||
            (typeof decoded.value !== 'string' && typeof decoded.value !== 'number') ||
            !Number.isSafeInteger(decoded.id) ||
            Number(decoded.id) <= 0
          ) throw new Error('Invalid cursor');
          cursor = decoded as CursorPayload;
        } catch {
          throw new Error('Invalid or incompatible song catalogue cursor');
        }
      }

      const page = await this.repo.listSongsPage({
        playlistId: filter.playlistId,
        artistId: filter.artistId,
        albumId: filter.albumId,
        favoritesForUserId: filter.favoritesOnly ? userId : undefined,
        query: filter.query,
        startsWith: filter.startsWith,
        audioMode: filter.audioMode,
        sort: filter.sort,
        order: filter.order,
        limit: filter.limit,
        offset: filter.cursor ? 0 : filter.offset,
        cursorValue: cursor?.value,
        cursorId: cursor?.id,
      });
      const items = await this.toSongDtos(page.rows);
      let nextCursor: string | null = null;
      if (page.rows.length === filter.limit && items.length > 0) {
        const lastIndex = items.length - 1;
        const last = items[lastIndex];
        const row = page.rows[lastIndex];
        let value: string | number;
        switch (filter.sort) {
          case 'artist':
            value = (last.artists.find((artist) => artist.id === row.artistId)?.name ?? '').toLowerCase();
            break;
          case 'album':
            value = (last.album ?? '').toLowerCase();
            break;
          case 'duration':
            value = last.duration;
            break;
          case 'recent':
            value = last.createdAt;
            break;
          case 'title':
          default:
            value = last.title.toLowerCase();
            break;
        }
        nextCursor = Buffer.from(JSON.stringify({
          version: 1,
          sort: filter.sort,
          order: filter.order,
          filterKey,
          value,
          id: row.id,
        })).toString('base64url');
      }
      return { items, total: page.total, nextCursor };
    }

    // Compatibility fallback for repository implementations that have not yet
    // implemented database-backed keyset pagination (for example, test stores).
    const rows = await this.repo.listSongs({
      playlistId: filter.playlistId,
      artistId: filter.artistId,
      albumId: filter.albumId,
      favoritesForUserId: filter.favoritesOnly ? userId : undefined,
    });
    const availableRows = rows.filter((song) =>
      Boolean(song.mainAudioPath || song.instrumentalAudioPath || song.vocalAudioPath),
    );
    let dtos = await this.toSongDtos(availableRows);
    if (filter.audioMode === 'instrumental') dtos = dtos.filter((dto) => dto.hasInstrumental);
    else if (filter.audioMode === 'vocal') dtos = dtos.filter((dto) => dto.hasVocal);
    else if (filter.audioMode === 'original') dtos = dtos.filter((dto) => dto.hasOriginal);
    if (filter.query?.trim()) dtos = dtos.filter((dto) => matchSong(dto, filter.query!));
    if (filter.startsWith?.trim()) dtos = dtos.filter((dto) => dto.title.toLowerCase().startsWith(filter.startsWith!.toLowerCase()));
    const dir = filter.order === 'desc' ? -1 : 1;
    dtos.sort((a, b) => {
      switch (filter.sort) {
        case 'artist': return a.artist.localeCompare(b.artist) * dir || (a.id - b.id) * dir;
        case 'album': return (a.album ?? '').localeCompare(b.album ?? '') * dir || (a.id - b.id) * dir;
        case 'duration': return (a.duration - b.duration) * dir || (a.id - b.id) * dir;
        case 'recent': return a.createdAt.localeCompare(b.createdAt) * dir || (a.id - b.id) * dir;
        case 'title':
        default: return a.title.localeCompare(b.title) * dir || (a.id - b.id) * dir;
      }
    });
    const total = dtos.length;
    const start = filter.offset;
    const items = dtos.slice(start, start + filter.limit);
    return { items, total, nextCursor: null };
  }

  async instantSearch(query: string, limit = 8): Promise<Array<{
    type: 'song' | 'artist' | 'album'; id: string; title: string; subtitle: string; artworkUrl: string | null;
  }>> {
    const normalized = query.trim();
    if (normalized.length < 2) return [];
    if (!this.repo.searchInstant) throw new Error('Instant catalogue search is not supported by this repository');
    return this.repo.searchInstant(normalized, Math.max(1, Math.min(limit, 8)));
  }

  async scanLibrary(libraryId: number): Promise<{
    scannedFiles: number;
    importedSongs: number;
    reconciledSongs: number;
    unavailableSongs: number;
  }> {
    const lib = await this.repo.findLibraryById(libraryId);
    if (!lib) throw new Error(`Library ${libraryId} not found`);
    if (!fsSync.existsSync(lib.path)) {
      throw new Error(`Library path is unavailable: ${lib.path}`);
    }

    const audioFiles: string[] = [];
    const sidecarFiles: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
            audioFiles.push(full);
          } else if (parseLyricSidecarFilename(entry.name)) {
            // Only valid sidecars count as present. Empty, malformed, or unreadable
            // files must retire an older active asset rather than leave stale lyrics.
            try {
              const sidecar = await fs.readFile(full, 'utf8');
              const isPlainText = parseLyricSidecarFilename(entry.name)?.format === 'txt';
              if (isPlainText ? sidecar.trim().length > 0 : isLrcContentValid(sidecar)) {
                sidecarFiles.push(full);
              }
            } catch {
              // Unreadable sidecars are treated as unavailable during reconciliation.
            }
          }
        }
      }
    };

    await walk(lib.path);
    let importedSongs = 0;

    for (const filePath of audioFiles) {
      await this.importAudioFile(libraryId, filePath);
      importedSongs++;
    }

    // Every artist folder uses artist.webp. Prefer the canonical file, while
    // converting valid legacy artist.jpg / artist.png files in place safely.
    const knownSongs = await this.repo.findSongsByLibrary(libraryId);
    const processedArtistIds = new Set<number>();
    for (const song of knownSongs) {
      const audioPath = song.mainAudioPath || song.instrumentalAudioPath || song.vocalAudioPath;
      if (!audioPath) continue;
      const artistDirectory = path.dirname(audioPath);
      const relativeDirectory = path.relative(lib.path, artistDirectory);
      const segments = relativeDirectory.split(path.sep).filter(Boolean);
      if (segments.length !== 1 || relativeDirectory.startsWith('..') || path.isAbsolute(relativeDirectory)) continue;
      const canonicalImagePath = path.join(artistDirectory, 'artist.webp');
      const legacyImagePath = ['artist.jpg', 'artist.png']
        .map((name) => path.join(artistDirectory, name))
        .find((candidate) => fsSync.existsSync(candidate));
      const sourceImagePath = fsSync.existsSync(canonicalImagePath) ? canonicalImagePath : legacyImagePath;
      if (!sourceImagePath) continue;

      const imageBytes = await fs.readFile(sourceImagePath);
      if (!detectArtistArtworkFormat(imageBytes)) continue;
      const folderArtistName = path.basename(artistDirectory).trim().toLowerCase();
      for (const artist of await this.repo.getSongArtists(song.id)) {
        if (artist.name.trim().toLowerCase() !== folderArtistName) continue;
        if (processedArtistIds.has(artist.id)) continue;
        processedArtistIds.add(artist.id);
        try {
          const saved = await saveArtistArtworkAtomic({
            libraryRoot: lib.path,
            artistName: path.basename(artistDirectory),
            data: imageBytes,
          });
          await this.repo.updateArtistMetadata(artist.id, {
            artworkPath: saved.relativePath,
            artworkLibraryId: libraryId,
            artworkSource: 'local',
            artworkVerified: true,
            artworkFetchedAt: new Date(),
            artworkRefreshAfter: null,
          });
          // Remove legacy sidecars only after the canonical WebP and its DB
          // reference are safely committed.
          for (const legacyName of ['artist.jpg', 'artist.png']) {
            const legacyPath = path.join(artistDirectory, legacyName);
            if (legacyPath !== saved.absolutePath && fsSync.existsSync(legacyPath)) {
              await fs.rm(legacyPath, { force: true });
            }
          }
        } catch {
          // Keep the previous database reference if a legacy image cannot be converted.
        }
      }
    }

    // Reconcile missing local lyric sidecars only after every original/instrumental
    // file has been imported. Both variants can point to the same logical song.
    let reconciledSongs = 0;
    let unavailableSongs = 0;
    for (const song of knownSongs) {
      const hasOriginal = Boolean(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath));
      const hasInstrumental = Boolean(song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath));
      const hasVocal = Boolean(song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath));
      const patch: Partial<SongRecord> = {};
      if (song.mainAudioPath && !hasOriginal) patch.mainAudioPath = null;
      if (song.instrumentalAudioPath && !hasInstrumental) patch.instrumentalAudioPath = null;
      if (song.vocalAudioPath && !hasVocal) patch.vocalAudioPath = null;
      if (Object.keys(patch).length > 0) {
        await this.repo.updateSongPathsAndVersion(song.id, patch);
        reconciledSongs++;
      }
      await this.repo.deactivateMissingLocalLyricAssets(song.id, sidecarFiles);

      // Keep the legacy playback table aligned with the active revisioned assets.
      // Empty paths clear deleted local sidecars instead of leaving stale references.
      const reconciledAssets = await this.repo.listLyricAssets(song.id);
      const activeLrc = reconciledAssets.find((asset) => asset.format === 'lrc' && asset.isActive);
      const activeElrc = reconciledAssets.find((asset) => asset.format === 'elrc' && asset.isActive);
      const legacyLyrics = await this.repo.getLyricsBySongId(song.id);
      if (legacyLyrics || activeLrc || activeElrc) {
        await this.repo.upsertLyricsPaths({
          songId: song.id,
          lrcPath: activeLrc?.filePath ?? null,
          elrcPath: activeElrc?.filePath ?? null,
          source: activeLrc?.source ?? activeElrc?.source ?? undefined,
        });
      }
      if (!hasOriginal && !hasInstrumental && !hasVocal) unavailableSongs++;
    }

    await this.repo.updateLibraryScanTimestamp(libraryId, new Date());
    return {
      scannedFiles: audioFiles.length,
      importedSongs,
      reconciledSongs,
      unavailableSongs,
    };
  }

  async importAudioFile(
    libraryId: number,
    audioFullPath: string,
    canonical?: CanonicalImportMetadata,
  ): Promise<SongRecord> {
    const stat = await fs.stat(audioFullPath);
    const baseName = path.basename(audioFullPath, path.extname(audioFullPath));
    let rawTitle = baseName;
    let parsedArtists: string[] = [];
    let albumTitle = 'Unknown Album';
    let duration = 0;
    let year: number | null = null;
    let trackNumber: number | null = null;
    let discNumber: number | null = null;
    let genre: string | null = null;
    let albumArtist: string | null = null;
    let releaseDate: string | null = null;
    let isrc: string | null = null;
    let metadataProvenance: string | null = null;
    let artworkPath: string | null = null;

    try {
      const parsed = await mm.parseFile(audioFullPath, { duration: true });
      if (parsed.format.duration) duration = Math.round(parsed.format.duration);
      if (parsed.common.title) rawTitle = parsed.common.title.trim();
      if (parsed.common.artists?.length) {
        parsedArtists = parseArtists(parsed.common.artist, parsed.common.artists);
      } else if (parsed.common.artist) {
        parsedArtists = parseArtists(parsed.common.artist);
      } else if (parsed.common.albumartist) {
        parsedArtists = parseArtists(parsed.common.albumartist);
      }
      if (parsed.common.album) albumTitle = parsed.common.album.trim();
      if (parsed.common.albumartist) albumArtist = parsed.common.albumartist.trim();
      if (parsed.common.track?.no) trackNumber = parsed.common.track.no;
      if (parsed.common.disk?.no) discNumber = parsed.common.disk.no;
      if (parsed.common.genre?.[0]) genre = parsed.common.genre[0].trim();
      if (parsed.common.year) year = parsed.common.year;
      if (typeof parsed.common.date === 'string' && parsed.common.date.trim()) {
        releaseDate = parsed.common.date.trim();
      }
      if (Array.isArray(parsed.common.isrc) && parsed.common.isrc[0]) {
        isrc = parsed.common.isrc[0].trim();
      }
      if (parsed.common.picture?.length) {
        const pic =
          parsed.common.picture.find((p) => (p.type || '').toLowerCase() === 'cover (front)') ??
          parsed.common.picture[0];
        const picBytes = Buffer.from(pic.data);
        const picMime = detectArtworkMime(picBytes);
        if (picMime) {
          artworkPath = await this.saveArtworkBuffer(picBytes, picMime);
        }
      }
    } catch {
      // Fallback to filename pattern "Artist - Title"
    }

    const variant = detectAudioVariant(baseName, rawTitle);
    // Strip a trailing variant marker before parsing the filename. In an
    // artist-folder layout, the folder is authoritative and the filename is
    // the complete title (which itself may contain dashes).
    const filenameTitle = cleanSongTitle(baseName);
    const hasEmbeddedTitle = rawTitle !== baseName;
    let usedFolderArtist = false;
    if (parsedArtists.length === 0) {
      const library = await this.repo.findLibraryById(libraryId);
      if (library) {
        const libraryRoot = path.resolve(library.path);
        const parentDirectory = path.resolve(path.dirname(audioFullPath));
        const relativeParent = path.relative(libraryRoot, parentDirectory);
        const relativeSegments = relativeParent.split(path.sep).filter(Boolean);
        const isDirectArtistFolder =
          relativeSegments.length === 1 &&
          !relativeParent.startsWith('..') &&
          !path.isAbsolute(relativeParent);
        if (isDirectArtistFolder) {
          const folderArtist = path.basename(parentDirectory).trim();
          if (folderArtist) {
            parsedArtists = [folderArtist];
            usedFolderArtist = true;
          }
        }
      }
    }
    const dashMatch = filenameTitle.match(/^(.*?)\s*-\s*(.+)$/);
    if (!hasEmbeddedTitle) {
      rawTitle = !usedFolderArtist && dashMatch ? dashMatch[2].trim() : filenameTitle;
    }
    if (!usedFolderArtist && parsedArtists.length === 0 && dashMatch?.[1].trim()) {
      parsedArtists = parseArtists(dashMatch[1]);
    }

    if (canonical) {
      if (canonical.title) rawTitle = canonical.title;
      if (canonical.artists?.length) parsedArtists = parseArtists(undefined, canonical.artists);
      else if (canonical.artist) parsedArtists = parseArtists(canonical.artist);
      if (canonical.album) albumTitle = canonical.album;
      if (canonical.albumArtist) albumArtist = canonical.albumArtist;
      if (canonical.duration && canonical.duration > 0) duration = canonical.duration;
      if (canonical.trackNumber) trackNumber = canonical.trackNumber;
      if (canonical.discNumber) discNumber = canonical.discNumber;
      if (canonical.genre) genre = canonical.genre;
      if (canonical.year) year = canonical.year;
      if (canonical.releaseDate) releaseDate = canonical.releaseDate;
      if (canonical.isrc) isrc = canonical.isrc;
      if (canonical.provenance) metadataProvenance = canonical.provenance;
    }

    // Import an adjacent <Song Title>.jpg/.jpeg/.png/.webp when the audio file
    // has no embedded cover. Instrumental suffixes are ignored so both variants
    // resolve the same logical song image. Ambiguous matches are deliberately skipped.
    if (!artworkPath) {
      const normalizedArtworkTitle = normalizeSongTitle(cleanSongTitle(rawTitle));
      const entries = await fs.readdir(path.dirname(audioFullPath), { withFileTypes: true });
      const imageMatches = entries.filter((entry) => {
        if (!entry.isFile()) return false;
        const ext = path.extname(entry.name).toLowerCase();
        if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) return false;
        const stem = path.basename(entry.name, path.extname(entry.name));
        return matchesSidecarLyricStem(stem, baseName, normalizedArtworkTitle);
      });
      if (imageMatches.length === 1) {
        const imagePath = path.join(path.dirname(audioFullPath), imageMatches[0].name);
        const imageBytes = await fs.readFile(imagePath);
        const imageMime = detectArtworkMime(imageBytes);
        if (imageMime) artworkPath = await this.saveArtworkBuffer(imageBytes, imageMime);
      }
    }

    // External canonical metadata is the last artwork fallback after embedded
    // and user-managed sidecar images.
    if (!artworkPath && canonical?.artworkBuffer) {
      artworkPath = await this.saveArtworkBuffer(canonical.artworkBuffer, canonical.artworkMime);
    }

    if (parsedArtists.length === 0) parsedArtists = ['Unknown Artist'];
    const title = cleanSongTitle(rawTitle);
    const normalizedTitle = normalizeSongTitle(title);

    const artistRows: ArtistRecord[] = [];
    for (const name of parsedArtists) {
      artistRows.push(await this.repo.getOrCreateArtist(name));
    }
    const primaryArtistId = artistRows[0].id;
    const album = await this.repo.getOrCreateAlbum({
      artistId: primaryArtistId,
      title: albumTitle,
      year,
      artworkPath,
    });

    const song = await this.repo.upsertSongFromScan({
      libraryId,
      primaryArtistId,
      artistIds: artistRows.map((a) => a.id),
      albumId: album.id,
      title,
      normalizedTitle,
      audioPath: audioFullPath,
      isInstrumental: variant === 'instrumental',
      variant,
      duration,
      fileSize: stat.size,
      format: path.extname(audioFullPath).replace(/^\./, '') || 'mp3',
      year,
      trackNumber,
      discNumber,
      genre,
      albumArtist: albumArtist ?? parsedArtists[0],
      releaseDate,
      isrc,
      metadataProvenance,
      artworkPath,
    });

    // Discover sidecars once per logical song/format. If multiple files match the
    // same format, leave them untouched rather than attaching an ambiguous lyric.
    const dir = path.dirname(audioFullPath);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const candidates = new Map<'lrc' | 'elrc' | 'txt', string[]>();
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      const sidecarFormat = parseLyricSidecarFilename(entry.name);
      if (!sidecarFormat) continue;
      const { format, suffixLength } = sidecarFormat;
      const sideBase = entry.name.slice(0, -suffixLength);
      if (!matchesSidecarLyricStem(sideBase, baseName, normalizedTitle)) continue;
      const candidate = path.join(dir, entry.name);
      try {
        const content = await fs.readFile(candidate, 'utf8');
        const valid = format === 'txt' ? content.trim().length > 0 : isLrcContentValid(content);
        if (!valid) continue;
        const found = candidates.get(format) ?? [];
        found.push(candidate);
        candidates.set(format, found);
      } catch {
        // An unreadable sidecar is not imported or used to deactivate another asset.
      }
    }

    const legacyPaths: { lrcPath?: string; elrcPath?: string } = {};
    for (const format of ['lrc', 'elrc', 'txt'] as const) {
      const matches = candidates.get(format) ?? [];
      if (matches.length !== 1) continue;
      const filePath = matches[0];
      const content = await fs.readFile(filePath);
      const checksum = crypto.createHash('sha256').update(content).digest('hex');
      await this.repo.reconcileLocalLyricAsset({
        songId: song.id, format, language: 'und', filePath, checksum, source: 'local',
      });
      if (format === 'lrc') legacyPaths.lrcPath = filePath;
      if (format === 'elrc') legacyPaths.elrcPath = filePath;
    }

    if (legacyPaths.lrcPath || legacyPaths.elrcPath) {
      await this.repo.upsertLyricsPaths({
        songId: song.id, ...legacyPaths, source: 'local',
      });
    }

    return song;
  }

  async updateSongMetadataAndTags(
    songId: number,
    input: UpdateSongMetadataRequest,
  ): Promise<{ song: SongDto; tagsSynced: boolean } | null> {
    const existing = await this.repo.findSongById(songId);
    if (!existing) return null;

    const currentArtists = await this.repo.getSongArtists(songId);
    let nextArtistIds: number[] | undefined;
    let nextPrimaryArtistId = existing.artistId;
    let resolvedArtistNames = currentArtists.map((a) => a.name);

    if (input.artists?.length) {
      resolvedArtistNames = parseArtists(undefined, input.artists);
    } else if (input.artist !== undefined) {
      resolvedArtistNames = parseArtists(input.artist);
    }
    if (resolvedArtistNames.length === 0) {
      resolvedArtistNames = ['Unknown Artist'];
    }

    if (input.artists?.length || input.artist !== undefined) {
      const artistRows: ArtistRecord[] = [];
      for (const name of resolvedArtistNames) {
        artistRows.push(await this.repo.getOrCreateArtist(name));
      }
      nextArtistIds = artistRows.map((a) => a.id);
      nextPrimaryArtistId = artistRows[0].id;
    }

    let nextAlbumId = existing.albumId;
    let nextAlbumTitle: string | null = null;
    if (input.album !== undefined) {
      const trimmedAlbum = input.album ? input.album.trim() : '';
      if (!trimmedAlbum) {
        nextAlbumId = null;
        nextAlbumTitle = null;
      } else {
        const albumRow = await this.repo.getOrCreateAlbum({
          artistId: nextPrimaryArtistId,
          title: trimmedAlbum,
          year: input.year ?? existing.year,
          artworkPath: existing.artworkPath,
        });
        nextAlbumId = albumRow.id;
        nextAlbumTitle = albumRow.title;
      }
    } else if (existing.albumId) {
      const albumRow = await this.repo.getAlbumById(existing.albumId);
      nextAlbumTitle = albumRow?.title ?? null;
    }

    const nextTitle = input.title ? input.title.trim() : existing.title;
    const updated = await this.repo.updateSongMetadata(songId, {
      title: input.title ? nextTitle : undefined,
      normalizedTitle: input.title ? normalizeSongTitle(nextTitle) : undefined,
      artistId: input.artists?.length || input.artist !== undefined ? nextPrimaryArtistId : undefined,
      artistIds: nextArtistIds,
      albumId: input.album !== undefined ? nextAlbumId : undefined,
      trackNumber: input.trackNumber,
      discNumber: input.discNumber,
      year: input.year,
      genre: input.genre,
      albumArtist: input.albumArtist,
      releaseDate: input.releaseDate,
      isrc: input.isrc,
    });
    if (!updated) return null;

    let tagsSynced = false;
    if (input.writeTags !== false) {
      const artworkFull = updated.artworkPath
        ? await this.resolveArtworkFile(updated.artworkPath)
        : null;
      const targets: Array<{ path: string; variant: MediaVariant }> = [];
      if (updated.mainAudioPath) targets.push({ path: updated.mainAudioPath, variant: 'original' });
      if (updated.instrumentalAudioPath) targets.push({ path: updated.instrumentalAudioPath, variant: 'instrumental' });
      if (updated.vocalAudioPath) targets.push({ path: updated.vocalAudioPath, variant: 'vocal' });

      for (const target of targets) {
        if (!target.path.toLowerCase().endsWith('.mp3') || !fsSync.existsSync(target.path)) {
          continue;
        }
        try {
          await writeMp3Tags(target.path, {
            title: updated.title,
            artist: resolvedArtistNames[0] ?? 'Unknown Artist',
            artists: resolvedArtistNames,
            album: nextAlbumTitle,
            albumArtist: updated.albumArtist ?? resolvedArtistNames[0] ?? null,
            trackNumber: updated.trackNumber,
            discNumber: updated.discNumber,
            year: updated.year,
            releaseDate: updated.releaseDate,
            genre: updated.genre,
            isrc: updated.isrc,
            variant: target.variant,
            artworkPath: artworkFull,
          });
          tagsSynced = true;
        } catch {
          // Leave DB metadata authoritative when non-standard audio/stub files cannot be re-muxed
        }
      }
    }

    return {
      song: await this.toSongDto(updated),
      tagsSynced,
    };
  }

  async setSongHidden(songId: number, isHidden: boolean): Promise<SongDto | null> {
    const updated = await this.repo.setSongHidden(songId, isHidden);
    if (!updated) return null;
    return this.toSongDto(updated);
  }

  async listHiddenSongs(): Promise<SongDto[]> {
    const hidden = await this.repo.listHiddenSongs();
    return this.toSongDtos(hidden);
  }

  async getSongVersions(songId: number, assets: MediaAssetRecord[]): Promise<{
    songId: number;
    activeAssetVersion: number;
    variant: MediaVariant;
    separationStatus: SeparationStatus;
    variants: {
      original: { available: boolean; path: string | null };
      instrumental: { available: boolean; path: string | null };
      vocal: { available: boolean; path: string | null };
    };
    assets: Array<{
      id: string;
      variant: MediaVariant;
      version: number;
      sha256: string;
      byteSize: number;
      state: MediaAssetRecord['state'];
      replacementJobId: string | null;
      createdAt: string;
      activatedAt: string | null;
    }>;
  } | null> {
    const song = await this.repo.findSongById(songId);
    if (!song) return null;
    const sorted = [...assets].sort(
      (a, b) => b.version - a.version || b.createdAt.getTime() - a.createdAt.getTime(),
    );
    return {
      songId: song.id,
      activeAssetVersion: song.activeAssetVersion,
      variant: song.variant,
      separationStatus: song.separationStatus ?? 'none',
      variants: {
        original: {
          available: Boolean(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)),
          path: song.mainAudioPath ?? null,
        },
        instrumental: {
          available: Boolean(song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath)),
          path: song.instrumentalAudioPath ?? null,
        },
        vocal: {
          available: Boolean(song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath)),
          path: song.vocalAudioPath ?? null,
        },
      },
      assets: sorted.map((a) => ({
        id: a.id,
        variant: a.variant,
        version: a.version,
        sha256: a.sha256,
        byteSize: a.byteSize,
        state: a.state,
        replacementJobId: a.replacementJobId ?? null,
        createdAt: a.createdAt.toISOString(),
        activatedAt: a.activatedAt ? a.activatedAt.toISOString() : null,
      })),
    };
  }

  async setSongArtwork(songId: number, data: Buffer, mime?: string): Promise<SongDto | null> {
    const detected = detectArtworkMime(data);
    if (!detected) {
      throw new Error('Invalid image buffer: expected JPEG, PNG, or WebP');
    }
    const existing = await this.repo.findSongById(songId);
    if (!existing) return null;
    const artworkPath = await this.saveArtworkBuffer(data, mime ?? detected);
    const updated = await this.repo.updateSongPathsAndVersion(songId, { artworkPath });
    if (!updated) return null;
    return this.toSongDto(updated);
  }

  async setArtistArtwork(
    artistId: number,
    data: Buffer,
    options?: { source?: string; sourceUrl?: string | null; mime?: string },
  ): Promise<ArtistDto | null> {
    const detected = detectArtworkMime(data);
    if (!detected) {
      throw new Error('Invalid image buffer: expected JPEG, PNG, or WebP');
    }
    const artist = await this.repo.getArtistById(artistId);
    if (!artist) return null;

    let artworkPath: string;
    let artworkLibraryId: number | null = null;

    const songs = await this.repo.listSongs({ artistId });
    const firstWithLib = songs.find((s) => s.libraryId);
    const lib = firstWithLib ? await this.repo.findLibraryById(firstWithLib.libraryId) : null;
    if (lib && fsSync.existsSync(lib.path)) {
      const saved = await saveArtistArtworkAtomic({
        libraryRoot: lib.path,
        artistName: artist.name,
        data,
      });
      artworkPath = saved.relativePath;
      artworkLibraryId = lib.id;
    } else {
      artworkPath = await this.saveArtworkBuffer(data, options?.mime ?? detected);
      artworkLibraryId = null;
    }

    const updated = await this.repo.updateArtistMetadata(artistId, {
      artworkPath,
      artworkLibraryId,
      artworkSource: options?.source ?? 'manual',
      artworkSourceUrl: options?.sourceUrl ?? null,
      artworkVerified: true,
      artworkFetchedAt: new Date(),
      artworkRefreshAfter: null,
    });
    return updated ? this.toArtistDto(updated) : null;
  }

  async clearArtistArtwork(artistId: number): Promise<ArtistDto | null> {
    const artist = await this.repo.getArtistById(artistId);
    if (!artist) return null;
    if (artist.artworkLibraryId && artist.artworkPath) {
      const existingFile = await this.resolveArtistArtworkFile(artist);
      if (existingFile) {
        await fs.rm(existingFile, { force: true }).catch(() => {});
      }
    }
    const updated = await this.repo.updateArtistMetadata(artistId, {
      artworkPath: null,
      artworkLibraryId: null,
      artworkSource: null,
      artworkSourceUrl: null,
      artworkVerified: false,
      artworkFetchedAt: null,
      artworkRefreshAfter: null,
    });
    return updated ? this.toArtistDto(updated) : null;
  }

  async searchArtistArtwork(
    artistId: number,
    fetcher: (url: string) => Promise<any> = async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  ): Promise<{
    artist: ArtistDto;
    candidates: Array<{
      provider: 'deezer';
      externalId: string;
      name: string;
      imageUrl: string;
      thumbnailUrl: string | null;
      fans: number | null;
    }>;
  } | null> {
    const artist = await this.repo.getArtistById(artistId);
    if (!artist) return null;
    const candidates: Array<{
      provider: 'deezer';
      externalId: string;
      name: string;
      imageUrl: string;
      thumbnailUrl: string | null;
      fans: number | null;
    }> = [];
    try {
      const data = await fetcher(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(artist.name)}&limit=8`,
      );
      if (Array.isArray(data?.data)) {
        for (const row of data.data) {
          const imageUrl =
            typeof row?.picture_xl === 'string' && row.picture_xl.startsWith('https://')
              ? row.picture_xl
              : typeof row?.picture_big === 'string' && row.picture_big.startsWith('https://')
                ? row.picture_big
                : typeof row?.picture_medium === 'string' && row.picture_medium.startsWith('https://')
                  ? row.picture_medium
                  : null;
          if (!imageUrl || !row?.id || !row?.name) continue;
          candidates.push({
            provider: 'deezer',
            externalId: String(row.id),
            name: String(row.name),
            imageUrl,
            thumbnailUrl: typeof row?.picture_medium === 'string' ? row.picture_medium : null,
            fans: typeof row?.nb_fan === 'number' ? row.nb_fan : null,
          });
        }
      }
    } catch {
      // Return empty candidates cleanly if provider is unreachable
    }
    return {
      artist: this.toArtistDto(artist),
      candidates,
    };
  }

  async setAlbumArtwork(albumId: number, data: Buffer, mime?: string): Promise<AlbumDto | null> {
    const detected = detectArtworkMime(data);
    if (!detected) {
      throw new Error('Invalid image buffer: expected JPEG, PNG, or WebP');
    }
    const existing = await this.repo.getAlbumById(albumId);
    if (!existing) return null;
    const artworkPath = await this.saveArtworkBuffer(data, mime ?? detected);
    const updated = await this.repo.updateAlbumMetadata(albumId, { artworkPath });
    if (!updated) return null;
    const artist = await this.repo.getArtistById(updated.artistId);
    return this.toAlbumDto(updated, artist);
  }

  async copyPlaylist(
    sourcePlaylistId: number,
    userId: number,
    newName?: string,
  ): Promise<PlaylistRecord | null> {
    return this.repo.copyPlaylist(sourcePlaylistId, userId, newName);
  }

  async buildPlaylistM3u(
    playlistId: number,
    userId: number,
  ): Promise<{ filename: string; content: string } | null> {
    const data = await this.repo.getPlaylistWithSongs(playlistId, userId);
    if (!data) return null;

    const songs = await this.repo.findSongsByIds(data.songIds);
    const songMap = new Map(songs.filter((s) => !s.isHidden).map((s) => [s.id, s]));
    const visibleSongs = [...songMap.values()];
    const dtos = await this.toSongDtos(visibleSongs);
    const dtoMap = new Map(dtos.map((d) => [d.id, d]));

    const lines: string[] = [
      '#EXTM3U',
      `#PLAYLIST:${data.playlist.name.replace(/[\r\n]/g, ' ').trim()}`,
    ];

    const orderedIds = data.songOccurrences?.length
      ? data.songOccurrences.map((occ) => occ.songId)
      : data.songIds;

    for (const songId of orderedIds) {
      const record = songMap.get(songId);
      const dto = dtoMap.get(songId);
      if (!record || !dto) continue;
      const fileOrUri =
        record.mainAudioPath ||
        record.instrumentalAudioPath ||
        record.vocalAudioPath ||
        `/api/songs/${record.id}/audio`;
      const displayTitle = `${dto.artist} - ${dto.title}`.replace(/[\r\n]/g, ' ');
      lines.push(`#EXTINF:${Math.max(-1, dto.duration)},${displayTitle}`);
      lines.push(fileOrUri);
    }

    const safeSlug = data.playlist.name
      .replace(/["\\\r\n/]/g, '_')
      .trim() || `playlist-${playlistId}`;

    return {
      filename: `${safeSlug}.m3u8`,
      content: `${lines.join('\n')}\n`,
    };
  }

  async batchUpdateFavorites(
    userId: number,
    input: BatchFavoritesRequest,
  ): Promise<{ songIds: number[] }> {
    if (input.songIds) {
      const requestedUnique = [...new Set(input.songIds)];
      const existingSongs = await this.repo.findSongsByIds(requestedUnique);
      const visibleIds = new Set(existingSongs.filter((s) => !s.isHidden).map((s) => s.id));
      const missing = requestedUnique.filter((id) => !visibleIds.has(id));
      if (missing.length > 0) {
        throw new Error(`Songs not found: ${missing.join(', ')}`);
      }
      await this.repo.clearFavorites(userId);
      for (const songId of requestedUnique) {
        await this.repo.addFavorite(userId, songId);
      }
      return { songIds: await this.repo.listFavoriteSongIds(userId) };
    }

    if (input.add?.length) {
      const uniqueAdd = [...new Set(input.add)];
      const existingSongs = await this.repo.findSongsByIds(uniqueAdd);
      const visibleIds = new Set(existingSongs.filter((s) => !s.isHidden).map((s) => s.id));
      const missing = uniqueAdd.filter((id) => !visibleIds.has(id));
      if (missing.length > 0) {
        throw new Error(`Songs not found: ${missing.join(', ')}`);
      }
      for (const songId of uniqueAdd) {
        await this.repo.addFavorite(userId, songId);
      }
    }

    if (input.remove?.length) {
      for (const songId of [...new Set(input.remove)]) {
        await this.repo.removeFavorite(userId, songId);
      }
    }

    return { songIds: await this.repo.listFavoriteSongIds(userId) };
  }

  async getLibrarySummary(options: {
    userId: number;
    includeHiddenCount?: boolean;
  }): Promise<{
    totalSongs: number;
    hiddenSongs?: number;
    totalArtists: number;
    totalAlbums: number;
    totalLibraries: number;
    totalPlaylists: number;
    totalFavorites: number;
    recentAlbums: AlbumDto[];
    totalDurationSeconds: number;
    totalFileSizeBytes: number;
    separatedCount: number;
    vocalCount: number;
    lrcCount: number;
    elrcCount: number;
    formatBreakdown: Record<string, number>;
  }> {
    const [visibleSongs, libraries, artists, albums, playlists, favoriteIds, hiddenSongs] =
      await Promise.all([
        this.repo.listSongs(),
        this.repo.listLibraries(),
        this.repo.listArtists(),
        this.repo.listAlbums(),
        this.repo.listPlaylistsForUser(options.userId),
        this.repo.listFavoriteSongIds(options.userId),
        options.includeHiddenCount ? this.repo.listHiddenSongs() : Promise.resolve([]),
      ]);

    const dtos = await this.toSongDtos(visibleSongs);
    let totalDurationSeconds = 0;
    let totalFileSizeBytes = 0;
    let separatedCount = 0;
    let vocalCount = 0;
    let lrcCount = 0;
    let elrcCount = 0;
    const formatBreakdown: Record<string, number> = {};

    for (let i = 0; i < visibleSongs.length; i++) {
      const rec = visibleSongs[i];
      const dto = dtos[i];
      totalDurationSeconds += rec.duration || 0;
      totalFileSizeBytes += rec.fileSize || 0;
      const fmt = (rec.format || 'unknown').toLowerCase();
      formatBreakdown[fmt] = (formatBreakdown[fmt] ?? 0) + 1;
      if (dto?.hasInstrumental) separatedCount += 1;
      if (dto?.hasVocal) vocalCount += 1;
      if (dto?.hasLrc) lrcCount += 1;
      if (dto?.hasElrc) elrcCount += 1;
    }

    return {
      totalSongs: visibleSongs.length,
      ...(options.includeHiddenCount ? { hiddenSongs: hiddenSongs.length } : {}),
      totalArtists: artists.length,
      totalAlbums: albums.length,
      totalLibraries: libraries.length,
      totalPlaylists: playlists.length,
      totalFavorites: favoriteIds.length,
      recentAlbums: (this.repo.listRecentAlbums
        ? await this.repo.listRecentAlbums(6)
        : [...albums].sort((left, right) => right.id - left.id).slice(0, 6)
      ).map((album) => this.toAlbumDto(album)),
      totalDurationSeconds,
      totalFileSizeBytes,
      separatedCount,
      vocalCount,
      lrcCount,
      elrcCount,
      formatBreakdown,
    };
  }

  async getLibraryUsage(assets: MediaAssetRecord[]): Promise<{
    libraries: Array<{
      id: number;
      name: string;
      path: string;
      songCount: number;
      hiddenSongCount: number;
      recordedBytes: number;
      diskBytes: number;
    }>;
    artworkCache: {
      directory: string;
      fileCount: number;
      bytes: number;
    };
    mediaAssets: {
      totalAssets: number;
      activeAssets: number;
      supersededAssets: number;
      failedAssets: number;
      totalBytes: number;
      activeBytes: number;
      supersededBytes: number;
    };
    totalDiskBytes: number;
  }> {
    const libraries = await this.repo.listLibraries();
    const libStats = await Promise.all(
      libraries.map(async (lib) => {
        const songs = await this.repo.findSongsByLibrary(lib.id);
        let recordedBytes = 0;
        let diskBytes = 0;
        let songCount = 0;
        let hiddenSongCount = 0;
        const countedPaths = new Set<string>();

        for (const song of songs) {
          if (song.isHidden) hiddenSongCount += 1;
          else songCount += 1;
          recordedBytes += song.fileSize || 0;

          for (const p of [song.mainAudioPath, song.instrumentalAudioPath, song.vocalAudioPath]) {
            if (!p || countedPaths.has(p)) continue;
            countedPaths.add(p);
            try {
              const st = await fs.stat(p);
              if (st.isFile()) diskBytes += st.size;
            } catch {
              // File missing on disk
            }
          }
        }

        return {
          id: lib.id,
          name: lib.name,
          path: lib.path,
          songCount,
          hiddenSongCount,
          recordedBytes,
          diskBytes,
        };
      }),
    );

    let artworkFileCount = 0;
    let artworkBytes = 0;
    try {
      const entries = await fs.readdir(this.artworkDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        try {
          const st = await fs.stat(path.join(this.artworkDir, entry.name));
          if (st.isFile()) {
            artworkFileCount += 1;
            artworkBytes += st.size;
          }
        } catch {
          // ignore race
        }
      }
    } catch {
      // artworkDir may not exist yet
    }

    let activeAssets = 0;
    let supersededAssets = 0;
    let failedAssets = 0;
    let totalBytes = 0;
    let activeBytes = 0;
    let supersededBytes = 0;
    for (const a of assets) {
      totalBytes += a.byteSize || 0;
      if (a.state === 'active') {
        activeAssets += 1;
        activeBytes += a.byteSize || 0;
      } else if (a.state === 'superseded') {
        supersededAssets += 1;
        supersededBytes += a.byteSize || 0;
      } else if (a.state === 'failed') {
        failedAssets += 1;
      }
    }

    const totalDiskBytes =
      libStats.reduce((sum, l) => sum + l.diskBytes, 0) + artworkBytes;

    return {
      libraries: libStats,
      artworkCache: {
        directory: this.artworkDir,
        fileCount: artworkFileCount,
        bytes: artworkBytes,
      },
      mediaAssets: {
        totalAssets: assets.length,
        activeAssets,
        supersededAssets,
        failedAssets,
        totalBytes,
        activeBytes,
        supersededBytes,
      },
      totalDiskBytes,
    };
  }
}