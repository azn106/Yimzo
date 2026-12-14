import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import {
  TrackPipelineProcessor,
  YtDlpTrackExecutor,
  buildYtDlpAudioDownloadArgs,
  normalizeYtDlpAudioFormat,
  resolveYtDlpBinPath,
  sanitizeYtDlpError,
  type TrackDownloadExecutor,
} from '../../apps/worker/src/download-processor.js';

// Valid 1x1 PNG buffer for artwork embedding checks
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function generateSilentMp3(destPath: string): void {
  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    '-codec:a',
    'libmp3lame',
    '-b:a',
    '192k',
    destPath,
  ]);
}

function buildInnerTubeMusicResponse(params: {
  videoId: string;
  title: string;
  artist: string;
  durationText?: string;
}) {
  const runs: Array<{ text: string; navigationEndpoint?: unknown }> = [
    {
      text: params.artist,
      navigationEndpoint: {
        browseEndpoint: {
          browseEndpointContextSupportedConfigs: {
            browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' },
          },
        },
      },
    },
  ];
  if (params.durationText) {
    runs.push({ text: ' • ' }, { text: params.durationText });
  }

  return {
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicShelfRenderer: {
                        contents: [
                          {
                            musicResponsiveListItemRenderer: {
                              playlistItemData: { videoId: params.videoId },
                              flexColumns: [
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: {
                                      runs: [
                                        {
                                          text: params.title,
                                          navigationEndpoint: {
                                            watchEndpoint: {
                                              videoId: params.videoId,
                                              watchEndpointMusicSupportedConfigs: {
                                                watchEndpointMusicConfig: {
                                                  musicVideoType: 'MUSIC_VIDEO_TYPE_ATV',
                                                },
                                              },
                                            },
                                          },
                                        },
                                      ],
                                    },
                                  },
                                },
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs },
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
}

function buildInnerTubeWebResponse(params: {
  videoId: string;
  title: string;
  uploader: string;
  durationText: string;
}) {
  return {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: params.videoId,
                        title: { runs: [{ text: params.title }] },
                        ownerText: { runs: [{ text: params.uploader }] },
                        lengthText: { simpleText: params.durationText },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };
}

describe('Download pipeline rebuild (Yimly parity + tv_samsung primary)', () => {
  let tmpRoot = '';
  let sampleMp3Path = '';
  const originalProviderUrl = process.env.YTDLP_POT_PROVIDER_URL;
  const originalPluginDir = process.env.YTDLP_PLUGIN_DIR;

  beforeAll(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-dl-rebuild-'));
    sampleMp3Path = path.join(tmpRoot, 'fixture-tone.mp3');
    generateSilentMp3(sampleMp3Path);
  });

  afterAll(async () => {
    if (originalProviderUrl === undefined) delete process.env.YTDLP_POT_PROVIDER_URL;
    else process.env.YTDLP_POT_PROVIDER_URL = originalProviderUrl;
    if (originalPluginDir === undefined) delete process.env.YTDLP_PLUGIN_DIR;
    else process.env.YTDLP_PLUGIN_DIR = originalPluginDir;
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('constructs yt-dlp download args with tv_samsung extractor config, normalized format, bitrate quality, and optional cookies', () => {
    delete process.env.YTDLP_POT_PROVIDER_URL;
    delete process.env.YTDLP_PLUGIN_DIR;

    const args = buildYtDlpAudioDownloadArgs({
      url: 'https://www.youtube.com/watch?v=xGytDsqkQY8',
      outputTemplate: '/tmp/out/track.%(ext)s',
      format: 'MPEG',
      bitrateKbps: 192,
      cookiesPath: '/tmp/private-cookies.txt',
      prefixArgs: ['--no-config'],
    });

    expect(args).toEqual([
      '--no-config',
      '--extractor-args',
      'youtube:player_client=tv_samsung',
      '--cookies',
      '/tmp/private-cookies.txt',
      '--no-playlist',
      '--max-filesize',
      '100M',
      '--js-runtimes',
      'node',
      '--remote-components',
      'ejs:github',
      '--extract-audio',
      '--audio-format',
      'mp3',
      '--audio-quality',
      '2',
      '-o',
      '/tmp/out/track.%(ext)s',
      'https://www.youtube.com/watch?v=xGytDsqkQY8',
    ]);

    expect(normalizeYtDlpAudioFormat('.oga')).toBe('ogg');
    expect(normalizeYtDlpAudioFormat('audio/mpeg')).toBe('mp3');
  });

  it('builds Yimly unpinned client fallback args without player_client override while preserving PO Token config', async () => {
    const pluginDir = path.join(tmpRoot, 'pot-plugin');
    await fs.mkdir(path.join(pluginDir, 'yt_dlp_plugins', 'extractor'), { recursive: true });
    await fs.writeFile(path.join(pluginDir, 'yt_dlp_plugins', 'extractor', 'getpot_bgutil.py'), '# stub');
    process.env.YTDLP_PLUGIN_DIR = pluginDir;
    process.env.YTDLP_POT_PROVIDER_URL = 'http://bgutil-pot-provider:4416';

    const args = buildYtDlpAudioDownloadArgs({
      url: 'https://www.youtube.com/watch?v=xGytDsqkQY8',
      outputTemplate: '/tmp/out/track.%(ext)s',
      bitrateKbps: 320,
      useTvSamsungClient: false,
      includeRemoteEjs: false,
    });

    const extractorIdx = args.indexOf('--extractor-args');
    expect(extractorIdx).toBeGreaterThanOrEqual(0);
    expect(args[extractorIdx + 1]).toBe('youtubepot-bgutilhttp:base_url=http://bgutil-pot-provider:4416');
    expect(args).not.toContain('--remote-components');
    expect(args).toContain('0');

    delete process.env.YTDLP_POT_PROVIDER_URL;
    delete process.env.YTDLP_PLUGIN_DIR;
  });

  it('sanitizes yt-dlp errors by extracting ERROR lines, stripping local paths, and redacting cookie details', () => {
    const err = Object.assign(
      new Error('yt-dlp exited with 1: /app/storage/tmp/cookies.txt failed'),
      {
        stderr: [
          '[youtube] Extracting URL: https://music.youtube.com/watch?v=usw6klhI7Os',
          'WARNING: [youtube] unable to load /tmp/yimzo-cookies/cookie-1.txt with --cookies /tmp/yimzo-cookies/cookie-1.txt cookie: SID=secret123',
          'ERROR: [youtube] usw6klhI7Os: Sign in to confirm you’re not a bot in /var/data/downloads/track.mp3 --cookies=/tmp/secret.txt',
        ].join('\n'),
      },
    );

    const sanitized = sanitizeYtDlpError(err, 'https://music.youtube.com/watch?v=usw6klhI7Os');
    expect(sanitized).toContain('Sign in to confirm you’re not a bot');
    expect(sanitized).toContain('--cookies [redacted]');
    expect(sanitized).not.toContain('/var/data/downloads/track.mp3');
    expect(sanitized).not.toContain('/tmp/secret.txt');
    expect(sanitized).toContain('https://music.youtube.com/watch?v=usw6klhI7Os');
  });

  it('resolves existing yt-dlp binary path and falls back safely when configured path does not exist', () => {
    const existingFakeBin = path.join(tmpRoot, 'custom-yt-dlp');
    fsSync.writeFileSync(existingFakeBin, '#!/bin/sh\n');
    expect(resolveYtDlpBinPath(existingFakeBin)).toBe(existingFakeBin);

    const missingPath = path.join(tmpRoot, 'does-not-exist-yt-dlp');
    expect(resolveYtDlpBinPath(missingPath)).not.toBe(missingPath);
  });

  it('applies tv_samsung on first yt-dlp attempt and escalates to canonical watch URL + default client on bot/format failure', async () => {
    const logPath = path.join(tmpRoot, 'ytdlp-invocations.json');
    const mockScriptPath = path.join(tmpRoot, 'mock-ytdlp.mjs');
    const outPath = path.join(tmpRoot, 'downloads', 'semisonic.mp3');

    await fs.writeFile(
      mockScriptPath,
      [
        "import fs from 'node:fs';",
        `const logPath = ${JSON.stringify(logPath)};`,
        `const sampleMp3Path = ${JSON.stringify(sampleMp3Path)};`,
        'const args = process.argv.slice(2);',
        'const prior = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, "utf8")) : [];',
        'prior.push(args);',
        'fs.writeFileSync(logPath, JSON.stringify(prior));',
        'const outIdx = args.indexOf("-o");',
        'const outputTpl = args[outIdx + 1];',
        'const targetUrl = args[args.length - 1];',
        'const extIdx = args.indexOf("--extractor-args");',
        'const extractorVal = extIdx >= 0 ? args[extIdx + 1] : "";',
        'if (targetUrl.startsWith("https://music.youtube.com/")) {',
        '  console.error("ERROR: [youtube] usw6klhI7Os: Requested format is not available for tv_samsung");',
        '  process.exit(1);',
        '}',
        'if (extractorVal.includes("player_client=tv_samsung")) {',
        '  console.error("ERROR: [youtube] usw6klhI7Os: Sign in to confirm you\'re not a bot");',
        '  process.exit(1);',
        '}',
        'const finalFile = outputTpl.replace("%(ext)s", "mp3");',
        'fs.copyFileSync(sampleMp3Path, finalFile);',
      ].join('\n'),
    );

    const executor = new YtDlpTrackExecutor(process.execPath, false, 3, 10, [mockScriptPath]);
    await executor.downloadAudio({
      track: {
        id: 'trk-escalation',
        downloadJobId: 'job-escalation',
        title: 'Closing Time',
        artist: 'Semisonic',
        album: 'Feeling Strangely Fine',
        duration: 274,
        status: 'downloading',
        aggregateVersion: 1,
        progress: 0,
        error: null,
        songId: null,
        youtubeUrl: 'https://music.youtube.com/watch?v=usw6klhI7Os',
        spotifyUrl: null,
        artworkUrl: null,
        metadata: null,
        sessionId: null,
        queueItemId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      targetAudioPath: outPath,
      format: 'mp3',
      bitrateKbps: 192,
    });

    expect(fsSync.existsSync(outPath)).toBe(true);
    expect(fsSync.statSync(outPath).size).toBeGreaterThan(0);

    const calls = JSON.parse(await fs.readFile(logPath, 'utf8')) as string[][];
    expect(calls).toHaveLength(3);
    // Attempt 1: music.youtube.com with tv_samsung
    expect(calls[0]).toContain('youtube:player_client=tv_samsung');
    expect(calls[0][calls[0].length - 1]).toBe('https://music.youtube.com/watch?v=usw6klhI7Os');
    // Attempt 2: canonical www.youtube.com with tv_samsung
    expect(calls[1]).toContain('youtube:player_client=tv_samsung');
    expect(calls[1][calls[1].length - 1]).toBe('https://www.youtube.com/watch?v=usw6klhI7Os');
    // Attempt 3: canonical www.youtube.com with Yimly default unpinned clients
    expect(calls[2]).not.toContain('youtube:player_client=tv_samsung');
    expect(calls[2][calls[2].length - 1]).toBe('https://www.youtube.com/watch?v=usw6klhI7Os');
  });

  it('rejects empty 0-byte yt-dlp outputs, cleans artifacts, and throws sanitized errors on exhausted retries', async () => {
    const mockScriptPath = path.join(tmpRoot, 'mock-ytdlp-empty.mjs');
    const outPath = path.join(tmpRoot, 'downloads', 'empty-fail.mp3');

    await fs.writeFile(
      mockScriptPath,
      [
        "import fs from 'node:fs';",
        'const args = process.argv.slice(2);',
        'const outIdx = args.indexOf("-o");',
        'const outputTpl = args[outIdx + 1];',
        'fs.writeFileSync(outputTpl.replace("%(ext)s", "mp3"), "");',
      ].join('\n'),
    );

    const executor = new YtDlpTrackExecutor(process.execPath, false, 2, 10, [mockScriptPath]);
    await expect(
      executor.downloadAudio({
        track: {
          id: 'trk-empty',
          downloadJobId: 'job-empty',
          title: 'Africa',
          artist: 'Toto',
          album: 'Toto IV',
          duration: 295,
          status: 'downloading',
          aggregateVersion: 1,
          progress: 0,
          error: null,
          songId: null,
          youtubeUrl: 'https://www.youtube.com/watch?v=QAo_Ycocl1E',
          spotifyUrl: null,
          artworkUrl: null,
          metadata: null,
          sessionId: null,
          queueItemId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        targetAudioPath: outPath,
      }),
    ).rejects.toThrow(/did not produce expected audio file.*https:\/\/www\.youtube\.com\/watch\?v=QAo_Ycocl1E/);

    expect(fsSync.existsSync(outPath)).toBe(false);
  });

  it('processes all 5 test songs end-to-end via InnerTube extraction (avoiding slow searchCandidates), file storage, ID3 tagging, and repo persistence', async () => {
    const fiveSongs = [
      {
        title: 'Closing Time',
        artist: 'Semisonic',
        album: 'Feeling Strangely Fine',
        duration: 274,
        videoId: 'usw6klhI7Os',
        durationText: '4:34', // high-confidence exact duration match
      },
      {
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        album: 'After Hours',
        duration: 200,
        videoId: 'hTAojo7-56w',
        durationText: undefined, // marginal score (150 vs lower without duration) still >= 40
      },
      {
        title: 'Get Lucky',
        artist: 'Daft Punk',
        album: 'Random Access Memories',
        duration: 370,
        videoId: 'Rgrt_8mXrK8',
        durationText: '6:10',
      },
      {
        title: "Don't Stop Me Now",
        artist: 'Queen',
        album: 'Jazz',
        duration: 209,
        videoId: 'XekMkIJ843w',
        durationText: '3:29',
      },
      {
        title: 'Africa',
        artist: 'Toto',
        album: 'Toto IV',
        duration: 295,
        videoId: 'QAo_Ycocl1E',
        durationText: '4:55',
      },
    ];

    const workDir = path.join(tmpRoot, 'worker-5songs');
    const libDir = path.join(workDir, 'library');
    const mediaRoot = path.join(workDir, 'media');
    const stagingRoot = path.join(workDir, 'staging');
    const downloadsDir = path.join(workDir, 'downloads');
    const artworkDir = path.join(workDir, 'artwork');
    await Promise.all(
      [libDir, mediaRoot, stagingRoot, downloadsDir, artworkDir].map((dir) =>
        fs.mkdir(dir, { recursive: true }),
      ),
    );

    const store = new InMemoryYimstaStore();
    store.data.settings.set('downloader', {
      autoSeparateInstrumental: true,
      autoFetchLyrics: false,
      audioBitrateKbps: 192,
      preferInstrumentalOnReady: true,
    });
    const catalogRepo = new InMemoryCatalogRepository(store);
    const mediaRepo = new InMemoryMediaAssetRepository(store);
    const pipelineRepo = new InMemoryPipelineRepository(store);
    const catalogService = new CatalogService(catalogRepo, artworkDir);
    const mediaStorage = new MediaAssetStorage(mediaRoot, stagingRoot, mediaRepo);
    const library = await catalogRepo.createLibrary('Main Library', libDir);
    const lyricsService = new LyricsService([], path.join(workDir, 'mxm.txt'));
    const pipelineService = new PipelineService(
      pipelineRepo,
      { resolveQuery: async () => [] },
      {
        enqueueDownloadTrack: async () => {},
        enqueueReplacement: async () => {},
      },
    );

    const searchCandidatesCalls: string[] = [];
    const downloadedYoutubeUrls: string[] = [];
    const enqueuedSeparations: number[] = [];

    const mockFetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      const matchedSong = fiveSongs.find((song) =>
        bodyStr.toLowerCase().includes(song.title.toLowerCase()),
      );
      if (url.includes('music.youtube.com/youtubei/v1/search') && matchedSong) {
        return new Response(
          JSON.stringify(
            buildInnerTubeMusicResponse({
              videoId: matchedSong.videoId,
              title: matchedSong.title,
              artist: matchedSong.artist,
              durationText: matchedSong.durationText,
            }),
          ),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('youtube.com/youtubei/v1/search') && matchedSong) {
        return new Response(
          JSON.stringify(
            buildInnerTubeWebResponse({
              videoId: matchedSong.videoId,
              title: matchedSong.title,
              uploader: `${matchedSong.artist} - Topic`,
              durationText: matchedSong.durationText ?? '3:20',
            }),
          ),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const executor: TrackDownloadExecutor = {
      async searchCandidates(query) {
        searchCandidatesCalls.push(query);
        throw new Error('searchCandidates must not run when InnerTube returns a usable match');
      },
      async downloadAudio({ targetAudioPath, youtubeUrl }) {
        downloadedYoutubeUrls.push(youtubeUrl ?? '');
        await fs.mkdir(path.dirname(targetAudioPath), { recursive: true });
        await fs.copyFile(sampleMp3Path, targetAudioPath);
      },
    };

    const processor = new TrackPipelineProcessor({
      pipelineRepo,
      catalogRepo,
      catalogService,
      mediaStorage,
      lyricsService,
      audioEngine: new AudioEngineClient('http://127.0.0.1:9999', 5000),
      executor,
      downloadsDir,
      defaultLibraryId: library.id,
      logger: createLogger({ service: 'test-5songs', level: 'error' }),
      fetchFn: mockFetchFn,
      fetchArtworkFn: async () => ({ buffer: VALID_PNG_BYTES, mime: 'image/png' }),
      separationQueue: {
        async separate() {
          return null;
        },
        async enqueueSongSeparation(params) {
          enqueuedSeparations.push(params.songId);
          return `sep-${params.songId}`;
        },
      },
    });

    for (let i = 0; i < fiveSongs.length; i++) {
      const songSpec = fiveSongs[i]!;
      const created = await pipelineService.createDownloadJob({
        userId: 1,
        defaultLibraryId: library.id,
        request: {
          urlOrQuery: `${songSpec.artist} - ${songSpec.title}`,
          tracks: [
            {
              title: songSpec.title,
              artist: songSpec.artist,
              album: songSpec.album,
              duration: songSpec.duration,
              artworkUrl: `https://covers.example.com/${songSpec.videoId}.png`,
            },
          ],
        },
      });
      const trackJob = created.tracks[0]!;
      await processor.processTrackJob(trackJob.id);

      const finalState = await pipelineRepo.findDownloadTrackJob(trackJob.id);
      expect(finalState?.track.status).toBe('ready');
      expect(finalState?.track.songId).toBeGreaterThan(0);

      const storedSong = await catalogRepo.findSongById(finalState!.track.songId!);
      expect(storedSong).not.toBeNull();
      expect(storedSong?.title).toBe(songSpec.title);
      expect(storedSong?.mainAudioPath).toBeTruthy();
      expect(fsSync.existsSync(storedSong!.mainAudioPath!)).toBe(true);

      const mp3Meta = await readMp3Metadata(storedSong!.mainAudioPath!);
      expect(mp3Meta.title).toBe(songSpec.title);
      expect(mp3Meta.artist).toContain(songSpec.artist);
      expect(mp3Meta.frontCover?.data?.length).toBeGreaterThan(0);

      const verifiedSource = store.data.songVerifiedSources.get(storedSong!.id);
      expect(verifiedSource?.youtubeUrl).toBe(
        `https://www.youtube.com/watch?v=${songSpec.videoId}`,
      );
      expect(verifiedSource?.videoId).toBe(songSpec.videoId);
      expect(mediaStorage.resolveActivePath(storedSong!.id, 'original')).toBeTruthy();
    }

    expect(searchCandidatesCalls).toEqual([]);
    expect(downloadedYoutubeUrls).toEqual(
      fiveSongs.map((s) => `https://music.youtube.com/watch?v=${s.videoId}`),
    );
    expect(enqueuedSeparations).toHaveLength(5);
  });

  it('accepts marginal score (40..59) matches, falls back to executor.searchCandidates & regular YouTube, and fails explicitly when no match exists', async () => {
    const workDir = path.join(tmpRoot, 'fallback-and-missing');
    const libDir = path.join(workDir, 'library');
    const downloadsDir = path.join(workDir, 'downloads');
    const artworkDir = path.join(workDir, 'artwork');
    await Promise.all([
      fs.mkdir(libDir, { recursive: true }),
      fs.mkdir(downloadsDir, { recursive: true }),
      fs.mkdir(artworkDir, { recursive: true }),
    ]);

    const store = new InMemoryYimstaStore();
    store.data.settings.set('downloader', {
      autoSeparateInstrumental: false,
      autoFetchLyrics: false,
      audioBitrateKbps: 192,
      preferInstrumentalOnReady: false,
    });
    const catalogRepo = new InMemoryCatalogRepository(store);
    const mediaRepo = new InMemoryMediaAssetRepository(store);
    const pipelineRepo = new InMemoryPipelineRepository(store);
    const catalogService = new CatalogService(catalogRepo, artworkDir);
    const mediaStorage = new MediaAssetStorage(
      path.join(workDir, 'media'),
      path.join(workDir, 'staging'),
      mediaRepo,
    );
    const library = await catalogRepo.createLibrary('Fallback Library', libDir);
    const lyricsService = new LyricsService([], path.join(workDir, 'mxm.txt'));
    const pipelineService = new PipelineService(
      pipelineRepo,
      { resolveQuery: async () => [] },
      {
        enqueueDownloadTrack: async () => {},
        enqueueReplacement: async () => {},
      },
    );

    // Empty InnerTube responses -> forces fallback to executor.searchCandidates
    const emptyFetchFn: typeof fetch = async () =>
      new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });

    const attemptedDownloadUrls: string[] = [];
    let allowRegularYoutubeFallback = false;
    const executor: TrackDownloadExecutor = {
      async searchCandidates(query, source) {
        if (query.toLowerCase().includes('unknown missing song')) {
          return [];
        }
        if (source === 'youtube_music') {
          return [
            {
              id: 'ytmMarginal01',
              url: 'https://music.youtube.com/watch?v=ytmMarginal01',
              // 2/3 title words (+33) + 1/2 artist tokens (+35) - 28s duration diff (-20) = 48 (low-confidence >= 40)
              title: 'Bright Lights',
              artist: 'Marginal',
              duration: 228,
              isTopic: false,
              isOfficial: false,
              hasOfficialAudioBadge: false,
              source: 'youtube_music',
            },
          ];
        }
        if (!allowRegularYoutubeFallback) {
          // First pass (source='both'): yield empty regular YouTube so the marginal YTM match is chosen first.
          return [];
        }
        return [
          {
            id: 'ytFallback02',
            url: 'https://www.youtube.com/watch?v=ytFallback02',
            title: 'Bright Lights City',
            artist: 'Marginal Artist',
            duration: 200,
            isTopic: true,
            isOfficial: true,
            hasOfficialAudioBadge: true,
            source: 'youtube',
          },
        ];
      },
      async downloadAudio({ targetAudioPath, youtubeUrl }) {
        if (!youtubeUrl) {
          throw new Error('No validated YouTube Music or YouTube match is available for this track');
        }
        attemptedDownloadUrls.push(youtubeUrl);
        if (youtubeUrl.includes('ytmMarginal01')) {
          allowRegularYoutubeFallback = true;
          throw new Error('YouTube Music stream unavailable');
        }
        await fs.mkdir(path.dirname(targetAudioPath), { recursive: true });
        await fs.copyFile(sampleMp3Path, targetAudioPath);
      },
    };

    const processor = new TrackPipelineProcessor({
      pipelineRepo,
      catalogRepo,
      catalogService,
      mediaStorage,
      lyricsService,
      audioEngine: new AudioEngineClient('http://127.0.0.1:9999', 5000),
      executor,
      downloadsDir,
      defaultLibraryId: library.id,
      logger: createLogger({ service: 'test-fallback', level: 'error' }),
      fetchFn: emptyFetchFn,
      fetchArtworkFn: async () => ({ buffer: VALID_PNG_BYTES, mime: 'image/png' }),
    });

    // Case 1: Marginal YTM score (48, <60) accepted, YTM fails download -> regular YouTube fallback succeeds
    const job1 = await pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: library.id,
      request: {
        urlOrQuery: 'Marginal Artist - Bright Lights City',
        tracks: [
          {
            title: 'Bright Lights City',
            artist: 'Marginal Artist',
            duration: 200,
            artworkUrl: 'https://covers.example.com/fallback.png',
          },
        ],
      },
    });
    await processor.processTrackJob(job1.tracks[0]!.id);
    const done1 = await pipelineRepo.findDownloadTrackJob(job1.tracks[0]!.id);
    expect(done1?.track.status).toBe('ready');
    expect(attemptedDownloadUrls).toEqual([
      'https://music.youtube.com/watch?v=ytmMarginal01',
      'https://www.youtube.com/watch?v=ytFallback02',
    ]);

    // Case 2: Missing / unresolvable URL fails cleanly with persisted failure reason
    const job2 = await pipelineService.createDownloadJob({
      userId: 1,
      defaultLibraryId: library.id,
      request: {
        urlOrQuery: 'Nobody - Unknown Missing Song',
        tracks: [
          {
            title: 'Unknown Missing Song',
            artist: 'Nobody',
            duration: 200,
          },
        ],
      },
    });
    await processor.processTrackJob(job2.tracks[0]!.id);
    const done2 = await pipelineRepo.findDownloadTrackJob(job2.tracks[0]!.id);
    expect(done2?.track.status).toBe('failed');
    expect(done2?.track.error).toMatch(/No validated YouTube Music or YouTube match is available/);
  });
});
