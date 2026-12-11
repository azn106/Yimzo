process.env.NODE_ENV = 'test';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
} from '@yimsta/domain';
import { AudioEngineClient } from '../../apps/worker/src/audio-engine-client.js';
import { TrackPipelineProcessor } from '../../apps/worker/src/download-processor.js';
import {
  processSeparationWorkerJob,
  reEnqueuePendingSeparations,
} from '../../apps/worker/src/main.js';
import { BullMqSeparationQueue } from '../../apps/worker/src/separation-queue.js';

const execFileAsync = promisify(execFile);

async function makeValidMp3WithCover(dir: string, filename: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const rawAudio = path.join(dir, `${filename}.raw.mp3`);
  const cover = path.join(dir, `${filename}.cover.jpg`);
  const out = path.join(dir, filename);
  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-codec:a',
    'libmp3lame',
    '-q:a',
    '9',
    rawAudio,
  ]);
  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=cyan:s=64x64',
    '-frames:v',
    '1',
    cover,
  ]);
  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-i',
    rawAudio,
    '-i',
    cover,
    '-map',
    '0:a',
    '-map',
    '1:v',
    '-c',
    'copy',
    '-id3v2_version',
    '3',
    out,
  ]);
  await fs.rm(rawAudio, { force: true });
  await fs.rm(cover, { force: true });
  return out;
}

