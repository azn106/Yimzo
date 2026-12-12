import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { YtDlpTrackExecutor } from '../../apps/worker/src/download-processor.js';
import {
  matchSpotifyTrackToYouTube,
  scoreCandidate,
} from '../../packages/domain/src/resolver.js';

const spotifyTrack = {
  title: 'Snooze',
  artist: 'SZA',
  album: 'SOS',
  duration: 202,
};

function candidate(title: string) {
  return {
    id: 'video000001',
    url: 'https://www.youtube.com/watch?v=video000001',
    title: `SZA - ${title}`,
    artist: 'SZA - Topic',
    album: 'SOS',
    duration: 202,
    durationText: '3:22',
    isTopic: true,
    isOfficial: true,
    hasOfficialAudioBadge: true,
    thumbnailUrl: 'https://i.ytimg.com/vi/video000001/hqdefault.jpg',
  };
}

describe('Spotify-to-YouTube audio matching version safety', () => {
  it.each([
    'Snooze (Live)',
    'Snooze (Remix)',
    'Snooze (Acoustic)',
    'Snooze (Karaoke)',
    'Snooze (Instrumental)',
    'Snooze (Cover)',
    'Snooze (Slowed + Reverb)',
    'Snooze (Nightcore)',
    'Snooze (8D Audio)',
  ])('rejects an incompatible recording version: %s', (title) => {
    const scored = scoreCandidate(spotifyTrack, candidate(title));
    expect(scored.score).toBe(-1000);
  });

  it('still allows the matching live version when the canonical Spotify track is live', () => {
    const liveTrack = { ...spotifyTrack, title: 'Snooze (Live)' };
    const scored = scoreCandidate(liveTrack, candidate('Snooze (Live)'));
    expect(scored.score).toBeGreaterThan(40);
  });
});

function youtubeMusicSearchResponse(videoId: string) {
  return {
    contents: {
      sectionListRenderer: {
        contents: [{
          musicShelfRenderer: {
            contents: [{
              musicResponsiveListItemRenderer: {
                playlistItemData: { videoId },
                flexColumns: [
                  {
                    musicResponsiveListItemFlexColumnRenderer: {
                      text: { runs: [{ text: 'Snooze' }] },
                    },
                  },
                  {
                    musicResponsiveListItemFlexColumnRenderer: {
                      text: {
                        runs: [
                          {
                            text: 'SZA',
                            navigationEndpoint: {
                              browseEndpoint: {
                                browseEndpointContextSupportedConfigs: {
                                  browseEndpointContextMusicConfig: {
                                    pageType: 'MUSIC_PAGE_TYPE_ARTIST',
                                  },
                                },
                              },
                            },
                          },
                          { text: ' • ' },
                          { text: 'Song' },
                        ],
                      },
                    },
                  },
                ],
                fixedColumns: [{
                  musicResponsiveListItemFixedColumnRenderer: {
                    text: { runs: [{ text: '3:22' }] },
                  },
                }],
                thumbnail: {
                  musicThumbnailRenderer: {
                    thumbnail: { thumbnails: [{ url: 'https://example.test/music.jpg' }] },
                  },
                },
              },
            }],
          },
        }],
      },
    },
  };
}

function regularYouTubeSearchResponse(videoId: string) {
  return {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [{
              itemSectionRenderer: {
                contents: [{
                  videoRenderer: {
                    videoId,
                    title: { runs: [{ text: 'Snooze' }] },
                    ownerText: { runs: [{ text: 'SZA - Topic' }] },
                    lengthText: { simpleText: '3:22' },
                    thumbnail: {
                      thumbnails: [{ url: 'https://example.test/youtube.jpg' }],
                    },
                  },
                }],
              },
            }],
          },
        },
      },
    },
  };
}

