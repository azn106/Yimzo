import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SONG_ARTWORK_CACHE_TTL_MS,
  SongArtworkResolver,
  isMatchingTrackCandidate,
} from '../../apps/worker/src/song-artwork-resolver.js';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-song-art-resolver-'));
  tempDirs.push(dir);
  return dir;
}

async function generateCover(
  dir: string,
  ext: 'jpg' | 'png' | 'webp',
  color = '0xE11D48',
): Promise<Buffer> {
  const out = path.join(dir, `cover-${color}.${ext}`);
  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=${color}:s=48x48`,
    '-frames:v',
    '1',
    out,
  ]);
  return fs.readFile(out);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('SongArtworkResolver', () => {
  it('validates multi-artist and benign edition matching while rejecting wrong artists and variants', () => {
    expect(
      isMatchingTrackCandidate(
        {
          title: 'Snooze (feat. Justin Bieber) - Remastered 2023',
          artist: 'SZA, Justin Bieber',
          artists: ['SZA', 'Justin Bieber'],
        },
        {
          title: 'Snooze',
          artist: 'SZA',
        },
      ),
    ).toBe(true);

    expect(
      isMatchingTrackCandidate(
        { title: "Don't Stop Believin'", artist: 'Journey' },
        { title: 'Dont Stop Believin (Deluxe Edition)', artist: 'Journey' },
      ),
    ).toBe(true);

    expect(
      isMatchingTrackCandidate(
        { title: 'Snooze', artist: 'SZA' },
        { title: 'Snooze', artist: 'Different Artist' },
      ),
    ).toBe(false);

    expect(
      isMatchingTrackCandidate(
        { title: 'Snooze', artist: 'SZA' },
        { title: 'Snooze (Acoustic)', artist: 'SZA' },
      ),
    ).toBe(false);

    expect(
      isMatchingTrackCandidate(
        { title: 'Snooze', artist: 'SZA' },
        { title: 'Snooze (Remix)', artist: 'SZA' },
      ),
    ).toBe(false);
  });

  it('rejects corrupt primary image bytes and falls back to Spotify / YouTube / Deezer / iTunes / MusicBrainz', async () => {
    const dir = await makeTempDir();
    const validPng = await generateCover(dir, 'png', '0x10B981');
    const validJpg = await generateCover(dir, 'jpg', '0x3B82F6');
    const corruptBytes = Buffer.from('not-actually-an-image');

    // 1. Primary URL corrupt -> Spotify oEmbed succeeds
    const spotifyResolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        if (String(input).startsWith('https://open.spotify.com/oembed')) {
          return new Response(
            JSON.stringify({ thumbnail_url: 'https://i.scdn.co/image/spotify-cover.png' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('not found', { status: 404 });
      },
      fetchArtworkFn: async (url) => {
        if (url === 'https://cdn.example.com/broken.jpg') {
          return { buffer: corruptBytes, mime: 'image/jpeg' };
        }
        if (url === 'https://i.scdn.co/image/spotify-cover.png') {
          return { buffer: validPng, mime: 'image/png' };
        }
        return null;
      },
    });

    const spotifyHit = await spotifyResolver.resolve({
      title: 'Snooze',
      artist: 'SZA',
      spotifyUrl: 'https://open.spotify.com/track/4iZ4pt7kvcaH6Yo8UoZ4s2',
      artworkUrl: 'https://cdn.example.com/broken.jpg',
    });
    expect(spotifyHit?.source).toBe('spotify-oembed');
    expect(spotifyHit?.mime).toBe('image/png');
    expect(spotifyHit?.buffer.equals(validPng)).toBe(true);

    // 2. Spotify/YouTube fail -> Deezer album cover succeeds (and skips mismatched artists/variants)
    const deezerResolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.deezer.com/search')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  title: 'Snooze (Acoustic)',
                  artist: { name: 'SZA' },
                  album: { cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/wrong.jpg' },
                },
                {
                  title: 'Snooze',
                  artist: { name: 'Cover Band' },
                  album: { cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/imposter.jpg' },
                },
                {
                  title: 'Snooze',
                  artist: { name: 'SZA' },
                  album: { cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/real-sos.jpg' },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      },
      fetchArtworkFn: async (url) => {
        if (url === 'https://e-cdns-images.dzcdn.net/images/cover/real-sos.jpg') {
          return { buffer: validJpg, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const deezerHit = await deezerResolver.resolve({
      title: 'Snooze (Explicit)',
      artist: 'SZA, Justin Bieber',
      artists: ['SZA', 'Justin Bieber'],
    });
    expect(deezerHit?.source).toBe('deezer');
    expect(deezerHit?.sourceUrl).toBe('https://e-cdns-images.dzcdn.net/images/cover/real-sos.jpg');
    expect(deezerHit?.buffer.equals(validJpg)).toBe(true);

    // 3. Deezer fails -> iTunes multi-artist / 600x600 upgrade succeeds
    const itunesResolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.startsWith('https://itunes.apple.com/search')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  trackName: 'Snooze',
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
        if (url === 'https://is1-ssl.mzstatic.com/image/thumb/art/600x600bb.jpg') {
          return { buffer: validJpg, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const itunesHit = await itunesResolver.resolve({
      title: 'Snooze (feat. Justin Bieber)',
      artist: 'SZA, Justin Bieber',
      artists: ['SZA', 'Justin Bieber'],
    });
    expect(itunesHit?.source).toBe('itunes');
    expect(itunesHit?.sourceUrl).toBe('https://is1-ssl.mzstatic.com/image/thumb/art/600x600bb.jpg');

    // 4. Deezer/iTunes fail -> MusicBrainz + Cover Art Archive succeeds
    const mbResolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.startsWith('https://musicbrainz.org/ws/2/recording/')) {
          return new Response(
            JSON.stringify({
              recordings: [
                {
                  title: 'Snooze',
                  'artist-credit': [{ name: 'SZA' }],
                  releases: [
                    { id: 'rel-123', 'release-group': { id: 'rg-456' } },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      },
      fetchArtworkFn: async (url) => {
        if (url === 'https://coverartarchive.org/release/rel-123/front-500') {
          return { buffer: validPng, mime: 'image/png' };
        }
        return null;
      },
    });

    const mbHit = await mbResolver.resolve({ title: 'Snooze', artist: 'SZA' });
    expect(mbHit?.source).toBe('coverartarchive');
    expect(mbHit?.buffer.equals(validPng)).toBe(true);
  });

  it('does not let cached YouTube thumbnails override canonical art or cross album boundaries', async () => {
    const dir = await makeTempDir();
    const cacheDir = path.join(dir, 'cache');
    const videoThumbnail = await generateCover(dir, 'jpg', '0xF97316');
    const canonicalCover = await generateCover(dir, 'png', '0x2563EB');
    const otherAlbumCover = await generateCover(dir, 'webp', '0x16A34A');
    const youtubeUrl = 'https://img.youtube.com/vi/video000001/hqdefault.jpg';
    const canonicalUrl = 'https://i.scdn.co/image/canonical-album-a.jpg';
    const otherAlbumUrl = 'https://i.scdn.co/image/canonical-album-b.webp';

    const resolver = new SongArtworkResolver({
      cacheDir,
      retryDelayMs: 1,
      fetchFn: async () => new Response('{}', { status: 404 }),
      fetchArtworkFn: async (url) => {
        if (url === youtubeUrl) return { buffer: videoThumbnail, mime: 'image/jpeg' };
        if (url === canonicalUrl) return { buffer: canonicalCover, mime: 'image/png' };
        if (url === otherAlbumUrl) return { buffer: otherAlbumCover, mime: 'image/webp' };
        return null;
      },
    });

    const first = await resolver.resolve({
      title: 'Same Song',
      artist: 'Same Artist',
      album: 'Album A',
      artworkUrl: youtubeUrl,
    });
    expect(first?.source).toBe('youtube-supplied-url');
    expect(first?.buffer.equals(videoThumbnail)).toBe(true);

    // The cached video thumbnail is only a fallback; canonical album artwork wins.
    const second = await resolver.resolve({
      title: 'Same Song',
      artist: 'Same Artist',
      album: 'Album A',
      artworkUrl: canonicalUrl,
    });
    expect(second?.fromCache).toBeUndefined();
    expect(second?.buffer.equals(canonicalCover)).toBe(true);

    // The same song/artist on another album gets its own cache entry.
    const third = await resolver.resolve({
      title: 'Same Song',
      artist: 'Same Artist',
      album: 'Album B',
      artworkUrl: otherAlbumUrl,
    });
    expect(third?.fromCache).toBeUndefined();
    expect(third?.buffer.equals(otherAlbumCover)).toBe(true);
  });

  it('caches resolved artwork for 30 days and refreshes after TTL expiration', async () => {
    const dir = await makeTempDir();
    const cacheDir = path.join(dir, 'cache');
    const coverV1 = await generateCover(dir, 'jpg', '0xF59E0B');
    const coverV2 = await generateCover(dir, 'png', '0x8B5CF6');

    let currentTime = new Date('2026-01-01T00:00:00Z');
    let providerCalls = 0;

    const resolver = new SongArtworkResolver({
      cacheDir,
      retryDelayMs: 1,
      now: () => currentTime,
      fetchFn: async () => new Response('{}', { status: 404 }),
      fetchArtworkFn: async (url) => {
        providerCalls++;
        return url.includes('v1')
          ? { buffer: coverV1, mime: 'image/jpeg' }
          : { buffer: coverV2, mime: 'image/png' };
      },
    });

    const first = await resolver.resolve({
      title: 'Snooze',
      artist: 'SZA',
      artworkUrl: 'https://i.scdn.co/image/v1.jpg',
    });
    expect(first?.fromCache).toBeUndefined();
    expect(providerCalls).toBe(1);

    // Within 30 days -> cache hit, 0 provider calls
    currentTime = new Date(currentTime.getTime() + SONG_ARTWORK_CACHE_TTL_MS - 60_000);
    const second = await resolver.resolve({
      title: 'Snooze',
      artist: 'SZA',
      artworkUrl: 'https://i.scdn.co/image/v2.png',
    });
    expect(second?.fromCache).toBe(true);
    expect(second?.buffer.equals(coverV1)).toBe(true);
    expect(providerCalls).toBe(1);

    // At or past 30 days -> TTL expired, re-fetches v2
    currentTime = new Date(currentTime.getTime() + 120_000);
    const third = await resolver.resolve({
      title: 'Snooze',
      artist: 'SZA',
      artworkUrl: 'https://i.scdn.co/image/v2.png',
    });
    expect(third?.fromCache).toBeUndefined();
    expect(third?.buffer.equals(coverV2)).toBe(true);
    expect(providerCalls).toBe(2);
  });

  it('correctly resolves artwork and sanitizes artist-prefixed titles and holiday editions for Mariah Carey — All I Want for Christmas Is You', async () => {
    const dir = await makeTempDir();
    const validJpg = await generateCover(dir, 'jpg', '0xDC2626');

    const resolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.deezer.com/search')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  title: 'All I Want for Christmas Is You (Extra Festive Edition)',
                  artist: { name: 'Mariah Carey' },
                  album: { cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/mariah-christmas.jpg' },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      },
      fetchArtworkFn: async (url) => {
        if (url === 'https://e-cdns-images.dzcdn.net/images/cover/mariah-christmas.jpg') {
          return { buffer: validJpg, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const hit = await resolver.resolve({
      title: 'Mariah Carey — All I Want for Christmas Is You',
      artist: 'Mariah Carey',
    });
    expect(hit?.source).toBe('deezer');
    expect(hit?.buffer.equals(validJpg)).toBe(true);
  });

  it('retains valid YouTube-supplied artwork URLs and falls back when supplied artwork is invalid', async () => {
    const dir = await makeTempDir();
    const validJpg = await generateCover(dir, 'jpg', '0x123456');
    const ytUrl = 'https://i.ytimg.com/vi/testvid123/hqdefault.jpg';

    const resolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchArtworkFn: async (url) => {
        if (url === ytUrl) {
          return { buffer: validJpg, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const hit = await resolver.resolve({
      title: 'All I Want for Christmas Is You',
      artist: 'Mariah Carey',
      artworkUrl: ytUrl,
    });
    expect(hit?.source).toBe('youtube-supplied-url');
    expect(hit?.buffer.equals(validJpg)).toBe(true);

    // Invalid supplied artwork falls back to canonical provider (e.g. iTunes)
    const fallbackResolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.startsWith('https://itunes.apple.com/search')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  trackName: 'All I Want for Christmas Is You',
                  artistName: 'Mariah Carey',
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
        if (url === 'https://is1-ssl.mzstatic.com/image/thumb/art/600x600bb.jpg') {
          return { buffer: validJpg, mime: 'image/jpeg' };
        }
        return null;
      },
    });

    const fallbackHit = await fallbackResolver.resolve({
      title: 'All I Want for Christmas Is You',
      artist: 'Mariah Carey',
      artworkUrl: 'https://invalid-domain.example/bad.jpg',
    });
    expect(fallbackHit?.source).toBe('itunes');
    expect(fallbackHit?.buffer.equals(validJpg)).toBe(true);
  });

  it('uses Deezer only after the other canonical metadata providers fail', async () => {
    const dir = await makeTempDir();
    const validJpg = await generateCover(dir, 'jpg', '0x0EA5E9');
    const providerCalls: string[] = [];

    const resolver = new SongArtworkResolver({
      retryDelayMs: 1,
      fetchFn: async (input) => {
        const url = String(input);
        providerCalls.push(url);
        if (url.startsWith('https://itunes.apple.com/search')) {
          return new Response(JSON.stringify({ results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.startsWith('https://musicbrainz.org/ws/2/recording/')) {
          return new Response(JSON.stringify({ recordings: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.startsWith('https://api.deezer.com/search')) {
          return new Response(
            JSON.stringify({
              data: [{
                title: 'Fallback Song',
                artist: { name: 'Fallback Artist' },
                album: { cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/fallback.jpg' },
              }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      },
      fetchArtworkFn: async (url) => url.includes('/fallback.jpg')
        ? { buffer: validJpg, mime: 'image/jpeg' }
        : null,
    });

    const hit = await resolver.resolve({ title: 'Fallback Song', artist: 'Fallback Artist' });
    const itunesIndex = providerCalls.findIndex((url) => url.startsWith('https://itunes.apple.com/search'));
    const musicBrainzIndex = providerCalls.findIndex((url) => url.startsWith('https://musicbrainz.org/ws/2/recording/'));
    const deezerIndex = providerCalls.findIndex((url) => url.startsWith('https://api.deezer.com/search'));

    expect(hit?.source).toBe('deezer');
    expect(itunesIndex).toBeGreaterThanOrEqual(0);
    expect(musicBrainzIndex).toBeGreaterThan(itunesIndex);
    expect(deezerIndex).toBeGreaterThan(musicBrainzIndex);
    expect(hit?.buffer.equals(validJpg)).toBe(true);
  });

});
