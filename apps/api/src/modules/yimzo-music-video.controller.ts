import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Query,
  Req,
  Post,
  Body,
  Param,
  ParseIntPipe,
  Res,
  HttpCode,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { Queue } from 'bullmq';
import { SongFilterQuerySchema } from '@yimsta/contracts';
import { normalizeSearchText } from '@yimsta/shared';
import { requireAdmin, requireUser } from '../runtime/auth-guards.js';
import { parseLibraryVideoRange, resolveSongLibraryVideo } from './library-video-files.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

function normalizeMatchText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function bestLocalSong(
  title: string,
  artists: string[],
  durationSeconds: number | null,
  songs: Array<{ id: number; title: string; artist: string; duration: number }>,
) {
  const wantedTitle = normalizeMatchText(title);
  const wantedArtists = artists.map(normalizeMatchText).filter(Boolean);
  if (!wantedTitle || !wantedArtists.length) return null;

  const ranked = songs
    .map((song) => {
      const localTitle = normalizeMatchText(song.title);
      const localArtist = normalizeMatchText(song.artist);
      const titleMatch = localTitle === wantedTitle ||
        localTitle.startsWith(wantedTitle + ' ') ||
        wantedTitle.startsWith(localTitle + ' ');
      const artistMatch = wantedArtists.some((artist) =>
        localArtist === artist || localArtist.includes(artist) || artist.includes(localArtist),
      );
      if (!titleMatch || !artistMatch) return null;
      const durationDifference = durationSeconds && song.duration
        ? Math.abs(durationSeconds - song.duration)
        : 0;
      if (durationDifference > 45) return null;
      return { song, score: (localTitle === wantedTitle ? 4 : 2) + 3 - durationDifference / 60 };
    })
    .filter((entry): entry is { song: (typeof songs)[number]; score: number } => Boolean(entry))
    .sort((left, right) => right.score - left.score);

  if (!ranked.length || (ranked.length > 1 && ranked[0].score === ranked[1].score)) return null;
  return ranked[0].song;
}

@Controller('api/music-video')
export class YimzoMusicVideoController {
  private readonly queue: Queue | null;

  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {
    this.queue = ctx.redis ? new Queue('yimzo-music-video', { connection: ctx.redis }) : null;
    this.queue?.on('error', (error) => ctx.logger.warn({ error }, 'Yimzo music video API queue error'));
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close().catch(() => {});
  }

  private assertYimzoHost(req: Request): void {
    const expectedHost = new URL(this.ctx.config.appUrls.yimzo).host.toLowerCase();
    const requestHost = String(req.get('host') ?? req.hostname).toLowerCase();
    if (requestHost !== expectedHost) throw new NotFoundException();
  }

  private async isVideoSaved(songId: number): Promise<boolean> {
    const song = await this.ctx.catalogRepo.findSongById(songId);
    if (!song?.mainAudioPath) return false;
    const library = await this.ctx.catalogRepo.findLibraryById(song.libraryId);
    return Boolean(library && await resolveSongLibraryVideo(library.path, song.mainAudioPath));
  }

  @Get('capabilities')
  async capabilities(@Req() req: Request) {
    this.assertYimzoHost(req);
    const user = await requireUser(this.ctx, req);
    return { canSave: user.role === 'admin' };
  }

  @Get('search')
  async search(@Req() req: Request, @Query('q') rawQuery?: string, @Query('query') downtifyQuery?: string, @Query('limit') rawLimit?: string) {
    this.assertYimzoHost(req);
    const user = await requireUser(this.ctx, req);
    const rawSearch = rawQuery ?? downtifyQuery;
    const query = typeof rawSearch === 'string' ? rawSearch.trim() : '';
    if (query.length < 1 || query.length > 200) throw new BadRequestException('query must contain between 1 and 200 characters');
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 30) throw new BadRequestException('limit must be between 1 and 30');