describe('Phase A: Non-Blocking Async Dual-Stem Demucs Separation & Recovery', () => {
  let tmpRoot: string;
  let sampleWithCover: string;

  beforeAll(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-async-dual-stem-'));
    sampleWithCover = await makeValidMp3WithCover(tmpRoot, 'sample.mp3');
  });

  afterAll(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('enqueues separate-song-stems idempotently without blocking and processes dual stems in worker', async () => {
    const existingJobs = new Map<string, { id: string; state: string; remove: ReturnType<typeof vi.fn> }>();
    const addSpy = vi.fn(async (_name: string, _data: any, opts: { jobId: string }) => {
      const entry = { id: opts.jobId, state: 'waiting', remove: vi.fn(async () => { existingJobs.delete(opts.jobId); }) };
      existingJobs.set(opts.jobId, entry);
      return {
        ...entry,
        getState: async () => entry.state,
      };
    });
    const queue = {
      getJob: vi.fn(async (id: string) => {
        const entry = existingJobs.get(id);
        return entry ? { ...entry, getState: async () => entry.state } : null;
      }),
      add: addSpy,
    };
    const sepQueueProducer = new BullMqSeparationQueue(queue as any, {} as any);

    await sepQueueProducer.enqueueSongSeparation({ songId: 42 });
    await sepQueueProducer.enqueueSongSeparation({ songId: 42 }); // Duplicate queued job ignored

    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(addSpy).toHaveBeenCalledWith(
      'separate-song-stems',
      expect.objectContaining({ songId: 42, requestId: 'sep-song-42' }),
      expect.objectContaining({ jobId: 'sep-song-42', attempts: 3 }),
    );

    const handlerSpy = vi.fn(async () => ({ instrumentalPath: '/a', vocalPath: '/b' }));
    await processSeparationWorkerJob({
      job: {
        id: 'sep-song-42',
        name: 'separate-song-stems',
        data: { songId: 42, requestId: 'sep-song-42', forceRegenerate: true },
        attemptsMade: 1,
        opts: { attempts: 3 },
      },
      audioEngine: new AudioEngineClient('http://127.0.0.1:9999', 1000),
      withGpuLock: async (fn) => fn(new AbortController().signal),
      songSeparationHandler: handlerSpy,
    });
    expect(handlerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        songId: 42,
        forceRegenerate: true,
        attemptNumber: 2,
        maxAttempts: 3,
      }),
    );
  });

  it('completes download with original immediately playable while queuing Demucs, then activates both stems and emits song.separation.updated', async () => {
    const dir = path.join(tmpRoot, 'e2e-async');
    const libDir = path.join(dir, 'library');
    const mediaRoot = path.join(dir, 'media');
    const stagingRoot = path.join(dir, 'staging');
    const downloadsDir = path.join(dir, 'downloads');
    const artworkDir = path.join(dir, 'artwork');
    await Promise.all(
      [libDir, mediaRoot, stagingRoot, downloadsDir, artworkDir].map((d) =>
        fs.mkdir(d, { recursive: true }),
      ),
    );

    const store = new InMemoryYimstaStore();
    store.data.settings.set('downloader', {
      autoSeparateInstrumental: true,
      autoFetchLyrics: false,
      audioBitrateKbps: 320,
    });
    const catalogRepo = new InMemoryCatalogRepository(store);
    const mediaRepo = new InMemoryMediaAssetRepository(store);
    const pipelineRepo = new InMemoryPipelineRepository(store);
    const catalogService = new CatalogService(catalogRepo, artworkDir);
    const mediaStorage = new MediaAssetStorage(mediaRoot, stagingRoot, mediaRepo);
    const library = await catalogRepo.createLibrary('Async Dual Stem Lib', libDir);

    const pipelineService = new PipelineService(
      pipelineRepo,
      { resolveQuery: async () => [] },
      { enqueueDownloadTrack: async () => {}, enqueueReplacement: async () => {} },
    );

    let separateCalls = 0;
    const gpuLockSpy = vi.fn(async <T>(fn: (s: AbortSignal) => Promise<T>) => fn(new AbortController().signal));
    const audioEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input, init) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
      }
      if (url.endsWith('/separate')) {
        separateCalls++;
        const body = JSON.parse(String(init?.body || '{}')) as {
          output_instrumental_path: string;
          output_vocal_path?: string;
        };
        await fs.mkdir(path.dirname(body.output_instrumental_path), { recursive: true });
        await fs.copyFile(sampleWithCover, body.output_instrumental_path);
        if (body.output_vocal_path) {
          await fs.mkdir(path.dirname(body.output_vocal_path), { recursive: true });
          await fs.copyFile(sampleWithCover, body.output_vocal_path);
        }
        return new Response(
          JSON.stringify({
            ok: true,
            instrumental_mp3_path: body.output_instrumental_path,
            vocal_mp3_path: body.output_vocal_path,
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const queuedSongs: number[] = [];
    const processor = new TrackPipelineProcessor({
      pipelineRepo,
      catalogRepo,
      catalogService,
      mediaStorage,
      lyricsService: new LyricsService([], path.join(dir, 'mxm.txt')),
      audioEngine,
      executor: {
        async downloadAudio({ targetAudioPath }) {
          await fs.mkdir(path.dirname(targetAudioPath), { recursive: true });
          await fs.copyFile(sampleWithCover, targetAudioPath);
        },
      },
      downloadsDir,
      defaultLibraryId: library.id,
      logger: createLogger({ service: 'async-dual-stem-test', level: 'error' }),
      previewMode: false,
      withGpuLock: gpuLockSpy,
      separationQueue: {
        separate: async () => null,
        enqueueSongSeparation: async ({ songId }) => {
          queuedSongs.push(songId);
        },
      },
    });

    const created = await pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: library.id,
      request: {
        urlOrQuery: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        tracks: [
          {
            title: 'Never Gonna Give You Up',
            artist: 'Rick Astley',
            album: 'Whenever You Need Somebody',
            duration: 212,
            youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          },
        ],
      },
    });

    // Step 1: Download finishes immediately without running Demucs
    await processor.processTrackJob(created.tracks[0].id);
    expect(separateCalls).toBe(0);

    const jobAfterDownload = await pipelineRepo.findDownloadJob(created.job.id);
    expect(jobAfterDownload?.tracks[0].status).toBe('ready');

    let song = (await catalogRepo.listSongs())[0];
    expect(queuedSongs).toEqual([song.id]);
    expect(song.separationStatus).toBe('queued');
    expect(fsSync.existsSync(song.mainAudioPath!)).toBe(true);
    expect(mediaStorage.resolveActivePath(song.id, 'original')).toBeTruthy();
    expect(mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(mediaStorage.resolveActivePath(song.id, 'vocal')).toBeNull();

    // Step 2: Worker processes separate-song-stems asynchronously in single GPU-locked pass
    await processor.processSongSeparationJob({ songId: song.id });
    expect(separateCalls).toBe(1);
    expect(gpuLockSpy).toHaveBeenCalledTimes(1);

    song = (await catalogRepo.findSongById(song.id))!;
    expect(song.separationStatus).toBe('ready');
    expect(song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath)).toBe(true);
    expect(song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath)).toBe(true);
    expect(mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeTruthy();
    expect(mediaStorage.resolveActivePath(song.id, 'vocal')).toBeTruthy();

    const instMeta = await readMp3Metadata(song.instrumentalAudioPath!);
    const vocMeta = await readMp3Metadata(song.vocalAudioPath!);
    expect(instMeta.title).toBe('Never Gonna Give You Up (Instrumental)');
    expect(vocMeta.title).toBe('Never Gonna Give You Up (Vocals)');

    // Step 3: Calling processSongSeparationJob again without forceRegenerate skips Demucs idempotently
    await processor.processSongSeparationJob({ songId: song.id });
    expect(separateCalls).toBe(1);

    const sepOutbox = store.data.outboxEvents.filter(
      (e) => e.aggregateType === 'song' && e.eventType === 'song.separation.updated',
    );
    expect(sepOutbox.map((e) => (e.payload as any).status)).toEqual(['queued', 'processing', 'ready']);
    expect(sepOutbox.map((e) => e.aggregateVersion)).toEqual([1, 2, 3]);
  });

  it('recovers pending, queued, and orphaned processing separations on worker restart without duplicating active jobs', async () => {
    const dir = path.join(tmpRoot, 'recovery');
    const libDir = path.join(dir, 'library');
    await fs.mkdir(libDir, { recursive: true });
    const orig1 = path.join(libDir, 'orig1.mp3');
    const orig2 = path.join(libDir, 'orig2.mp3');
    const orig3 = path.join(libDir, 'orig3.mp3');
    await Promise.all([
      fs.copyFile(sampleWithCover, orig1),
      fs.copyFile(sampleWithCover, orig2),
      fs.copyFile(sampleWithCover, orig3),
    ]);

    const store = new InMemoryYimstaStore();
    const catalogRepo = new InMemoryCatalogRepository(store);
    const pipelineRepo = new InMemoryPipelineRepository(store);
    const lib = await catalogRepo.createLibrary('Recovery Lib', libDir);
    const artist = await catalogRepo.getOrCreateArtist('Artist');

    const sPending = await catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title: 'Pending Track',
      normalizedTitle: 'pending track',
      audioPath: orig1,
      duration: 60,
      fileSize: 1000,
      format: 'mp3',
    });
    await catalogRepo.updateSongPathsAndVersion(sPending.id, { separationStatus: 'pending' });

    const sOrphanProcessing = await catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title: 'Orphaned Track',
      normalizedTitle: 'orphaned track',
      audioPath: orig2,
      duration: 60,
      fileSize: 1000,
      format: 'mp3',
    });
    await catalogRepo.updateSongPathsAndVersion(sOrphanProcessing.id, {
      separationStatus: 'processing',
    });

    const sAlreadyQueued = await catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title: 'Already Active',
      normalizedTitle: 'already active',
      audioPath: orig3,
      duration: 60,
      fileSize: 1000,
      format: 'mp3',
    });
    await catalogRepo.updateSongPathsAndVersion(sAlreadyQueued.id, {
      separationStatus: 'queued',
    });

    const sMissingOrig = await catalogRepo.upsertSongFromScan({
      libraryId: lib.id,
      primaryArtistId: artist.id,
      artistIds: [artist.id],
      albumId: null,
      title: 'Missing Orig',
      normalizedTitle: 'missing orig',
      audioPath: path.join(libDir, 'does-not-exist.mp3'),
      duration: 60,
      fileSize: 1000,
      format: 'mp3',
    });
    await catalogRepo.updateSongPathsAndVersion(sMissingOrig.id, {
      separationStatus: 'queued',
    });

    const bullJobs = new Map<string, { state: string }>();
    bullJobs.set(`sep-song-${sAlreadyQueued.id}`, { state: 'waiting' });

    const addSpy = vi.fn(async (_name: string, _data: any, opts: { jobId: string }) => {
      bullJobs.set(opts.jobId, { state: 'waiting' });
    });

    const res = await reEnqueuePendingSeparations({
      catalogRepo,
      pipelineRepo,
      separationQueue: {
        getJob: async (id) => {
          const j = bullJobs.get(id);
          return j ? ({ id, getState: async () => j.state, remove: async () => { bullJobs.delete(id); } } as any) : null;
        },
        add: addSpy as any,
      },
      redis: { get: async () => null, publish: async () => 1 },
    });

    expect(res).toEqual({ reEnqueuedSeparations: 2, failedMissingOriginal: 1 });
    expect(addSpy).toHaveBeenCalledTimes(2);
    expect((await catalogRepo.findSongById(sPending.id))?.separationStatus).toBe('queued');
    expect((await catalogRepo.findSongById(sOrphanProcessing.id))?.separationStatus).toBe('queued');
    expect((await catalogRepo.findSongById(sMissingOrig.id))?.separationStatus).toBe('failed');

    // Second pass is completely idempotent
    const res2 = await reEnqueuePendingSeparations({
      catalogRepo,
      pipelineRepo,
      separationQueue: {
        getJob: async (id) => {
          const j = bullJobs.get(id);
          return j ? ({ id, getState: async () => j.state, remove: async () => { bullJobs.delete(id); } } as any) : null;
        },
        add: addSpy as any,
      },
      redis: { get: async () => null, publish: async () => 1 },
    });
    expect(res2).toEqual({ reEnqueuedSeparations: 0, failedMissingOriginal: 0 });
  });
});