describe('YouTube Music-first source resolution', () => {
  it('returns a confident YouTube Music match without querying regular YouTube', async () => {
    const requests: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      requests.push(String(input));
      return new Response(JSON.stringify(youtubeMusicSearchResponse('dQw4w9WgXcQ')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const matched = await matchSpotifyTrackToYouTube(spotifyTrack, { fetchFn });

    expect(matched?.candidate.id).toBe('dQw4w9WgXcQ');
    expect(matched?.candidate.source).toBe('youtube_music');
    expect(matched?.candidate.url).toBe('https://music.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(matched?.isLowConfidence).not.toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain('music.youtube.com');
  });

  it('queries regular YouTube only after YouTube Music has no acceptable result', async () => {
    const requests: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      requests.push(url);
      const payload = url.includes('music.youtube.com')
        ? { contents: { sectionListRenderer: { contents: [] } } }
        : regularYouTubeSearchResponse('youtube123');
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const matched = await matchSpotifyTrackToYouTube(spotifyTrack, { fetchFn });

    expect(matched?.candidate.id).toBe('youtube123');
    expect(matched?.candidate.source).toBe('youtube');
    expect(matched?.isLowConfidence).not.toBe(true);
    expect(requests.length).toBeGreaterThan(1);
    expect(requests.slice(0, -1).every((url) => url.includes('music.youtube.com'))).toBe(true);
    expect(requests.at(-1)).toContain('www.youtube.com');
  });
});

describe('yt-dlp-backed source priority', () => {
  it('does not query regular YouTube when yt-dlp finds an acceptable Music match', async () => {
    const searched: string[] = [];
    const matched = await matchSpotifyTrackToYouTube(spotifyTrack, {
      searchCandidatesFn: async (_query, source) => {
        searched.push(source);
        return source === 'youtube_music'
          ? [{ ...candidate('Snooze'), source: 'youtube_music' }]
          : [{ ...candidate('Snooze'), source: 'youtube' }];
      },
    });

    expect(matched?.candidate.source).toBe('youtube_music');
    expect(searched).toEqual(['youtube_music']);
  });

  it('can resolve regular YouTube alone after a Music download failure', async () => {
    const searched: string[] = [];
    const matched = await matchSpotifyTrackToYouTube(spotifyTrack, {
      source: 'youtube',
      searchCandidatesFn: async (_query, source) => {
        searched.push(source);
        return [{ ...candidate('Snooze'), source }];
      },
    });

    expect(matched?.candidate.source).toBe('youtube');
    expect(searched).toEqual(['youtube']);
  });

  it('uses yt-dlp regular YouTube search only after Music returns no acceptable match', async () => {
    const searched: string[] = [];
    const matched = await matchSpotifyTrackToYouTube(spotifyTrack, {
      searchCandidatesFn: async (_query, source) => {
        searched.push(source);
        return source === 'youtube_music'
          ? []
          : [{ ...candidate('Snooze'), source: 'youtube' }];
      },
    });

    expect(matched?.candidate.source).toBe('youtube');
    expect(searched).toEqual(['youtube_music', 'youtube_music', 'youtube']);
  });
});

describe('YtDlpTrackExecutor candidate extraction', () => {
  it('uses the official YouTube Music songs search URL and extracts full candidate metadata', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yimzo-ytdlp-search-'));
    try {
      const argsPath = path.join(directory, 'args.txt');
      const scriptPath = path.join(directory, 'fake-ytdlp.js');
      const payload = {
        entries: [{
          id: 'dQw4w9WgXcQ',
          title: 'Snooze',
          artist: 'SZA',
          album: 'SOS',
          duration: 202,
          channel: 'SZA - Topic',
          thumbnails: [{ url: 'https://example.test/music.jpg' }],
        }],
      };
      const script = [
        "const fs = require('node:fs');",
        "const [argsPath, ...args] = process.argv.slice(2);",
        "fs.writeFileSync(argsPath, args.join(String.fromCharCode(10)));",
        `process.stdout.write(${JSON.stringify(JSON.stringify(payload))});`,
      ].join('\n');
      await writeFile(scriptPath, script);

      const executor = new YtDlpTrackExecutor(process.execPath, false, 1, 0, [scriptPath, argsPath]);
      const candidates = await executor.searchCandidates('SZA - Snooze', 'youtube_music');
      const args = await readFile(argsPath, 'utf8');

      expect(args).toContain('https://music.youtube.com/search?q=SZA%20-%20Snooze#songs');
      expect(args).not.toContain('--flat-playlist');
      expect(candidates[0]?.url).toBe('https://music.youtube.com/watch?v=dQw4w9WgXcQ');
      expect(candidates[0]).toMatchObject({
        id: 'dQw4w9WgXcQ',
        title: 'Snooze',
        artist: 'SZA',
        album: 'SOS',
        duration: 202,
        source: 'youtube_music',
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('preserves the YouTube Music watch URL when invoking yt-dlp for download', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yimzo-ytdlp-music-download-'));
    try {
      const argsPath = path.join(directory, 'args.txt');
      const scriptPath = path.join(directory, 'fake-ytdlp.js');
      const script = [
        "const fs = require('node:fs');",
        "const path = require('node:path');",
        "const [argsPath, ...args] = process.argv.slice(2);",
        "fs.writeFileSync(argsPath, args.join(String.fromCharCode(10)));",
        "const outputIndex = args.indexOf('-o');",
        "const outputPath = args[outputIndex + 1].replace('%(ext)s', 'mp3');",
        "fs.mkdirSync(path.dirname(outputPath), { recursive: true });",
        "fs.writeFileSync(outputPath, 'test audio');",
      ].join('\n');
      await writeFile(scriptPath, script);

      const executor = new YtDlpTrackExecutor(process.execPath, false, 1, 0, [scriptPath, argsPath]);
      const targetAudioPath = path.join(directory, 'track.mp3');
      await executor.downloadAudio({
        track: { youtubeUrl: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ' } as never,
        targetAudioPath,
        format: 'mp3',
      });
      const args = await readFile(argsPath, 'utf8');

      expect(args).toContain('https://music.youtube.com/watch?v=dQw4w9WgXcQ');
      expect(args).not.toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('uses yt-dlp YouTube search syntax for the fallback source', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yimzo-ytdlp-fallback-'));
    try {
      const argsPath = path.join(directory, 'args.txt');
      const scriptPath = path.join(directory, 'fake-ytdlp.js');
      const payload = { entries: [{ id: 'youtube123', title: 'Snooze', artist: 'SZA', duration: 202 }] };
      const script = [
        "const fs = require('node:fs');",
        "const [argsPath, ...args] = process.argv.slice(2);",
        "fs.writeFileSync(argsPath, args.join(String.fromCharCode(10)));",
        `process.stdout.write(${JSON.stringify(JSON.stringify(payload))});`,
      ].join('\n');
      await writeFile(scriptPath, script);

      const executor = new YtDlpTrackExecutor(process.execPath, false, 1, 0, [scriptPath, argsPath]);
      const candidates = await executor.searchCandidates('SZA - Snooze', 'youtube');
      const args = await readFile(argsPath, 'utf8');

      expect(args).toContain('ytsearch5:SZA - Snooze audio');
      expect(candidates[0]?.source).toBe('youtube');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

