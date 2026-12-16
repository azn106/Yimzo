import fsSync from 'node:fs';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  CreateDownloadJobSchema,
  DownloadQueueResponseSchema,
  DownloadQueueStateResponseSchema,
  FailedDownloadsBySourceResponseSchema,
  MissingDownloadsResponseSchema,
  OUTBOX_REDIS_CHANNEL,
  ReplaceAudioRequestSchema,
  ReplaceInstrumentalRequestSchema,
  ResolveQuerySchema,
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

  @Get('downloader/queue')
  async getDownloadQueue(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.pipelineRepo.listDownloadJobsForQueueManagement) {
      throw new ServiceUnavailableException('Download queue read model is unavailable');
    }
    const entries = await this.ctx.pipelineRepo.listDownloadJobsForQueueManagement(
      user.role === 'admin' ? undefined : user.sub,
    );
    const jobs = entries.map(({ job, tracks }) => {
      const done = tracks.filter((track) => track.status === 'ready').length;
      const failed = tracks.filter((track) => track.status === 'failed').length;
      const total = tracks.length;
      return {
        id: job.id,
        query: job.sourceUrlOrQuery,
        status: job.status === 'ready' ? 'completed' : job.status,
        progress: total > 0 ? Math.min(100, Math.round(((done + failed) / total) * 100)) : 0,
        totalTracks: total,
        completedTracks: done,
        failedTracks: failed,
        createdAt: job.createdAt.toISOString(),
      };
    });
    const rawItems = entries.flatMap(({ job, tracks }) => tracks.map((track) => ({
      id: track.id,
      downloadJobId: job.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      status: track.status,
      progress: track.progress ?? 0,
      retryCount: track.retryCount ?? 0,
      error: track.error,
      songId: track.songId,
      source: track.spotifyUrl ? 'spotify' : track.youtubeUrl ? 'youtube' : 'metadata',
      sourceUrl: track.spotifyUrl ?? track.youtubeUrl,
      position: track.position ?? 0,
      createdAt: track.createdAt.toISOString(),
      updatedAt: track.updatedAt.toISOString(),
      sessionId: track.sessionId,
      queueItemId: track.queueItemId,
    })));
    rawItems.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.position - b.position || a.id.localeCompare(b.id));
    let queuedPosition = 0;
    const items = rawItems.map((item) => ({
      ...item,
      queuePosition: item.status === 'queued' ? ++queuedPosition : null,
    }));
    const counts = {
      active: items.filter((item) => ['downloading', 'processing', 'cancelling'].includes(item.status)).length,
      queued: items.filter((item) => item.status === 'queued').length,
      done: items.filter((item) => item.status === 'ready').length,
      failed: items.filter((item) => item.status === 'failed').length,
      cancelled: items.filter((item) => item.status === 'cancelled').length,
      all: items.length,
    };
    const sourceStats = ['youtube', 'spotify', 'metadata'].map((source) => ({
      source,
      total: items.filter((item) => item.source === source).length,
      failed: items.filter((item) => item.source === source && item.status === 'failed').length,
    }));
    return DownloadQueueResponseSchema.parse({
      state: this.ctx.downloadQueue
        ? ((await this.ctx.downloadQueue.isPaused()) ? 'paused' : 'running')
        : 'unavailable',
      counts,
      sourceStats,
      jobs,
      items,
    });
  }

  @Get('downloader/queue/missing')
  async getMissingDownloadTracks(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.pipelineRepo.listDownloadJobsForQueueManagement) {
      throw new ServiceUnavailableException('Missing-download queue read model is unavailable');
    }
    const entries = await this.ctx.pipelineRepo.listDownloadJobsForQueueManagement(
      user.role === 'admin' ? undefined : user.sub,
    );
    const items = entries.flatMap(({ job, tracks }) => tracks
      .filter((track) => track.status === 'failed' && track.songId === null)
      .map((track) => ({
        trackJobId: track.id,
        downloadJobId: job.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        source: track.spotifyUrl ? 'spotify' : track.youtubeUrl ? 'youtube' : 'metadata',
        error: track.error,
        failedAt: track.updatedAt.toISOString(),
        retrying: false,
        retryable: job.status !== 'cancelling' && job.status !== 'cancelled',
        origin: 'download_queue',
      })));
    return MissingDownloadsResponseSchema.parse({
      items,
      count: items.length,
      monitoringItemsAvailable: false,
    });
  }

  @Get('downloader/queue/failed-by-source')
  async getFailedDownloadsBySource(@Req() req: Request) {
    const queue = await this.getDownloadQueue(req);
    return FailedDownloadsBySourceResponseSchema.parse({
      sourceBasis: 'submitted_source_url',
      sources: queue.sourceStats.map((source) => ({
        ...source,
        items: queue.items.filter((item) => item.status === 'failed' && item.source === source.source),
      })).filter((source) => source.items.length > 0),
    });
  }

  @Get('downloader/queue/state')
  async getDownloadQueueState(@Req() req: Request) {
    await requireUser(this.ctx, req);
    if (!this.ctx.downloadQueue) {
      throw new ServiceUnavailableException('Download queue is unavailable');
    }
    return DownloadQueueStateResponseSchema.parse({ state: (await this.ctx.downloadQueue.isPaused()) ? 'paused' : 'running' });
  }

  @Post('downloader/queue/pause')
  async pauseDownloadQueue(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    if (!this.ctx.downloadQueue) {
      throw new ServiceUnavailableException('Download queue is unavailable');
    }
    // BullMQ global pause prevents new jobs starting; active jobs finish normally.
    await this.ctx.downloadQueue.pause();
    return { ok: true, state: 'paused', activeJobsContinue: true };
  }

  @Post('downloader/queue/resume')
  async resumeDownloadQueue(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    if (!this.ctx.downloadQueue) {
      throw new ServiceUnavailableException('Download queue is unavailable');
    }
    await this.ctx.downloadQueue.resume();
    return { ok: true, state: 'running' };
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

  @Delete('downloader/queue/completed')
  async clearCompletedDownloadQueue(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.pipelineRepo.clearCompletedDownloadHistory) {
      throw new ServiceUnavailableException('Clear-completed queue operation is unavailable');
    }
    const deletedTracks = await this.ctx.pipelineRepo.clearCompletedDownloadHistory(
      user.role === 'admin' ? undefined : user.sub,
    );
    return { ok: true, deletedTracks };
  }

  @Delete('downloader/queue')
  async clearDownloadQueue(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.pipelineRepo.listDownloadJobsForQueueManagement) {
      throw new ServiceUnavailableException('Queue management listing is unavailable');
    }
    const entries = await this.ctx.pipelineRepo.listDownloadJobsForQueueManagement(
      user.role === 'admin' ? undefined : user.sub,
    );
    const trackIds: string[] = [];
    let cancellationRequestedJobs = 0;
    let activeTracksStopping = 0;
    for (const entry of entries) {
      trackIds.push(...entry.tracks.map((track) => track.id));
      activeTracksStopping += entry.tracks.filter((track) => ['downloading', 'processing', 'cancelling'].includes(track.status)).length;
      if (['ready', 'failed', 'cancelled'].includes(entry.job.status)) continue;
      const cancelled = user.role === 'admin'
        ? await this.ctx.pipelineRepo.cancelDownloadJob(entry.job.id)
        : this.ctx.pipelineRepo.cancelDownloadJobForUser
          ? await this.ctx.pipelineRepo.cancelDownloadJobForUser(entry.job.id, user.sub)
          : false;
      if (cancelled) cancellationRequestedJobs += 1;
    }
    // Queued BullMQ jobs are removed; active jobs are left for the worker's
    // persisted cancellation poll and safe finalisation path.
    await removeQueuedPipelineJobs(this.ctx, trackIds);
    const deletedJobs = user.role === 'admin'
      ? await this.ctx.pipelineRepo.clearTerminalDownloadHistory()
      : this.ctx.pipelineRepo.clearTerminalDownloadHistoryForUser
        ? await this.ctx.pipelineRepo.clearTerminalDownloadHistoryForUser(user.sub)
        : 0;
    return {
      ok: true,
      cancellationRequestedJobs,
      deletedJobs,
      activeWorkFinishing: activeTracksStopping > 0,
      activeTracksStopping,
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

  @Post('downloader/queue/retry-failed')
  async retryAllFailedDownloads(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.downloadQueue) throw new ServiceUnavailableException('Download queue is unavailable');
    if (!this.ctx.pipelineRepo.retryDownloadTrack || !this.ctx.pipelineRepo.listDownloadJobsForQueueManagement) {
      throw new ServiceUnavailableException('Bulk download retry is unavailable');
    }
    const entries = await this.ctx.pipelineRepo.listDownloadJobsForQueueManagement(
      user.role === 'admin' ? undefined : user.sub,
    );
    const retriedTracks = [];
    const skippedTrackIds: string[] = [];
    for (const entry of entries) {
      for (const track of entry.tracks) {
        if (track.status !== 'failed') continue;
        const queueJob = await this.ctx.downloadQueue.getJob(track.id);
        if (queueJob) {
          const state = await queueJob.getState();
          if (state !== 'completed' && state !== 'failed') {
            skippedTrackIds.push(track.id);
            continue;
          }
          try {
            await queueJob.remove();
          } catch {
            skippedTrackIds.push(track.id);
            continue;
          }
        }
        const retried = await this.ctx.pipelineRepo.retryDownloadTrack(
          track.id,
          user.role === 'admin' ? undefined : user.sub,
        );
        if (retried) retriedTracks.push(retried);
      }
    }
    const dispatch = await this.ctx.pipelineService.dispatchDownloadTracks(retriedTracks);
    return {
      ok: true,
      retried: retriedTracks.length,
      dispatched: dispatch.dispatchedTrackIds.length,
      dispatchFailures: dispatch.failedTracks,
      skippedTrackIds,
    };
  }

  @Post('downloader/tracks/:trackJobId/retry')
  async retryDownloadTrack(@Req() req: Request, @Param('trackJobId') trackJobId: string) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.pipelineRepo.retryDownloadTrack || !this.ctx.pipelineRepo.findDownloadTrackJob) {
      throw new ServiceUnavailableException('Individual download-track retry is unavailable');
    }

    const found = await this.ctx.pipelineRepo.findDownloadTrackJob(trackJobId);
    if (!found) throw new NotFoundException(`Download track ${trackJobId} not found`);
    if (user.role !== 'admin') {
      const owned = this.ctx.pipelineRepo.findDownloadJobForUser
        ? await this.ctx.pipelineRepo.findDownloadJobForUser(found.job.id, user.sub)
        : null;
      if (!owned || !owned.tracks.some((track) => track.id === trackJobId)) {
        throw new NotFoundException(`Download track ${trackJobId} not found`);
      }
    }
    if (found.track.status !== 'failed') {
      throw new ConflictException(`Only failed download tracks can be retried (current status: ${found.track.status})`);
    }

    // BullMQ retains completed/failed job records. Remove only those terminal
    // records before reusing the stable database track ID; never remove active work.
    if (this.ctx.downloadQueue) {
      const queueJob = await this.ctx.downloadQueue.getJob(trackJobId);
      if (queueJob) {
        const state = await queueJob.getState();
        if (state !== 'completed' && state !== 'failed') {
          throw new ConflictException(`Download track ${trackJobId} still has a ${state} queue entry`);
        }
        try {
          await queueJob.remove();
        } catch {
          throw new ConflictException(`Download track ${trackJobId} queue entry could not be safely reset`);
        }
      }
    }

    const retried = await this.ctx.pipelineRepo.retryDownloadTrack(
      trackJobId,
      user.role === 'admin' ? undefined : user.sub,
    );
    if (!retried) {
      throw new ConflictException(`Download track ${trackJobId} is no longer eligible for retry`);
    }
    const dispatch = await this.ctx.pipelineService.dispatchDownloadTracks([retried]);
    if (dispatch.failedTracks.length) {
      this.ctx.logger.warn(
        { trackJobId, error: dispatch.failedTracks[0].error },
        'Download track retry persisted; queue recovery will retry dispatch',
      );
    }
    return {
      ok: true,
      trackJobId,
      status: 'queued',
      dispatched: dispatch.dispatchedTrackIds.includes(trackJobId),
    };
  }

  @Delete('downloader/tracks/:trackJobId')
  async cancelDownloadTrack(@Req() req: Request, @Param('trackJobId') trackJobId: string) {
    const user = await requireUser(this.ctx, req);
    if (!this.ctx.pipelineRepo.cancelDownloadTrack) {
      throw new ServiceUnavailableException('Individual download-track cancellation is unavailable');
    }
    const ok = await this.ctx.pipelineRepo.cancelDownloadTrack(
      trackJobId,
      user.role === 'admin' ? undefined : user.sub,
    );
    if (!ok) {
      if (user.role === 'admin') {
        const existing = await this.ctx.pipelineRepo.findDownloadTrackJob?.(trackJobId);
        if (existing) {
          throw new ConflictException(`Download track ${trackJobId} is already ${existing.track.status}`);
        }
      }
      // Non-admin callers receive the same response for missing and unowned tracks.
      throw new NotFoundException(`Download track ${trackJobId} not found`);
    }
    await removeQueuedPipelineJobs(this.ctx, [trackJobId]);
    return { ok: true, trackJobId, cancellationRequested: true };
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
