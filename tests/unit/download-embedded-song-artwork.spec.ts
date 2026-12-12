process.env.NODE_ENV = 'test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '@yimsta/config';
import { InMemoryYimstaStore } from '@yimsta/db';
import {
  CatalogService,
  InMemoryCatalogRepository,
  InMemoryMediaAssetRepository,
  InMemoryPipelineRepository,
  LyricsService,
  MediaAssetStorage,
  PipelineService,
  readMp3Metadata,
  writeMp3Tags,
} from '@yimsta/domain';
import { AudioEngineClient } from '../../apps/worker/src/audio-engine-client.js';
import {
  TrackPipelineProcessor,
  readEmbeddedSongArtwork,
  verifyEmbeddedSongArtwork,
} from '../../apps/worker/src/download-processor.js';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-download-art-'));
  tempDirs.push(dir);
  return dir;
}

async function createAudioFile(dir: string, filename: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const audioPath = path.join(dir, filename);
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-codec:a', 'libmp3lame', '-q:a', '9', audioPath,
  ]);
  return audioPath;
}

async function createCover(dir: string, ext: 'png' | 'jpg' | 'webp' = 'png'): Promise<Buffer> {
  const coverPath = path.join(dir, `cover.${ext}`);
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=magenta:s=64x64',
    '-frames:v', '1', coverPath,
  ]);
  return fs.readFile(coverPath);
}

