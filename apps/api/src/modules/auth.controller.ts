import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ChangePasswordRequestSchema,
  CreateUserRequestSchema,
  LoginRequestSchema,
  SetupRequestSchema,
  UpdateUserRequestSchema,
} from '@yimsta/contracts';
import { browseMediaFolders, validateMediaLibraryPath } from '@yimsta/domain';
import { extractUserToken, requireAdmin, requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

function buildAuthCookieOptions(
  req: Request,
  ctx: YimstaContext,
  includeMaxAge: boolean,
): {
  httpOnly: boolean;
  sameSite: 'lax' | 'strict' | 'none';
  secure: boolean;
  maxAge?: number;
  path: string;
  partitioned?: boolean;
} {
  const isSecure =
    ctx.config.cookieSecure === 'true' ||
    (ctx.config.cookieSecure === 'auto' &&
      (req.secure || req.headers['x-forwarded-proto'] === 'https'));

  const cookieOptions: {
    httpOnly: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    secure: boolean;
    maxAge?: number;
    path: string;
    partitioned?: boolean;
  } = {
    httpOnly: true,
    sameSite: ctx.config.previewMode ? 'none' : 'lax',
    secure: isSecure || ctx.config.previewMode,
    path: '/',
  };

  if (includeMaxAge) {
    cookieOptions.maxAge = ctx.config.jwtTtlSeconds * 1000;
  }

  if (ctx.config.previewMode) {
    cookieOptions.partitioned = true;
  }

  return cookieOptions;
}

function setAuthCookie(res: Response, req: Request, ctx: YimstaContext, token: string): void {
  res.cookie('yimsta_token', token, buildAuthCookieOptions(req, ctx, true));
}

function clearAuthCookie(res: Response, req: Request, ctx: YimstaContext): void {
  res.clearCookie('yimsta_token', buildAuthCookieOptions(req, ctx, false));
}

@Controller('api')
export class AuthController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  @Get('setup/status')
  async setupStatus() {
    const completed = await this.ctx.authService.isSetupCompleted();
    return {
      setupCompleted: completed,
      needsSetup: !completed,
    };
  }

  @Get('setup/folders')
  async browseSetupFolders(@Query('path') folderPath?: string) {
    const completed = await this.ctx.authService.isSetupCompleted();
    if (completed) {
      throw new HttpException(
        {
          error: 'Initial setup already completed; folder browser is disabled',
          code: 'SETUP_ALREADY_COMPLETED',
        },
        HttpStatus.FORBIDDEN,
      );
    }

    return browseMediaFolders(folderPath, {
      allowedRoot: this.ctx.mediaLibraryRoot,
      dataDir: this.ctx.config.storage.dataDir,
    });
  }

  @Post('setup')
  async completeSetup(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const limit = this.ctx.rateLimiter.consume(`setup:${req.ip ?? 'local'}`);
    if (!limit.allowed) {
      throw new HttpException(
        { error: 'Too many setup attempts', code: 'RATE_LIMITED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const input = SetupRequestSchema.parse(body);
    const validatedPath = await validateMediaLibraryPath(input.libraryPath, {
      allowedRoot: this.ctx.mediaLibraryRoot,
      dataDir: this.ctx.config.storage.dataDir,
    });
    let createdLibraryId = 0;

    const { appUrls, ...setupInput } = input;
    const result = await this.ctx.authService.completeSetup(
      {
        ...setupInput,
        libraryPath: validatedPath.validPath,
      },
      async (name, libPath) => {
        const lib = await this.ctx.catalogRepo.createLibrary(name, libPath);
        createdLibraryId = lib.id;
      },
      {
        userAgent: req.get('user-agent') ?? null,
        ip: req.ip ?? null,
      },
    );

    if (createdLibraryId > 0) {
      await this.ctx.catalogService.scanLibrary(createdLibraryId).catch(() => {});
    }

    // Public app URLs are deployment configuration in .env, never database settings.
    void appUrls;

    setAuthCookie(res, req, this.ctx, result.token);
    return {
      user: result.user,
      libraryId: createdLibraryId,
      appUrls: this.ctx.config.appUrls,
    };
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const limit = this.ctx.rateLimiter.consume(`login:${req.ip ?? 'local'}`);
    if (!limit.allowed) {
      throw new HttpException(
        { error: 'Too many login attempts', code: 'RATE_LIMITED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const input = LoginRequestSchema.parse(body);
    const result = await this.ctx.authService.login(input.username, input.password, {
      userAgent: req.get('user-agent') ?? null,
      ip: req.ip ?? null,
    });
    setAuthCookie(res, req, this.ctx, result.token);
    return { user: result.user };
  }

  @Post('auth/logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = extractUserToken(req, 'yimsta_token');
    if (token) {
      try {
        await this.ctx.authService.logout(token);
      } catch {
        throw new HttpException(
          { error: 'Logout could not be completed because session revocation is unavailable', code: 'LOGOUT_REVOCATION_UNAVAILABLE' },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
    }
    clearAuthCookie(res, req, this.ctx);
    return { ok: true };
  }

  @Get('auth/me')
  async me(@Req() req: Request) {
    const claims = await requireUser(this.ctx, req);
    const user = await this.ctx.usersRepo.findById(claims.sub);
    if (!user) {
      throw new HttpException({ error: 'User not found', code: 'UNAUTHORIZED' }, 401);
    }
    return { user: this.ctx.authService.toSummary(user) };
  }

  @Put('auth/password')
  @HttpCode(200)
  async changePassword(@Req() req: Request, @Body() body: unknown) {
    const claims = await requireUser(this.ctx, req);
    const input = ChangePasswordRequestSchema.parse(body);
    const result = await this.ctx.authService.changePassword({
      userId: claims.sub,
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
      currentTokenJti: claims.jti,
      revokeOtherSessions: input.revokeOtherSessions,
    });
    return { ok: result.changed, revokedOtherSessions: result.revokedOtherSessions };
  }

  @Get('auth/sessions')
  async listSessions(@Req() req: Request) {
    const claims = await requireUser(this.ctx, req);
    const rows = await this.ctx.authService.listSessions(claims.sub);
    return {
      sessions: rows.map((session) => ({
        id: session.id,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        lastUsedAt: session.lastUsedAt ? session.lastUsedAt.toISOString() : null,
        revokedAt: session.revokedAt ? session.revokedAt.toISOString() : null,
        userAgent: session.userAgent ?? null,
        isCurrent: session.tokenJti === claims.jti,
      })),
    };
  }

  @Delete('auth/sessions/:id')
  @HttpCode(200)
  async revokeSession(@Req() req: Request, @Param('id') id: string) {
    const claims = await requireUser(this.ctx, req);
    await this.ctx.authService.revokeSessionById(claims.sub, id);
    return { ok: true, id };
  }

  @Post('auth/logout-all')
  @HttpCode(200)
  async logoutAll(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const claims = await requireUser(this.ctx, req);
    const { revokedCount } = await this.ctx.authService.logoutAll(claims.sub);
    clearAuthCookie(res, req, this.ctx);
    return { ok: true, revokedCount };
  }

  @Get('users')
  async listUsers(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    return { users: await this.ctx.authService.listUsers() };
  }

  @Post('users')
  async createUser(@Req() req: Request, @Body() body: unknown) {
    await requireAdmin(this.ctx, req);
    const input = CreateUserRequestSchema.parse(body);
    return { user: await this.ctx.authService.createUser(input) };
  }

  @Patch('users/:id')
  async updateUser(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    await requireAdmin(this.ctx, req);
    const input = UpdateUserRequestSchema.parse(body);
    return { user: await this.ctx.authService.updateUser(id, input) };
  }

  @Delete('users/:id')
  async deleteUser(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    const acting = await requireAdmin(this.ctx, req);
    await this.ctx.authService.deleteUser(id, acting.sub);
    return { ok: true };
  }
}
