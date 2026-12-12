import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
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
} from '@yimsta/domain';
import { AudioEngineClient } from '../../apps/worker/src/audio-engine-client.js';
import {
  TrackPipelineProcessor,
  type TrackDownloadExecutor,
} from '../../apps/worker/src/download-processor.js';

const execFileAsync = promisify(execFile);

function resolveSampleMp3(): string {
  const candidates = [
    path.resolve(process.cwd(), 'sample/SZA/SZA - Snooze.mp3'),
    path.resolve(process.cwd(), '../sample/SZA/SZA - Snooze.mp3'),
    path.resolve(process.cwd(), '../../sample/SZA/SZA - Snooze.mp3'),
  ];
  for (const c of candidates) {
    if (fsSync.existsSync(c)) return c;
  }
  const fallback = path.join(os.tmpdir(), 'yimzo-test-fallback-snooze.mp3');
  if (!fsSync.existsSync(fallback)) {
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-codec:a', 'libmp3lame', '-b:a', '128k', fallback,
    ]);
  }
  return fallback;
}

function createSuccessfulLyricsService(baseDir: string): LyricsService {
  return new LyricsService(
    [{
      id: 'lrclib',
      async fetchLyrics(query) {
        return {
          lrcContent: [
            '[00:01.00]First lyric line',
            '[00:05.00]Second lyric line',
            '[00:09.00]Third lyric line',
          ].join('\n'),
          candTitle: query.title,
          candArtist: query.artist,
          candDurationSec: query.durationSec,
        };
      },
    }],
    path.join(baseDir, 'mxm.txt'),
  );
}

function createFailingLyricsService(baseDir: string): LyricsService {
  return new LyricsService(
    [{
      id: 'lrclib',
      async fetchLyrics() {
        throw new Error('Lyrics provider unavailable');
      },
    }],
    path.join(baseDir, 'mxm.txt'),
  );
}

async function createTestHarness(baseDir: string, options?: {
  autoSeparateInstrumental?: boolean;
  autoFetchLyrics?: boolean;
  lyricsService?: LyricsService;
  audioEngine?: AudioEngineClient;
  mediaStorage?: MediaAssetStorage;
  mediaRepo?: InMemoryMediaAssetRepository;
  store?: InMemoryYimstaStore;
  executor?: TrackDownloadExecutor;
  notifyOutbox?: (channel: string, payload: string) => Promise<void>;
  requireEmbeddedArtwork?: boolean;
  fetchFn?: typeof fetch;
  fetchArtworkFn?: (url: string) => Promise<{ buffer: Buffer; mime?: string } | null>;
}) {
  const libDir = path.join(baseDir, 'library');
  const mediaRoot = path.join(baseDir, 'media');
  const stagingRoot = path.join(baseDir, 'staging');
  const downloadsDir = path.join(baseDir, 'downloads');
  const artworkDir = path.join(baseDir, 'artwork');
  await Promise.all([
    fs.mkdir(libDir, { recursive: true }),
    fs.mkdir(mediaRoot, { recursive: true }),
    fs.mkdir(stagingRoot, { recursive: true }),
    fs.mkdir(downloadsDir, { recursive: true }),
    fs.mkdir(artworkDir, { recursive: true }),
  ]);

  const samplePath = resolveSampleMp3();
  const store = options?.store ?? new InMemoryYimstaStore();
  store.data.settings.set('downloader', {
    autoSeparateInstrumental: options?.autoSeparateInstrumental ?? true,
    autoFetchLyrics: options?.autoFetchLyrics ?? false,
    audioBitrateKbps: 320,
    preferInstrumentalOnReady: true,
  });

  const catalogRepo = new InMemoryCatalogRepository(store);
  const mediaRepo = options?.mediaRepo ?? new InMemoryMediaAssetRepository(store);
  const pipelineRepo = new InMemoryPipelineRepository(store);
  const catalogService = new CatalogService(catalogRepo, artworkDir);
  const mediaStorage =
    options?.mediaStorage ?? new MediaAssetStorage(mediaRoot, stagingRoot, mediaRepo);
  const library = await catalogRepo.createLibrary('Test Library', libDir);
  const lyricsService = options?.lyricsService ?? new LyricsService([], path.join(baseDir, 'mxm.txt'));

  const pipelineService = new PipelineService(
    pipelineRepo,
    { resolveQuery: async () => [] },
    {
      enqueueDownloadTrack: async () => {},
      enqueueReplacement: async () => {},
    },
  );

  const executor: TrackDownloadExecutor = options?.executor ?? {
    async downloadAudio({ targetAudioPath }) {
      await fs.mkdir(path.dirname(targetAudioPath), { recursive: true });
      await fs.copyFile(samplePath, targetAudioPath);
    },
  };

  const audioEngine =
    options?.audioEngine ??
    new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input, init) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/separate')) {
        const body = JSON.parse(String(init?.body || '{}'));
        const outPath = String(body.output_instrumental_path);
        const outVocPath = body.output_vocal_path ? String(body.output_vocal_path) : undefined;
        await fs.mkdir(path.dirname(outPath), { recursive: true });
        await fs.copyFile(samplePath, outPath);
        if (outVocPath) {
          await fs.mkdir(path.dirname(outVocPath), { recursive: true });
          await fs.copyFile(samplePath, outVocPath);
        }
        return new Response(
          JSON.stringify({
            ok: true,
            instrumental_mp3_path: outPath,
            ...(outVocPath ? { vocal_mp3_path: outVocPath } : {}),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });

  const enqueueSongSeparation = vi.fn(async () => {});
  const logger = createLogger({ service: 'normal-download-test', level: 'error' });
  const processor = new TrackPipelineProcessor({
    pipelineRepo,
    catalogRepo,
    catalogService,
    mediaStorage,
    lyricsService,
    audioEngine,
    executor,
    downloadsDir,
    defaultLibraryId: library.id,
    logger,
    previewMode: false,
    notifyOutbox: options?.notifyOutbox,
    requireEmbeddedArtwork: options?.requireEmbeddedArtwork,
    fetchFn: options?.fetchFn,
    fetchArtworkFn: options?.fetchArtworkFn,
    separationQueue: {
      separate: async () => null,
      enqueueSongSeparation,
    },
  });

  return {
    libDir,
    mediaRoot,
    stagingRoot,
    downloadsDir,
    samplePath,
    store,
    catalogRepo,
    mediaRepo,
    pipelineRepo,
    mediaStorage,
    library,
    pipelineService,
    audioEngine,
    enqueueSongSeparation,
    logger,
    processor,
  };
}