    const blockedRows = typeof this.ctx.catalogRepo.listBlockedArtists === 'function'
      ? await this.ctx.catalogRepo.listBlockedArtists(user.sub)
      : [];
    const blockedArtists = new Set(blockedRows.map((row) => normalizeSearchText(row.normalizedName || row.artistName)));
    const [catalogue, localPage] = await Promise.all([
      this.ctx.discoveryService.searchCatalogue(user.sub, query, 'video', { blockedArtists }),
      this.ctx.catalogService.querySongs(SongFilterQuerySchema.parse({ query }), user.sub),
    ]);
    if (catalogue.providerWarnings.includes('YouTube Music video search unavailable.')) {
      throw new ServiceUnavailableException('YouTube Music video search unavailable.');
    }
    const songs = (localPage.items ?? []).map((song) => ({
      id: song.id, title: song.title, artist: song.artist, duration: song.duration,
    }));
    const videos = await Promise.all((catalogue.catalogueVideos ?? []).map(async (row) => {
      const videoId = String(row.id).split(':').at(-1) ?? '';
      if (!VIDEO_ID_PATTERN.test(videoId)) return null;
      const artists = row.artists ?? (row.artist ? row.artist.split(',').map((name) => name.trim()).filter(Boolean) : []);
      const matchedSong = bestLocalSong(row.title, artists, row.duration ?? null, songs);
      return {
        videoId,
        title: row.title,
        artists,
        duration: row.duration == null ? null : String(Math.floor(row.duration / 60)) + ':' + String(Math.floor(row.duration % 60)).padStart(2, '0'),
        durationSeconds: row.duration ?? null,
        thumbnailUrl: row.artworkUrl,
        videoType: row.official ? 'MUSIC_VIDEO_TYPE_OMV' : null,
        views: row.views ?? null,
        isAvailable: true,
        matchedSong: matchedSong ? {
          id: matchedSong.id, title: matchedSong.title, artist: matchedSong.artist, duration: matchedSong.duration,
        } : null,
        saved: matchedSong ? await this.isVideoSaved(matchedSong.id) : false,
      };
    }));
    const videoResults = videos
      .filter((video): video is NonNullable<typeof video> => Boolean(video))
      .slice(0, limit);
    // Downtify expects the response body itself to be the video array.
    // Preserve the existing q-based Yimzo response for current clients.
    if (downtifyQuery !== undefined) return videoResults;
    return {
      ...catalogue,
      query,
      provider: 'youtube_music',
      canSave: user.role === 'admin',
      videos: videoResults,
    };
  }

  @Get('preview/:videoId/status')
  async previewStatus(@Req() req: Request, @Param('videoId') videoId: string) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    if (!VIDEO_ID_PATTERN.test(videoId)) throw new BadRequestException('Invalid YouTube video id');
    const file = path.join(this.ctx.config.storage.cacheDir, 'yimzo-music-video-preview', videoId + '.mp4');
    const stat = await fs.stat(file).catch(() => null);
    if (stat?.isFile() && stat.size > 0) return { status: 'ready', videoId, url: `/api/music-video/preview/${videoId}` };
    const job = await this.queue?.getJob(`preview-${videoId}`);
    const state = job ? await job.getState().catch(() => 'unknown') : 'unknown';
    if (state === 'failed') return { status: 'failed', videoId, error: job?.failedReason ?? 'Preview could not be created' };
    return { status: state === 'active' ? 'processing' : 'queued', videoId };
  }

  @Get('preview/:videoId')
  async preview(
    @Req() req: Request,
    @Res() res: Response,
    @Param('videoId') videoId: string,
    @Query('duration') rawDuration?: string,
  ) {
    this.assertYimzoHost(req);
    await requireUser(this.ctx, req);
    if (!VIDEO_ID_PATTERN.test(videoId)) throw new BadRequestException('Invalid YouTube video id');
    const duration = rawDuration === undefined ? 0 : Number(rawDuration);
    if (!Number.isFinite(duration) || duration < 0 || duration > 1800) throw new BadRequestException('Invalid video duration');
    const directory = path.join(this.ctx.config.storage.cacheDir, 'yimzo-music-video-preview');
    const file = path.join(directory, videoId + '.mp4');
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile() || stat.size <= 0) {
      if (!this.queue) throw new ServiceUnavailableException('Music video worker queue is unavailable');
      const jobId = `preview-${videoId}`;
      const existing = await this.queue.getJob(jobId);
      const state = existing ? await existing.getState().catch(() => null) : null;
      if (!existing || ['failed', 'completed'].includes(String(state))) {
        if (existing) await existing.remove().catch(() => {});
        await this.queue.add('preview', { kind: 'preview', videoId, durationSeconds: duration }, {
          jobId, attempts: 2, backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 1000, removeOnFail: 1000,
        });
      }
      res.status(202).json({ status: 'processing', videoId, statusUrl: `/api/music-video/preview/${videoId}/status` });
      return;
    }
    const rangeHeader = req.headers.range;
    const range = typeof rangeHeader === 'string' ? parseLibraryVideoRange(rangeHeader, stat.size) : null;
    if (typeof rangeHeader === 'string' && !range) {
      res.setHeader('Content-Range', `bytes */${stat.size}`);
      res.status(416).end();
      return;
    }
    const start = range?.start ?? 0;
    const end = range?.end ?? stat.size - 1;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(end - start + 1));
    if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.status(range ? 206 : 200);
    fsSync.createReadStream(file, { start, end }).pipe(res);
  }

  @Post('songs/:songId/save')
  @HttpCode(202)
  async save(
    @Req() req: Request,
    @Param('songId', ParseIntPipe) songId: number,
    @Body() body: unknown,
  ) {
    this.assertYimzoHost(req);
    await requireAdmin(this.ctx, req);
    const videoId = (body as { videoId?: unknown } | null)?.videoId;
    if (!VIDEO_ID_PATTERN.test(String(videoId ?? ''))) throw new BadRequestException('Invalid YouTube video id');
    const song = await this.ctx.catalogRepo.findSongById(songId);
    if (!song || song.isHidden || !song.mainAudioPath) throw new NotFoundException('Song not found');
    if (!this.queue) throw new ServiceUnavailableException('Music video worker queue is unavailable');
    const jobId = `save-song-${songId}`;
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState().catch(() => null);
      if (state && ['waiting', 'active', 'delayed', 'prioritized'].includes(state)) {
        return { queued: true, jobId, status: state };
      }
      await existing.remove().catch(() => {});
    }
    await this.queue.add('save', { kind: 'save', songId, videoId: String(videoId) }, {
      jobId, attempts: 2, backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: 500, removeOnFail: 500,
    });
    return { queued: true, jobId, status: 'queued', songId, videoId };
  }

  @Get('songs/:songId/save-status')
  async saveStatus(@Req() req: Request, @Param('songId', ParseIntPipe) songId: number) {
    this.assertYimzoHost(req);
    await requireAdmin(this.ctx, req);
    const job = await this.queue?.getJob(`save-song-${songId}`);
    if (!job) return { status: 'not-found', songId };
    return {
      status: await job.getState().catch(() => 'unknown'),
      jobId: job.id,
      result: job.returnvalue ?? null,
      error: job.failedReason || null,
    };
  }
}