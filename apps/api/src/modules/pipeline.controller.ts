import fsSync from 'node:fs';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  CreateDownloadJobSchema,
  OUTBOX_REDIS_CHANNEL,
  ReplaceAudioRequestSchema,
  ReplaceInstrumentalRequestSchema,
  ResolveQuerySchema,
  RetryDownloadJobSchema,
} from '@yimsta/contracts';
import { extractGuestToken, requireAdmin, requireUser, tryOptionalUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';
import { removeQueuedPipelineJobs } from './pipeline-queue-cleanup.js';

@Controller('api')
export class PipelineController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  @Post('downloader/resolve')
  async resolve(@Req() req: Request, @Body() body: unknown) {
    const user = await tryOptionalUser(this.ctx, req);
    if (!user) {
      const guestJwt = extractGuestToken(req);
      if (!guestJwt) {
        await requireUser(this.ctx, req);
      } else {
        const claims = this.ctx.authService.verifyGuestToken(guestJwt);
        await this.ctx.sessionCoordinator.assertValidGuestController(
          claims.sessionId,
          claims.controllerId,
          claims.jti,
        );
      }
    }

    const limit = this.ctx.rateLimiter.consume(`resolve:${req.ip ?? 'local'}`);
    if (!limit.allowed) {
      throw new HttpException(
        { error: 'Resolve rate limit exceeded', code: 'RATE_LIMITED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const input = ResolveQuerySchema.parse(body);
    return this.ctx.pipelineService.resolveCollection(input.query, input.limit, input.offset);
  }

  @Get('downloader/jobs')
  async listJobs(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const entries =
      user.role === 'admin'
        ? await this.ctx.pipelineRepo.listDownloadJobs()
        : this.ctx.pipelineRepo.listDownloadJobsForUser
          ? await this.ctx.pipelineRepo.listDownloadJobsForUser(user.sub)
          : (() => { throw new InternalServerErrorException('User-scoped downloader listing is unavailable'); })();
    const jobs = entries.map((entry) => {
      const done = entry.job.completedTracks + entry.job.failedTracks;
      const total = entry.job.totalTracks;
      const mappedStatus =
        entry.job.status === 'ready' ? 'completed' : entry.job.status;
      const progress =
        total > 0
          ? Math.min(100, Math.round((done / total) * 100))
          : mappedStatus === 'completed'
            ? 100
            : 0;
      return {
        id: entry.job.id,
        query: entry.job.sourceUrlOrQuery,
        status: mappedStatus,
        progress,
        errorMessage: entry.job.error,
        createdAt:
          entry.job.createdAt instanceof Date
            ? entry.job.createdAt.toISOString()
            : String(entry.job.createdAt),
        job: entry.job,
        tracks: entry.tracks,
      };
    });
    return { jobs };
  }

  @Post('downloader/jobs')
  async createJob(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = CreateDownloadJobSchema.parse(body);
    const libs = await this.ctx.catalogRepo.listLibraries();
    const defaultLibraryId = libs[0]?.id ?? 1;
    const result = await this.ctx.pipelineService.createDownloadJob({
      userId: user.sub,
      defaultLibraryId,
      request: input,
    });
    return result;
  }

  /** Downtify-compatible queue view. One entry represents one Yimzo download track. */
  @Get('queue')
  async listCompatibleQueue(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const entries =
      user.role === 'admin'
        ? await this.ctx.pipelineRepo.listDownloadJobs()
        : this.ctx.pipelineRepo.listDownloadJobsForUser
          ? await this.ctx.pipelineRepo.listDownloadJobsForUser(user.sub)
          : (() => { throw new InternalServerErrorException('User-scoped downloader listing is unavailable'); })();

    return entries.flatMap(({ job, tracks }) =>
      tracks.map((track) => {
        const status =
          track.status === 'ready' ? 'done' :
          track.status === 'failed' || track.status === 'cancelled' ? 'error' :
          track.status === 'downloading' || track.status === 'processing' || track.status === 'cancelling'
            ? 'downloading'
            : 'queued';
        return {
          song: {
            // Downtify uses song_id || url as its stable queue key. Use the
            // unique Yimzo track-job ID so duplicate songs in separate jobs remain distinct.
            song_id: track.id,
            url: track.sourceUrl ?? track.youtubeUrl ?? track.spotifyUrl ?? '',
            title: track.title,
            artist: track.artist,
            album: track.album ?? '',
            duration: track.duration,
            artwork: track.artworkUrl ?? '',
          },
          status,
          progress: track.status === 'ready' ? 100 : track.progress,
          filename: track.outputPath ?? undefined,
          message: track.error ?? '',
          position: track.position,
          provider: undefined,
          track_job_id: track.id,
          download_job_id: job.id,
        };
      }),
    );
  }

  /** Downtify-compatible queue state alias. */
  @Get('queue/state')
  async getCompatibleQueueState(@Req() req: Request) {
    const state = await this.getQueueState(req);
    return { paused: state.paused, counts: state.counts, bullmq: state.bullmq };
  }

  /** Remove one queued track. Multi-track jobs are rejected rather than cancelling siblings. */
  @Delete('queue/item')
  async removeCompatibleQueueItem(@Req() req: Request, @Query('song_id') songId: string) {
    const user = await requireUser(this.ctx, req);
    const trackId = String(songId ?? '').trim();
    if (!trackId) throw new BadRequestException('song_id is required');
    if (!this.ctx.pipelineRepo.findDownloadTrackJob) {
      throw new InternalServerErrorException('Track-level queue lookup is unavailable');
    }
    const found = await this.ctx.pipelineRepo.findDownloadTrackJob(trackId);
    if (!found || (user.role !== 'admin' && found.job.userId !== user.sub)) {
      throw new NotFoundException('Queue item not found');
    }
    const fullJob = await this.ctx.pipelineRepo.findDownloadJob(found.job.id);
    if (!fullJob || (user.role !== 'admin' && fullJob.job.userId !== user.sub)) {
      throw new NotFoundException('Queue item not found');
    }
    if (fullJob.tracks.length > 1) {
      throw new ConflictException('This item belongs to a multi-track download job; individual track cancellation is not yet supported');
    }
    const cancelled = user.role === 'admin'
      ? await this.ctx.pipelineRepo.cancelDownloadJob(fullJob.job.id)
      : this.ctx.pipelineRepo.cancelDownloadJobForUser
        ? await this.ctx.pipelineRepo.cancelDownloadJobForUser(fullJob.job.id, user.sub)
        : false;
    if (!cancelled) throw new ConflictException('Queue item is no longer cancellable');
    const updated = await this.ctx.pipelineRepo.findDownloadJob(fullJob.job.id);
    await removeQueuedPipelineJobs(this.ctx, updated?.tracks.map((track) => track.id) ?? [trackId]);
    return { ok: true };
  }

  /** Cancel all active jobs visible to the caller; existing job ownership rules remain in force. */
  @Delete('queue')
  async clearCompatibleQueue(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const entries =
      user.role === 'admin'
        ? await this.ctx.pipelineRepo.listDownloadJobs()
        : this.ctx.pipelineRepo.listDownloadJobsForUser
          ? await this.ctx.pipelineRepo.listDownloadJobsForUser(user.sub)
          : (() => { throw new InternalServerErrorException('User-scoped downloader listing is unavailable'); })();
    const activeStatuses = new Set(['queued', 'downloading', 'processing', 'cancelling']);
    let cancelledJobs = 0;
    const trackIds: string[] = [];
    for (const entry of entries) {
      if (!activeStatuses.has(entry.job.status)) continue;
      const cancelled = user.role === 'admin'
        ? await this.ctx.pipelineRepo.cancelDownloadJob(entry.job.id)
        : this.ctx.pipelineRepo.cancelDownloadJobForUser
          ? await this.ctx.pipelineRepo.cancelDownloadJobForUser(entry.job.id, user.sub)
          : false;
      if (cancelled) {
        cancelledJobs += 1;
        trackIds.push(...entry.tracks.map((track) => track.id));
      }
    }
    await removeQueuedPipelineJobs(this.ctx, trackIds);
    return { ok: true, cancelledJobs };
  }

  /** Remove completed/terminal queue history using the existing scoped repository operation. */
  @Delete('queue/completed')
  async clearCompatibleCompletedQueue(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const deletedJobs =
      user.role === 'admin'
        ? await this.ctx.pipelineRepo.clearTerminalDownloadHistory()
        : this.ctx.pipelineRepo.clearTerminalDownloadHistoryForUser
          ? await this.ctx.pipelineRepo.clearTerminalDownloadHistoryForUser(user.sub)
          : (() => { throw new InternalServerErrorException('User-scoped downloader history is unavailable'); })();
    return { ok: true, deletedJobs };
  }

  @Post('queue/pause')
  @HttpCode(200)
  async pauseCompatibleQueue(@Req() req: Request) {
    return this.pauseDownloadQueue(req);
  }

  @Post('queue/resume')
  @HttpCode(200)
  async resumeCompatibleQueue(@Req() req: Request) {
    return this.resumeDownloadQueue(req);
  }

  @Get('downloader/queue/state')
  async getQueueState(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const paused = await this.ctx.settingsStore.isDownloadQueuePaused();
    const entries =
      user.role === 'admin'
        ? await this.ctx.pipelineRepo.listDownloadJobs()
        : this.ctx.pipelineRepo.listDownloadJobsForUser
          ? await this.ctx.pipelineRepo.listDownloadJobsForUser(user.sub)
          : [];
    const counts = {
      queued: 0,
      downloading: 0,
      processing: 0,
      failed: 0,
      cancelled: 0,
      ready: 0,
    };
    for (const entry of entries) {
      for (const track of entry.tracks) {
        if (track.status in counts) {
          counts[track.status as keyof typeof counts] += 1;
        }
      }
    }
    const bullmq = this.ctx.downloadQueue
      ? await this.ctx.downloadQueue.getJobCounts().catch(() => null)
      : null;
    return { paused, counts, bullmq };
  }

  @Post('downloader/queue/pause')
  @HttpCode(200)
  async pauseDownloadQueue(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    await this.ctx.settingsStore.setDownloadQueuePaused(true);
    if (this.ctx.downloadQueue) {
      await this.ctx.downloadQueue.pause().catch(() => {});
    }
    return { ok: true, paused: true };
  }

  @Post('downloader/queue/resume')
  @HttpCode(200)
  async resumeDownloadQueue(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    await this.ctx.settingsStore.setDownloadQueuePaused(false);
    if (this.ctx.downloadQueue) {
      await this.ctx.downloadQueue.resume().catch(() => {});
    }
    return { ok: true, paused: false };
  }

  @Get('downloader/queue/missing')
  async listMissingDownloads(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const entries = await this.ctx.pipelineService.listMissingDownloadTracks(
      user.role === 'admin' ? undefined : user.sub,
    );
    return {
      items: entries.map(({ job, track }) => ({
        jobId: job.id,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        status: track.status,
        error: track.error,
        libraryId: job.libraryId,
        createdAt: track.createdAt instanceof Date ? track.createdAt.toISOString() : String(track.createdAt),
        updatedAt: track.updatedAt instanceof Date ? track.updatedAt.toISOString() : String(track.updatedAt),
        track,
      })),
    };
  }

  @Delete('downloader/jobs/history')
  async clearDownloadHistory(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const deletedJobs =
      user.role === 'admin'
        ? await this.ctx.pipelineRepo.clearTerminalDownloadHistory()
        : this.ctx.pipelineRepo.clearTerminalDownloadHistoryForUser
          ? await this.ctx.pipelineRepo.clearTerminalDownloadHistoryForUser(user.sub)
          : (() => { throw new InternalServerErrorException('User-scoped downloader history is unavailable'); })();
    return { ok: true, deletedJobs };
  }

  @Get('downloader/jobs/:id')
  async getJob(@Req() req: Request, @Param('id') id: string) {
    const user = await requireUser(this.ctx, req);
    const isAdmin = user.role === 'admin';
    const found = isAdmin
      ? await this.ctx.pipelineRepo.findDownloadJob(id)
      : this.ctx.pipelineRepo.findDownloadJobForUser
        ? await this.ctx.pipelineRepo.findDownloadJobForUser(id, user.sub)
        : (() => { throw new InternalServerErrorException('User-scoped downloader lookup is unavailable'); })();
    if (!found) {
      throw new NotFoundException(`Download job ${id} not found`);
    }
    const done = found.job.completedTracks + found.job.failedTracks;
    const total = found.job.totalTracks;
    const mappedStatus = found.job.status === 'ready' ? 'completed' : found.job.status;
    const progress =
      total > 0
        ? Math.min(100, Math.round((done / total) * 100))
        : mappedStatus === 'completed'
          ? 100
          : 0;
    return {
      id: found.job.id,
      query: found.job.sourceUrlOrQuery,
      status: mappedStatus,
      progress,
      errorMessage: found.job.error,
      createdAt:
        found.job.createdAt instanceof Date
          ? found.job.createdAt.toISOString()
          : String(found.job.createdAt),
      job: found.job,
      tracks: found.tracks,
    };
  }

  @Post('downloader/jobs/:id/retry')
  @HttpCode(200)
  async retryJob(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = RetryDownloadJobSchema.parse(body ?? {});
    const res = await this.ctx.pipelineService.retryDownloadJob({
      jobId: id,
      userId: user.role === 'admin' ? undefined : user.sub,
      includeCancelled: input.includeCancelled,
    });
    if (!res) {
      throw new NotFoundException(`Download job ${id} not found`);
    }
    return {
      ok: true,
      job: res.job,
      retriedCount: res.retriedTracks.length,
      retriedTracks: res.retriedTracks,
    };
  }

  @Post('downloader/tracks/:trackId/retry')
  @HttpCode(200)
  async retryTrack(@Req() req: Request, @Param('trackId') trackId: string, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = RetryDownloadJobSchema.parse(body ?? {});
    const res = await this.ctx.pipelineService.retryDownloadTrack({
      trackId,
      userId: user.role === 'admin' ? undefined : user.sub,
      includeCancelled: input.includeCancelled,
    });
    if (!res) {
      throw new NotFoundException(`Download track ${trackId} not found`);
    }
    return {
      ok: true,
      job: res.job,
      retriedCount: res.retriedTracks.length,
      retriedTracks: res.retriedTracks,
    };
  }

  @Delete('downloader/jobs/:id')
  async cancelJob(@Req() req: Request, @Param('id') id: string) {
    const user = await requireUser(this.ctx, req);
    const isAdmin = user.role === 'admin';
    const ok = isAdmin
      ? await this.ctx.pipelineRepo.cancelDownloadJob(id)
      : this.ctx.pipelineRepo.cancelDownloadJobForUser
        ? await this.ctx.pipelineRepo.cancelDownloadJobForUser(id, user.sub)
        : (() => { throw new InternalServerErrorException('User-scoped downloader cancellation is unavailable'); })();
    if (!ok) {
      const existing = isAdmin
        ? await this.ctx.pipelineRepo.findDownloadJob(id)
        : this.ctx.pipelineRepo.findDownloadJobForUser
          ? await this.ctx.pipelineRepo.findDownloadJobForUser(id, user.sub)
          : (() => { throw new InternalServerErrorException('User-scoped downloader lookup is unavailable'); })();
      if (existing) {
        throw new ConflictException(`Download job ${id} is already ${existing.job.status}`);
      }
      // Do not disclose whether a job owned by another user exists.
      throw new NotFoundException(`Download job ${id} not found`);
    }
    const updated = isAdmin
      ? await this.ctx.pipelineRepo.findDownloadJob(id)
      : await this.ctx.pipelineRepo.findDownloadJobForUser!(id, user.sub);
    await removeQueuedPipelineJobs(this.ctx, updated?.tracks.map((track) => track.id) ?? []);
    const status = updated?.job.status ?? 'cancelling';
    return {
      ok: true,
      status,
      cancellationRequested: true,
      cancelled: status === 'cancelled',
    };
  }

  @Post('songs/:id/replace-audio')
  async replaceAudio(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    await requireAdmin(this.ctx, req);
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) throw new NotFoundException(`Song ${id} not found`);
    const input = ReplaceAudioRequestSchema.parse(body);
    const job = await this.ctx.pipelineService.scheduleReplacement(id, input);
    return { job };
  }

  @Post('songs/:id/replace-instrumental')
  async replaceInstrumental(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    await requireAdmin(this.ctx, req);
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) throw new NotFoundException(`Song ${id} not found`);
    const input = ReplaceInstrumentalRequestSchema.parse(body ?? {});
    const job = await this.ctx.pipelineService.scheduleInstrumentalReplacement(id, input);
    return { job };
  }

  @Get('songs/:id/replacement-jobs')
  async listReplacementJobs(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    await requireAdmin(this.ctx, req);
    return { jobs: await this.ctx.pipelineRepo.listReplacementJobs(id) };
  }

  @Get('replacement-jobs/active')
  async listActiveReplacementJobs(@Req() req: Request) {
    await requireUser(this.ctx, req);
    const activeStatuses = new Set(['queued', 'downloading', 'processing', 'separating', 'finalising', 'cancelling']);
    const jobs = (await this.ctx.pipelineRepo.listReplacementJobs())
      .filter((job) => activeStatuses.has(job.status))
      .map((job) => ({
        jobId: job.id,
        songId: job.songId,
        type: job.type,
        status: job.status === 'processing' ? 'separating' : job.status === 'cancelling' ? 'downloading' : job.status,
        progress: job.progress ?? 0,
        message: job.message ?? '',
        error: job.error ?? undefined,
        startedAt: job.createdAt,
        updatedAt: job.updatedAt,
      }));
    return { jobs };
  }

  @Get('replacement-jobs/:jobId')
  async getReplacementJob(@Req() req: Request, @Param('jobId') jobId: string) {
    await requireAdmin(this.ctx, req);
    const job = await this.ctx.pipelineRepo.findReplacementJob(jobId);
    if (!job) throw new NotFoundException(`Replacement job ${jobId} not found`);
    return { job };
  }

  @Delete('songs/:id/replacement-jobs/:jobId')
  async cancelSongReplacementJob(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Param('jobId') jobId: string,
  ) {
    await requireAdmin(this.ctx, req);
    const ok = await this.ctx.pipelineService.cancelReplacement(jobId, id);
    if (!ok) {
      const existing = await this.ctx.pipelineRepo.findReplacementJob(jobId);
      if (existing && existing.songId === id) {
        throw new ConflictException(`Replacement job ${jobId} is already ${existing.status}`);
      }
      throw new NotFoundException(`Active replacement job ${jobId} for song ${id} not found`);
    }
    const updated = await this.ctx.pipelineRepo.findReplacementJob(jobId);
    await removeQueuedPipelineJobs(this.ctx, [jobId]);
    const status = updated?.status ?? 'cancelling';
    return {
      ok: true,
      status,
      cancellationRequested: true,
      cancelled: status === 'cancelled',
    };
  }

  @Delete('replacement-jobs/:jobId')
  async cancelReplacementJob(@Req() req: Request, @Param('jobId') jobId: string) {
    await requireAdmin(this.ctx, req);
    const ok = await this.ctx.pipelineService.cancelReplacement(jobId);
    if (!ok) {
      const existing = await this.ctx.pipelineRepo.findReplacementJob(jobId);
      if (existing) {
        throw new ConflictException(`Replacement job ${jobId} is already ${existing.status}`);
      }
      throw new NotFoundException(`Active replacement job ${jobId} not found`);
    }
    const updated = await this.ctx.pipelineRepo.findReplacementJob(jobId);
    await removeQueuedPipelineJobs(this.ctx, [jobId]);
    const status = updated?.status ?? 'cancelling';
    return {
      ok: true,
      status,
      cancellationRequested: true,
      cancelled: status === 'cancelled',
    };
  }

  @Get('pipelines/separations')
  async listSeparations(@Req() req: Request) {
    await requireUser(this.ctx, req);
    const rows = this.ctx.catalogRepo.listRecentSeparationSongs
      ? await this.ctx.catalogRepo.listRecentSeparationSongs(100)
      : this.ctx.catalogRepo.listSongsForSeparation
        ? await this.ctx.catalogRepo.listSongsForSeparation()
        : await this.ctx.catalogRepo.listSongs();
    const songs = await this.ctx.catalogService.toSongDtos(rows);
    return { songs };
  }

  @Post('songs/:id/separate')
  async triggerSeparation(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    await requireAdmin(this.ctx, req);
    const song = await this.ctx.catalogRepo.findSongById(id);
    if (!song || song.isHidden) {
      throw new NotFoundException(`Song ${id} not found`);
    }

    const activeOrig = this.ctx.mediaStorage.resolveActivePath(id, 'original');
    const origPath =
      activeOrig && fsSync.existsSync(activeOrig)
        ? activeOrig
        : song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)
          ? song.mainAudioPath
          : null;
    if (!origPath) {
      throw new BadRequestException('Original audio file is missing on disk; cannot queue separation');
    }

    const forceRegenerate = Boolean(
      body && typeof body === 'object' && (body as { forceRegenerate?: unknown }).forceRegenerate === true,
    );
    const jobId = `sep-song-${id}`;

    if (this.ctx.separationQueue) {
      const existing = await this.ctx.separationQueue.getJob(jobId);
      if (existing) {
        const state = await existing.getState().catch(() => null);
        if (state && ['waiting', 'active', 'delayed', 'prioritized'].includes(state)) {
          const songDto = await this.ctx.catalogService.toSongDto(song);
          return { song: songDto, jobId, queued: true };
        }
        await existing.remove().catch(() => {});
      }
    }

    const updated = await this.ctx.catalogRepo.updateSongPathsAndVersion(id, {
      separationStatus: 'queued',
      separationJobId: jobId,
      separationError: null,
      separationRequestedAt: new Date(),
    });
    const finalSong = updated ?? song;

    if (this.ctx.pipelineRepo.appendSongSeparationOutboxEvent) {
      const envelope = await this.ctx.pipelineRepo
        .appendSongSeparationOutboxEvent({
          songId: id,
          status: 'queued',
          hasInstrumental: Boolean(
            (finalSong.instrumentalAudioPath && fsSync.existsSync(finalSong.instrumentalAudioPath)) ||
              this.ctx.mediaStorage.resolveActivePath(id, 'instrumental'),
          ),
          hasVocal: Boolean(
            (finalSong.vocalAudioPath && fsSync.existsSync(finalSong.vocalAudioPath)) ||
              this.ctx.mediaStorage.resolveActivePath(id, 'vocal'),
          ),
          error: null,
        })
        .catch(() => null);
      if (envelope && this.ctx.redis) {
        await this.ctx.redis.publish(OUTBOX_REDIS_CHANNEL, envelope.eventId).catch(() => {});
      }
    }

    if (this.ctx.separationQueue) {
      await this.ctx.separationQueue.add(
        'separate-song-stems',
        {
          songId: id,
          forceRegenerate,
          requestId: jobId,
        },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 1000,
          removeOnFail: 1000,
        },
      );
    }

    const songDto = await this.ctx.catalogService.toSongDto(finalSong);
    return {
      song: songDto,
      jobId,
      queued: true,
    };
  }
}
