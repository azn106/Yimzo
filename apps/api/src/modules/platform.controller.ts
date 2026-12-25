import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  BackgroundMusicSettingsPayloadSchema,
  buildYimstaOpenApiDocument,
  DownloaderSettingsSchema,
  DownloadSourcesSettingsSchema,
  KaraokeDefaultsSettingsPayloadSchema,
  LyricsAppearancePayloadSchema,
  RecordListenSchema,
} from '@yimsta/contracts';
import { YouTubeCookieRefreshService, YouTubeCookieStore, YOUTUBE_COOKIE_MAX_BYTES } from '@yimsta/domain';
import { normalizeSearchText } from '@yimsta/shared';
import { requireAdmin, requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

interface RecordedListenEntry {
  id: string;
  songId: number | null;
  title: string;
  artist: string;
  album: string | null;
  genre: string | null;
  durationSeconds: number;
  playedAt: string;
}

function validateFontMagicBytes(buf: Buffer): { valid: boolean; ext: string; mime: string } {
  if (buf.length < 4) return { valid: false, ext: '', mime: '' };
  // TTF: 0x00 0x01 0x00 0x00 or 'true'
  if (
    (buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00) ||
    buf.subarray(0, 4).toString('ascii') === 'true'
  ) {
    return { valid: true, ext: '.ttf', mime: 'font/ttf' };
  }
  // OTF: 'OTTO'
  if (buf.subarray(0, 4).toString('ascii') === 'OTTO') {
    return { valid: true, ext: '.otf', mime: 'font/otf' };
  }
  // WOFF: 'wOFF'
  if (buf.subarray(0, 4).toString('ascii') === 'wOFF') {
    return { valid: true, ext: '.woff', mime: 'font/woff' };
  }
  // WOFF2: 'wOF2'
  if (buf.subarray(0, 4).toString('ascii') === 'wOF2') {
    return { valid: true, ext: '.woff2', mime: 'font/woff2' };
  }
  return { valid: false, ext: '', mime: '' };
}

@Controller('api')
export class PlatformController {
  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  /** Public, non-secret bootstrap config sourced exclusively from deployment environment. */
  @Get('app-config')
  getPublicAppConfig() {
    return { appUrls: this.ctx.config.appUrls };
  }

  @Get('health')
  async getHealth() {
    let dbOk = true;
    let dbError: string | null = null;
    if (this.ctx.dbHandle) {
      try {
        await this.ctx.dbHandle.pool.query('SELECT 1');
      } catch (err) {
        dbOk = false;
        dbError = err instanceof Error ? err.message : String(err);
      }
    }

    let redisOk = this.ctx.coordination.isRedisHealthy();
    if (this.ctx.redis) {
      try {
        await this.ctx.redis.ping();
        redisOk = true;
      } catch {
        redisOk = false;
      }
    }

    let storageOk = true;
    try {
      await fs.access(this.ctx.config.storage.dataDir, fsSync.constants.W_OK);
    } catch {
      storageOk = false;
    }

    let audioEngine: { ok: boolean; status: string } = { ok: false, status: 'unreachable' };
    try {
      const resp = await fetch(`${this.ctx.config.audioEngineUrl}/health`, {
        signal: AbortSignal.timeout(1200),
      });
      if (resp.ok) {
        audioEngine = { ok: true, status: 'healthy' };
      } else {
        audioEngine = { ok: false, status: `http_${resp.status}` };
      }
    } catch {
      audioEngine = { ok: false, status: 'unreachable' };
    }

    const events = await this.ctx.outboxStore.listOutboxEvents();
    const deadLetters = await this.ctx.outboxStore.listDeadLetters();

    return {
      ok: dbOk && storageOk && (this.ctx.mode !== 'postgres' || redisOk),
      service: 'yimsta-api',
      mode: this.ctx.mode,
      previewMode: this.ctx.config.previewMode,
      dependencies: {
        database: { ok: dbOk, error: dbError },
        redis: { ok: redisOk, mode: redisOk ? 'redis' : 'pg_advisory_fallback' },
        storage: { ok: storageOk, dataDir: this.ctx.config.storage.dataDir },
        audioEngine,
      },
      outbox: {
        pendingCount: events.filter((e) => e.status === 'pending').length,
        deadLetterCount: deadLetters.length,
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Get('docs.json')
  getOpenApiJson(@Req() req: Request) {
    const base = `${req.protocol}://${req.get('host') ?? 'localhost'}/api`;
    return buildYimstaOpenApiDocument(base);
  }

  @Get('docs')
  getDocsHtml(@Res() res: Response) {
    res.type('text/html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Yimsta API OpenAPI Specification</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #08090e; color: #f4f4f6; padding: 2rem; }
      a { color: #f472b6; }
      pre { background: #12131d; padding: 1rem; border-radius: 8px; overflow: auto; }
    </style>
  </head>
  <body>
    <h1>Yimsta API v1.0.0</h1>
    <p>OpenAPI JSON specification: <a href="/api/docs.json">/api/docs.json</a></p>
  </body>
</html>`);
  }

  @Get('settings')
  async getSettings(@Req() req: Request) {
    await requireUser(this.ctx, req);
    return this.ctx.settingsStore.getAll();
  }

  @Put('settings')
  async updateSettings(@Req() req: Request, @Body() body: Record<string, unknown>) {
    await requireAdmin(this.ctx, req);
    if (
      Object.prototype.hasOwnProperty.call(body, 'downloader_concurrency') ||
      Object.prototype.hasOwnProperty.call(body, 'downloaderConcurrency')
    ) {
      throw new BadRequestException(
        'downloader_concurrency has been retired; BullMQ worker concurrency is managed server-side',
      );
    }
    if (body.downloader && typeof body.downloader === 'object') {
      const dl = body.downloader as Record<string, unknown>;
      if (
        Object.prototype.hasOwnProperty.call(dl, 'downloader_concurrency') ||
        Object.prototype.hasOwnProperty.call(dl, 'downloaderConcurrency')
      ) {
        throw new BadRequestException(
          'downloader_concurrency has been retired; BullMQ worker concurrency is managed server-side',
        );
      }
      DownloaderSettingsSchema.parse(dl);
    }
    return this.ctx.settingsStore.setMany(body);
  }

  @Get('settings/download-sources')
  async getDownloadSourcesSettings(@Req() req: Request) {
    await requireUser(this.ctx, req);
    return { settings: await this.ctx.settingsStore.getDownloadSourcesSettings() };
  }

  @Put('settings/download-sources')
  async updateDownloadSourcesSettings(@Req() req: Request, @Body() body: unknown) {
    await requireAdmin(this.ctx, req);
    const parsed = DownloadSourcesSettingsSchema.parse(body);
    const settings = await this.ctx.settingsStore.setDownloadSourcesSettings(parsed);
    return { settings };
  }

  @Get('karaoke/settings/lyrics')
  async getLyricsAppearance() {
    const settings = await this.ctx.settingsStore.getLyricsAppearance();
    return { settings };
  }

  @Put('karaoke/settings/lyrics')
  async updateLyricsAppearance(@Req() req: Request, @Body() body: unknown) {
    await requireUser(this.ctx, req);
    const parsed = LyricsAppearancePayloadSchema.parse(body);
    const saved = await this.ctx.settingsStore.setLyricsAppearance(parsed.settings);
    return { settings: saved };
  }

  @Get('karaoke/settings/background-music')
  async getBackgroundMusic() {
    const settings = await this.ctx.settingsStore.getBackgroundMusicSettings();
    return { settings };
  }

  @Put('karaoke/settings/background-music')
  async updateBackgroundMusic(@Req() req: Request, @Body() body: unknown) {
    await requireUser(this.ctx, req);
    const parsed = BackgroundMusicSettingsPayloadSchema.parse(body);
    const saved = await this.ctx.settingsStore.setBackgroundMusicSettings(parsed.settings);
    return { settings: saved };
  }

  @Get('karaoke/settings/karaoke-defaults')
  async getKaraokeDefaults() {
    const settings = await this.ctx.settingsStore.getKaraokeDefaults();
    return { settings };
  }

  @Put('karaoke/settings/karaoke-defaults')
  async updateKaraokeDefaults(@Req() req: Request, @Body() body: unknown) {
    await requireUser(this.ctx, req);
    const parsed = KaraokeDefaultsSettingsPayloadSchema.parse(body);
    const saved = await this.ctx.settingsStore.setKaraokeDefaults(parsed.settings);
    return { settings: saved };
  }

  @Get('fonts')
  async listFonts() {
    const dir = this.ctx.config.storage.fontsDir;
    await fs.mkdir(dir, { recursive: true });
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const fonts = entries
      .filter((e) => e.isFile() && /\.(ttf|otf|woff|woff2)$/i.test(e.name))
      .map((e) => ({
        filename: e.name,
        family: path.basename(e.name, path.extname(e.name)),
        url: `/api/fonts/${encodeURIComponent(e.name)}`,
      }));
    return { fonts };
  }

  private getYouTubeCookieStore(): YouTubeCookieStore {
    if (!this.ctx.redis) throw new BadRequestException('YouTube cookie management requires Redis');
    const filePath =
      process.env.YOUTUBE_COOKIES_FILE ??
      path.join(this.ctx.config.storage.dataDir, 'secrets', 'youtube', 'cookies.txt');
    return new YouTubeCookieStore(filePath, this.ctx.redis);
  }

  @Get('youtube/yt-dlp')
  async getYtDlpRuntimeDiagnostics(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    if (!this.ctx.redis) return { state: 'unknown', version: null, checkedAt: null, error: 'Worker diagnostics are unavailable without Redis' };
    try {
      const raw = await this.ctx.redis.get('yimzo:worker:ytdlp:diagnostics:v1');
      if (!raw) return { state: 'unknown', version: null, checkedAt: null, error: 'Worker has not reported yt-dlp diagnostics yet' };
      const value = JSON.parse(raw) as Record<string, unknown>;
      const validState = value.state === 'available' || value.state === 'unavailable';
      const validVersion = value.version === null || typeof value.version === 'string';
      const validCheckedAt = typeof value.checkedAt === 'string';
      if (!validState || !validVersion || !validCheckedAt) {
        return { state: 'unknown', version: null, checkedAt: null, error: 'Worker diagnostics payload is invalid' };
      }
      return {
        state: value.state,
        version: value.version,
        checkedAt: value.checkedAt,
        error: typeof value.error === 'string' ? value.error : null,
      };
    } catch {
      return { state: 'unknown', version: null, checkedAt: null, error: 'Unable to read worker diagnostics' };
    }
  }

  @Get('youtube/cookies')
  async getYouTubeCookieStatus(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    return this.getYouTubeCookieStore().status();
  }

  @Post('youtube/cookies')
  @UseInterceptors(FileInterceptor('cookies', { limits: { fileSize: YOUTUBE_COOKIE_MAX_BYTES, files: 1 } }))
  async uploadYouTubeCookies(@Req() req: Request, @UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    await requireAdmin(this.ctx, req);
    if (!file?.buffer?.length) throw new BadRequestException('Upload a Netscape cookies.txt file');
    try {
      return await this.getYouTubeCookieStore().upload(file.buffer);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'COOKIE_UPLOAD_FAILED';
      throw new BadRequestException({ code, error: 'YouTube cookie file was rejected' });
    }
  }

  @Post('youtube/cookies/check')
  async checkYouTubeCookies(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    const store = this.getYouTubeCookieStore();
    return { health: await new YouTubeCookieRefreshService(store).refresh() };
  }
  @Delete('youtube/cookies')
  @HttpCode(200)
  async deleteYouTubeCookies(@Req() req: Request) {
    await requireAdmin(this.ctx, req);
    await this.getYouTubeCookieStore().remove();
    return { ok: true };
  }
  @Post('fonts')
  @UseInterceptors(FileInterceptor('font'))
  async uploadFont(
    @Req() req: Request,
    @UploadedFile() file?: { originalname: string; buffer: Buffer },
  ) {
    await requireAdmin(this.ctx, req);
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('No font file uploaded under field "font"');
    }
    const magic = validateFontMagicBytes(file.buffer);
    if (!magic.valid) {
      throw new BadRequestException('Invalid font file magic bytes (.ttf, .otf, .woff, .woff2 only)');
    }
    const base = path
      .basename(file.originalname || 'CustomFont', path.extname(file.originalname || ''))
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    const filename = `${base}${magic.ext}`;
    const target = path.join(this.ctx.config.storage.fontsDir, filename);
    await fs.mkdir(this.ctx.config.storage.fontsDir, { recursive: true });
    await fs.writeFile(target, file.buffer);
    return {
      ok: true,
      font: {
        filename,
        family: base,
        url: `/api/fonts/${encodeURIComponent(filename)}`,
      },
    };
  }

  @Get('fonts/:filename')
  async serveFont(@Param('filename') filename: string, @Res() res: Response) {
    const safe = path.basename(filename);
    const full = path.resolve(this.ctx.config.storage.fontsDir, safe);
    if (!full.startsWith(path.resolve(this.ctx.config.storage.fontsDir)) || !fsSync.existsSync(full)) {
      res.status(404).json({ error: 'Font not found', code: 'FONT_NOT_FOUND' });
      return;
    }
    res.sendFile(full);
  }

  @Delete('fonts/:filename')
  @HttpCode(200)
  async deleteFont(@Req() req: Request, @Param('filename') filename: string) {
    await requireAdmin(this.ctx, req);
    const safe = path.basename(filename);
    const full = path.resolve(this.ctx.config.storage.fontsDir, safe);
    if (!full.startsWith(path.resolve(this.ctx.config.storage.fontsDir))) {
      throw new BadRequestException('Invalid font filename');
    }
    await fs.rm(full, { force: true });
    return { ok: true };
  }

  private async readListenHistory(
    userId: number,
    opts?: { since?: Date; until?: Date },
  ): Promise<RecordedListenEntry[]> {
    if (typeof this.ctx.catalogRepo.listListenEvents === 'function') {
      const rows = await this.ctx.catalogRepo.listListenEvents(userId, opts);
      return rows.map((row) => ({
        id: row.id,
        songId: row.songId,
        title: row.title,
        artist: row.artist,
        album: row.album,
        genre: row.genre,
        durationSeconds: row.durationSeconds,
        playedAt: row.playedAt.toISOString(),
      }));
    }
    return [];
  }

  private async buildListenAggregates(entries: RecordedListenEntry[], limit: number) {
    const allSongs = await this.ctx.catalogRepo.listSongs();
    const visibleSongs = allSongs.filter((s) => !s.isHidden);
    const songDtos = await this.ctx.catalogService.toSongDtos(visibleSongs);
    const songById = new Map(songDtos.map((s) => [s.id, s]));
    const songByKey = new Map(
      songDtos.map((s) => [`${normalizeSearchText(s.artist)}::${normalizeSearchText(s.title)}`, s]),
    );

    const trackMap = new Map<
      string,
      {
        title: string;
        artist: string;
        album: string | null;
        songId: number | null;
        artworkUrl: string | null;
        plays: number;
        totalSeconds: number;
        lastPlayedAt: string;
      }
    >();
    const artistMap = new Map<string, { artist: string; plays: number; totalSeconds: number }>();
    const genreMap = new Map<string, { genre: string; plays: number; totalSeconds: number }>();
    const byDayMap = new Map<string, { date: string; plays: number; totalSeconds: number }>();

    let totalListeningSeconds = 0;

    for (const entry of entries) {
      totalListeningSeconds += entry.durationSeconds || 0;
      const localMatch =
        (entry.songId ? songById.get(entry.songId) : undefined) ??
        songByKey.get(`${normalizeSearchText(entry.artist)}::${normalizeSearchText(entry.title)}`);

      const trackKey = `${normalizeSearchText(entry.artist)}::${normalizeSearchText(entry.title)}`;
      const existingTrack = trackMap.get(trackKey);
      if (existingTrack) {
        existingTrack.plays += 1;
        existingTrack.totalSeconds += entry.durationSeconds || 0;
        if (entry.playedAt > existingTrack.lastPlayedAt) existingTrack.lastPlayedAt = entry.playedAt;
      } else {
        trackMap.set(trackKey, {
          title: entry.title,
          artist: entry.artist,
          album: entry.album ?? localMatch?.album ?? null,
          songId: localMatch?.id ?? entry.songId ?? null,
          artworkUrl: localMatch?.artworkUrl ?? null,
          plays: 1,
          totalSeconds: entry.durationSeconds || 0,
          lastPlayedAt: entry.playedAt,
        });
      }

      const artistKey = normalizeSearchText(entry.artist) || entry.artist.toLowerCase();
      const existingArtist = artistMap.get(artistKey);
      if (existingArtist) {
        existingArtist.plays += 1;
        existingArtist.totalSeconds += entry.durationSeconds || 0;
      } else {
        artistMap.set(artistKey, {
          artist: entry.artist,
          plays: 1,
          totalSeconds: entry.durationSeconds || 0,
        });
      }

      const resolvedGenre = entry.genre || localMatch?.genre || null;
      if (resolvedGenre) {
        const gKey = resolvedGenre.trim().toLowerCase();
        const existingGenre = genreMap.get(gKey);
        if (existingGenre) {
          existingGenre.plays += 1;
          existingGenre.totalSeconds += entry.durationSeconds || 0;
        } else {
          genreMap.set(gKey, {
            genre: resolvedGenre.trim(),
            plays: 1,
            totalSeconds: entry.durationSeconds || 0,
          });
        }
      }

      const dayKey = entry.playedAt.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
        const existingDay = byDayMap.get(dayKey);
        if (existingDay) {
          existingDay.plays += 1;
          existingDay.totalSeconds += entry.durationSeconds || 0;
        } else {
          byDayMap.set(dayKey, {
            date: dayKey,
            plays: 1,
            totalSeconds: entry.durationSeconds || 0,
          });
        }
      }
    }

    const topTracks = [...trackMap.values()]
      .sort((a, b) => b.plays - a.plays || b.totalSeconds - a.totalSeconds)
      .slice(0, limit);
    const topArtists = [...artistMap.values()]
      .sort((a, b) => b.plays - a.plays || b.totalSeconds - a.totalSeconds)
      .slice(0, limit);
    const topGenres = [...genreMap.values()]
      .sort((a, b) => b.plays - a.plays || b.totalSeconds - a.totalSeconds)
      .slice(0, limit);
    const byDay = [...byDayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

    return {
      totalPlays: entries.length,
      totalListeningSeconds,
      uniqueArtists: artistMap.size,
      uniqueTracks: trackMap.size,
      activeDays: byDay.length,
      topTracks,
      topArtists,
      topGenres,
      byDay,
    };
  }

  @Post('stats/listens')
  async recordListen(@Req() req: Request, @Body() body: unknown) {
    const user = await requireUser(this.ctx, req);
    const input = RecordListenSchema.parse(body);
    const entryId = input.playId?.trim() || crypto.randomUUID();
    const playedAtDate = input.playedAt ? new Date(input.playedAt) : new Date();

    if (typeof this.ctx.catalogRepo.recordListenEvent === 'function') {
      const result = await this.ctx.catalogRepo.recordListenEvent({
        id: entryId,
        userId: user.sub,
        songId: input.songId ?? null,
        title: input.title,
        artist: input.artist,
        album: input.album ?? null,
        genre: input.genre ?? null,
        durationSeconds: input.durationSeconds ?? 0,
        playedAt: playedAtDate,
      });
      return {
        ok: true,
        duplicate: result.duplicate,
        entry: {
          id: result.entry.id,
          songId: result.entry.songId,
          title: result.entry.title,
          artist: result.entry.artist,
          album: result.entry.album,
          genre: result.entry.genre,
          durationSeconds: result.entry.durationSeconds,
          playedAt: result.entry.playedAt.toISOString(),
        },
        totalRecorded: result.totalRecorded,
      };
    }

    return {
      ok: true,
      duplicate: false,
      entry: {
        id: entryId,
        songId: input.songId ?? null,
        title: input.title,
        artist: input.artist,
        album: input.album ?? null,
        genre: input.genre ?? null,
        durationSeconds: input.durationSeconds ?? 0,
        playedAt: playedAtDate.toISOString(),
      },
      totalRecorded: 0,
    };
  }

  @Delete('stats/listens')
  @HttpCode(200)
  async clearListens(@Req() req: Request) {
    const user = await requireUser(this.ctx, req);
    const cleared =
      typeof this.ctx.catalogRepo.clearListenEvents === 'function'
        ? await this.ctx.catalogRepo.clearListenEvents(user.sub)
        : 0;
    return { ok: true, cleared };
  }

  @Get('stats')
  async getStats(
    @Req() req: Request,
    @Query('days') daysRaw?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const parsedDays = daysRaw ? Number.parseInt(daysRaw, 10) : undefined;
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 10;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 50)) : 10;

    const since =
      Number.isFinite(parsedDays) && parsedDays! > 0
        ? new Date(Date.now() - parsedDays! * 24 * 60 * 60 * 1000)
        : undefined;
    const entries = await this.readListenHistory(user.sub, since ? { since } : undefined);

    const aggregates = await this.buildListenAggregates(entries, limit);
    const recentListens = [...entries]
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
      .slice(0, limit);

    return {
      days: Number.isFinite(parsedDays) && parsedDays! > 0 ? parsedDays : null,
      ...aggregates,
      recentListens,
    };
  }

  @Get('stats/year')
  async getYearInReview(
    @Req() req: Request,
    @Query('year') yearRaw?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const user = await requireUser(this.ctx, req);
    const currentYear = new Date().getUTCFullYear();
    const parsedYear = yearRaw ? Number.parseInt(yearRaw, 10) : currentYear;
    const year =
      Number.isFinite(parsedYear) && parsedYear >= 1970 && parsedYear <= currentYear + 1
        ? parsedYear
        : currentYear;
    const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : 10;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 50)) : 10;

    const since = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
    const until = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0, 0));
    const entries = await this.readListenHistory(user.sub, { since, until });
    const aggregates = await this.buildListenAggregates(entries, limit);

    const monthCounts = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      plays: 0,
      totalSeconds: 0,
    }));
    for (const entry of entries) {
      const month = new Date(entry.playedAt).getUTCMonth() + 1;
      if (month >= 1 && month <= 12) {
        monthCounts[month - 1].plays += 1;
        monthCounts[month - 1].totalSeconds += entry.durationSeconds || 0;
      }
    }
    const topMonth = [...monthCounts].sort((a, b) => b.plays - a.plays)[0] ?? null;

    return {
      year,
      ...aggregates,
      topMonth: topMonth && topMonth.plays > 0 ? topMonth : null,
      byMonth: monthCounts,
    };
  }
}
