import { BadRequestException, Controller, Get, Inject, NotFoundException, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { normalizeSearchText } from '@yimsta/shared';
import { requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

/**
 * Downtify-compatible search endpoints.
 *
 * Keep each category independent so a failed album/artist/video provider call
 * cannot prevent the song search from returning results.
 */
@Controller('api')
export class SearchController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  private assertYimzoHost(req: Request): void {
    const expectedHost = new URL(this.ctx.config.appUrls.yimzo).host.toLowerCase();
    const requestHost = String(req.get('host') ?? req.hostname).toLowerCase();
    if (requestHost !== expectedHost) throw new NotFoundException();
  }

  private async getBlockedArtists(userId: number): Promise<Set<string>> {
    if (typeof this.ctx.catalogRepo.listBlockedArtists !== 'function') return new Set();
    const rows = await this.ctx.catalogRepo.listBlockedArtists(userId);
    return new Set(rows.map((row) => normalizeSearchText(row.normalizedName || row.artistName)));
  }

  private validateQuery(raw?: string): string {
    const query = typeof raw === 'string' ? raw.trim() : '';
    if (query.length < 1 || query.length > 200) {
      throw new BadRequestException('query must contain between 1 and 200 characters');
    }
    return query;
  }

  private assertCategoryAvailable(result: { providerWarnings: string[] }, category: 'song' | 'album' | 'artist'): void {
    const warning = `YouTube Music ${category} search unavailable.`;
    if (result.providerWarnings.includes(warning)) {
      throw new ServiceUnavailableException(warning);
    }
  }

  @Get('songs/search')
  async searchSongs(@Req() req: Request, @Query('query') rawQuery?: string) {
    this.assertYimzoHost(req);
    const user = await requireUser(this.ctx, req);
    const query = this.validateQuery(rawQuery);
    const blockedArtists = await this.getBlockedArtists(user.sub);
    const result = await this.ctx.discoveryService.searchCatalogue(user.sub, query, 'song', { blockedArtists });
    this.assertCategoryAvailable(result, 'song');
    return result.catalogueSongs;
  }

  @Get('albums/search')
  async searchAlbums(@Req() req: Request, @Query('query') rawQuery?: string) {
    this.assertYimzoHost(req);
    const user = await requireUser(this.ctx, req);
    const query = this.validateQuery(rawQuery);
    const blockedArtists = await this.getBlockedArtists(user.sub);
    const result = await this.ctx.discoveryService.searchCatalogue(user.sub, query, 'album', { blockedArtists });
    this.assertCategoryAvailable(result, 'album');
    return result.catalogueAlbums;
  }

  /**
   * Downtify-compatible Similar tracks endpoint.
   * The discovery provider is YouTube Music; each response is independent
   * from the main search request and is safe to page by seeding the last row.
   */
  @Get('similar/tracks')
  async searchSimilarTracks(
    @Req() req: Request,
    @Query('artist') rawArtist?: string,
    @Query('track') rawTrack?: string,
    @Query('limit') rawLimit?: string,
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const artist = typeof rawArtist === 'string' ? rawArtist.trim() : '';
    const track = typeof rawTrack === 'string' ? rawTrack.trim() : '';
    if (!artist && !track) throw new BadRequestException('artist or track is required');
    if (artist.length > 200 || track.length > 200) throw new BadRequestException('artist and track must be 200 characters or fewer');
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new BadRequestException('limit must be an integer between 1 and 50');
    const base = String(process.env.AUDIO_ENGINE_URL ?? 'http://audio-engine:8000').replace(/\/+$/, '');
    const params = new URLSearchParams({ artist, track, limit: String(limit) });
    try {
      const upstream = await fetch(`${base}/similar/tracks?${params.toString()}`, { signal: AbortSignal.timeout(45000) });
      if (!upstream.ok) {
        const detail = await upstream.json().catch(() => null) as { detail?: string } | null;
        throw new ServiceUnavailableException(detail?.detail || 'YouTube Music radio is unavailable');
      }
      return await upstream.json();
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('YouTube Music radio is unavailable');
    }
  }
  /**
   * Downtify Finder's Deezer-backed cross-entity search. Unlike the
   * catalogue search endpoint this returns one grouped payload containing
   * songs, albums and artists, with the provider IDs needed by Finder detail
   * routes.
   */
  @Get('finder/search')
  async searchFinder(
    @Req() req: Request,
    @Query('query') rawQuery?: string,
    @Query('limit') rawLimit?: string,
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
    if (query.length > 200) throw new BadRequestException('query must be 200 characters or fewer');
    const limit = rawLimit === undefined ? 25 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('limit must be an integer between 1 and 50');
    }
    try {
      return await this.ctx.discoveryService.searchFinder(query, limit);
    } catch {
      throw new ServiceUnavailableException('Deezer Finder search is unavailable');
    }
  }

  @Get('artists/search')
  async searchArtists(@Req() req: Request, @Query('query') rawQuery?: string) {
    this.assertYimzoHost(req);
    const user = await requireUser(this.ctx, req);
    const query = this.validateQuery(rawQuery);
    const blockedArtists = await this.getBlockedArtists(user.sub);
    const result = await this.ctx.discoveryService.searchCatalogue(user.sub, query, 'artist', { blockedArtists });
    this.assertCategoryAvailable(result, 'artist');
    return result.catalogueArtists;
  }
}
