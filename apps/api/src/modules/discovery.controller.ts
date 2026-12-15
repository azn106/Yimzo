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
  CreateLibraryEntrySchema,
  DiscoveryEntityTypeSchema,
  DiscoveryProviderSchema,
  DownloadCollectionSchema,
  MatchCorrectionSchema,
} from '@yimsta/contracts';
import { extractVersionSignature, rankLocalSongCandidates } from '@yimsta/domain';
import { isValidArtworkUrl } from '@yimsta/shared';
import { requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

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

  @Get('discovery/home')
  async getHome(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    return this.ctx.discoveryService.getDiscoveryHome(user.sub);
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
    return this.ctx.discoveryService.searchCatalogue(user.sub, query ?? '', typeFilter);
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
