import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import { getYtDlpYouTubeExtractorArgs } from './download-processor.js';
import {
  YouTubeMusicClient,
  parseYouTubeMusicSearchResponse,
  type CatalogRepositoryPort,
} from '@yimsta/domain';

export const YIMZO_MUSIC_VIDEO_QUEUE = 'yimzo-music-video';
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PREVIEW_MAX_BYTES = 512 * 1024 * 1024;
const PREVIEW_FORMAT = 'bv*[height<=480][ext=mp4]+ba[ext=m4a]/b[height<=480][ext=mp4]/best[height<=480]';
const SAVED_FORMAT = 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/best[height<=1080]';

type MusicVideoJobData =
  | { videoId: string; durationSeconds?: number; kind: 'preview' }
  | { videoId: string; songId: number; kind: 'save' }
  | { songId: number; kind: 'auto-match' };

export interface YimzoMusicVideoWorkerOptions {
  connection: Redis;
  ytdlpPath: string;
  cookiesFile?: string;
  cacheDir: string;
  catalogRepo: CatalogRepositoryPort;
  logger: { warn: (obj: unknown, msg: string) => void; info?: (obj: unknown, msg: string) => void };
  concurrency?: number;
}

export function validYimzoMusicVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID_RE.test(value);
}

function runYtDlp(
  binary: string,
  args: string[],
  timeoutMs = 20 * 60 * 1000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 3_000).unref?.();
      finish(new Error('yt-dlp music video job timed out'));
    }, timeoutMs);
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < 32_000) stderr += String(chunk);
    });
    child.once('error', (error) => finish(error));
    child.once('close', (code) => {
      if (code === 0) finish();
      else finish(new Error(`yt-dlp exited with code ${String(code)}: ${stderr.slice(-4_000)}`));
    });
  });
}

async function outputFileFor(base: string): Promise<string> {
  const directory = path.dirname(base);
  const prefix = path.basename(base).replace(/\.%(ext)s$/, '');
  const names = await fs.readdir(directory);
  const match = names.find((name) => name.startsWith(prefix + '.') && !name.endsWith('.part'));
  if (!match) throw new Error('yt-dlp completed without producing a video file');
  const result = path.join(directory, match);
  const stat = await fs.stat(result);
  if (!stat.isFile() || stat.size <= 0) throw new Error('Downloaded music video is empty');
  return result;
}

async function trimPreviewCache(directory: string): Promise<void> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const files: Array<{ file: string; size: number; modified: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.mp4')) continue;
    const file = path.join(directory, entry.name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat) files.push({ file, size: stat.size, modified: stat.mtimeMs });
  }
  let total = files.reduce((sum, file) => sum + file.size, 0);
  for (const file of files.sort((a, b) => a.modified - b.modified)) {
    if (total <= PREVIEW_MAX_BYTES) break;
    await fs.rm(file.file, { force: true }).catch(() => {});
    total -= file.size;
  }
}

