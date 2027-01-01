import { Controller, Get, Query } from '@nestjs/common';
import { DiscoverService } from './discover.service.js';

@Controller('discover')
export class DiscoverController {
  constructor(private readonly discover: DiscoverService) {}

  @Get('chart')
  chart(@Query('limit') rawLimit?: string) {
    const parsed = rawLimit === undefined ? 25 : Number(rawLimit);
    const limit = Number.isFinite(parsed) ? Math.max(1, Math.min(Math.trunc(parsed), 50)) : 25;
    return this.discover.chart(limit);
  }
}