async function createPipelineHarness(dir: string, options?: {
  requireEmbeddedArtwork?: boolean;
  fetchFn?: typeof fetch;
  fetchArtworkFn?: (url: string) => Promise<{ buffer: Buffer; mime?: string } | null>;
  downloadAudioImpl?: (targetAudioPath: string) => Promise<void>;
}) {
  const libDir = path.join(dir, 'library');
  const mediaRoot = path.join(dir, 'media');
  const stagingRoot = path.join(dir, 'staging');
  const downloadsDir = path.join(dir, 'downloads');
  const artworkDir = path.join(dir, 'artwork');
  const cacheDir = path.join(dir, 'cache');
  await Promise.all([
    fs.mkdir(libDir, { recursive: true }),
    fs.mkdir(mediaRoot, { recursive: true }),
    fs.mkdir(stagingRoot, { recursive: true }),
    fs.mkdir(downloadsDir, { recursive: true }),
    fs.mkdir(artworkDir, { recursive: true }),
    fs.mkdir(cacheDir, { recursive: true }),
  ]);

  const store = new InMemoryYimstaStore();
  store.data.settings.set('downloader', {
    autoSeparateInstrumental: true,
    autoFetchLyrics: false,
    audioBitrateKbps: 320,
    preferInstrumentalOnReady: true,
  });

  const catalogRepo = new InMemoryCatalogRepository(store);
  const mediaRepo = new InMemoryMediaAssetRepository(store);
  const pipelineRepo = new InMemoryPipelineRepository(store);
  const catalogService = new CatalogService(catalogRepo, artworkDir);
  const mediaStorage = new MediaAssetStorage(mediaRoot, stagingRoot, mediaRepo);
  const library = await catalogRepo.createLibrary('Artwork Pipeline Test', libDir);
  const pipelineService = new PipelineService(
    pipelineRepo,
    { resolveQuery: async () => [] },
    { enqueueDownloadTrack: async () => {}, enqueueReplacement: async () => {} },
  );

  const audioEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input, init) => {
    const url = String(input);
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
    }
    if (url.endsWith('/separate')) {
      const body = JSON.parse(String(init?.body || '{}')) as {
        output_instrumental_path: string;
        output_vocal_path?: string;
        artwork_path?: string;
      };
      const outPath = body.output_instrumental_path;
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await createAudioFile(path.dirname(outPath), path.basename(outPath));
      if (body.output_vocal_path) {
        await fs.mkdir(path.dirname(body.output_vocal_path), { recursive: true });
        await createAudioFile(path.dirname(body.output_vocal_path), path.basename(body.output_vocal_path));
      }
      return new Response(
        JSON.stringify({
          ok: true,
          instrumental_mp3_path: outPath,
          ...(body.output_vocal_path ? { vocal_mp3_path: body.output_vocal_path } : {}),
        }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 404 });
  });

  const processor = new TrackPipelineProcessor({
    pipelineRepo,
    catalogRepo,
    catalogService,
    mediaStorage,
    lyricsService: new LyricsService([], path.join(dir, 'mxm.txt')),
    audioEngine,
    executor: {
      async downloadAudio({ targetAudioPath }) {
        if (options?.downloadAudioImpl) {
          await options.downloadAudioImpl(targetAudioPath);
          return;
        }
        await createAudioFile(path.dirname(targetAudioPath), path.basename(targetAudioPath));
      },
    },
    downloadsDir,
    defaultLibraryId: library.id,
    logger: createLogger({ service: 'download-art-test', level: 'error' }),
    cacheDir,
    previewMode: false,
    requireEmbeddedArtwork: options?.requireEmbeddedArtwork ?? true,
    fetchFn: options?.fetchFn ?? (async () => new Response('{}', { status: 404 })),
    fetchArtworkFn: options?.fetchArtworkFn ?? (async () => null),
    separationQueue: {
      async separate(params) {
        const res = await audioEngine.separateInstrumental({
          inputPath: params.inputPath,
          outputInstrumentalPath: params.outputInstrumentalPath,
          outputVocalPath: params.outputVocalPath,
          requestId: params.requestId,
          title: params.title,
          artist: params.artist,
          album: params.album,
          albumArtist: params.albumArtist,
          track: params.track,
          disc: params.disc,
          date: params.date,
          genre: params.genre,
          isrc: params.isrc,
          artworkPath: params.artworkPath,
          bitrate: params.bitrate,
          signal: params.signal,
        });
        return res.ok ? (res.instrumental_mp3_path ?? null) : null;
      },
      enqueueSongSeparation: async () => {},
    },
  });

  return {
    libDir,
    artworkDir,
    catalogRepo,
    pipelineRepo,
    mediaStorage,
    library,
    pipelineService,
    processor,
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('download pipeline embedded song artwork', () => {
  it('extracts the existing front cover from the downloaded MP3', async () => {
    const dir = await createTempDir();
    const audioPath = await createAudioFile(dir, 'download.mp3');
    const expected = await createCover(dir);

    await writeMp3Tags(audioPath, {
      title: 'Embedded Artwork Regression',
      artist: 'Test Artist',
      artworkBuffer: expected,
      artworkMime: 'image/png',
      variant: 'original',
    });

    const extracted = await readEmbeddedSongArtwork(audioPath);
    expect(extracted).not.toBeNull();
    expect(extracted?.mime).toBe('image/png');
    expect(extracted?.buffer.equals(expected)).toBe(true);
    await verifyEmbeddedSongArtwork(audioPath, { buffer: expected, mime: 'image/png' });
  });

  it('prefers canonical song artwork over a different valid cover embedded by yt-dlp', async () => {
    const dir = await createTempDir();
    const embeddedVideoThumbnail = await createCover(dir, 'png');
    const canonicalSongArtwork = await createCover(dir, 'jpg');
    const canonicalArtworkUrl = 'https://i.scdn.co/image/canonical-song-cover';

    const h = await createPipelineHarness(dir, {
      requireEmbeddedArtwork: true,
      downloadAudioImpl: async (targetPath) => {
        await createAudioFile(path.dirname(targetPath), path.basename(targetPath));
        await writeMp3Tags(targetPath, {
          title: 'Canonical Artwork Priority',
          artist: 'Test Artist',
          artworkBuffer: embeddedVideoThumbnail,
          artworkMime: 'image/png',
          variant: 'original',
        });
      },
      fetchArtworkFn: async (url) => url === canonicalArtworkUrl
        ? { buffer: canonicalSongArtwork, mime: 'image/jpeg' }
        : null,
    });

    const created = await h.pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: h.library.id,
      request: {
        urlOrQuery: 'Test Artist Canonical Artwork Priority',
        tracks: [{
          title: 'Canonical Artwork Priority',
          artist: 'Test Artist',
          artists: ['Test Artist'],
          artworkUrl: canonicalArtworkUrl,
          duration: 180,
        }],
      },
    });
    await h.processor.processTrackJob(created.tracks[0].id);

    const state = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(state?.tracks[0].status).toBe('ready');
    const seededSong = (await h.catalogRepo.listSongs())[0]!;
    await h.processor.processSongSeparationJob({ songId: seededSong.id });
    const song = (await h.catalogRepo.findSongById(seededSong.id))!;
    await verifyEmbeddedSongArtwork(song.mainAudioPath!, {
      buffer: canonicalSongArtwork,
      mime: 'image/jpeg',
    });
    await verifyEmbeddedSongArtwork(song.instrumentalAudioPath!, {
      buffer: canonicalSongArtwork,
      mime: 'image/jpeg',
    });
    await verifyEmbeddedSongArtwork(song.vocalAudioPath!, {
      buffer: canonicalSongArtwork,
      mime: 'image/jpeg',
    });
    const original = await readMp3Metadata(song.mainAudioPath!);
    expect(original.frontCover?.data.equals(embeddedVideoThumbnail)).toBe(false);
  });

  it('returns null when the downloaded MP3 has no embedded cover or rejects corrupt APIC buffers', async () => {
    const dir = await createTempDir();
    const audioPath = await createAudioFile(dir, 'no-cover.mp3');
    expect(await readEmbeddedSongArtwork(audioPath)).toBeNull();
    await expect(verifyEmbeddedSongArtwork(audioPath)).rejects.toThrow('MP3_ARTWORK_MISSING');

    await expect(
      writeMp3Tags(audioPath, {
        title: 'Corrupt Cover',
        artist: 'Test Artist',
        artworkBuffer: Buffer.from('not-an-image'),
        artworkMime: 'image/jpeg',
        variant: 'original',
      }),
    ).rejects.toThrow('INVALID_ARTWORK_IMAGE');
  });

  it('embeds and verifies the same correct cover in original and instrumental MP3s (including WebP covers)', async () => {
    const dir = await createTempDir();
    const source = await createAudioFile(dir, 'source.mp3');
    const expected = await createCover(dir, 'png');
    const originalPath = path.join(dir, 'original.mp3');
    const instrumentalPath = path.join(dir, 'instrumental.mp3');
    await fs.copyFile(source, originalPath);
    await fs.copyFile(source, instrumentalPath);

    const payload = {
      title: 'Artwork Parity Regression',
      artist: 'Test Artist',
      artworkBuffer: expected,
      artworkMime: 'image/png',
    };
    await writeMp3Tags(originalPath, { ...payload, variant: 'original' });
    await writeMp3Tags(instrumentalPath, { ...payload, variant: 'instrumental', lyricsText: null });

    await verifyEmbeddedSongArtwork(originalPath, { buffer: expected, mime: 'image/png' });
    await verifyEmbeddedSongArtwork(instrumentalPath, { buffer: expected, mime: 'image/png' });

    const original = await readMp3Metadata(originalPath);
    const instrumental = await readMp3Metadata(instrumentalPath);
    expect(original.frontCover?.data.equals(expected)).toBe(true);
    expect(instrumental.frontCover?.data.equals(expected)).toBe(true);
    expect(instrumental.frontCover?.data.equals(original.frontCover?.data ?? Buffer.alloc(0))).toBe(true);

    // WebP covers convert cleanly to MJPEG APIC frames and pass decodable verification
    const webpCover = await createCover(dir, 'webp');
    const webpMp3 = path.join(dir, 'webp-cover.mp3');
    await fs.copyFile(source, webpMp3);
    await writeMp3Tags(webpMp3, {
      title: 'WebP Artwork',
      artist: 'Test Artist',
      artworkBuffer: webpCover,
      artworkMime: 'image/webp',
      variant: 'original',
    });
    await verifyEmbeddedSongArtwork(webpMp3, { buffer: webpCover, mime: 'image/webp' });
  });

  it('recovers and embeds fallback artwork when available while allowing replacement without artwork', async () => {
    const dir = await createTempDir();
    const validCover = await createCover(dir, 'jpg');

    let allowProviderArtwork = false;
    const h = await createPipelineHarness(dir, {
      requireEmbeddedArtwork: true,
      fetchFn: async (input) => {
        if (allowProviderArtwork && String(input).includes('youtube.com/oembed')) {
          return new Response(
            JSON.stringify({ thumbnail_url: 'https://i.ytimg.com/vi/rep12345678/hqdefault.jpg' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      },
      fetchArtworkFn: async (url) => {
        if (allowProviderArtwork && url === 'https://i.ytimg.com/vi/rep12345678/hqdefault.jpg') {
          return { buffer: validCover, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    // Seed an existing song in catalogue that has NO artwork yet
    const seedAudio = await createAudioFile(path.join(h.libDir, 'SZA'), 'SZA - Snooze.mp3');
    const song = await h.catalogRepo.upsertSongFromScan({
      libraryId: h.library.id,
      primaryArtistId: (await h.catalogRepo.getOrCreateArtist('SZA')).id,
      artistIds: [(await h.catalogRepo.getOrCreateArtist('SZA')).id],
      albumId: null,
      title: 'Snooze',
      normalizedTitle: 'snooze',
      audioPath: seedAudio,
      isInstrumental: false,
      duration: 180,
      fileSize: 12000,
      format: 'mp3',
      artworkPath: null,
    });
    await h.mediaStorage.stageAndActivate({
      songId: song.id,
      variant: 'original',
      sourceFilePath: seedAudio,
    });

    // 1. Missing optional artwork does not block a valid replacement audio file
    const blockedJob = await h.pipelineService.scheduleReplacement(song.id, {
      youtubeUrl: 'https://www.youtube.com/watch?v=rep12345678',
      reSeparateInstrumental: true,
      refetchLyrics: false,
    });
    await h.processor.processReplaceAudioJob(blockedJob.id);
    const blockedAfter = await h.pipelineRepo.findReplacementJob(blockedJob.id);
    expect(blockedAfter?.status).toBe('completed');
    expect(blockedAfter?.error).toBeNull();

    // 2. Replace-audio with provider artwork succeeds and embeds cover in BOTH original and instrumental MP3s
    allowProviderArtwork = true;
    const okAudioJob = await h.pipelineService.scheduleReplacement(song.id, {
      youtubeUrl: 'https://www.youtube.com/watch?v=rep12345678',
      reSeparateInstrumental: true,
      refetchLyrics: false,
    });
    await h.processor.processReplaceAudioJob(okAudioJob.id);
    expect((await h.pipelineRepo.findReplacementJob(okAudioJob.id))?.status).toBe('completed');

    const songAfterAudioRep = (await h.catalogRepo.findSongById(song.id))!;
    expect(songAfterAudioRep.artworkPath).toMatch(/\.jpg$/);
    await verifyEmbeddedSongArtwork(songAfterAudioRep.mainAudioPath!, { buffer: validCover, mime: 'image/jpeg' });
    await verifyEmbeddedSongArtwork(songAfterAudioRep.instrumentalAudioPath!, { buffer: validCover, mime: 'image/jpeg' });

    // 3. Replace-instrumental preserves/re-embeds verified cover on newly generated instrumental MP3
    const okInstJob = await h.pipelineService.scheduleInstrumentalReplacement(song.id, {
      refetchLyrics: false,
    });
    await h.processor.processReplaceInstrumentalJob(okInstJob.id);
    expect((await h.pipelineRepo.findReplacementJob(okInstJob.id))?.status).toBe('completed');

    const songAfterInstRep = (await h.catalogRepo.findSongById(song.id))!;
    await verifyEmbeddedSongArtwork(songAfterInstRep.instrumentalAudioPath!, {
      buffer: validCover,
      mime: 'image/jpeg',
    });
  });

  it('keeps verified catalogue artwork ahead of an unrelated embedded replacement thumbnail', async () => {
    const dir = await createTempDir();
    const catalogArtwork = await createCover(dir, 'jpg');
    const wrongEmbeddedThumbnail = await createCover(dir, 'png');

    const h = await createPipelineHarness(dir, {
      requireEmbeddedArtwork: true,
      downloadAudioImpl: async (targetPath) => {
        await createAudioFile(path.dirname(targetPath), path.basename(targetPath));
        await writeMp3Tags(targetPath, {
          title: 'Snooze',
          artist: 'SZA',
          artworkBuffer: wrongEmbeddedThumbnail,
          artworkMime: 'image/png',
          variant: 'original',
        });
      },
      fetchArtworkFn: async () => null,
    });

    const catalogArtworkPath = path.join(h.artworkDir, 'verified-snooze-cover.jpg');
    await fs.writeFile(catalogArtworkPath, catalogArtwork);
    const seedAudio = await createAudioFile(path.join(h.libDir, 'SZA'), 'SZA - Snooze.mp3');
    const artist = await h.catalogRepo.getOrCreateArtist('SZA');
    const song = await h.catalogRepo.upsertSongFromScan({
      libraryId: h.library.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title: 'Snooze',
      normalizedTitle: 'snooze',
      audioPath: seedAudio,
      isInstrumental: false,
      duration: 180,
      fileSize: 12000,
      format: 'mp3',
      artworkPath: catalogArtworkPath,
    });
    await h.mediaStorage.stageAndActivate({
      songId: song.id,
      variant: 'original',
      sourceFilePath: seedAudio,
    });

    const job = await h.pipelineService.scheduleReplacement(song.id, {
      youtubeUrl: 'https://www.youtube.com/watch?v=rep12345678',
      reSeparateInstrumental: true,
      refetchLyrics: false,
    });
    await h.processor.processReplaceAudioJob(job.id);
    expect((await h.pipelineRepo.findReplacementJob(job.id))?.status).toBe('completed');

    const updated = (await h.catalogRepo.findSongById(song.id))!;
    await verifyEmbeddedSongArtwork(updated.mainAudioPath!, {
      buffer: catalogArtwork,
      mime: 'image/jpeg',
    });
    await verifyEmbeddedSongArtwork(updated.instrumentalAudioPath!, {
      buffer: catalogArtwork,
      mime: 'image/jpeg',
    });
  });

  it('ignores corrupt embedded APIC frames during processTrackJob and recovers fallback artwork or fails closed', async () => {
    const dir = await createTempDir();
    const validCover = await createCover(dir, 'jpg');

    const injectCorruptApicMp3 = async (targetPath: string) => {
      const cleanMp3 = await createAudioFile(path.dirname(targetPath), `${path.basename(targetPath)}.clean.mp3`);
      const audioBytes = await fs.readFile(cleanMp3);
      await fs.rm(cleanMp3, { force: true });

      const apicBody = Buffer.concat([
        Buffer.from([0x00]),
        Buffer.from('image/jpeg\0', 'ascii'),
        Buffer.from([0x03]),
        Buffer.from([0x00]),
        Buffer.from('corrupt-jpeg-payload-bytes', 'ascii'),
      ]);
      const frameHeader = Buffer.alloc(10);
      frameHeader.write('APIC', 0, 4, 'ascii');
      frameHeader.writeUInt32BE(apicBody.length, 4);
      const tagSize = frameHeader.length + apicBody.length;
      const id3Header = Buffer.from([
        0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
        (tagSize >> 21) & 0x7f,
        (tagSize >> 14) & 0x7f,
        (tagSize >> 7) & 0x7f,
        tagSize & 0x7f,
      ]);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, Buffer.concat([id3Header, frameHeader, apicBody, audioBytes]));
    };

    let provideFallback = true;
    const h = await createPipelineHarness(dir, {
      requireEmbeddedArtwork: true,
      downloadAudioImpl: injectCorruptApicMp3,
      fetchFn: async (input) => {
        if (provideFallback && String(input).includes('itunes.apple.com/search')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  trackName: 'Kill Bill',
                  artistName: 'SZA',
                  artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/art/100x100bb.jpg',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      },
      fetchArtworkFn: async (url) => {
        if (provideFallback && url === 'https://is1-ssl.mzstatic.com/image/thumb/art/600x600bb.jpg') {
          return { buffer: validCover, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const okCreated = await h.pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: h.library.id,
      request: {
        urlOrQuery: 'SZA Kill Bill',
        tracks: [{ title: 'Kill Bill', artist: 'SZA', artists: ['SZA'], duration: 150 }],
      },
    });
    await h.processor.processTrackJob(okCreated.tracks[0].id);
    const okState = await h.pipelineRepo.findDownloadJob(okCreated.job.id);
    expect(okState?.tracks[0].status).toBe('ready');

    const seededOkSong = (await h.catalogRepo.listSongs())[0]!;
    await h.processor.processSongSeparationJob({ songId: seededOkSong.id });
    const okSong = (await h.catalogRepo.findSongById(seededOkSong.id))!;
    await verifyEmbeddedSongArtwork(okSong.mainAudioPath!, { buffer: validCover, mime: 'image/jpeg' });
    await verifyEmbeddedSongArtwork(okSong.instrumentalAudioPath!, { buffer: validCover, mime: 'image/jpeg' });
    await verifyEmbeddedSongArtwork(okSong.vocalAudioPath!, { buffer: validCover, mime: 'image/jpeg' });

    // Without fallback artwork, corrupt APIC is ignored and the original recording remains playable
    provideFallback = false;
    const blockedCreated = await h.pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: h.library.id,
      request: {
        urlOrQuery: 'SZA Saturn',
        tracks: [{ title: 'Saturn', artist: 'SZA', artists: ['SZA'], duration: 180 }],
      },
    });
    await h.processor.processTrackJob(blockedCreated.tracks[0].id);
    const blockedState = await h.pipelineRepo.findDownloadJob(blockedCreated.job.id);
    expect(blockedState?.tracks[0].status).toBe('ready');
    expect(blockedState?.tracks[0].error).toBeNull();
    const songWithoutArtwork = (await h.catalogRepo.listSongs()).find((song) => song.title === 'Saturn');
    expect(songWithoutArtwork?.mainAudioPath).toBeTruthy();
    expect(songWithoutArtwork?.artworkPath).toBeNull();
  });

  it('embeds user-selected alternate artwork passed in Resolve Songs directly into original and instrumental MP3s without search', async () => {
    const dir = await createTempDir();
    const selectedAlternateCover = await createCover(dir, 'jpg');
    const selectedArtworkUrl = 'https://example.com/alternate-cover.jpg';

    const h = await createPipelineHarness(dir, {
      requireEmbeddedArtwork: true,
      fetchArtworkFn: async (url) => {
        if (url === selectedArtworkUrl) {
          return { buffer: selectedAlternateCover, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const created = await h.pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: h.library.id,
      request: {
        tracks: [{
          title: 'Selected Art Song',
          artist: 'Test Artist',
          artworkUrl: selectedArtworkUrl,
          duration: 120,
        }],
      },
    });

    await h.processor.processTrackJob(created.tracks[0].id);
    const state = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(state?.tracks[0].error).toBeNull();
    expect(state?.tracks[0].status).toBe('ready');

    const seededSong = (await h.catalogRepo.listSongs())[0]!;
    await h.processor.processSongSeparationJob({ songId: seededSong.id });
    const song = (await h.catalogRepo.findSongById(seededSong.id))!;
    await verifyEmbeddedSongArtwork(song.mainAudioPath!, { buffer: selectedAlternateCover, mime: 'image/jpeg' });
    await verifyEmbeddedSongArtwork(song.instrumentalAudioPath!, { buffer: selectedAlternateCover, mime: 'image/jpeg' });
    await verifyEmbeddedSongArtwork(song.vocalAudioPath!, { buffer: selectedAlternateCover, mime: 'image/jpeg' });
  });
});