function normalized(value: unknown): string {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function chooseOfficialVideo(
  candidates: ReturnType<typeof parseYouTubeMusicSearchResponse>,
  title: string,
  artist: string,
  duration: number,
): string | null {
  const wantedTitle = normalized(title);
  const wantedArtist = normalized(artist);
  const excluded = /\b(live|lyrics?|letra|cover|karaoke|reaction|remix|instrumental|slowed|sped[ -]?up|nightcore|audio|visuali[sz]er|tutorial|teaser|trailer|shorts?|acoustic|performance|session)\b/i;
  const ranked = candidates.flatMap((candidate) => {
    if (!validYimzoMusicVideoId(candidate.videoId)) return [];
    const candidateTitle = normalized(candidate.title);
    const candidateArtists = (candidate.artists ?? []).map((item) => normalized(item.name));
    if (!candidateTitle || !candidateArtists.some((name) => name === wantedArtist || name.includes(wantedArtist) || wantedArtist.includes(name))) return [];
    if (excluded.test(candidate.title) && !excluded.test(title)) return [];
    if (!(candidateTitle === wantedTitle || candidateTitle.startsWith(wantedTitle + ' ') || wantedTitle.startsWith(candidateTitle + ' '))) return [];
    const difference = candidate.durationSeconds && duration ? Math.abs(candidate.durationSeconds - duration) : 0;
    if (difference > 45) return [];
    return [{ id: candidate.videoId, official: candidate.videoType === 'MUSIC_VIDEO_TYPE_OMV', difference }];
  });
  ranked.sort((a, b) => Number(b.official) - Number(a.official) || a.difference - b.difference);
  return ranked[0]?.id ?? null;
}

export function createYimzoMusicVideoWorker(options: YimzoMusicVideoWorkerOptions): Worker {
  const youtubeMusic = new YouTubeMusicClient();
  const previewDirectory = path.join(options.cacheDir, 'yimzo-music-video-preview');

  const saveVideo = async (songId: number, videoId: string): Promise<string> => {
    if (!validYimzoMusicVideoId(videoId)) throw new Error('Invalid YouTube video id');
    const song = await options.catalogRepo.findSongById(songId);
    if (!song || song.isHidden || !song.mainAudioPath) throw new Error('Song is not available in the library');
    const library = await options.catalogRepo.findLibraryById(song.libraryId);
    if (!library) throw new Error('Song library is not available');
    const root = await fs.realpath(library.path);
    const audio = await fs.realpath(song.mainAudioPath);
    const relative = path.relative(root, audio);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Song audio path is outside its registered library');
    const directory = path.dirname(audio);
    const stem = path.basename(audio, path.extname(audio));
    const target = path.join(directory, stem + '-video.mp4');
    const temporaryBase = path.join(directory, `.yimzo-video-${randomUUID()}.%(ext)s`);
    const cookieArgs = options.cookiesFile && await fs.access(options.cookiesFile).then(() => true).catch(() => false)
      ? ['--cookies', options.cookiesFile]
      : [];
    await runYtDlp(options.ytdlpPath, [
      ...getYtDlpYouTubeExtractorArgs(),
      ...cookieArgs,
      '--js-runtimes', 'node', '--remote-components', 'ejs:github',
      '--no-warnings', '--no-playlist', '--no-progress',
      '--format', SAVED_FORMAT, '--merge-output-format', 'mp4',
      '--output', temporaryBase,
      `https://www.youtube.com/watch?v=${videoId}`,
    ]);
    const downloaded = await outputFileFor(temporaryBase);
    const previous: Array<{ original: string; backup: string }> = [];
    try {
      for (const extension of ['.mp4', '.mkv', '.webm', '.mov']) {
        const original = path.join(directory, stem + '-video' + extension);
        if (!(await fs.stat(original).then((stat) => stat.isFile()).catch(() => false))) continue;
        const backup = original + '.yimzo-backup-' + randomUUID();
        await fs.rename(original, backup);
        previous.push({ original, backup });
      }
      await fs.rename(downloaded, target);
      await Promise.all(previous.map(({ backup }) => fs.rm(backup, { force: true })));
    } catch (error) {
      await fs.rm(target, { force: true }).catch(() => {});
      for (const item of previous.reverse()) {
        await fs.rename(item.backup, item.original).catch(() => {});
      }
      throw error;
    } finally {
      await fs.rm(downloaded, { force: true }).catch(() => {});
    }
    return target;
  };

  const processJob = async (job: Job<MusicVideoJobData>) => {
    const data = job.data;
    if (data.kind === 'preview') {
      if (!validYimzoMusicVideoId(data.videoId)) throw new Error('Invalid YouTube video id');
      await fs.mkdir(previewDirectory, { recursive: true });
      const target = path.join(previewDirectory, data.videoId + '.mp4');
      if ((await fs.stat(target).catch(() => null))?.size) return { file: target, cached: true };
      const temporaryBase = path.join(previewDirectory, `.preview-${data.videoId}-${randomUUID()}.%(ext)s`);
      const cookieArgs = options.cookiesFile && await fs.access(options.cookiesFile).then(() => true).catch(() => false)
        ? ['--cookies', options.cookiesFile]
        : [];
      await runYtDlp(options.ytdlpPath, [
        ...getYtDlpYouTubeExtractorArgs(),
        ...cookieArgs,
        '--js-runtimes', 'node', '--remote-components', 'ejs:github',
        '--no-warnings', '--no-playlist', '--no-progress',
        '--download-sections', '*0-30', '--force-keyframes-at-cuts',
        '--format', PREVIEW_FORMAT, '--merge-output-format', 'mp4',
        '--output', temporaryBase,
        `https://www.youtube.com/watch?v=${data.videoId}`,
      ], 8 * 60 * 1000);
      const downloaded = await outputFileFor(temporaryBase);
      await fs.rename(downloaded, target);
      await trimPreviewCache(previewDirectory);
      return { file: target, cached: false };
    }

    if (data.kind === 'save') {
      return { file: await saveVideo(data.songId, data.videoId), songId: data.songId, videoId: data.videoId };
    }

    const song = await options.catalogRepo.findSongById(data.songId);
    if (!song || song.isHidden || !song.mainAudioPath) return { skipped: true, reason: 'song-unavailable' };
    const library = await options.catalogRepo.findLibraryById(song.libraryId);
    if (!library) return { skipped: true, reason: 'library-unavailable' };
    const videoStem = path.join(path.dirname(song.mainAudioPath), path.basename(song.mainAudioPath, path.extname(song.mainAudioPath)) + '-video');
    let hasExistingVideo = false;
    for (const extension of ['.mp4', '.mkv', '.webm', '.mov']) {
      if (await fs.stat(videoStem + extension).then((stat) => stat.isFile()).catch(() => false)) {
        hasExistingVideo = true;
        break;
      }
    }
    if (hasExistingVideo) return { skipped: true, reason: 'already-saved' };
    const artistRows = await options.catalogRepo.getSongArtists(song.id);
    const primaryArtist = artistRows.find((artist) => artist.id === song.artistId) ?? artistRows[0];
    if (!primaryArtist?.name) return { skipped: true, reason: 'artist-unavailable' };
    const query = [primaryArtist.name, song.title].filter(Boolean).join(' - ');
    const response = await youtubeMusic.search(query, { filter: 'videos', limit: 30 });
    const chosen = chooseOfficialVideo(parseYouTubeMusicSearchResponse(response, 'videos'), song.title, primaryArtist.name, song.duration);
    if (!chosen) return { skipped: true, reason: 'no-confident-match' };
    return { file: await saveVideo(song.id, chosen), songId: song.id, videoId: chosen, automatic: true };
  };

  const worker = new Worker<MusicVideoJobData>(YIMZO_MUSIC_VIDEO_QUEUE, processJob, {
    connection: options.connection,
    concurrency: options.concurrency ?? 1,
  });
  worker.on('error', (error) => {
    options.logger.warn({ error }, 'Yimzo music video worker error');
  });
  worker.on('failed', (job, error) => {
    options.logger.warn({ jobId: job?.id, error }, 'Yimzo music video job failed');
  });
  worker.on('completed', (job) => {
    options.logger.info?.({ jobId: job.id, kind: job.data.kind }, 'Yimzo music video job completed');
  });
  return worker;
}
