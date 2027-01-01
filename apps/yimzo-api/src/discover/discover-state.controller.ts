import { Body, Controller, Delete, Get, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DiscoverStateService } from './discover-state.service.js';

type AuthenticatedRequest = Request & { user: { id: string; username: string; role: string } };

@Controller('discover')
export class DiscoverStateController {
  constructor(private readonly state: DiscoverStateService) {}

  @Get('blocked')
  blocked(@Req() request: AuthenticatedRequest) {
    return this.state.blocked(request.user.id);
  }

  @Post('blocked')
  block(@Req() request: AuthenticatedRequest, @Body() body: { name?: unknown }) {
    return this.state.block(request.user.id, body?.name);
  }

  @Delete('blocked')
  unblock(@Req() request: AuthenticatedRequest, @Query('name') name?: string) {
    return this.state.unblock(request.user.id, name);
  }

  @Post('listens')
  recordListen(@Req() request: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    return this.state.recordListen(request.user.id, body);
  }

  @Delete('listens')
  clearListens(@Req() request: AuthenticatedRequest) {
    return this.state.clearListens(request.user.id);
  }
}
