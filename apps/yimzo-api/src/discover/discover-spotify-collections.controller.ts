import { BadRequestException, Body, Controller, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DiscoverSpotifyCollectionsService } from './discover-spotify-collections.service.js';
type AuthenticatedRequest = Request & { user: { id: string } };
@Controller('discover')
export class DiscoverSpotifyCollectionsController {
  constructor(private readonly collections: DiscoverSpotifyCollectionsService) {}
  @Post('collections')
  collectionsForUser(@Req() request: AuthenticatedRequest, @Body() body: { library?: unknown; albums?: unknown; playlists?: unknown }) {
    if (!Array.isArray(body?.library)) throw new BadRequestException('library is required');
    return this.collections.collections(request.user.id, body.library,
      Array.isArray(body.albums) ? body.albums : [], Array.isArray(body.playlists) ? body.playlists : []);
  }
}
