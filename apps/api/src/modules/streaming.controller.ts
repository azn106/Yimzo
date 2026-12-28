import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Post, Query, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

@Controller('api')
export class StreamingController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  private assertYimzoHost(req: Request): void {
    const expectedHost = new URL(this.ctx.config.appUrls.yimzo).host.toLowerCase();
    const requestHost = String(req.get('host') ?? req.hostname).toLowerCase();
    if (requestHost !== expectedHost) throw new NotFoundException();
  }

  private videoId(raw?: string): string {
    const value = String(raw ?? '').trim();
    if (!VIDEO_ID_RE.test(value)) {
      throw new BadRequestException('video_id must be a valid 11-character YouTube video ID');
    }
    return value;
  }

  private engineUrl(path: string): string {
    const base = String(process.env.AUDIO_ENGINE_URL ?? 'http://audio-engine:8000').replace(/\/+$/, '');
    return `${base}${path}`;
  }

  @Get('stream')
  async resolveStream(@Req() req: Request, @Query('video_id') rawVideoId?: string) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const videoId = this.videoId(rawVideoId);
    try {
      const upstream = await fetch(
        `${this.engineUrl('/stream')}?video_id=${encodeURIComponent(videoId)}`,
        { signal: AbortSignal.timeout(35_000) },
      );
      if (!upstream.ok) throw new ServiceUnavailableException('Unable to resolve YouTube audio');
      return await upstream.json() as { url: string; ext?: string };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('Audio streaming service is unavailable');
    }
  }

  @Get('stream/file')
  async streamFile(
    @Req() req: Request,
    @Res() res: Response,
    @Query('video_id') rawVideoId?: string,
    @Query('duration') rawDuration?: string,
  ): Promise<void> {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const videoId = this.videoId(rawVideoId);
    const duration = rawDuration === undefined ? 0 : Number(rawDuration);
    if (!Number.isFinite(duration) || duration < 0) throw new BadRequestException('duration must be a non-negative number');
    if (duration > 600) throw new BadRequestException('Tracks over 10 minutes are not streamed');
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
      const headers = new Headers();
      const range = req.header('range');
      if (range) headers.set('range', range);
      const upstream = await fetch(
        `${this.engineUrl('/stream/file')}?video_id=${encodeURIComponent(videoId)}&duration=${encodeURIComponent(String(duration))}`,
        { headers, signal: abort.signal },
      );
      if (!upstream.ok && upstream.status !== 206) {
        throw new ServiceUnavailableException('Unable to prepare audio stream');
      }
      res.status(upstream.status);
      for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
        const value = upstream.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      res.setHeader('cache-control', 'private, max-age=3600');
      if (!upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream).pipe(res);
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        res.destroy(error instanceof Error ? error : undefined);
        return;
      }
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('Audio streaming service is unavailable');
    }
  }

  @Post('stream/prefetch')
  @HttpCode(200)
  async prefetch(@Req() req: Request, @Body() body: { video_id?: string }) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    const videoId = this.videoId(body?.video_id);
    try {
      const upstream = await fetch(this.engineUrl('/stream/prefetch'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ video_id: videoId }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) throw new ServiceUnavailableException('Unable to queue audio prefetch');
      return await upstream.json() as { queued: boolean };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('Audio streaming service is unavailable');
    }
  }
}
