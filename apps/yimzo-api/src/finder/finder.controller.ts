import { Controller, Get, Query } from '@nestjs/common';
import { FinderService } from './finder.service.js';

@Controller('finder')
export class FinderController {
  constructor(private readonly finder: FinderService) {}

  @Get('search')
  search(
    @Query('query') query = '',
    @Query('limit') rawLimit?: string,
  ) {
    const parsed = rawLimit === undefined ? 25 : Number(rawLimit);
    const limit = Number.isFinite(parsed) ? Math.max(1, Math.min(Math.trunc(parsed), 50)) : 25;
    return this.finder.search(query, limit);
  }
}
