import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  Head,
  HttpCode,
  Inject,
  NotFoundException,
  ServiceUnavailableException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import type { SongRecord } from '@yimsta/db';
import {
  AddPlaylistSongsSchema,
  AddImportedPlaylistSongsSchema,
  BatchFavoritesSchema,
  ExternalFavoriteSchema,
  CopyPlaylistSchema,
  CreateLibrarySchema,
  CreatePlaylistSchema,
  ImportPlaylistSchema,
  SharePlaylistSchema,
  SongFilterQuerySchema,
  RecordListenSchema,
  InstantSearchQuerySchema,
  CatalogPageQuerySchema,
  type SongDto,
  UpdatePlaylistSchema,
  UpdateSongMetadataSchema,
  UpdateSongVisibilitySchema,
} from '@yimsta/contracts';
import { DomainAuthError, readMp3Metadata, validateMediaLibraryPath, writeMp3Tags } from '@yimsta/domain';
import { discoverLocalPlaylistFiles, type DiscoveredLocalPlaylist } from './local-playlist-files.js';
import { parseLibraryVideoRange, resolveSongLibraryVideo } from './library-video-files.js';
import { extractGuestToken, requireAdmin, requireUser, tryOptionalUser } from '../runtime/auth-guards.js';
import { extractUploadedArtworkPayload } from '../runtime/safe-url-artwork.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

const PLAYLIST_ARTWORK_HOSTS = [
  'i.scdn.co',
  'mosaic.scdn.co',
  'image-cdn-ak.spotifycdn.com',
  'i.ytimg.com',
  'yt3.ggpht.com',
  'cdn-images.dzcdn.net',
  'e-cdns-images.dzcdn.net',
];

function isAllowedPlaylistArtworkUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const allowed = PLAYLIST_ARTWORK_HOSTS.some((entry) => host === entry || host.endsWith(`.${entry}`))
      || host.endsWith('.mzstatic.com');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && allowed;
  } catch {
    return false;
  }
}

