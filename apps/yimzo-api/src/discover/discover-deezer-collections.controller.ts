import { BadRequestException, Body, Controller, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DiscoverDeezerCollectionsService } from './discover-deezer-collections.service.js';
type AuthenticatedRequest = Request & { user: { id: string } };
@Controller('discover/collections')
export class DiscoverDeezerCollectionsController {
  constructor(private readonly collections: DiscoverDeezerCollectionsService) {}
  @Post('deezer')
  deezer(@Req() request: AuthenticatedRequest, @Body() body: { library?: unknown; albums?: unknown; playlist_names?: unknown }) {
    if (!Array.isArray(body?.library)) throw new BadRequestException('library is required');
    return this.collections.collections(request.user.id, body.library,
      Array.isArray(body.albums) ? body.albums : [], Array.isArray(body.playlist_names) ? body.playlist_names : []);
  }
}
