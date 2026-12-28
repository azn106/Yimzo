import { BadRequestException, Controller, Get, Inject, NotFoundException, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { normalizeSearchText } from '@yimsta/shared';
import { requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

export function toDowntifySongUrlPayload(details: unknown): unknown {
  if (!details || typeof details !== 'object') return details;
  const resolved = details as { kind?: string; tracks?: unknown[]; albums?: unknown[] };
  if (resolved.kind === 'track') return resolved.tracks?.[0] ?? null;
  if (resolved.kind === 'album' || resolved.kind === 'playlist') return resolved.tracks ?? [];
  if (resolved.kind === 'artist') return resolved.albums ?? [];
  return details;
}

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

  private validateDeezerId(raw?: string): string {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!/^\d+$/.test(value)) throw new BadRequestException('A numeric Deezer id is required');
    return value;
  }

  @Get('finder/artist')
  async finderArtist(
    @Req() req: Request,
    @Query('artist_id') rawArtistId?: string,
    @Query('lang') rawLang?: string,
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const artistId = this.validateDeezerId(rawArtistId);
    const lang = typeof rawLang === 'string' && rawLang.trim() ? rawLang.trim().slice(0, 16) : 'en';
    try { return await this.ctx.discoveryService.finderArtist(artistId, lang); }
    catch { throw new ServiceUnavailableException('Deezer artist details are unavailable'); }
  }

  @Get('finder/artist/songs')
  async finderArtistSongs(
    @Req() req: Request,
    @Query('artist_id') rawArtistId?: string,
    @Query('name') rawName?: string,
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const artistId = this.validateDeezerId(rawArtistId);
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || name.length > 200) throw new BadRequestException('name must contain between 1 and 200 characters');
    try { return await this.ctx.discoveryService.finderArtistSongs(artistId, name); }
    catch { throw new ServiceUnavailableException('Deezer artist songs are unavailable'); }
  }

  @Get('finder/artist/albums')
  async finderArtistAlbums(@Req() req: Request, @Query('artist_id') rawArtistId?: string) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    try { return await this.ctx.discoveryService.finderArtistAlbums(this.validateDeezerId(rawArtistId)); }
    catch { throw new ServiceUnavailableException('Deezer artist discography is unavailable'); }
  }

  @Get('finder/albums/track_counts')
  async finderAlbumTrackCounts(@Req() req: Request, @Query('ids') rawIds?: string) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const ids = typeof rawIds === 'string' ? rawIds.split(',').map((id) => id.trim()).filter(Boolean) : [];
    if (ids.length > 50 || ids.some((id) => !/^\d+$/.test(id))) {
      throw new BadRequestException('ids must contain at most 50 comma-separated numeric Deezer ids');
    }
    try { return await this.ctx.discoveryService.finderAlbumTrackCounts(ids); }
    catch { throw new ServiceUnavailableException('Deezer album track counts are unavailable'); }
  }

  @Get('finder/album')
  async finderAlbum(@Req() req: Request, @Query('album_id') rawAlbumId?: string) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    try { return await this.ctx.discoveryService.finderAlbum(this.validateDeezerId(rawAlbumId)); }
    catch { throw new ServiceUnavailableException('Deezer album details are unavailable'); }
  }

  @Get('preview')
  async finderPreview(
    @Req() req: Request,
    @Query('artist') rawArtist?: string,
    @Query('title') rawTitle?: string,
    @Query('duration') rawDuration?: string,
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const artist = typeof rawArtist === 'string' ? rawArtist.trim() : '';
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    if (!artist || !title || artist.length > 200 || title.length > 300) {
      throw new BadRequestException('artist and title are required and must be within their length limits');
    }
    const duration = rawDuration === undefined || rawDuration === '' ? undefined : Number(rawDuration);
    if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0)) {
      throw new BadRequestException('duration must be a positive number');
    }
    try {
      return { preview_url: await this.ctx.discoveryService.findFinderPreview(artist, title, duration) };
    } catch {
      throw new ServiceUnavailableException('Deezer preview lookup is unavailable');
    }
  }

  private async resolveUrlDetailsPayload(req: Request, rawUrl?: string): Promise<unknown> {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!url || url.length > 2048) throw new BadRequestException('url is required and must be at most 2048 characters');
    try {
      return await this.ctx.discoveryService.resolveFinderUrl(url);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'URL resolution failed';
      if (message === 'Invalid URL') throw new BadRequestException(message);
      throw new ServiceUnavailableException(message);
    }
  }

  @Get('song/url')
  async resolveSongUrl(@Req() req: Request, @Query('url') rawUrl?: string) {
    const details = await this.resolveUrlDetailsPayload(req, rawUrl);
    // Downtify's legacy endpoint returns a song, track rows, or release rows.
    return toDowntifySongUrlPayload(details);
  }

  @Get('url')
  async resolveUrlAlias(@Req() req: Request, @Query('url') rawUrl?: string) {
    return this.resolveSongUrl(req, rawUrl);
  }

  @Get('url/resolve')
  async resolveUrlDetails(@Req() req: Request, @Query('url') rawUrl?: string) {
    return this.resolveUrlDetailsPayload(req, rawUrl);
  }

  @Get('buy')
  async buyLinks(
    @Req() req: Request,
    @Query('artist') rawArtist = '',
    @Query('title') rawTitle = '',
    @Query('album') rawAlbum = '',
    @Query('country') rawCountry = 'US',
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const artist = rawArtist.trim();
    const title = rawTitle.trim();
    const album = rawAlbum.trim();
    if (!artist) throw new BadRequestException('artist is required');
    if (artist.length > 200 || title.length > 300 || album.length > 300) {
      throw new BadRequestException('artist, title or album exceeds the maximum length');
    }
    try {
      return await this.ctx.discoveryService.findFinderBuyLinks(artist, title, album, rawCountry);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Buy link lookup failed';
      if (message === 'artist is required') throw new BadRequestException(message);
      throw new ServiceUnavailableException(message);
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
