import { Body, Controller, Post, Req, BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { DiscoverRecommendationsService } from './discover-recommendations.service.js';

type AuthenticatedRequest = Request & { user: { id: string } };

@Controller('discover')
export class DiscoverRecommendationsController {
  constructor(private readonly recommendations: DiscoverRecommendationsService) {}

  @Post()
  recommend(@Req() request: AuthenticatedRequest, @Body() body: { library?: unknown }) {
    if (!Array.isArray(body?.library)) throw new BadRequestException('library is required');
    return this.recommendations.recommend(request.user.id, body.library);
  }
}
