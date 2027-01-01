import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { YimzoAuthService } from './auth.service.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

function cookieValue(request: Request, name: string): string {
  const header = request.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return ''; }
  }
  return '';
}

@Injectable()
export class YimzoAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: YimzoAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(), context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: { id: string; username: string; role: string } }>();
    const token = cookieValue(request, YimzoAuthService.cookieName());
    const user = token ? await this.auth.session(token) : null;
    if (!user) throw new UnauthorizedException('Sign in required');
    request.user = { id: user.id, username: user.username, role: user.role };
    return true;
  }
}