async function enqueueSingleTrack(
  harness: Awaited<ReturnType<typeof createTestHarness>>,
  title = 'Snooze',
  artist = 'SZA',
) {
  return harness.pipelineService.createDownloadJob({
    userId: 1,
    defaultLibraryId: harness.library.id,
    request: {
      urlOrQuery: 'https://www.youtube.com/watch?v=good1234567',
      tracks: [
        {
          title,
          artist,
          album: 'SOS',
          duration: 202,
          youtubeUrl: 'https://www.youtube.com/watch?v=good1234567',
        },
      ],
    },
  });
}

describe('Targeted Pipeline Fix 1: Normal Download Integrity', () => {
  let tmpRoot: string;

  beforeAll(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-dl-integrity-'));
  });

  afterAll(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('keeps a valid original download playable when no matching cover can be found', async () => {
    const dir = path.join(tmpRoot, 'case-artwork-required');
    const uncoveredSample = path.join(dir, 'sample-without-cover.mp3');
    await fs.mkdir(dir, { recursive: true });
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-i', resolveSampleMp3(), '-map_metadata', '-1',
      '-vn', '-codec:a', 'copy', uncoveredSample,
    ]);
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: false,
      requireEmbeddedArtwork: true,
      executor: {
        async downloadAudio({ targetAudioPath }) {
          await fs.mkdir(path.dirname(targetAudioPath), { recursive: true });
          await fs.copyFile(uncoveredSample, targetAudioPath);
        },
      },
      fetchFn: async () => new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
      fetchArtworkFn: async () => null,
    });
    const created = await enqueueSingleTrack(h);
    await h.processor.processTrackJob(created.tracks[0].id);
    const state = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(state?.tracks[0].status).toBe('ready');
    expect(state?.tracks[0].error).toBeNull();
    const songs = await h.catalogRepo.listSongs();
    expect(songs).toHaveLength(1);
    expect(songs[0]?.mainAudioPath).toBeTruthy();
    expect(songs[0]?.artworkPath).toBeNull();
  });

  it('1. Original download finishes immediately as playable, then background Demucs activates both instrumental and vocal stems', async () => {
    const dir = path.join(tmpRoot, 'case-1-success');
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      autoFetchLyrics: true,
      lyricsService: createSuccessfulLyricsService(dir),
    });
    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;

    await h.processor.processTrackJob(trackId);

    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');
    expect(jobState?.tracks[0].error).toBeNull();
    expect(h.enqueueSongSeparation).toHaveBeenCalledTimes(1);

    let songs = await h.catalogRepo.listSongs();
    expect(songs).toHaveLength(1);
    let song = songs[0];
    expect(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)).toBe(true);
    expect(song.separationStatus).toBe('queued');
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.vocalAudioPath).toBeNull();
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze.lrc'))).toBe(true);
    expect(h.mediaStorage.resolveActivePath(song.id, 'original')).toBeTruthy();

    await h.processor.processSongSeparationJob({ songId: song.id });

    songs = await h.catalogRepo.listSongs();
    song = songs[0];
    expect(song.separationStatus).toBe('ready');
    expect(song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath)).toBe(true);
    expect(song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath)).toBe(true);
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeTruthy();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeTruthy();

    const events = h.store.data.outboxEvents
      .filter((e) => e.aggregateId === trackId)
      .map((e) => e.eventType);
    expect(events).toEqual([
      'download.track.queued',
      'download.track.downloading',
      'download.track.processing',
      'media.track.ready',
    ]);
    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
  });

  it('2. Original succeeds and stays ready even when background Demucs fails; separation_status transitions to failed', async () => {
    const dir = path.join(tmpRoot, 'case-2-demucs-fail');
    const failingEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input) => {
      if (String(input).endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ detail: 'Demucs CUDA OOM' }), { status: 500 });
    });

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      autoFetchLyrics: true,
      lyricsService: createSuccessfulLyricsService(dir),
      audioEngine: failingEngine,
    });
    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;

    await h.processor.processTrackJob(trackId);
    let jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');

    const songBeforeSep = (await h.catalogRepo.listSongs())[0];
    await expect(
      h.processor.processSongSeparationJob({
        songId: songBeforeSep.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow('Demucs CUDA OOM');

    jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)).toBe(true);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze.lrc'))).toBe(true);
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.vocalAudioPath).toBeNull();
    expect(song.separationStatus).toBe('failed');
    expect(song.separationError).toContain('Demucs CUDA OOM');
    expect(h.mediaStorage.resolveActivePath(song.id, 'original')).toBeTruthy();
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeNull();

    const events = h.store.data.outboxEvents
      .filter((e) => e.aggregateId === trackId)
      .map((e) => e.eventType);
    expect(events).toContain('media.track.ready');
    expect(events).not.toContain('download.track.failed');
  });

  it('3. Demucs returns an invalid or empty MP3: background separation fails without corrupting stems or failing original track', async () => {
    const dir = path.join(tmpRoot, 'case-3-invalid-mp3');
    const invalidMp3Engine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input, init) => {
      if (String(input).endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      const outPath = String(body.output_instrumental_path);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, Buffer.alloc(4096, 0x00));
      if (body.output_vocal_path) {
        const outVocPath = String(body.output_vocal_path);
        await fs.mkdir(path.dirname(outVocPath), { recursive: true });
        await fs.writeFile(outVocPath, Buffer.alloc(4096, 0x00));
      }
      return new Response(
        JSON.stringify({
          ok: true,
          instrumental_mp3_path: outPath,
          vocal_mp3_path: body.output_vocal_path,
        }),
        { status: 200 },
      );
    });

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      audioEngine: invalidMp3Engine,
    });
    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;

    await h.processor.processTrackJob(trackId);
    const seededSong = (await h.catalogRepo.listSongs())[0];

    await expect(
      h.processor.processSongSeparationJob({
        songId: seededSong.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow(/valid MP3 audio/i);

    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('failed');
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.vocalAudioPath).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeNull();
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Instrumental).mp3'))).toBe(false);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Vocals).mp3'))).toBe(false);
    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
  });

  it('4. Instrumental activation fails: background separation rolls back partial activation artifacts while preserving original', async () => {
    const dir = path.join(tmpRoot, 'case-4-activation-fail');
    const store = new InMemoryYimstaStore();
    const realMediaRepo = new InMemoryMediaAssetRepository(store);

    const origCommitReplacement = realMediaRepo.commitReplacementActivations.bind(realMediaRepo);
    vi.spyOn(realMediaRepo, 'commitReplacementActivations').mockImplementation(async (params) => {
      if (params.activations.some((a) => a.variant === 'instrumental')) {
        throw new Error('Simulated DB failure during instrumental asset activation');
      }
      return origCommitReplacement(params);
    });

    const mediaStorage = new MediaAssetStorage(
      path.join(dir, 'media'),
      path.join(dir, 'staging'),
      realMediaRepo,
    );
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      store,
      mediaRepo: realMediaRepo,
      mediaStorage,
    });
    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;

    await h.processor.processTrackJob(trackId);
    const seededSong = (await h.catalogRepo.listSongs())[0];

    await expect(
      h.processor.processSongSeparationJob({
        songId: seededSong.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow('Simulated DB failure');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('failed');
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.vocalAudioPath).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'original')).toBeTruthy();
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeNull();
    const instAssets = (await realMediaRepo.listAssetsBySong(song.id)).filter(
      (a) => a.variant === 'instrumental',
    );
    expect(instAssets.every((a) => a.state === 'failed')).toBe(true);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Instrumental).mp3'))).toBe(false);
    expect(await fs.readdir(h.stagingRoot)).toHaveLength(0);
    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
  });

  it('5. Existing valid instrumental + vocal stems are reused and activated without invoking separation', async () => {
    const dir = path.join(tmpRoot, 'case-5-reuse-valid');
    const sepSpy = vi.fn(async () => new Response('{}', { status: 500 }));
    const spyEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, sepSpy);

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      audioEngine: spyEngine,
    });
    const instDest = path.join(h.libDir, 'SZA - Snooze (Instrumental).mp3');
    const vocDest = path.join(h.libDir, 'SZA - Snooze (Vocals).mp3');
    await fs.copyFile(h.samplePath, instDest);
    await fs.copyFile(h.samplePath, vocDest);

    const created = await enqueueSingleTrack(h);
    await h.processor.processTrackJob(created.tracks[0].id);

    expect(sepSpy).not.toHaveBeenCalled();
    expect(h.enqueueSongSeparation).not.toHaveBeenCalled();
    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('ready');
    expect(song.instrumentalAudioPath).toBe(instDest);
    expect(song.vocalAudioPath).toBe(vocDest);
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeTruthy();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeTruthy();
  });

  it('6. Existing corrupt instrumental is rejected and regenerated via Demucs dual-stem pass', async () => {
    const dir = path.join(tmpRoot, 'case-6-corrupt-reuse-rejected');
    const sample = resolveSampleMp3();
    const sepCalls: string[] = [];
    const regenEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input, init) => {
      if (String(input).endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      const outPath = String(body.output_instrumental_path);
      const outVocPath = String(body.output_vocal_path);
      sepCalls.push(outPath);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.copyFile(sample, outPath);
      await fs.mkdir(path.dirname(outVocPath), { recursive: true });
      await fs.copyFile(sample, outVocPath);
      return new Response(
        JSON.stringify({ ok: true, instrumental_mp3_path: outPath, vocal_mp3_path: outVocPath }),
        { status: 200 },
      );
    });

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      audioEngine: regenEngine,
    });
    const instDest = path.join(h.libDir, 'SZA - Snooze (Instrumental).mp3');
    await fs.writeFile(instDest, Buffer.from('CORRUPT_SHORT_INST'));

    const created = await enqueueSingleTrack(h);
    await h.processor.processTrackJob(created.tracks[0].id);
    const seededSong = (await h.catalogRepo.listSongs())[0];
    await h.processor.processSongSeparationJob({ songId: seededSong.id });

    expect(sepCalls).toHaveLength(1);
    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('ready');
    expect(song.instrumentalAudioPath).toBe(instDest);
    expect(song.vocalAudioPath).toBeTruthy();
    expect((await fs.stat(instDest)).size).toBeGreaterThan(1024);
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeTruthy();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeTruthy();
  });

  it('7. autoSeparateInstrumental = false: completes track as ready with original only and never invokes audio engine', async () => {
    const dir = path.join(tmpRoot, 'case-7-disabled');
    const engineFetch = vi.fn(async () => new Response('{}', { status: 500 }));
    const engine = new AudioEngineClient('http://127.0.0.1:9999', 5000, engineFetch);

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: false,
      audioEngine: engine,
    });

    const created = await enqueueSingleTrack(h);
    await h.processor.processTrackJob(created.tracks[0].id);

    expect(engineFetch).not.toHaveBeenCalled();
    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)).toBe(true);
    expect(song.instrumentalAudioPath).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'original')).toBeTruthy();
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
  });

  it('8. Cancellation during download keeps track cancelled without emitting ready or failed', async () => {
    const dir = path.join(tmpRoot, 'case-8-cancel-during-dl');
    const sample = resolveSampleMp3();
    let jobIdToCancel = '';
    let pipelineRepoRef: InMemoryPipelineRepository;

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      autoFetchLyrics: true,
      lyricsService: createSuccessfulLyricsService(dir),
      executor: {
        async downloadAudio({ targetAudioPath }) {
          await fs.mkdir(path.dirname(targetAudioPath), { recursive: true });
          await fs.copyFile(sample, targetAudioPath);
          await pipelineRepoRef.cancelDownloadJob(jobIdToCancel);
        },
      },
    });
    pipelineRepoRef = h.pipelineRepo;

    const created = await enqueueSingleTrack(h);
    jobIdToCancel = created.job.id;
    const trackId = created.tracks[0].id;

    await h.processor.processTrackJob(trackId);

    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('cancelled');

    const events = h.store.data.outboxEvents
      .filter((e) => e.aggregateId === trackId)
      .map((e) => e.eventType);
    expect(events).not.toContain('media.track.ready');
    expect(events).not.toContain('download.track.failed');

    expect(await h.catalogRepo.listSongs()).toHaveLength(0);
    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
  });

  it('9 & 10. Separation failure cleans all temporary/partial files and emits single ready event for original download', async () => {
    const dir = path.join(tmpRoot, 'case-9-10-cleanup-and-single-terminal-event');
    const partialFailEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input, init) => {
      if (String(input).endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      const outPath = String(body.output_instrumental_path);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, Buffer.from('PARTIAL_STALLED_OUTPUT'));
      return new Response(
        JSON.stringify({ ok: false, error: 'FFmpeg muxing aborted' }),
        { status: 500 },
      );
    });

    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      audioEngine: partialFailEngine,
    });
    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;

    await h.processor.processTrackJob(trackId);
    const seededSong = (await h.catalogRepo.listSongs())[0];

    await expect(
      h.processor.processSongSeparationJob({
        songId: seededSong.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow();

    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
    expect(await fs.readdir(h.stagingRoot)).toHaveLength(0);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Instrumental).mp3'))).toBe(false);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Vocals).mp3'))).toBe(false);

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('failed');
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeNull();

    const trackEvents = h.store.data.outboxEvents.filter((e) => e.aggregateId === trackId);
    expect(trackEvents.map((e) => e.eventType)).toEqual([
      'download.track.queued',
      'download.track.downloading',
      'download.track.processing',
      'media.track.ready',
    ]);
    expect(trackEvents.map((e) => e.aggregateVersion)).toEqual([1, 2, 3, 4]);
    expect(trackEvents.filter((e) => e.eventType === 'media.track.ready')).toHaveLength(1);
  });

  it('11. Fix 1.1: Generated stem catalogue update failure rolls back active pointers, media assets, song version, and library files', async () => {
    const dir = path.join(tmpRoot, 'case-11-generated-catalog-fail-rollback');
    const h = await createTestHarness(dir, { autoSeparateInstrumental: true });

    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;
    await h.processor.processTrackJob(trackId);
    const seededSong = (await h.catalogRepo.listSongs())[0];

    const stageSpy = vi.spyOn(h.mediaStorage, 'stageAndActivate');
    const origUpdateSong = h.catalogRepo.updateSongPathsAndVersion.bind(h.catalogRepo);
    let callIdx = 0;
    vi.spyOn(h.catalogRepo, 'updateSongPathsAndVersion').mockImplementation(async (id, patch) => {
      callIdx++;
      if (callIdx === 2) {
        throw new Error('Simulated DB error during catalogue update');
      }
      return origUpdateSong(id, patch);
    });

    await expect(
      h.processor.processSongSeparationJob({
        songId: seededSong.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow('Simulated DB error during catalogue update');

    expect(stageSpy).toHaveBeenCalledTimes(2);
    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('failed');
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.vocalAudioPath).toBeNull();
    expect(song.activeAssetVersion).toBe(1);
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(h.mediaStorage.resolveActivePath(song.id, 'vocal')).toBeNull();

    const instPointer = path.join(h.mediaRoot, 'songs', String(song.id), 'instrumental', 'active.json');
    expect(fsSync.existsSync(instPointer)).toBe(false);

    const instAssets = (await h.mediaRepo.listAssetsBySong(song.id)).filter(
      (a) => a.variant === 'instrumental',
    );
    expect(instAssets).toHaveLength(1);
    expect(instAssets[0].state).toBe('failed');
    expect(fsSync.existsSync(path.join(h.mediaRoot, instAssets[0].relativePath))).toBe(false);

    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Instrumental).mp3'))).toBe(false);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze (Vocals).mp3'))).toBe(false);
    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
    expect(await fs.readdir(h.stagingRoot)).toHaveLength(0);
  });

  it('12. Fix 1.1: Reused stem activation failure rolls back activation without deleting pre-existing library file', async () => {
    const dir = path.join(tmpRoot, 'case-12-reused-catalog-fail-rollback');
    const h = await createTestHarness(dir, { autoSeparateInstrumental: false });

    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;
    await h.processor.processTrackJob(trackId);
    const seededSong = (await h.catalogRepo.listSongs())[0];

    const instDest = path.join(h.libDir, 'SZA', 'SZA - Snooze (Instrumental).mp3');
    await fs.mkdir(path.dirname(instDest), { recursive: true });
    await fs.copyFile(h.samplePath, instDest);

    const origUpdateSong = h.catalogRepo.updateSongPathsAndVersion.bind(h.catalogRepo);
    let callIdx = 0;
    vi.spyOn(h.catalogRepo, 'updateSongPathsAndVersion').mockImplementation(async (id, patch) => {
      callIdx++;
      if (callIdx === 2) {
        throw new Error('Simulated DB error on reused instrumental catalogue update');
      }
      return origUpdateSong(id, patch);
    });

    await expect(
      h.processor.processSongSeparationJob({
        songId: seededSong.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow('Simulated DB error on reused instrumental');

    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('failed');
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.activeAssetVersion).toBe(1);
    expect(h.mediaStorage.resolveActivePath(song.id, 'instrumental')).toBeNull();
    expect(
      fsSync.existsSync(path.join(h.mediaRoot, 'songs', String(song.id), 'instrumental', 'active.json')),
    ).toBe(false);

    const instAssets = (await h.mediaRepo.listAssetsBySong(song.id)).filter(
      (a) => a.variant === 'instrumental',
    );
    expect(instAssets).toHaveLength(1);
    expect(instAssets[0].state).toBe('failed');

    // Pre-existing valid library file must not be deleted
    expect(fsSync.existsSync(instDest)).toBe(true);
  });

  it('13. Fix 1.1: Pre-existing working v1 instrumental asset, pointer, and file are preserved when v2 catalogue update fails', async () => {
    const dir = path.join(tmpRoot, 'case-13-preserve-prior-v1-on-rollback');
    const h = await createTestHarness(dir, { autoSeparateInstrumental: true });

    const first = await enqueueSingleTrack(h);
    await h.processor.processTrackJob(first.tracks[0].id);
    const seededSong = (await h.catalogRepo.listSongs())[0];
    await h.processor.processSongSeparationJob({ songId: seededSong.id });

    const songAfterV1 = (await h.catalogRepo.listSongs())[0];
    const v1ActivePath = h.mediaStorage.resolveActivePath(songAfterV1.id, 'instrumental');
    expect(v1ActivePath && fsSync.existsSync(v1ActivePath)).toBe(true);
    const instAssetsAfterV1 = (await h.mediaRepo.listAssetsBySong(songAfterV1.id)).filter(
      (a) => a.variant === 'instrumental',
    );
    expect(instAssetsAfterV1).toHaveLength(1);
    expect(instAssetsAfterV1[0].state).toBe('active');
    const instDest = path.join(h.libDir, 'SZA', 'SZA - Snooze (Instrumental).mp3');
    expect(songAfterV1.instrumentalAudioPath).toBe(instDest);

    const origUpdateSong = h.catalogRepo.updateSongPathsAndVersion.bind(h.catalogRepo);
    let callIdx = 0;
    vi.spyOn(h.catalogRepo, 'updateSongPathsAndVersion').mockImplementation(async (id, patch) => {
      callIdx++;
      if (callIdx === 2) {
        throw new Error('Simulated v2 catalogue update failure');
      }
      return origUpdateSong(id, patch);
    });

    await expect(
      h.processor.processSongSeparationJob({
        songId: songAfterV1.id,
        forceRegenerate: true,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow('Simulated v2 catalogue update failure');

    expect(h.mediaStorage.resolveActivePath(songAfterV1.id, 'instrumental')).toBe(v1ActivePath);
    expect(fsSync.existsSync(v1ActivePath!)).toBe(true);
    expect(fsSync.existsSync(instDest)).toBe(true);

    const songAfterRollback = await h.catalogRepo.findSongById(songAfterV1.id);
    expect(songAfterRollback?.instrumentalAudioPath).toBe(instDest);

    const instAssetsAfterRollback = (await h.mediaRepo.listAssetsBySong(songAfterV1.id))
      .filter((a) => a.variant === 'instrumental')
      .sort((a, b) => a.version - b.version);
    expect(instAssetsAfterRollback).toHaveLength(2);
    expect(instAssetsAfterRollback[0].state).toBe('active');
    expect(instAssetsAfterRollback[1].state).toBe('failed');
    expect(
      fsSync.existsSync(path.join(h.mediaRoot, instAssetsAfterRollback[1].relativePath)),
    ).toBe(false);
  });

  it('14. Fix 1.1: Ready-event persistence failure transitions track cleanly to failed at contiguous aggregateVersion', async () => {
    const dir = path.join(tmpRoot, 'case-14-ready-persistence-failure');
    const h = await createTestHarness(dir, { autoSeparateInstrumental: false });

    const origUpdate = h.pipelineRepo.updateDownloadTrackStatusWithOutbox.bind(h.pipelineRepo);
    vi.spyOn(h.pipelineRepo, 'updateDownloadTrackStatusWithOutbox').mockImplementation(async (params) => {
      if (params.status === 'ready') {
        throw new Error('Simulated outbox commit failure on media.track.ready');
      }
      return origUpdate(params);
    });

    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;
    await h.processor.processTrackJob(trackId);

    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('failed');
    expect(jobState?.tracks[0].error).toContain('Simulated outbox commit failure on media.track.ready');

    const trackEvents = h.store.data.outboxEvents
      .filter((e) => e.aggregateId === trackId)
      .sort((a, b) => a.aggregateVersion - b.aggregateVersion);
    expect(trackEvents.map((e) => e.eventType)).toEqual([
      'download.track.queued',
      'download.track.downloading',
      'download.track.processing',
      'download.track.failed',
    ]);
    expect(trackEvents.map((e) => e.aggregateVersion)).toEqual([1, 2, 3, 4]);

    // Verify Outbox consumer processes all 4 events in order without version gap errors
    for (const ev of trackEvents) {
      const res = await h.store.runAtomicConsume('test-consumer', ev, async () => true);
      expect(res.status).toBe('applied');
    }
  });

  it('15. Fix 1.1: Notification failure after ready-event persistence keeps track ready with no duplicate terminal events', async () => {
    const dir = path.join(tmpRoot, 'case-15-notify-failure-after-ready-persist');
    const notifyOutbox = vi.fn(async () => {
      throw new Error('Redis publish failed');
    });
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: false,
      notifyOutbox,
    });

    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;
    await h.processor.processTrackJob(trackId);

    expect(notifyOutbox).toHaveBeenCalled();
    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');
    expect(jobState?.tracks[0].error).toBeNull();

    const trackEvents = h.store.data.outboxEvents
      .filter((e) => e.aggregateId === trackId)
      .sort((a, b) => a.aggregateVersion - b.aggregateVersion);
    expect(trackEvents.map((e) => e.eventType)).toEqual([
      'download.track.queued',
      'download.track.downloading',
      'download.track.processing',
      'media.track.ready',
    ]);
    expect(trackEvents.map((e) => e.aggregateVersion)).toEqual([1, 2, 3, 4]);
    expect(trackEvents.some((e) => e.eventType === 'download.track.failed')).toBe(false);
  });

  it('16. Lyrics provider failure does not prevent successful background dual-stem processing', async () => {
    const dir = path.join(tmpRoot, 'case-16-lyrics-provider-failure');
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      autoFetchLyrics: true,
      lyricsService: createFailingLyricsService(dir),
    });
    const created = await enqueueSingleTrack(h);
    await h.processor.processTrackJob(created.tracks[0].id);
    const seededSong = (await h.catalogRepo.listSongs())[0];
    await h.processor.processSongSeparationJob({ songId: seededSong.id });

    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');
    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)).toBe(true);
    expect(song.instrumentalAudioPath && fsSync.existsSync(song.instrumentalAudioPath)).toBe(true);
    expect(song.vocalAudioPath && fsSync.existsSync(song.vocalAudioPath)).toBe(true);
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze.lrc'))).toBe(false);
  });

  it('17. Lyrics and Demucs failures preserve the original recording as ready while marking separation failed', async () => {
    const dir = path.join(tmpRoot, 'case-17-lyrics-and-instrumental-failure');
    const failingEngine = new AudioEngineClient('http://127.0.0.1:9999', 5000, async (input) => {
      if (String(input).endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, cuda_available: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ detail: 'Demucs CUDA OOM' }), { status: 500 });
    });
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: true,
      autoFetchLyrics: true,
      lyricsService: createFailingLyricsService(dir),
      audioEngine: failingEngine,
    });
    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;
    await h.processor.processTrackJob(trackId);
    const seededSong = (await h.catalogRepo.listSongs())[0];
    await expect(
      h.processor.processSongSeparationJob({
        songId: seededSong.id,
        attemptNumber: 3,
        maxAttempts: 3,
      }),
    ).rejects.toThrow('Demucs CUDA OOM');

    const jobState = await h.pipelineRepo.findDownloadJob(created.job.id);
    expect(jobState?.tracks[0].status).toBe('ready');
    const song = (await h.catalogRepo.listSongs())[0];
    expect(song.separationStatus).toBe('failed');
    expect(song.separationError).toContain('Demucs CUDA OOM');
    expect(song.mainAudioPath && fsSync.existsSync(song.mainAudioPath)).toBe(true);
    expect(song.instrumentalAudioPath).toBeNull();
    expect(song.vocalAudioPath).toBeNull();
    expect(fsSync.existsSync(path.join(h.libDir, 'SZA', 'SZA - Snooze.lrc'))).toBe(false);
    expect(h.mediaStorage.resolveActivePath(song.id, 'original')).toBeTruthy();
  });

  it('18. Fix A: Non-cancellation conflict at ready boundary logs diagnostic error, skips outbox notify, and does not misclassify as cancellation', async () => {
    const dir = path.join(tmpRoot, 'case-18-ready-non-cancel-conflict');
    const notifyOutbox = vi.fn(async () => {});
    const h = await createTestHarness(dir, {
      autoSeparateInstrumental: false,
      notifyOutbox,
    });
    const infoSpy = vi.spyOn(h.logger, 'info');
    const errorSpy = vi.spyOn(h.logger, 'error');

    const created = await enqueueSingleTrack(h);
    const trackId = created.tracks[0].id;
    const origUpdate = h.pipelineRepo.updateDownloadTrackStatusWithOutbox.bind(h.pipelineRepo);
    vi.spyOn(h.pipelineRepo, 'updateDownloadTrackStatusWithOutbox').mockImplementation(
      async (params) => {
        if (params.status === 'ready') {
          await origUpdate({
            trackJobId: trackId,
            status: 'failed',
            error: 'external reaper failure',
            outboxEvent: {
              eventId: 'ev-case18-ext-fail',
              eventType: 'download.track.failed',
              aggregateType: 'download_track',
              aggregateId: trackId,
              aggregateVersion: 99,
              occurredAt: new Date().toISOString(),
              traceId: created.job.id,
              payload: { downloadJobId: created.job.id, trackJobId: trackId, reason: 'external' },
            },
          });
        }
        return origUpdate(params);
      },
    );

    await expect(h.processor.processTrackJob(trackId)).rejects.toThrow(/rejected \(conflict\)/);
    expect(
      infoSpy.mock.calls.some((call) => String(call[1] ?? '').includes('Cancelled track pipeline')),
    ).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
    expect(notifyOutbox).toHaveBeenCalledTimes(3);
    expect(h.store.data.outboxEvents.some((e) => e.eventType === 'media.track.ready')).toBe(false);
    expect(await fs.readdir(h.downloadsDir)).toHaveLength(0);
  });
});
