import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { SongFilterQuerySchema } from '@yimsta/contracts';
import { YouTubeMusicClient, parseYouTubeMusicSearchResponse } from '@yimsta/domain';
import { requireUser } from '../runtime/auth-guards.js';
import { YIMSTA_CONTEXT, type YimstaContext } from '../runtime/yimsta-context.js';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

function normalizeMatchText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
    .trim()
    .replace(/\\s+/g, ' ');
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
      return { song, score: (localTitle === wantedTitle ? 4 : 2) + (artistMatch ? 3 : 0) - durationDifference / 60 };
    })
    .filter((entry): entry is { song: (typeof songs)[number]; score: number } => Boolean(entry))
    .sort((left, right) => right.score - left.score);

  if (!ranked.length || (ranked.length > 1 && ranked[0].score === ranked[1].score)) return null;
  return ranked[0].song;
}

@Controller('api/music-video')
export class YimzoMusicVideoController {
  private readonly youtubeMusic = new YouTubeMusicClient();

  constructor(@Inject(YIMSTA_CONTEXT) private readonly ctx: YimstaContext) {}

  private assertYimzoHost(req: Request): void {
    const expectedHost = new URL(this.ctx.config.appUrls.yimzo).host.toLowerCase();
    const requestHost = String(req.get('host') ?? req.hostname).toLowerCase();
    if (requestHost !== expectedHost) {
      throw new NotFoundException();
    }
  }

  @Get('search')
  async search(@Req() req: Request, @Query('q') rawQuery?: string, @Query('limit') rawLimit?: string) {
    this.assertYimzoHost(req);
    const user = await requireUser(this.ctx, req);
    const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
    if (query.length < 2 || query.length > 200) {
      throw new BadRequestException('q must contain between 2 and 200 characters');
    }
    const parsedLimit = rawLimit === undefined ? 12 : Number(rawLimit);
    if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 30) {
      throw new BadRequestException('limit must be between 1 and 30');
    }

    const [response, localPage] = await Promise.all([
      this.youtubeMusic.search(query, { filter: 'videos', limit: parsedLimit }),
      this.ctx.catalogService.querySongs(SongFilterQuerySchema.parse({ query }), user.sub),
    ]);
    const songs = (localPage.items ?? []).map((song) => ({
      id: song.id,
      title: song.title,
      artist: song.artist,
      duration: song.duration,
    }));
    const rows = parseYouTubeMusicSearchResponse(response, 'videos');
    const seen = new Set<string>();
    const videos = rows
      .filter((row) => typeof row.videoId === 'string' && VIDEO_ID_PATTERN.test(row.videoId))
      .filter((row) => {
        if (seen.has(row.videoId!)) return false;
        seen.add(row.videoId!);
        return true;
      })
      .slice(0, parsedLimit)
      .map((row) => {
        const artists = (row.artists ?? []).map((artist) => artist.name).filter(Boolean);
        const matchedSong = bestLocalSong(row.title, artists, row.durationSeconds ?? null, songs);
        return {
          videoId: row.videoId!,
          title: row.title,
          artists,
          duration: row.duration ?? null,
          durationSeconds: row.durationSeconds ?? null,
          thumbnailUrl: row.thumbnails.at(-1)?.url ?? row.thumbnails[0]?.url ?? null,
          videoType: row.videoType ?? null,
          isAvailable: row.isAvailable !== false,
          matchedSong: matchedSong ? {
            id: matchedSong.id,
            title: matchedSong.title,
            artist: matchedSong.artist,
            duration: matchedSong.duration,
          } : null,
          saved: false,
        };
      });

    return { videos, query, provider: 'youtube_music' };
  }
}