async function fetchPlaylistArtwork(rawUrl: string): Promise<{ data: Buffer; mime: string }> {
  let url = rawUrl;
  let response: Awaited<ReturnType<typeof fetch>> | null = null;
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (!isAllowedPlaylistArtworkUrl(url)) {
      throw new BadRequestException('Playlist artwork URL is not from a supported image provider');
    }
    response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'Yimzo/1.0 playlist artwork importer' },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || redirects === 3) throw new BadRequestException('Playlist artwork redirect could not be followed');
      url = new URL(location, url).toString();
      continue;
    }
    break;
  }
  if (!response?.ok) throw new BadRequestException('Playlist artwork provider could not return the cover image');
  const mime = String(response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
    throw new BadRequestException('Playlist artwork must be JPEG, PNG, or WebP');
  }
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > 5 * 1024 * 1024) throw new BadRequestException('Playlist artwork exceeds the 5 MB limit');
  const chunks: Buffer[] = [];
  let size = 0;
  if (!response.body) throw new BadRequestException('Playlist artwork response was empty');
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    size += chunk.length;
    if (size > 5 * 1024 * 1024) {
      await reader.cancel();
      throw new BadRequestException('Playlist artwork exceeds the 5 MB limit');
    }
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  const validSignature =
    (mime === 'image/jpeg' && data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) ||
    (mime === 'image/png' && data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
    (mime === 'image/webp' && data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP');
  if (!validSignature) throw new BadRequestException('Playlist artwork response is not a valid image');
  return { data, mime };
}


export function normalizeDeezerMatch(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

async function fetchDeezerJson(url: string): Promise<any> {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'User-Agent': 'Yimzo/1.0 artwork refetch' },
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Deezer returned HTTP ${response.status}`);
  const payload = await response.json() as any;
  if (payload?.error) throw new Error(String(payload.error.message ?? 'Deezer artwork lookup failed'));
  return payload;
}

export function pickDeezerArtistImage(artist: any): string | null {
  return [artist?.picture_xl, artist?.picture_big, artist?.picture_medium]
    .find((value) => typeof value === 'string' && value.startsWith('https://')) ?? null;
}

export function pickDeezerAlbumImage(album: any): string | null {
  return [album?.cover_xl, album?.cover_big, album?.cover_medium]
    .find((value) => typeof value === 'string' && value.startsWith('https://')) ?? null;
}

export function pickDeezerTrackImage(track: any): string | null {
  return pickDeezerAlbumImage(track?.album) ?? (
    typeof track?.artist?.picture_big === 'string' && track.artist.picture_big.startsWith('https://')
      ? track.artist.picture_big
      : null
  );
}

function decodeCatalogCursor(raw?: string): { value: string; id: number } | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { value?: unknown; id?: unknown };
    if (typeof parsed.value !== 'string' || !Number.isSafeInteger(parsed.id) || Number(parsed.id) <= 0) {
      throw new Error('Invalid cursor payload');
    }
    return { value: parsed.value, id: Number(parsed.id) };
  } catch {
    throw new BadRequestException('Invalid catalogue cursor');
  }
}

function encodeCatalogCursor(value: string, id: number): string {
  return Buffer.from(JSON.stringify({ value, id }), 'utf8').toString('base64url');
}

function getAudioMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp3':
      return 'audio/mpeg';
    case '.m4a':
    case '.mp4':
    case '.aac':
      return 'audio/mp4';
    case '.flac':
      return 'audio/flac';
    case '.ogg':
    case '.oga':
      return 'audio/ogg';
    case '.opus':
      return 'audio/opus';
    case '.wav':
    case '.wave':
      return 'audio/wav';
    case '.webm':
      return 'audio/webm';
    default:
      return 'application/octet-stream';
  }
}

@Controller('api')
export class CatalogController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  @Get('libraries')
  async listLibraries(@Req() req: Request) {
    await requireUser(this.ctx, req);
    return { libraries: await this.ctx.catalogRepo.listLibraries() };
  }

  @Post('libraries')
  async createLibrary(@Req() req: Request, @Body() body: unknown) {
    await requireAdmin(this.ctx, req);
    const input = CreateLibrarySchema.parse(body);
    const validatedPath = await validateMediaLibraryPath(input.path, {
      allowedRoot: this.ctx.mediaLibraryRoot,
      dataDir: this.ctx.config.storage.dataDir,
    });
    const existing = await this.ctx.catalogRepo.findLibraryByPath(validatedPath.validPath);
    if (existing) {
      throw new BadRequestException('Library path already registered');
    }
    const created = await this.ctx.catalogRepo.createLibrary(input.name, validatedPath.validPath);
    const scanResult = await this.ctx.catalogService.scanLibrary(created.id);
    return { library: created, scan: scanResult };
  }

  @Post('libraries/:id/scan')
  async scanLibrary(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const lib = await this.ctx.catalogRepo.findLibraryById(id);
    if (!lib) throw new NotFoundException(`Library ${id} not found`);
    if (this.ctx.scanQueue) {
      await this.ctx.scanQueue.add('scan-library', { libraryId: id });
      return { queued: true, libraryId: id };
    }
    const scan = await this.ctx.catalogService.scanLibrary(id);
    return { queued: false, libraryId: id, scan };
  }

  @Delete('libraries/:id')
  async deleteLibrary(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const deleted = await this.ctx.catalogRepo.deleteLibrary(id);
    if (!deleted) throw new NotFoundException(`Library ${id} not found`);
    return { ok: true };
  }

  @Get('search/instant')
  async instantSearch(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const user = await tryOptionalUser(this.ctx, req);
    if (!user) {
      const guestJwt = extractGuestToken(req);
      if (!guestJwt) {
        await requireUser(this.ctx, req);
      } else {
        const claims = this.ctx.authService.verifyGuestToken(guestJwt);
        await this.ctx.sessionCoordinator.assertValidGuestController(
          claims.sessionId,
          claims.controllerId,
          claims.jti,
        );
      }
    }
    const parsed = InstantSearchQuerySchema.parse(query);
    return { items: await this.ctx.catalogService.instantSearch(parsed.q, parsed.limit) };
  }

  @Get('songs')
  async listSongs(@Req() req: Request, @Query() query: Record<string, unknown>) {
    // Allow authenticated users OR valid guest tokens to browse the karaoke song catalog
    const user = await tryOptionalUser(this.ctx, req);
    if (!user) {
      const guestJwt = extractGuestToken(req);
      if (!guestJwt) {
        await requireUser(this.ctx, req);
      } else {
        const claims = this.ctx.authService.verifyGuestToken(guestJwt);
        await this.ctx.sessionCoordinator.assertValidGuestController(
          claims.sessionId,
          claims.controllerId,
          claims.jti,
        );
      }
    }
    const parsed = SongFilterQuerySchema.parse(query);
    const page = await this.ctx.catalogService.querySongs(parsed, user?.sub);
    const library = await Promise.all(page.items.map((song) => this.withStemAvailability(song)));

    // Room Add Song searches both the registered Yimzo catalogue and supported
    // external providers. Keep the normal catalogue response intact for all
    // existing clients, while exposing the two explicit collections expected
    // by the karaoke picker.
    const external = (parsed.query ?? '').trim().length >= 2
      ? await this.ctx.pipelineService.resolve((parsed.query ?? '').trim(), 8, 0).catch((error) => {
          this.ctx.logger.warn(
            { error, query: parsed.query },
            'External room song search failed; returning catalogue matches only',
          );
          return [];
        })
      : [];

    return {
      ...page,
      items: library,
      library,
      external,
    };
  }

  @Get('songs/hidden')
  async listHiddenSongs(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    const hidden = await this.ctx.catalogService.listHiddenSongs();
    const songs = await Promise.all(hidden.map((song) => this.withStemAvailability(song)));
    return { songs };
  }

  @Get('songs/:id')
  async getSong(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const user = await tryOptionalUser(this.ctx, req);
    if (!user) {
      const guestJwt = extractGuestToken(req);
      if (!guestJwt) {
        await requireUser(this.ctx, req);
      } else {
        const claims = this.ctx.authService.verifyGuestToken(guestJwt);
        await this.ctx.sessionCoordinator.assertValidGuestController(
          claims.sessionId,
          claims.controllerId,
          claims.jti,
        );
      }
    }
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) throw new NotFoundException(`Song ${id} not found`);
    return { song: await this.withStemAvailability(await this.ctx.catalogService.toSongDto(song)) };
  }

  @Patch('songs/:id')
  async updateSongMetadata(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    await requireAdmin(this.ctx, req);
    const input = UpdateSongMetadataSchema.parse(body);
    const updated = await this.ctx.catalogService.updateSongMetadataAndTags(id, input);
    if (!updated) throw new NotFoundException(`Song ${id} not found`);
    return {
      song: await this.withStemAvailability(updated.song),
      tagsSynced: updated.tagsSynced,
    };
  }

  @Patch('songs/:id/visibility')
  async updateSongVisibility(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    await requireAdmin(this.ctx, req);
    const input = UpdateSongVisibilitySchema.parse(body);
    const song = await this.ctx.catalogService.setSongHidden(id, input.isHidden);
    if (!song) throw new NotFoundException(`Song ${id} not found`);
    return {
      song: await this.withStemAvailability(song),
      isHidden: input.isHidden,
    };
  }


  private async embedArtworkIntoSongs(
    songs: Awaited<ReturnType<YimstaContext['catalogRepo']['listSongs']>>,
    artworkBuffer: Buffer,
    onlyWhenNoArtwork = false,
  ): Promise<{ embedded: number; skipped: number; failed: number }> {
    let embedded = 0;
    let skipped = 0;
    let failed = 0;
    for (const song of songs) {
      const artistRows = await this.ctx.catalogRepo.getSongArtists(song.id);
      const album = song.albumId ? await this.ctx.catalogRepo.getAlbumById(song.albumId) : null;
      const primaryArtist = artistRows.find((artist) => artist.id === song.artistId) ?? artistRows[0];
      const targets: Array<{ filePath: string | null; variant: 'original' | 'instrumental' | 'vocal' }> = [
        { filePath: song.mainAudioPath ?? null, variant: 'original' },
        { filePath: song.instrumentalAudioPath ?? null, variant: 'instrumental' },
        { filePath: song.vocalAudioPath ?? null, variant: 'vocal' },
      ];
      for (const target of targets) {
        if (!target.filePath) continue;
        if (path.extname(target.filePath).toLowerCase() !== '.mp3' || !fsSync.existsSync(target.filePath)) {
          skipped++;
          continue;
        }
        try {
          const existing = await readMp3Metadata(target.filePath);
          // Artist portraits are a fallback only: never replace an existing song or album cover.
          if (onlyWhenNoArtwork && (song.artworkPath || album?.artworkPath || existing.frontCover)) {
            skipped++;
            continue;
          }
          await writeMp3Tags(target.filePath, {
            title: existing.title || song.title,
            artist: existing.artist || primaryArtist?.name || 'Unknown Artist',
            artists: existing.artists.length ? existing.artists : artistRows.map((artist) => artist.name),
            album: existing.album ?? album?.title ?? null,
            albumArtist: existing.albumArtist ?? primaryArtist?.name ?? null,
            trackNumber: existing.trackNumber ?? song.trackNumber,
            discNumber: existing.discNumber ?? song.discNumber,
            year: existing.year ?? song.year,
            releaseDate: existing.releaseDate ?? song.releaseDate,
            genre: existing.genre ?? song.genre,
            isrc: existing.isrc ?? song.isrc,
            variant: target.variant,
            lyricsText: existing.lyricsText ?? null,
            artworkBuffer,
          });
          embedded++;
        } catch (error) {
          failed++;
          this.ctx.logger.warn({ error, songId: song.id, filePath: target.filePath }, 'Could not embed refreshed Deezer artwork');
        }
      }
    }
    return { embedded, skipped, failed };
  }

  @Post('songs/:id/artwork/refetch')
  async refetchSongArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) throw new NotFoundException(`Song ${id} not found`);
    const artistRows = await this.ctx.catalogRepo.getSongArtists(song.id);
    const artist = artistRows.find((row) => row.id === song.artistId) ?? artistRows[0];
    if (!artist) return { status: 'no-match', embedded: 0, skipped: 0, failed: 0 };
    try {
      let track: any = null;
      if (song.isrc) {
        try {
          track = await fetchDeezerJson('https://api.deezer.com/track/isrc:' + encodeURIComponent(song.isrc));
        } catch {
          track = null;
        }
      }
      const exact = (candidate: any) =>
        normalizeDeezerMatch(candidate?.title) === normalizeDeezerMatch(song.title) &&
        normalizeDeezerMatch(candidate?.artist?.name) === normalizeDeezerMatch(artist.name);
      if (track && song.isrc && normalizeDeezerMatch(track?.isrc) !== normalizeDeezerMatch(song.isrc)) track = null;
      if (!track || !exact(track)) {
        const search = await fetchDeezerJson('https://api.deezer.com/search?q=' + encodeURIComponent(artist.name + ' - ' + song.title));
        const candidates = (Array.isArray(search?.data) ? search.data : []).filter(exact);
        const album = song.albumId ? await this.ctx.catalogRepo.getAlbumById(song.albumId) : null;
        const albumMatch = album
          ? candidates.find((candidate: any) => normalizeDeezerMatch(candidate?.album?.title) === normalizeDeezerMatch(album.title))
          : null;
        track = albumMatch ?? (candidates.length === 1 ? candidates[0] : null);
      }
      const imageUrl = track ? pickDeezerTrackImage(track) : null;
      if (!imageUrl) return { status: 'no-match', embedded: 0, skipped: 0, failed: 0 };
      const image = await fetchPlaylistArtwork(imageUrl);
      const updated = await this.ctx.catalogService.setSongArtwork(id, image.data, image.mime);
      if (!updated) throw new NotFoundException(`Song ${id} not found`);
      const embed = await this.embedArtworkIntoSongs([song], image.data);
      return { status: 'saved', song: updated, ...embed };
    } catch (error) {
      this.ctx.logger.warn({ error, songId: id }, 'Deezer song artwork refetch failed');
      return { status: 'unavailable', embedded: 0, skipped: 0, failed: 0 };
    }
  }

  @Post('albums/:id/artwork/refetch')
  async refetchAlbumArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const album = await this.ctx.catalogRepo.getAlbumById(id);
    if (!album) throw new NotFoundException(`Album ${id} not found`);
    const artist = await this.ctx.catalogRepo.getArtistById(album.artistId);
    try {
      const query = (artist?.name ? artist.name + ' - ' : '') + album.title;
      const search = await fetchDeezerJson('https://api.deezer.com/search/album?q=' + encodeURIComponent(query));
      const candidates = (Array.isArray(search?.data) ? search.data : []).filter((candidate: any) =>
        normalizeDeezerMatch(candidate?.title) === normalizeDeezerMatch(album.title) &&
        (!artist || normalizeDeezerMatch(candidate?.artist?.name) === normalizeDeezerMatch(artist.name)),
      );
      const match = candidates.length === 1 ? candidates[0] : null;
      const imageUrl = match ? pickDeezerAlbumImage(match) : null;
      if (!imageUrl) return { status: 'no-match', embedded: 0, skipped: 0, failed: 0 };
      const image = await fetchPlaylistArtwork(imageUrl);
      const updated = await this.ctx.catalogService.setAlbumArtwork(id, image.data, image.mime);
      if (!updated) throw new NotFoundException(`Album ${id} not found`);
      const songs = await this.ctx.catalogRepo.listSongs({ albumId: id });
      const embed = await this.embedArtworkIntoSongs(songs, image.data);
      return { status: 'saved', album: updated, ...embed };
    } catch (error) {
      this.ctx.logger.warn({ error, albumId: id }, 'Deezer album artwork refetch failed');
      return { status: 'unavailable', embedded: 0, skipped: 0, failed: 0 };
    }
  }

  @Post('artists/:id/artwork/refetch')
  async refetchArtistArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const artist = await this.ctx.catalogRepo.getArtistById(id);
    if (!artist) throw new NotFoundException(`Artist ${id} not found`);
    try {
      const search = await fetchDeezerJson('https://api.deezer.com/search/artist?q=' + encodeURIComponent(artist.name));
      const candidates = (Array.isArray(search?.data) ? search.data : []).filter((candidate: any) =>
        normalizeDeezerMatch(candidate?.name) === normalizeDeezerMatch(artist.name),
      );
      const match = candidates.length === 1 ? candidates[0] : null;
      const imageUrl = match ? pickDeezerArtistImage(match) : null;
      if (!imageUrl) return { status: 'no-match', embedded: 0, skipped: 0, failed: 0 };
      const image = await fetchPlaylistArtwork(imageUrl);
      const updated = await this.ctx.catalogService.setArtistArtwork(id, image.data, {
        mime: image.mime,
        source: 'deezer',
        sourceUrl: imageUrl,
      });
      if (!updated) throw new NotFoundException(`Artist ${id} not found`);
      const songs = await this.ctx.catalogRepo.listSongs({ artistId: id });
      const embed = await this.embedArtworkIntoSongs(songs, image.data, true);
      return { status: 'saved', artist: updated, ...embed };
    } catch (error) {
      this.ctx.logger.warn({ error, artistId: id }, 'Deezer artist artwork refetch failed');
      return { status: 'unavailable', embedded: 0, skipped: 0, failed: 0 };
    }
  }


  private async getCachedArtworkBuffer(
    kind: 'song' | 'album' | 'artist',
    id: number,
  ): Promise<Buffer | null> {
    let artworkFile: string | null = null;
    if (kind === 'song') {
      const song = await this.ctx.catalogRepo.findSongById(id);
      if (!song || song.isHidden) throw new NotFoundException(`Song ${id} not found`);
      if (song.artworkPath) artworkFile = await this.ctx.catalogService.resolveArtworkFile(song.artworkPath);
      if (!artworkFile && song.albumId) {
        const album = await this.ctx.catalogRepo.getAlbumById(song.albumId);
        if (album?.artworkPath) artworkFile = await this.ctx.catalogService.resolveArtworkFile(album.artworkPath);
      }
      if (!artworkFile) {
        const artists = await this.ctx.catalogRepo.getSongArtists(song.id);
        for (const artist of artists) {
          artworkFile = await this.ctx.catalogService.resolveArtistArtworkFile(artist);
          if (artworkFile) break;
        }
      }
    } else if (kind === 'album') {
      const album = await this.ctx.catalogRepo.getAlbumById(id);
      if (!album) throw new NotFoundException(`Album ${id} not found`);
      if (album.artworkPath) artworkFile = await this.ctx.catalogService.resolveArtworkFile(album.artworkPath);
      if (!artworkFile) {
        const artist = await this.ctx.catalogRepo.getArtistById(album.artistId);
        if (artist) artworkFile = await this.ctx.catalogService.resolveArtistArtworkFile(artist);
      }
    } else {
      const artist = await this.ctx.catalogRepo.getArtistById(id);
      if (!artist) throw new NotFoundException(`Artist ${id} not found`);
      artworkFile = await this.ctx.catalogService.resolveArtistArtworkFile(artist);
    }
    return artworkFile ? fs.readFile(artworkFile) : null;
  }

  @Post('songs/:id/artwork/embed')
  async embedSongArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const artwork = await this.getCachedArtworkBuffer('song', id);
    if (!artwork) return { status: 'no-artwork', embedded: 0, skipped: 0, failed: 0 };
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song) throw new NotFoundException(`Song ${id} not found`);
    return { status: 'embedded', ...await this.embedArtworkIntoSongs([song], artwork) };
  }

  @Post('albums/:id/artwork/embed')
  async embedAlbumArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const artwork = await this.getCachedArtworkBuffer('album', id);
    if (!artwork) return { status: 'no-artwork', embedded: 0, skipped: 0, failed: 0 };
    const songs = await this.ctx.catalogRepo.listSongs({ albumId: id });
    return { status: 'embedded', ...await this.embedArtworkIntoSongs(songs, artwork) };
  }

  @Post('artists/:id/artwork/embed')
  async embedArtistArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const artwork = await this.getCachedArtworkBuffer('artist', id);
    if (!artwork) return { status: 'no-artwork', embedded: 0, skipped: 0, failed: 0 };
    const songs = await this.ctx.catalogRepo.listSongs({ artistId: id });
    return { status: 'embedded', ...await this.embedArtworkIntoSongs(songs, artwork, true) };
  }

  @Get('songs/:id/versions')
  async getSongVersions(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const user = await tryOptionalUser(this.ctx, req);
    if (!user) {
      const guestJwt = extractGuestToken(req);
      if (!guestJwt) {
        await requireUser(this.ctx, req);
      } else {
        const claims = this.ctx.authService.verifyGuestToken(guestJwt);
        await this.ctx.sessionCoordinator.assertValidGuestController(
          claims.sessionId,
          claims.controllerId,
          claims.jti,
        );
      }
    }
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || (song.isHidden && user?.role !== 'admin')) {
      throw new NotFoundException(`Song ${id} not found`);
    }
    const assets = await this.ctx.mediaRepo.listAssetsBySong(id);
    const versions = await this.ctx.catalogService.getSongVersions(id, assets);
    if (!versions) throw new NotFoundException(`Song ${id} not found`);
    return versions;
  }

  @Post('songs/:id/artwork')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async uploadSongArtwork(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file?: { buffer?: Buffer; mimetype?: string },
  ) {
    await requireAdmin(this.ctx, req);
    const existing = await this.ctx.catalogRepo.findSongById(id);
    if (!existing) throw new NotFoundException(`Song ${id} not found`);
    const payload = await extractUploadedArtworkPayload(req, file);
    const song = await this.ctx.catalogService.setSongArtwork(id, payload.buffer, payload.mime);
    if (!song) throw new NotFoundException(`Song ${id} not found`);
    return { song: await this.withStemAvailability(song) };
  }

  @Delete('songs/:id')
  async deleteSong(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    // Deleting from the shared catalogue is an administrative action. The song's
    // original/instrumental files remain untouched on disk for recovery.
    await requireAdmin(this.ctx, req);
    const deleted = await this.ctx.catalogRepo.deleteSong(id);
    if (!deleted) throw new NotFoundException(`Song ${id} not found`);
    return { ok: true, songId: id, mediaDeleted: false };
  }

  private async requirePlaylistEditor(playlistId: number, userId: number) {
    const found = await this.ctx.catalogRepo.getPlaylistWithSongs(playlistId, userId);
    if (!found) throw new NotFoundException(`Playlist ${playlistId} not found or access denied`);
    const canEdit =
      found.playlist.userId === userId ||
      found.sharedUsers.some((share) => share.userId === userId && share.permission === 'edit');
    if (!canEdit) throw new ForbiddenException('This playlist is shared as view-only');
    return found;
  }

  private async withStemAvailability<T extends SongDto>(song: T): Promise<T> {
    let hasInstrumental = song.hasInstrumental;
    let hasVocal = Boolean(song.hasVocal);

    if (!hasInstrumental) {
      const activeInst = this.ctx.mediaStorage.resolveActivePath(song.id, 'instrumental');
      if (activeInst && fsSync.existsSync(activeInst)) {
        hasInstrumental = true;
      }
    }
    if (!hasVocal) {
      const activeVoc = this.ctx.mediaStorage.resolveActivePath(song.id, 'vocal');
      if (activeVoc && fsSync.existsSync(activeVoc)) {
        hasVocal = true;
      }
    }

    if (hasInstrumental !== song.hasInstrumental || hasVocal !== Boolean(song.hasVocal)) {
      return { ...song, hasInstrumental, hasVocal };
    }
    return song;
  }

  @Post('songs/:id/stream-ticket')
  @HttpCode(200)
  async issueStreamTicket(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
  ) {
    let actor:
      | { actorKind: 'user'; sub: number; userSessionJti: string }
      | {
          actorKind: 'guest';
          sub: string;
          sessionId: string;
          controllerId: string;
          guestTokenJti: string;
        };

    const user = await tryOptionalUser(this.ctx, req);
    if (user) {
      actor = { actorKind: 'user', sub: user.sub, userSessionJti: user.jti };
    } else {
      const guestJwt = extractGuestToken(req);
      if (!guestJwt) {
        await requireUser(this.ctx, req);
        throw new DomainAuthError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const claims = this.ctx.authService.verifyGuestToken(guestJwt);
      await this.ctx.sessionCoordinator.assertValidGuestController(
        claims.sessionId,
        claims.controllerId,
        claims.jti,
      );
      actor = {
        actorKind: 'guest',
        sub: claims.controllerId,
        sessionId: claims.sessionId,
        controllerId: claims.controllerId,
        guestTokenJti: claims.jti,
      };
    }

    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) {
      throw new NotFoundException(`Song ${id} not found`);
    }

    const { ticket, expiresAt } = this.ctx.authService.issueMediaTicket({
      songId: id,
      ...actor,
    });
    return {
      ticket,
      expiresAt,
      songId: id,
    };
  }

  @Head('songs/:id/audio')
  async headAudio(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id', ParseIntPipe) id: number,
    @Query('variant') variant?: string,
  ) {
    await this.streamSongAudio(req, res, id, variant, true);
  }

  @Get('songs/:id/audio')
  async getAudio(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id', ParseIntPipe) id: number,
    @Query('variant') variant?: string,
  ) {
    await this.streamSongAudio(req, res, id, variant, false);
  }

  private async streamSongAudio(
    req: Request,
    res: Response,
    songId: number,
    variantQuery: string | undefined,
    headOnly: boolean,
  ): Promise<void> {
    if (typeof req.query?.token === 'string' || typeof req.query?.guestToken === 'string') {
      throw new DomainAuthError(
        401,
        'QUERY_TOKEN_DISALLOWED',
        'Query-string account or guest tokens are disallowed; use ?ticket= from POST /api/songs/:id/stream-ticket or Authorization headers',
      );
    }

    const ticket = typeof req.query?.ticket === 'string' ? req.query.ticket.trim() : '';
    if (ticket) {
      const claims = this.ctx.authService.verifyMediaTicket(ticket, songId);
      if (claims.actorKind === 'guest' && claims.sessionId && claims.controllerId) {
        await this.ctx.sessionCoordinator.assertValidGuestController(
          claims.sessionId,
          claims.controllerId,
          claims.guestTokenJti,
        );
      } else if (claims.actorKind === 'user') {
        if (claims.userSessionJti) {
          await this.ctx.authService.assertActiveUserSession(
            Number(claims.sub),
            claims.userSessionJti,
          );
        } else {
          const userRec = await this.ctx.usersRepo.findById(Number(claims.sub));
          if (!userRec) {
            throw new DomainAuthError(401, 'USER_NOT_FOUND', 'User account no longer exists');
          }
        }
      }
    } else {
      const user = await tryOptionalUser(this.ctx, req);
      if (!user) {
        const guestJwt = extractGuestToken(req);
        if (!guestJwt) {
          await requireUser(this.ctx, req);
        } else {
          const claims = this.ctx.authService.verifyGuestToken(guestJwt);
          await this.ctx.sessionCoordinator.assertValidGuestController(
            claims.sessionId,
            claims.controllerId,
            claims.jti,
          );
        }
      }
    }

    const song = await this.ctx.catalogRepo.findSongById(songId);
    if (!song || song.isHidden) {
      res.status(404).json({ error: `Song ${songId} not found`, code: 'SONG_NOT_FOUND' });
      return;
    }

    const requestedVariant: 'original' | 'instrumental' | 'vocal' =
      variantQuery === 'instrumental'
        ? 'instrumental'
        : variantQuery === 'vocal'
          ? 'vocal'
          : 'original';

    // Never substitute vocals for an instrumental request (or vice versa).
    // A successful response must always contain the exact requested variant.
    const filePath =
      this.ctx.mediaStorage.resolveActivePath(song.id, requestedVariant) ??
      (requestedVariant === 'instrumental'
        ? song.instrumentalAudioPath
        : requestedVariant === 'vocal'
          ? song.vocalAudioPath
          : song.mainAudioPath);

    if (!filePath || !fsSync.existsSync(filePath)) {
      const errorMeta =
        requestedVariant === 'instrumental'
          ? {
              error: 'Instrumental audio is not available for this song',
              code: 'INSTRUMENTAL_AUDIO_MISSING',
            }
          : requestedVariant === 'vocal'
            ? {
                error: 'Vocal audio is not available for this song',
                code: 'VOCAL_AUDIO_MISSING',
              }
            : {
                error: 'Original audio is not available for this song',
                code: 'ORIGINAL_AUDIO_MISSING',
              };
      res.status(404).json({
        ...errorMeta,
        songId,
        variant: requestedVariant,
      });
      return;
    }

    const stat = await fs.stat(filePath);
    const totalSize = stat.size;
    const mimeType = getAudioMimeType(filePath);

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const rangeHeader = req.headers.range;
    if (!rangeHeader) {
      res.setHeader('Content-Length', String(totalSize));
      res.status(200);
      if (headOnly) {
        res.end();
        return;
      }
      fsSync.createReadStream(filePath).pipe(res);
      return;
    }

    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.status(416).end();
      return;
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      end >= totalSize ||
      start > end
    ) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.status(416).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    if (headOnly) {
      res.end();
      return;
    }

    fsSync.createReadStream(filePath, { start, end }).pipe(res);
  }

  @Get('songs/:id/artwork')
  async getArtwork(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) {
      res.status(404).json({ error: 'Artwork not found', code: 'ARTWORK_NOT_FOUND' });
      return;
    }

    // Keep one stable song artwork URL usable by Compose, Media3 notifications and
    // external media controls. If the song-level cover is absent or stale, fall
    // back to its album cover and then the primary artist's cover.
    let resolved = song.artworkPath
      ? await this.ctx.catalogService.resolveArtworkFile(song.artworkPath)
      : null;

    if (!resolved && song.albumId) {
      const album = await this.ctx.catalogRepo.getAlbumById(song.albumId);
      if (album?.artworkPath) {
        resolved = await this.ctx.catalogService.resolveArtworkFile(album.artworkPath);
      }
    }

    if (!resolved) {
      const artists = await this.ctx.catalogRepo.getSongArtists(song.id);
      for (const artist of artists) {
        resolved = await this.ctx.catalogService.resolveArtistArtworkFile(artist);
        if (resolved) break;
      }
    }

    if (!resolved) {
      res.status(404).json({ error: 'Artwork not found', code: 'ARTWORK_MISSING' });
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  }

  @Get('artists/:id/artwork/search')
  async searchArtistArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const result = await this.ctx.catalogService.searchArtistArtwork(id);
    if (!result) throw new NotFoundException(`Artist ${id} not found`);
    return result;
  }

  @Get('artists/:id/artwork')
  async getArtistArtwork(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const artist = await this.ctx.catalogRepo.getArtistById(id);
    if (!artist) {
      res.status(404).json({ error: 'Artist not found', code: 'ARTIST_NOT_FOUND' });
      return;
    }
    const resolved = await this.ctx.catalogService.resolveArtistArtworkFile(artist);
    if (!resolved) {
      res.status(404).json({ error: 'Artist artwork not found', code: 'ARTIST_ARTWORK_NOT_FOUND' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  }

  @Post('artists/:id/artwork')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async uploadArtistArtwork(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file?: { buffer?: Buffer; mimetype?: string },
  ) {
    await requireAdmin(this.ctx, req);
    const existing = await this.ctx.catalogRepo.getArtistById(id);
    if (!existing) throw new NotFoundException(`Artist ${id} not found`);
    const payload = await extractUploadedArtworkPayload(req, file);
    const artist = await this.ctx.catalogService.setArtistArtwork(id, payload.buffer, {
      mime: payload.mime,
      source: payload.sourceUrl ? 'manual_url' : 'manual_upload',
      sourceUrl: payload.sourceUrl ?? null,
    });
    if (!artist) throw new NotFoundException(`Artist ${id} not found`);
    return { artist };
  }

  @Delete('artists/:id/artwork')
  @HttpCode(200)
  async deleteArtistArtwork(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const artist = await this.ctx.catalogService.clearArtistArtwork(id);
    if (!artist) throw new NotFoundException(`Artist ${id} not found`);
    return { ok: true, artist };
  }

  @Get('albums/:id/artwork')
  async getAlbumArtwork(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const album = await this.ctx.catalogRepo.getAlbumById(id);
    if (!album) {
      res.status(404).json({ error: 'Album artwork not found', code: 'ALBUM_ARTWORK_NOT_FOUND' });
      return;
    }

    let resolved = album.artworkPath
      ? await this.ctx.catalogService.resolveArtworkFile(album.artworkPath)
      : null;
    if (!resolved) {
      const artist = await this.ctx.catalogRepo.getArtistById(album.artistId);
      if (artist) resolved = await this.ctx.catalogService.resolveArtistArtworkFile(artist);
    }
    if (!resolved) {
      res.status(404).json({ error: 'Album artwork file missing', code: 'ALBUM_ARTWORK_MISSING' });
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  }

  @Post('albums/:id/artwork')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async uploadAlbumArtwork(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file?: { buffer?: Buffer; mimetype?: string },
  ) {
    await requireAdmin(this.ctx, req);
    const existing = await this.ctx.catalogRepo.getAlbumById(id);
    if (!existing) throw new NotFoundException(`Album ${id} not found`);
    const payload = await extractUploadedArtworkPayload(req, file);
    const album = await this.ctx.catalogService.setAlbumArtwork(id, payload.buffer, payload.mime);
    if (!album) throw new NotFoundException(`Album ${id} not found`);
    return { album };
  }

  @Get('songs/:id/verified-source')
  async getVerifiedSource(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) throw new NotFoundException(`Song ${id} not found`);
    return { verifiedSource: await this.ctx.pipelineRepo.getSongVerifiedSource(id) };
  }

  @Get('artists')
  async listArtists(@Req() req: Request, @Query() query: Record<string, unknown>) {
    await requireUser(this.ctx, req);
    // Keep the original complete-list response for older clients. New clients
    // pass limit/cursor and receive a bounded keyset page.
    if (query.limit === undefined && query.cursor === undefined) {
      const artists = await this.ctx.catalogRepo.listArtists();
      return {
        artists: artists.map((artist) => this.ctx.catalogService.toArtistDto(artist)),
      };
    }
    const parsed = CatalogPageQuerySchema.parse(query);
    const cursor = decodeCatalogCursor(parsed.cursor);
    const page = await this.ctx.catalogRepo.listArtistsPage({
      limit: parsed.limit,
      afterName: cursor?.value,
      afterId: cursor?.id,
    });
    const hasMore = page.rows.length > parsed.limit;
    const items = page.rows
      .slice(0, parsed.limit)
      .map((artist) => this.ctx.catalogService.toArtistDto(artist));
    const last = items.at(-1);
    return {
      items,
      total: page.total,
      nextCursor: hasMore && last ? encodeCatalogCursor(last.name, last.id) : null,
    };
  }

  @Get('artists/:id')
  async getArtist(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireUser(this.ctx, req);
    const detail = await this.ctx.catalogService.getArtistDetail(id);
    if (!detail) throw new NotFoundException(`Artist ${id} not found`);
    const songs = await Promise.all(detail.songs.map((song) => this.withStemAvailability(song)));
    return {
      artist: detail.artist,
      albums: detail.albums,
      songs,
    };
  }

  @Get('albums')
  async listAlbums(@Req() req: Request, @Query() query: Record<string, unknown>) {
    await requireUser(this.ctx, req);
    if (query.sort === 'recent') {
      const limit = CatalogPageQuerySchema.parse({ limit: query.limit ?? 6 }).limit;
      const recent = this.ctx.catalogRepo.listRecentAlbums
        ? await this.ctx.catalogRepo.listRecentAlbums(limit)
        : (await this.ctx.catalogRepo.listAlbums())
            .sort((left, right) => right.id - left.id)
            .slice(0, limit);
      return {
        albums: recent.map((album) => this.ctx.catalogService.toAlbumDto(album)),
      };
    }
    if (query.limit === undefined && query.cursor === undefined) {
      const [albums, artists] = await Promise.all([
        this.ctx.catalogRepo.listAlbums(),
        this.ctx.catalogRepo.listArtists(),
      ]);
      const artistById = new Map(artists.map((artist) => [artist.id, artist]));
      return {
        albums: albums.map((album) =>
          this.ctx.catalogService.toAlbumDto(album, artistById.get(album.artistId) ?? null),
        ),
      };
    }
    const parsed = CatalogPageQuerySchema.parse(query);
    const cursor = decodeCatalogCursor(parsed.cursor);
    const page = await this.ctx.catalogRepo.listAlbumsPage({
      limit: parsed.limit,
      afterTitle: cursor?.value,
      afterId: cursor?.id,
    });
    const hasMore = page.rows.length > parsed.limit;
    const items = page.rows
      .slice(0, parsed.limit)
      .map((album) => this.ctx.catalogService.toAlbumDto(album));
    const last = items.at(-1);
    return {
      items,
      total: page.total,
      nextCursor: hasMore && last ? encodeCatalogCursor(last.title, last.id) : null,
    };
  }

  @Get('albums/:id')
  async getAlbum(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireUser(this.ctx, req);
    const detail = await this.ctx.catalogService.getAlbumDetail(id);
    if (!detail) throw new NotFoundException(`Album ${id} not found`);
    const songs = await Promise.all(detail.songs.map((song) => this.withStemAvailability(song)));
    return {
      album: detail.album,
      artist: detail.artist,
      songs,
    };
  }

  @Get('users/lookup')
  async lookupUser(@Req() req: Request, @Query('username') rawUsername?: string) {
    await requireUser(this.ctx, req);
    const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
    if (!/^[a-zA-Z0-9._-]{2,40}$/.test(username)) {
      throw new BadRequestException('A valid username is required');
    }
    const user = await this.ctx.usersRepo.findByUsername(username);
    if (!user) throw new NotFoundException('User not found');
    return { user: { id: user.id, username: user.username } };
  }

  @Get('playlists')
  async listPlaylists(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const rows = await this.ctx.catalogRepo.listPlaylistsForUser(user.sub);
    return {
      playlists: rows.map((playlist) => ({
        ...playlist,
        coverUrl: playlist.coverPath ? `/api/playlists/${playlist.id}/cover` : null,
        isOwner: !playlist.shared,
        canEdit: !playlist.shared,
        permission: playlist.shared ? 'view' : 'owner',
      })),
    };
  }

  @Post('playlists')
  async createPlaylist(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = CreatePlaylistSchema.parse(body);
    return {
      playlist: await this.ctx.catalogRepo.createPlaylist(user.sub, input.name, input.description, input.isPublic),
    };
  }

  @Post('playlists/import')
  async importPlaylist(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = ImportPlaylistSchema.parse(body);
    let playlist = await this.ctx.catalogRepo.findImportedPlaylist(user.sub, input.sourceType, input.sourceId);
    if (!playlist) {
      try {
        playlist = await this.ctx.catalogRepo.createPlaylist(
          user.sub,
          input.name,
          `Imported from ${input.sourceType}`,
          false,
          { sourceType: input.sourceType, sourceId: input.sourceId },
        );
      } catch (error) {
        // Concurrent requests for the same provider playlist converge on the
        // unique source identity instead of creating duplicate Yimzo playlists.
        playlist = await this.ctx.catalogRepo.findImportedPlaylist(user.sub, input.sourceType, input.sourceId);
        if (!playlist) throw error;
      }
    }

    let artworkWarning: string | null = null;
    if (!playlist.coverPath && input.artworkUrl) {
      try {
        const artwork = await fetchPlaylistArtwork(input.artworkUrl);
        const coverPath = await this.ctx.catalogService.saveArtworkBuffer(artwork.data, artwork.mime);
        const updated = await this.ctx.catalogRepo.updatePlaylist(playlist.id, user.sub, { coverPath });
        if (updated) playlist = updated;
      } catch (error) {
        artworkWarning = error instanceof Error ? error.message : 'Playlist cover could not be saved';
      }
    }

    return {
      playlist: {
        ...playlist,
        coverUrl: playlist.coverPath ? `/api/playlists/${playlist.id}/cover` : null,
      },
      artworkWarning,
    };
  }

  private async discoverRegisteredLocalPlaylists(): Promise<DiscoveredLocalPlaylist[]> {
    const libraries = await this.ctx.catalogRepo.listLibraries();
    const songIdsByAudioPath = new Map<string, number>();

    for (const library of libraries) {
      let realRoot: string;
      try {
        realRoot = await fs.realpath(library.path);
      } catch {
        continue;
      }
      const songs = await this.ctx.catalogRepo.findSongsByLibrary(library.id);
      for (const song of songs) {
        for (const audioPath of [song.mainAudioPath, song.instrumentalAudioPath, song.vocalAudioPath]) {
          if (!audioPath) continue;
          try {
            const realAudioPath = await fs.realpath(audioPath);
            const relativeAudioPath = path.relative(realRoot, realAudioPath);
            if (!relativeAudioPath || relativeAudioPath.startsWith('..') || path.isAbsolute(relativeAudioPath)) continue;
            if ((await fs.stat(realAudioPath)).isFile() && !songIdsByAudioPath.has(realAudioPath)) {
              songIdsByAudioPath.set(realAudioPath, song.id);
            }
          } catch {
            // Missing or inaccessible audio is not importable.
          }
        }
      }
    }

    return discoverLocalPlaylistFiles(libraries, songIdsByAudioPath);
  }

  @Get('playlists/local-files')
  async listLocalPlaylistFiles(@Req() req: Request) {
    await requireUser(this.ctx, req);
    const playlists = await this.discoverRegisteredLocalPlaylists();
    return {
      playlists: playlists.map((playlist) => ({
        libraryId: playlist.libraryId,
        relativePath: playlist.relativePath,
        name: playlist.name,
        totalEntries: playlist.totalEntries,
        matchedEntries: playlist.matchedEntries,
        missingEntries: playlist.missingEntries,
        repeatedEntries: playlist.repeatedEntries,
        sourceHash: playlist.sourceHash,
        entries: playlist.entries.map((entry) => ({
          sourcePosition: entry.sourcePosition,
          title: entry.title,
          duration: entry.duration,
          songId: entry.songId,
        })),
      })),
      limits: {
        maxPlaylistFiles: 500,
        maxEntries: 100000,
        maxFileBytes: 2097152,
        maxLinesPerFile: 20000,
      },
    };
  }

  @Post('playlists/import-local-files')
  async importLocalPlaylistFiles(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const rawItems = (body as { items?: unknown } | null)?.items;
    if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50) {
      throw new BadRequestException('items must contain between 1 and 50 selected local playlists');
    }

    const selected = rawItems.map((item) => {
      const value = item as { libraryId?: unknown; relativePath?: unknown; sourceHash?: unknown };
      const libraryId = Number(value?.libraryId);
      const relativePath = value?.relativePath;
      if (
        !Number.isSafeInteger(libraryId) ||
        libraryId <= 0 ||
        typeof relativePath !== 'string' ||
        !relativePath.trim() ||
        typeof value.sourceHash !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(value.sourceHash) ||
        relativePath.length > 1024 ||
        path.posix.isAbsolute(relativePath) ||
        relativePath.includes('\\') ||
        relativePath.split('/').some((segment) => segment === '..' || segment === '.')
      ) {
        throw new BadRequestException('Each selected playlist must use a registered library and a safe relative path');
      }
      return { libraryId, relativePath, sourceHash: value.sourceHash as string };
    });
    const uniqueKeys = new Set(selected.map((item) => `${item.libraryId}:${item.relativePath}`));
    if (uniqueKeys.size !== selected.length) {
      throw new BadRequestException('Selected local playlists must be unique');
    }

    // Re-scan on import: never trust a stale preview or a client-supplied filesystem path.
    const discovered = await this.discoverRegisteredLocalPlaylists();
    const byKey = new Map(discovered.map((item) => [`${item.libraryId}:${item.relativePath}`, item]));
    const results: Array<{ playlistId: number; name: string; imported: number; missing: number; repeated: number }> = [];

    for (const item of selected) {
      const sourceId = `${item.libraryId}:${item.relativePath}`;
      const source = byKey.get(sourceId);
      if (!source) {
        throw new NotFoundException('A selected playlist is no longer available; refresh the preview and try again');
      }
      if (source.sourceHash !== item.sourceHash) {
        throw new BadRequestException('A selected playlist changed after preview; refresh the preview before importing');
      }

      let playlist = await this.ctx.catalogRepo.findImportedPlaylist(user.sub, 'local-m3u', sourceId);
      if (!playlist) {
        try {
          playlist = await this.ctx.catalogRepo.createPlaylist(
            user.sub,
            source.name,
            `Imported from registered library: ${source.relativePath}`,
            false,
            { sourceType: 'local-m3u', sourceId },
          );
        } catch (error) {
          playlist = await this.ctx.catalogRepo.findImportedPlaylist(user.sub, 'local-m3u', sourceId);
          if (!playlist) throw error;
        }
      }

      const matched = source.entries
        .filter((entry) => entry.songId !== null)
        .map((entry) => ({ songId: entry.songId as number, sourcePosition: entry.sourcePosition }));
      const current = await this.ctx.catalogRepo.getPlaylistWithSongs(playlist.id, user.sub);
      if (!current) throw new NotFoundException('Imported playlist could not be opened');
      const nextPositions = new Set(matched.map((entry) => entry.sourcePosition));
      for (const occurrence of current.songOccurrences ?? []) {
        if (!nextPositions.has(occurrence.position)) {
          await this.ctx.catalogRepo.removePlaylistOccurrence(playlist.id, user.sub, occurrence.id);
        }
      }
      for (let offset = 0; offset < matched.length; offset += 500) {
        await this.ctx.catalogRepo.addImportedSongsToPlaylist(playlist.id, user.sub, matched.slice(offset, offset + 500));
      }

      results.push({
        playlistId: playlist.id,
        name: playlist.name,
        imported: matched.length,
        missing: source.missingEntries,
        repeated: source.repeatedEntries,
      });
    }

    return { ok: true, playlists: results };
  }

  @Get('playlists/:id')
  async getPlaylist(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const user = await requireUser(this.ctx, req);
    const found = await this.ctx.catalogRepo.getPlaylistWithSongs(id, user.sub);
    if (!found) throw new NotFoundException(`Playlist ${id} not found`);
    const songRows = await this.ctx.catalogRepo.findSongsByIds([...new Set(found.songIds)]);
    const songDtos = await this.ctx.catalogService.toSongDtos(songRows);
    const songsById = new Map(songDtos.map((song) => [song.id, song]));
    // Rebuild by the ordered playlist occurrence list so repeated source
    // entries remain visible even though the catalogue lookup is de-duplicated.
    const occurrences = found.songOccurrences ?? found.songIds.map((songId, position) => ({ id: position, songId, position }));
    const songs = await Promise.all(
      occurrences
        .map((occurrence) => {
          const song = songsById.get(occurrence.songId);
          return song ? { ...song, playlistSongId: occurrence.id, position: occurrence.position, addedAt: null } : null;
        })
        .filter((song): song is SongDto & { playlistSongId: number; position: number; addedAt: null } => Boolean(song))
        .map((song) => this.withStemAvailability(song)),
    );
    const sharedUsers = await Promise.all(
      (found.sharedUsers ?? []).map(async (share) => {
        const sharedUser = await this.ctx.usersRepo.findById(share.userId);
        return sharedUser
          ? { id: sharedUser.id, username: sharedUser.username, permission: share.permission }
          : null;
      }),
    );
    const isOwner = found.playlist.userId === user.sub;
    const ownShare = (found.sharedUsers ?? []).find((share) => share.userId === user.sub);
    const permission = isOwner ? 'owner' : ownShare?.permission ?? 'view';
    return {
      playlist: {
        ...found.playlist,
        coverUrl: found.playlist.coverPath ? `/api/playlists/${id}/cover` : null,
        isOwner,
        canEdit: isOwner || permission === 'edit',
        permission,
      },
      songIds: found.songIds,
      songs,
      sharedUserIds: found.sharedUserIds,
      sharedUsers: sharedUsers.filter(Boolean),
    };
  }

  @Patch('playlists/:id')
  async updatePlaylist(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const input = UpdatePlaylistSchema.parse(body);
    const patch: { name?: string; description?: string | null; coverPath?: string | null; isPublic?: boolean } = {
      name: input.name,
      description: input.description,
      isPublic: input.isPublic,
    };
    if (input.coverUrl === null) patch.coverPath = null;
    const updated = await this.ctx.catalogRepo.updatePlaylist(id, user.sub, patch);
    if (!updated) throw new NotFoundException(`Playlist ${id} not found or access denied`);
    return { playlist: { ...updated, coverUrl: updated.coverPath ? `/api/playlists/${id}/cover` : null } };
  }

  @Get('playlists/:id/cover')
  async getPlaylistCover(
    @Res() res: Response,
    @Param('id', ParseIntPipe) id: number,
  ) {
    // Artwork is intentionally public, like song/artist/album artwork, so
    // Coil and other unauthenticated image loaders can render it.
    const playlist = await this.ctx.catalogRepo.findPlaylistById(id);
    if (!playlist?.coverPath) throw new NotFoundException('Playlist cover not found');
    const resolved = await this.ctx.catalogService.resolveArtworkFile(playlist.coverPath);
    if (!resolved) throw new NotFoundException('Playlist cover file not found');
    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  }

  @Delete('playlists/:id/cover')
  async deletePlaylistCover(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const user = await requireUser(this.ctx, req);
    const found = await this.ctx.catalogRepo.getPlaylistWithSongs(id, user.sub);
    if (!found || found.playlist.userId !== user.sub) {
      throw new NotFoundException('Playlist not found or access denied');
    }
    const updated = await this.ctx.catalogRepo.updatePlaylist(id, user.sub, { coverPath: null });
    if (!updated) throw new NotFoundException('Playlist not found or access denied');
    return { playlist: { ...updated, coverUrl: null }, ok: true };
  }

  @Post('playlists/:id/cover')
  async uploadPlaylistCover(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const user = await requireUser(this.ctx, req);
    const found = await this.ctx.catalogRepo.getPlaylistWithSongs(id, user.sub);
    if (!found || found.playlist.userId !== user.sub) {
      throw new NotFoundException('Playlist not found or access denied');
    }

    const mime = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
      throw new BadRequestException('Playlist cover must be JPEG, PNG, or WebP');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as unknown as AsyncIterable<Uint8Array>) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > 5 * 1024 * 1024) {
        throw new BadRequestException('Playlist cover exceeds the 5 MB limit');
      }
      chunks.push(bytes);
    }
    const data = Buffer.concat(chunks);
    const validSignature =
      (mime === 'image/jpeg' && data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) ||
      (mime === 'image/png' && data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
      (mime === 'image/webp' && data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP');
    if (!validSignature) throw new BadRequestException('Uploaded playlist cover is not a valid image');
    const coverPath = await this.ctx.catalogService.saveArtworkBuffer(data, mime);
    const updated = await this.ctx.catalogRepo.updatePlaylist(id, user.sub, { coverPath });
    if (!updated) throw new NotFoundException('Playlist not found or access denied');
    return { ...updated, coverUrl: `/api/playlists/${id}/cover` };
  }

  @Delete('playlists/:id')
  async deletePlaylist(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const user = await requireUser(this.ctx, req);
    const deleted = await this.ctx.catalogRepo.deletePlaylist(id, user.sub);
    if (!deleted) throw new NotFoundException(`Playlist ${id} not found or access denied`);
    return { ok: true };
  }

  @Post('playlists/:id/songs')
  async addPlaylistSongs(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const input = AddPlaylistSongsSchema.parse(body);
    await this.requirePlaylistEditor(id, user.sub);
    await this.ctx.catalogRepo.addSongsToPlaylist(id, user.sub, input.songIds);
    return { ok: true };
  }

  @Post('playlists/:id/imported-songs')
  async addImportedPlaylistSongs(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const input = AddImportedPlaylistSongsSchema.parse(body);
    const found = await this.ctx.catalogRepo.getPlaylistWithSongs(id, user.sub);
    if (!found) throw new NotFoundException(`Playlist ${id} not found or access denied`);
    if (found.playlist.userId !== user.sub) throw new ForbiddenException('Only the playlist owner can sync imported playlist entries');
    await this.ctx.catalogRepo.addImportedSongsToPlaylist(id, user.sub, input.items);
    return { ok: true, importedOccurrences: input.items.length };
  }

  @Put('playlists/:id/songs/reorder')
  async reorderPlaylistSongs(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const songOrders = (body as { songOrders?: unknown } | null)?.songOrders;
    if (!Array.isArray(songOrders) || songOrders.length > 10000) {
      throw new BadRequestException('songOrders must be an array of at most 10,000 playlist occurrences');
    }
    const seenIds = new Set<number>();
    const seenPositions = new Set<number>();
    const orders = songOrders.map((entry) => {
      const item = entry as { playlistSongId?: unknown; position?: unknown };
      const playlistSongId = Number(item?.playlistSongId);
      const position = Number(item?.position);
      if (!Number.isSafeInteger(playlistSongId) || playlistSongId <= 0 || !Number.isSafeInteger(position) || position < 0 || seenIds.has(playlistSongId) || seenPositions.has(position)) {
        throw new BadRequestException('Each playlist reorder entry must have a unique occurrence ID and position');
      }
      seenIds.add(playlistSongId);
      seenPositions.add(position);
      return { playlistSongId, position };
    });
    await this.requirePlaylistEditor(id, user.sub);
    await this.ctx.catalogRepo.reorderPlaylistOccurrences(id, user.sub, orders);
    return { ok: true };
  }

  @Delete('playlists/:id/songs/:songId')
  async removePlaylistSong(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Param('songId', ParseIntPipe) songId: number,
  ) {
    const user = await requireUser(this.ctx, req);
    await this.requirePlaylistEditor(id, user.sub);
    await this.ctx.catalogRepo.removeSongFromPlaylist(id, user.sub, songId);
    return { ok: true };
  }

  @Delete('playlists/:id/occurrences/:occurrenceId')
  async removePlaylistOccurrence(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Param('occurrenceId', ParseIntPipe) occurrenceId: number,
  ) {
    const user = await requireUser(this.ctx, req);
    await this.requirePlaylistEditor(id, user.sub);
    await this.ctx.catalogRepo.removePlaylistOccurrence(id, user.sub, occurrenceId);
    return { ok: true };
  }

  @Post('playlists/:id/copy')
  async copyPlaylist(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const input = CopyPlaylistSchema.parse(body ?? {});
    const copied = await this.ctx.catalogService.copyPlaylist(id, user.sub, input.name);
    if (!copied) throw new NotFoundException(`Playlist ${id} not found or access denied`);
    return {
      playlist: {
        ...copied,
        coverUrl: copied.coverPath ? `/api/playlists/${copied.id}/cover` : null,
        isOwner: true,
        canEdit: true,
        permission: 'owner',
      },
    };
  }

  @Get('playlists/:id/m3u')
  async exportPlaylistM3u(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const user = await requireUser(this.ctx, req);
    const exported = await this.ctx.catalogService.buildPlaylistM3u(id, user.sub);
    if (!exported) throw new NotFoundException(`Playlist ${id} not found or access denied`);
    const safeFilename = exported.filename.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.send(exported.content);
  }

  @Post('playlists/:id/share')
  async sharePlaylist(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const input = SharePlaylistSchema.parse(body);
    const playlist = await this.ctx.catalogRepo.findPlaylistById(id);
    if (!playlist) throw new NotFoundException(`Playlist ${id} not found`);
    if (playlist.userId !== user.sub) throw new ForbiddenException('Only the playlist owner can change sharing permissions');
    const shares = input.shares ?? (input.userIds ?? []).map((userId) => ({ userId, permission: 'view' as const }));
    const uniqueShares = [...new Map(shares.filter((share) => share.userId !== user.sub).map((share) => [share.userId, share])).values()];
    for (const share of uniqueShares) {
      if (!(await this.ctx.usersRepo.findById(share.userId))) {
        throw new NotFoundException(`User ${share.userId} not found`);
      }
    }
    await this.ctx.catalogRepo.sharePlaylist(id, user.sub, uniqueShares);
    return { ok: true, shares: uniqueShares };
  }

  @Get('favorites/external')
  async listExternalFavorites(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    return { favorites: await this.ctx.catalogRepo.listExternalFavorites(user.sub) };
  }

  @Put('favorites/external')
  async upsertExternalFavorite(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = ExternalFavoriteSchema.parse(body);
    const favorite = await this.ctx.catalogRepo.upsertExternalFavorite({
      userId: user.sub,
      provider: input.provider,
      externalId: input.externalId,
      title: input.title,
      artist: input.artist,
      album: input.album ?? null,
      artworkUrl: input.artworkUrl ?? null,
      duration: input.duration,
      externalUrl: input.externalUrl ?? null,
      metadataJson: input.metadataJson ?? null,
    });
    return { ok: true, favorite };
  }

  @Delete('favorites/external/:provider/:externalId')
  async removeExternalFavorite(
    @Req() req: Request,
    @Param('provider') provider: string,
    @Param('externalId') externalId: string,
  ) {
    const user = await requireUser(this.ctx, req);
    if (!provider.trim() || !externalId.trim()) throw new BadRequestException('Provider and external ID are required');
    const removed = await this.ctx.catalogRepo.removeExternalFavorite(user.sub, provider, externalId);
    return { ok: true, removed };
  }

  @Get('favorites')
  async listFavorites(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    return { songIds: await this.ctx.catalogRepo.listFavoriteSongIds(user.sub) };
  }

  @Put('favorites')
  async batchUpdateFavorites(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = BatchFavoritesSchema.parse(body);
    try {
      return await this.ctx.catalogService.batchUpdateFavorites(user.sub, input);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Songs not found:')) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }

  @Delete('favorites')
  async clearFavorites(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const cleared = await this.ctx.catalogRepo.clearFavorites(user.sub);
    return { ok: true, cleared, songIds: [] };
  }

  @Post('favorites/:songId')
  async addFavorite(@Req() req: Request, @Param('songId', ParseIntPipe) songId: number) {
    const user = await requireUser(this.ctx, req);
    await this.ctx.catalogRepo.addFavorite(user.sub, songId);
    return { ok: true };
  }

  @Delete('favorites/:songId')
  async removeFavorite(@Req() req: Request, @Param('songId', ParseIntPipe) songId: number) {
    const user = await requireUser(this.ctx, req);
    await this.ctx.catalogRepo.removeFavorite(user.sub, songId);
    return { ok: true };
  }

  @Get('stats/listens')
  async listListeningHistory(@Req() req: Request, @Query('limit') rawLimit?: string) {
    const user = await requireUser(this.ctx, req);
    const limit = rawLimit === undefined ? 6 : Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('limit must be an integer between 1 and 100');
    }
    const listListenEvents = this.ctx.catalogRepo.listListenEvents;
    if (!listListenEvents) {
      throw new ServiceUnavailableException('Listening history is unavailable');
    }
    const events = await listListenEvents.call(this.ctx.catalogRepo, user.sub, { limit });
    return {
      items: events.map((event) => ({
        ...event,
        playedAt: event.playedAt.toISOString(),
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }

  @Post('stats/listens')
  async recordListeningEvent(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = RecordListenSchema.parse(body);
    const recordListenEvent = this.ctx.catalogRepo.recordListenEvent;
    if (!recordListenEvent) {
      throw new ServiceUnavailableException('Listening history is unavailable');
    }
    const result = await recordListenEvent.call(this.ctx.catalogRepo, {
      id: input.playId ?? randomUUID(),
      userId: user.sub,
      songId: input.songId ?? null,
      title: input.title,
      artist: input.artist,
      album: input.album ?? null,
      genre: input.genre ?? null,
      durationSeconds: input.durationSeconds,
      playedAt: input.playedAt ? new Date(input.playedAt) : new Date(),
    });
    return { ok: true, duplicate: result.duplicate, totalRecorded: result.totalRecorded };
  }

  @Get('library/videos')
  async listLibraryVideos(@Req() req: Request) {
    await requireUser(this.ctx, req);
    const libraries = await this.ctx.catalogRepo.listLibraries();
    const videos: Array<{ song: SongRecord; file: NonNullable<Awaited<ReturnType<typeof resolveSongLibraryVideo>>> }> = [];

    for (const library of libraries) {
      const songs = await this.ctx.catalogRepo.findSongsByLibrary(library.id);
      for (const song of songs) {
        if (song.isHidden || !song.mainAudioPath) continue;
        const file = await resolveSongLibraryVideo(library.path, song.mainAudioPath);
        if (file) videos.push({ song, file });
      }
    }

    const songDtos = await this.ctx.catalogService.toSongDtos(videos.map((item) => item.song));
    const dtoById = new Map(songDtos.map((song) => [song.id, song]));
    return {
      videos: videos
        .map(({ song, file }) => {
          const dto = dtoById.get(song.id);
          return dto ? {
            songId: song.id,
            title: dto.title,
            artist: dto.artist,
            album: dto.album,
            duration: dto.duration,
            artworkUrl: dto.artworkUrl,
            fileUrl: `/api/library/videos/${song.id}/file`,
            fileName: file.fileName,
            sizeBytes: file.sizeBytes,
            modifiedAt: file.modifiedAt.toISOString(),
          } : null;
        })
        .filter((item) => item !== null)
        .sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt)),
    };
  }

  @Get('library/videos/:songId/file')
  async streamLibraryVideo(
    @Req() req: Request,
    @Res() res: Response,
    @Param('songId', ParseIntPipe) songId: number,
  ) {
    await requireUser(this.ctx, req);
    const song = await this.ctx.catalogRepo.findSongById(songId);
    if (!song || song.isHidden || !song.mainAudioPath) {
      throw new NotFoundException('Music video not found');
    }
    const library = await this.ctx.catalogRepo.findLibraryById(song.libraryId);
    if (!library) throw new NotFoundException('Music video not found');
    const file = await resolveSongLibraryVideo(library.path, song.mainAudioPath);
    if (!file) throw new NotFoundException('Music video not found');

    const mimeByExtension: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.mkv': 'video/x-matroska',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
    };
    const stat = await fs.stat(file.filePath);
    const fileSize = stat.size;
    const rangeHeader = req.headers.range;
    res.setHeader('Content-Type', mimeByExtension[file.extension] ?? 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const parsedRange = typeof rangeHeader === 'string'
      ? parseLibraryVideoRange(rangeHeader, fileSize)
      : null;
    if (typeof rangeHeader === 'string' && !parsedRange) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.status(416).end();
      return;
    }

    const start = parsedRange?.start ?? 0;
    const end = parsedRange?.end ?? Math.max(0, fileSize - 1);
    const statusCode = parsedRange ? 206 : 200;
    if (parsedRange) {
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    }

    res.status(statusCode);
    res.setHeader('Content-Length', String(end - start + 1));
    const stream = fsSync.createReadStream(file.filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    stream.pipe(res);
  }

  @Get('library/summary')
  async getLibrarySummary(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    return this.ctx.catalogService.getLibrarySummary({
      userId: user.sub,
      includeHiddenCount: user.role === 'admin',
    });
  }

  @Get('home/overview')
  async getHomeOverview(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const [summaryRes, playlistsRes, favoritesRes, listensRes, queueRes] = await Promise.allSettled([
      this.ctx.catalogService.getLibrarySummary({
        userId: user.sub,
        includeHiddenCount: user.role === 'admin',
      }),
      this.ctx.catalogRepo.listPlaylistsForUser(user.sub),
      this.ctx.catalogService.querySongs({ favoritesOnly: true, limit: 12, offset: 0, sort: 'recent', order: 'desc' }, user.sub),
      this.ctx.catalogRepo.listListenEvents ? this.ctx.catalogRepo.listListenEvents(user.sub, { limit: 12 }) : Promise.resolve([]),
      user.role === 'admin'
        ? this.ctx.pipelineRepo.listDownloadJobs()
        : this.ctx.pipelineRepo.listDownloadJobsForUser
          ? this.ctx.pipelineRepo.listDownloadJobsForUser(user.sub)
          : Promise.resolve([]),
    ]);

    const summary = summaryRes.status === 'fulfilled' ? summaryRes.value : null;
    const playlistRows = playlistsRes.status === 'fulfilled' ? playlistsRes.value : [];
    const playlists = playlistRows.map((playlist) => ({
      ...playlist,
      coverUrl: playlist.coverPath ? `/api/playlists/${playlist.id}/cover` : null,
      isOwner: !playlist.shared,
      canEdit: !playlist.shared,
      permission: playlist.shared ? 'view' : 'owner',
    }));

    const favoritesItems = favoritesRes.status === 'fulfilled' ? favoritesRes.value.items : [];
    const events = listensRes.status === 'fulfilled' ? listensRes.value : [];
    const recentListens = events.map((event) => ({
      ...event,
      playedAt: event.playedAt.toISOString(),
      createdAt: event.createdAt.toISOString(),
    }));

    const entries = queueRes.status === 'fulfilled' ? queueRes.value : [];
    const queue = entries.flatMap(({ job, tracks }) =>
      tracks.map((track) => {
        const status =
          track.status === 'ready' ? 'done' :
          track.status === 'failed' || track.status === 'cancelled' ? 'error' :
          track.status === 'downloading' || track.status === 'processing' || track.status === 'cancelling'
            ? 'downloading'
            : 'queued';
        return {
          song: {
            song_id: track.id,
            url: track.sourceUrl ?? track.youtubeUrl ?? track.spotifyUrl ?? '',
            title: track.title,
            artist: track.artist,
            album: track.album ?? '',
            duration: track.duration,
            artwork: track.artworkUrl ?? '',
          },
          status,
          progress: track.status === 'ready' ? 100 : (track.progress ?? 0),
          filename: track.outputPath ?? undefined,
          message: track.error ?? '',
          position: track.position,
          provider: undefined,
          track_job_id: track.id,
          download_job_id: job.id,
        };
      }),
    );

    return {
      summary,
      playlists: { playlists },
      favorites: { items: favoritesItems },
      recent: { items: recentListens },
      queue,
    };
  }

  @Get('library/usage')
  async getLibraryUsage(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    const assets = await this.ctx.mediaRepo.listAllAssets();
    return this.ctx.catalogService.getLibraryUsage(assets);
  }
}

