import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  BlockedArtistRequestSchema,
  CreateLibraryEntrySchema,
  DiscoveryEntityTypeSchema,
  DiscoveryProviderSchema,
  DownloadCollectionSchema,
  MatchCorrectionSchema,
} from '@yimsta/contracts';
import { extractVersionSignature, rankLocalSongCandidates } from '@yimsta/domain';
import { isValidArtworkUrl, normalizeSearchText } from '@yimsta/shared';
import { requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

interface BlockedArtistEntry {
  artist: string;
  normalized: string;
  blockedAt: string;
}

function sanitizeArtworkInput(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^http:\/\//i, 'https://');
  if (!isValidArtworkUrl(trimmed)) return null;
  return trimmed.startsWith('https://') ? trimmed : null;
}

function parseProviderParam(raw: string) {
  const parsed = DiscoveryProviderSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestException('Unsupported discovery provider');
  }
  return parsed.data;
}

function assertExternalId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 255) {
    throw new BadRequestException('Invalid external entity id');
  }
  return trimmed;
}

@Controller('api')
export class DiscoveryController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  private mapBlockedRows(rows: Array<{ artistName: string; normalizedName: string; blockedAt: Date }>): {
    list: BlockedArtistEntry[];
    set: Set<string>;
  } {
    const list: BlockedArtistEntry[] = rows.map((row) => ({
      artist: row.artistName,
      normalized: row.normalizedName,
      blockedAt: row.blockedAt.toISOString(),
    }));
    return {
      list,
      set: new Set(list.map((entry) => entry.normalized)),
    };
  }

  private async getBlockedArtistsState(userId: number): Promise<{
    list: BlockedArtistEntry[];
    set: Set<string>;
  }> {
    if (typeof this.ctx.catalogRepo.listBlockedArtists === 'function') {
      const rows = await this.ctx.catalogRepo.listBlockedArtists(userId);
      return this.mapBlockedRows(rows);
    }
    return { list: [], set: new Set() };
  }

  @Get('discovery/home')
  async getHome(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    return this.ctx.discoveryService.getDiscoveryHome(user.sub, { blockedArtists });
  }

  @Get('discovery/latest-albums')
  async getLatestAlbums(
    @Req() req: Request,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 48;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 60)) : 48;
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    return this.ctx.discoveryService.getLatestAlbums(user.sub, { blockedArtists, limit });
  }

  @Get('discovery/recommended-artists')
  async getRecommendedArtists(
    @Req() req: Request,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 36;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 48)) : 36;
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    if (this.ctx.redis && this.ctx.recommendationQueue) {
      const cacheKey = `yimzo:discovery:recommendations:v1:user:${user.sub}:artists`;
      try {
        const serialized = await this.ctx.redis.get(cacheKey);
        const cached = serialized ? JSON.parse(serialized) as {
          artists?: unknown[];
          basedOn?: number;
          cachedAt?: string;
        } : null;
        const cachedAt = cached?.cachedAt ? Date.parse(cached.cachedAt) : 0;
        const isFresh = Number.isFinite(cachedAt) && Date.now() - cachedAt < 30 * 60 * 1000;
        if (!isFresh) {
          await this.ctx.recommendationQueue.add(
            'refresh-user-artists',
            { userId: user.sub },
            {
              jobId: `user-${user.sub}-artists`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5_000 },
              removeOnComplete: { age: 60, count: 500 },
              removeOnFail: true,
            },
          );
        }
        if (cached && Array.isArray(cached.artists)) {
          return {
            ...cached,
            artists: cached.artists
              .filter((item: any) => !blockedArtists.has(normalizeSearchText(String(item?.title ?? ''))))
              .slice(0, limit),
            refreshing: !isFresh,
          };
        }
        return { artists: [], basedOn: 0, cachedAt: null, refreshing: true };
      } catch (error) {
        this.ctx.logger.warn({ error, userId: user.sub }, 'Could not read or queue cached artist recommendations; using synchronous fallback');
      }
    }
    return this.ctx.discoveryService.getRecommendedArtists(user.sub, { blockedArtists, limit });
  }


  @Get('discovery/recommended-albums')
  async getRecommendedAlbums(
    @Req() req: Request,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 24;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 48)) : 24;
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    if (this.ctx.redis && this.ctx.recommendationQueue) {
      const cacheKey = `yimzo:discovery:recommendations:v1:user:${user.sub}:albums`;
      try {
        const serialized = await this.ctx.redis.get(cacheKey);
        const cached = serialized ? JSON.parse(serialized) as { albums?: unknown[]; basedOn?: number; cachedAt?: string } : null;
        const cachedAt = cached?.cachedAt ? Date.parse(cached.cachedAt) : 0;
        const isFresh = Number.isFinite(cachedAt) && Date.now() - cachedAt < 30 * 60 * 1000;
        if (!isFresh) {
          await this.ctx.recommendationQueue.add(
            'refresh-user-albums',
            { userId: user.sub },
            {
              jobId: `user-${user.sub}-albums`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5_000 },
              removeOnComplete: { age: 60, count: 500 },
              removeOnFail: true,
            },
          );
        }
        if (cached && Array.isArray(cached.albums)) {
          return {
            ...cached,
            albums: cached.albums
              .filter((item: any) => !blockedArtists.has(normalizeSearchText(String(item?.artist ?? item?.subtitle ?? ''))))
              .slice(0, limit),
            refreshing: !isFresh,
          };
        }
        return { albums: [], basedOn: 0, cachedAt: null, refreshing: true };
      } catch (error) {
        this.ctx.logger.warn({ error, userId: user.sub }, 'Could not read or queue cached albums recommendations; using synchronous fallback');
      }
    }
    return this.ctx.discoveryService.getRecommendedAlbums(user.sub, { blockedArtists, limit });
  }

  @Get('discovery/recommended-songs')
  async getRecommendedSongs(
    @Req() req: Request,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 30;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 60)) : 30;
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    if (this.ctx.redis && this.ctx.recommendationQueue) {
      const cacheKey = `yimzo:discovery:recommendations:v1:user:${user.sub}:songs`;
      try {
        const serialized = await this.ctx.redis.get(cacheKey);
        const cached = serialized ? JSON.parse(serialized) as { songs?: unknown[]; basedOn?: number; cachedAt?: string } : null;
        const cachedAt = cached?.cachedAt ? Date.parse(cached.cachedAt) : 0;
        const isFresh = Number.isFinite(cachedAt) && Date.now() - cachedAt < 30 * 60 * 1000;
        if (!isFresh) {
          await this.ctx.recommendationQueue.add(
            'refresh-user-songs',
            { userId: user.sub },
            {
              jobId: `user-${user.sub}-songs`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5_000 },
              removeOnComplete: { age: 60, count: 500 },
              removeOnFail: true,
            },
          );
        }
        if (cached && Array.isArray(cached.songs)) {
          return {
            ...cached,
            songs: cached.songs
              .filter((item: any) => !blockedArtists.has(normalizeSearchText(String(item?.artist ?? item?.subtitle ?? ''))))
              .slice(0, limit),
            refreshing: !isFresh,
          };
        }
        return { songs: [], basedOn: 0, cachedAt: null, refreshing: true };
      } catch (error) {
        this.ctx.logger.warn({ error, userId: user.sub }, 'Could not read or queue cached songs recommendations; using synchronous fallback');
      }
    }
    return this.ctx.discoveryService.getRecommendedSongs(user.sub, { blockedArtists, limit });
  }

  @Get('discovery/search')
  async search(
    @Req() req: Request,
    @Query('q') query?: string,
    @Query('type') typeRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    let typeFilter = undefined;
    if (typeRaw) {
      const parsed = DiscoveryEntityTypeSchema.safeParse(typeRaw);
      if (!parsed.success) {
        throw new BadRequestException('Invalid discovery entity type filter');
      }
      typeFilter = parsed.data;
    }
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    return this.ctx.discoveryService.searchCatalogue(user.sub, query ?? '', typeFilter, {
      blockedArtists,
    });
  }

  @Get('discovery/preview')
  async getPreview(
    @Req() req: Request,
    @Query('artist') artist?: string,
    @Query('title') title?: string,
    @Query('duration') durationRaw?: string,
  ) {
    await requireUser(this.ctx, req);
    const cleanArtist = typeof artist === 'string' ? artist.trim() : '';
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (!cleanArtist && !cleanTitle) {
      throw new BadRequestException('Query parameters artist or title are required');
    }
    const parsedDuration = durationRaw ? Number.parseInt(durationRaw, 10) : undefined;
    return this.ctx.discoveryService.getTrackPreview({
      artist: cleanArtist,
      title: cleanTitle,
      duration: Number.isFinite(parsedDuration) ? parsedDuration : undefined,
    });
  }

  @Get('discovery/similar')
  async getSimilar(
    @Req() req: Request,
    @Query('artist') artist?: string,
    @Query('title') title?: string,
    @Query('provider') providerRaw?: string,
    @Query('externalId') externalId?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const cleanArtist = typeof artist === 'string' ? artist.trim() : '';
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (!cleanArtist && !cleanTitle) {
      throw new BadRequestException('Query parameters artist or title are required');
    }
    const provider = providerRaw ? parseProviderParam(providerRaw) : undefined;
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 15;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 30)) : 15;
    const { set: blockedArtists } = await this.getBlockedArtistsState(user.sub);
    return this.ctx.discoveryService.getSimilarTracks(
      user.sub,
      {
        artist: cleanArtist,
        title: cleanTitle,
        provider,
        externalId: externalId?.trim() || undefined,
        limit,
      },
      { blockedArtists },
    );
  }

  @Get('discovery/blocked')
  async listBlockedArtists(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const { list } = await this.getBlockedArtistsState(user.sub);
    return {
      artists: [...list].sort((a, b) => a.artist.localeCompare(b.artist)),
    };
  }

  @Post('discovery/blocked')
  async addBlockedArtist(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = BlockedArtistRequestSchema.parse(body);
    const normalized = normalizeSearchText(input.artist);
    if (!normalized) {
      throw new BadRequestException('Artist name cannot be empty');
    }
    const rows =
      typeof this.ctx.catalogRepo.addBlockedArtist === 'function'
        ? await this.ctx.catalogRepo.addBlockedArtist({
            userId: user.sub,
            artistName: input.artist,
            normalizedName: normalized,
          })
        : [];
    const { list } = this.mapBlockedRows(rows);
    return { artists: [...list].sort((a, b) => a.artist.localeCompare(b.artist)) };
  }

  @Delete('discovery/blocked')
  @HttpCode(200)
  async removeBlockedArtist(
    @Req() req: Request,
    @Query('artist') queryArtist?: string,
    @Body() body?: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    const bodyArtist =
      body && typeof body === 'object' && typeof (body as { artist?: unknown }).artist === 'string'
        ? (body as { artist: string }).artist
        : undefined;
    const rawArtist = (queryArtist || bodyArtist || '').trim();
    if (!rawArtist) {
      throw new BadRequestException('Artist name is required');
    }
    const normalized = normalizeSearchText(rawArtist);
    const rows =
      typeof this.ctx.catalogRepo.removeBlockedArtist === 'function'
        ? await this.ctx.catalogRepo.removeBlockedArtist(user.sub, normalized)
        : [];
    const { list } = this.mapBlockedRows(rows);
    return { ok: true, artists: [...list].sort((a, b) => a.artist.localeCompare(b.artist)) };
  }

  @Get('discovery/artists/:provider/:externalId')
  async getArtistDetail(
    @Req() req: Request,
    @Param('provider') providerRaw: string,
    @Param('externalId') externalIdRaw: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const provider = parseProviderParam(providerRaw);
    const externalId = assertExternalId(externalIdRaw);
    const detail = await this.ctx.discoveryService.getExternalArtistDetail(
      user.sub,
      provider,
      externalId,
    );
    if (!detail) {
      throw new NotFoundException('Artist metadata could not be found');
    }
    return detail;
  }

  @Get('discovery/albums/:provider/:externalId')
  async getAlbumDetail(
    @Req() req: Request,
    @Param('provider') providerRaw: string,
    @Param('externalId') externalIdRaw: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const provider = parseProviderParam(providerRaw);
    const externalId = assertExternalId(externalIdRaw);
    const detail = await this.ctx.discoveryService.getExternalAlbumDetail(
      user.sub,
      provider,
      externalId,
    );
    if (!detail) {
      throw new NotFoundException('Album metadata could not be found');
    }
    return detail;
  }

  @Get('discovery/playlists/:provider/:externalId')
  async getPlaylistDetail(
    @Req() req: Request,
    @Param('provider') providerRaw: string,
    @Param('externalId') externalIdRaw: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const provider = parseProviderParam(providerRaw);
    const externalId = assertExternalId(externalIdRaw);
    const detail = await this.ctx.discoveryService.getExternalPlaylistDetail(
      user.sub,
      provider,
      externalId,
    );
    if (!detail) {
      throw new NotFoundException('Playlist metadata could not be found');
    }
    return detail;
  }

  @Get('discovery/songs/:provider/:externalId')
  async getSongDetail(
    @Req() req: Request,
    @Param('provider') providerRaw: string,
    @Param('externalId') externalIdRaw: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const provider = parseProviderParam(providerRaw);
    const externalId = assertExternalId(externalIdRaw);
    const detail = await this.ctx.discoveryService.getExternalSongDetail(
      user.sub,
      provider,
      externalId,
    );
    if (!detail) {
      throw new NotFoundException('Song metadata could not be found');
    }
    return detail;
  }

  @Get('library/entries')
  async listLibraryEntries(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const entries = await this.ctx.discoveryService.listLibraryEntriesWithState(user.sub);
    return { entries };
  }

  @Post('library/entries')
  async createLibraryEntry(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.catalogRepo.upsertLibraryEntry) {
      throw new BadRequestException('Library entry repository is unavailable');
    }
    const parsed = CreateLibraryEntrySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid library entry payload');
    }
    const input = parsed.data;
    if (input.songId != null) {
      const song = await this.ctx.catalogRepo.findSongById(input.songId);
      if (!song) {
        throw new NotFoundException('Referenced local song not found');
      }
    }

    const versionTag = input.versionTag ?? extractVersionSignature(input.title).tag;
    const saved = await this.ctx.catalogRepo.upsertLibraryEntry({
      userId: user.sub,
      entryType: input.entryType,
      provider: input.provider,
      externalId: input.externalId,
      songId: input.songId ?? null,
      downloadJobId: input.downloadJobId ?? null,
      title: input.title,
      artist: input.artist,
      album: input.album ?? null,
      artworkUrl: sanitizeArtworkInput(input.artworkUrl),
      duration: input.duration,
      isrc: input.isrc ?? null,
      versionTag,
      releaseYear: input.releaseYear ?? null,
      metadataJson:
        input.externalUrl || input.metadataJson
          ? { ...(input.metadataJson ?? {}), ...(input.externalUrl ? { externalUrl: input.externalUrl } : {}) }
          : null,
    });

    const entries = await this.ctx.discoveryService.listLibraryEntriesWithState(user.sub);
    const entry = entries.find((item) => item.id === saved.id) ?? null;
    return { entry: entry ?? saved };
  }

  @Delete('library/entries/:id')
  @HttpCode(200)
  async deleteLibraryEntry(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.catalogRepo.deleteLibraryEntry) {
      throw new BadRequestException('Library entry repository is unavailable');
    }
    const removed = await this.ctx.catalogRepo.deleteLibraryEntry(user.sub, id);
    if (!removed) {
      throw new NotFoundException('Library entry not found');
    }
    return { ok: true, id };
  }

  @Patch('library/entries/:id/match')
  async updateLibraryEntryMatch(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.catalogRepo.setLibraryEntryMatchOverride) {
      throw new BadRequestException('Library entry repository is unavailable');
    }
    const parsed = MatchCorrectionSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid match override payload');
    }
    if (parsed.data.songId !== null) {
      const song = await this.ctx.catalogRepo.findSongById(parsed.data.songId);
      if (!song) {
        throw new NotFoundException('Selected local song not found');
      }
    }

    const updated = await this.ctx.catalogRepo.setLibraryEntryMatchOverride(
      user.sub,
      id,
      parsed.data.songId,
      parsed.data.songId !== null ? 100 : null,
    );
    if (!updated) {
      throw new NotFoundException('Library entry not found');
    }

    const entries = await this.ctx.discoveryService.listLibraryEntriesWithState(user.sub);
    const entry = entries.find((item) => item.id === updated.id) ?? null;
    return { entry: entry ?? updated };
  }

  @Get('library/candidates')
  async listCandidateMatches(
    @Req() req: Request,
    @Query('title') title = '',
    @Query('artist') artist = '',
    @Query('duration') durationRaw?: string,
    @Query('isrc') isrc?: string,
  ) {
    await requireUser(this.ctx, req);
    const rawSongs = await this.ctx.catalogRepo.listSongs();
    const songDtos = await this.ctx.catalogService.toSongDtos(rawSongs.filter((s) => !s.isHidden));
    const parsedDuration = durationRaw ? Number.parseInt(durationRaw, 10) : 0;
    const candidates = rankLocalSongCandidates(
      {
        title,
        artist,
        duration: Number.isFinite(parsedDuration) ? parsedDuration : 0,
        isrc: isrc ?? null,
      },
      songDtos,
      20,
    );
    return { candidates };
  }

  @Post('library/download-collection')
  async downloadCollection(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const parsed = DownloadCollectionSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid collection download payload',
      );
    }

    const libs = await this.ctx.catalogRepo.listLibraries();
    const defaultLibraryId = libs[0]?.id ?? 1;
    return this.ctx.discoveryService.downloadMissingCollectionTracks({
      userId: user.sub,
      defaultLibraryId,
      input: parsed.data,
    });
  }
}
