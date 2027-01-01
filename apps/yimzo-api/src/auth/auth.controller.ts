import { Body, Controller, Get, HttpCode, HttpException, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from './public.decorator.js';
import { YimzoAuthService } from './auth.service.js';
import { LoginRateLimiter } from './rate-limiter.js';

function cookieValue(request: Request, name: string): string {
  const header = request.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return ''; }
  }
  return '';
}

function secureRequest(request: Request): boolean {
  return request.secure || request.headers['x-forwarded-proto'] === 'https';
}

@Public()
@Controller('auth')
export class AuthController {
  private readonly limiter = new LoginRateLimiter();

  constructor(private readonly auth: YimzoAuthService) {}

  @Get('status')
  async status(@Req() request: Request) {
    const token = cookieValue(request, YimzoAuthService.cookieName());
    const user = token ? await this.auth.session(token) : null;
    return {
      require_sign_in: true, auth_disabled: false, local_login_enabled: true,
      oidc_enabled: false, min_password_length: 8, signed_in: Boolean(user),
      via: user ? 'session' : null, user: user ? this.auth.publicUser(user) : null,
      device: null, notice: null,
    };
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: { username?: string; password?: string },
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const username = typeof body?.username === 'string' ? body.username : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const userAgent = typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : '';
    const ip = request.ip || request.socket.remoteAddress || 'unknown';
    const retryAfter = this.limiter.retryAfter(ip);
    if (retryAfter) {
      response.setHeader('Retry-After', String(retryAfter));
      throw new HttpException('Too many attempts. Try again later.', 429);
    }

    let result: Awaited<ReturnType<YimzoAuthService['login']>>;
    try {
      result = await this.auth.login(username, password, userAgent);
      this.limiter.reset(ip);
    } catch (error) {
      if (error instanceof UnauthorizedException) this.limiter.fail(ip);
      throw error;
    }

    response.cookie(YimzoAuthService.cookieName(), result.token, {
      maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax',
      secure: secureRequest(request), path: '/',
    });
    return { signed_in: true, user: result.user };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(cookieValue(request, YimzoAuthService.cookieName()));
    response.clearCookie(YimzoAuthService.cookieName(), { path: '/' });
    return { signed_in: false };
  }
}
