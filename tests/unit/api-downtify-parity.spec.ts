import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '@yimsta/config';
import {
  MediaAssetStorage,
  readMp3Metadata,
  InMemoryMediaAssetRepository,
} from '@yimsta/domain';
import { createYimstaNestApp, type YimstaNestHandle } from '../../apps/api/src/create-app.js';
import { TrackPipelineProcessor } from '../../apps/worker/src/download-processor.js';
import { dispatchDownloadWorkerJob, syncDownloadQueuePauseState } from '../../apps/worker/src/main.js';

const execFileAsync = promisify(execFile);

function tokenFrom(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers['set-cookie'];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie) as string;
  const token = cookie?.match(/yimsta_token=([^;]+)/)?.[1];
  if (!token) throw new Error('Authentication cookie was not returned');
  return token;
}

function resolveSampleMp3(): string {
  const candidates = [
    path.resolve(process.cwd(), 'sample/SZA/SZA - Snooze.mp3'),
    path.resolve(process.cwd(), '../sample/SZA/SZA - Snooze.mp3'),
  ];
  for (const c of candidates) {
    if (fsSync.existsSync(c)) return c;
  }
  throw new Error('Sample MP3 not found for parity integration test');
}

async function createSampleWebp(dir: string): Promise<Buffer> {
  const webpPath = path.join(dir, 'sample.webp');
  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x1DB954:s=32x32',
    '-frames:v',
    '1',
    webpPath,
  ]);
  return fs.readFile(webpPath);
}

describe('Downtify API parity endpoints & safeguards', () => {
  const handles: YimstaNestHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (handles.length) await handles.pop()!.close().catch(() => {});
    while (tempDirs.length) await fs.rm(tempDirs.pop()!, { recursive: true, force: true }).catch(() => {});
  });

  async function bootTestApp() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-api-parity-'));
    tempDirs.push(root);
    const libraryPath = path.join(root, 'library');
    await fs.mkdir(libraryPath, { recursive: true });

    const enqueuedTracks: Array<{ trackJobId: string; priority?: number }> = [];
    const removedTracks: string[] = [];
    const queuedSet = new Set<string>();

    const handle = await createYimstaNestApp({
      mode: 'memory',
      mediaLibraryRoot: root,
      redisUnavailable: true,
      enableBackgroundLoops: false,
      envOverride: {
        ...process.env,
        NODE_ENV: 'test',
        DATA_DIR: path.join(root, 'data'),
        PREVIEW_DATA_DIR: path.join(root, 'preview'),
        JWT_SECRET: 'downtify-parity-user-secret-32chars',
        GUEST_JWT_SECRET: 'downtify-parity-guest-secret-32chars',
        PREVIEW_MODE: 'false',
        AUTO_REGISTER_SAMPLE_LIBRARY: 'false',
      },
      queuePort: {
        async enqueueDownloadTrack(trackJobId: string, priority?: number) {
          queuedSet.add(trackJobId);
          enqueuedTracks.push({ trackJobId, priority });
        },
        async hasDownloadTrackJob(trackJobId: string) {
          return queuedSet.has(trackJobId);
        },
        async removeDownloadTrackJob(trackJobId: string) {
          queuedSet.delete(trackJobId);
          removedTracks.push(trackJobId);
        },
        async enqueueReplacement() {},
      },
    });
    handles.push(handle);
    await handle.app.listen(0);
    const server = handle.app.getHttpServer();
    expect((server.address() as AddressInfo).port).toBeGreaterThan(0);

    const setup = await request(server)
      .post('/api/setup')
      .send({
        username: 'admin',
        password: 'password123',
        libraryName: 'Main',
        libraryPath,
      })
      .expect(201);
    const adminToken = tokenFrom(setup);

    await request(server)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ username: 'alice', password: 'password123', role: 'user' })
      .expect(201);

    const aliceLogin = await request(server)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'password123' })
      .expect(200);
    const aliceToken = tokenFrom(aliceLogin);

    return {
      root,
      libraryPath,
      handle,
      server,
      adminToken,
      aliceToken,
      enqueuedTracks,
      removedTracks,
      queuedSet,
    };
  }

  it('supports auth sessions, individual revocation, password change, and logout-all', async () => {
    const { server, aliceToken } = await bootTestApp();

    const secondLogin = await request(server)
      .post('/api/auth/login')
      .set('User-Agent', 'ParityTestBrowser/2.0')
      .send({ username: 'alice', password: 'password123' })
      .expect(200);
    const aliceToken2 = tokenFrom(secondLogin);

    const sessionsRes = await request(server)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    expect(sessionsRes.body.sessions.length).toBeGreaterThanOrEqual(2);
    const current = sessionsRes.body.sessions.find((s: { isCurrent: boolean }) => s.isCurrent);
    const other = sessionsRes.body.sessions.find((s: { isCurrent: boolean }) => !s.isCurrent);
    expect(current).toBeTruthy();
    expect(other).toBeTruthy();

    await request(server)
      .delete(`/api/auth/sessions/${other.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${aliceToken2}`)
      .expect(401);

    // Wrong current password rejected
    await request(server)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ currentPassword: 'wrongpassword', newPassword: 'newpassword456' })
      .expect(403);

    // Re-login to create another session, then change password and revoke others
    const thirdLogin = await request(server)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'password123' })
      .expect(200);
    const aliceToken3 = tokenFrom(thirdLogin);

    const pwRes = await request(server)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        currentPassword: 'password123',
        newPassword: 'newpassword456',
        revokeOtherSessions: true,
      })
      .expect(200);
    expect(pwRes.body).toEqual({ ok: true, revokedOtherSessions: 1 });

    // Other session is revoked while current session stays active
    await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${aliceToken3}`)
      .expect(401);
    await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    // Login with new password works, then logout-all invalidates all user sessions
    const fourthLogin = await request(server)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'newpassword456' })
      .expect(200);
    const aliceToken4 = tokenFrom(fourthLogin);

    await request(server)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${aliceToken4}`)
      .expect(200);

    await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(401);
    await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${aliceToken4}`)
      .expect(401);
  });

  it('supports song metadata editing with MP3 ID3 sync, song visibility/versions, artwork uploads with SSRF protection, and format-selective lyrics deletion', async () => {
    const { root, libraryPath, handle, server, adminToken, aliceToken } = await bootTestApp();
    const artistDir = path.join(libraryPath, 'SZA');
    await fs.mkdir(artistDir, { recursive: true });
    const mp3Path = path.join(artistDir, 'SZA - Snooze.mp3');
    await fs.copyFile(resolveSampleMp3(), mp3Path);

    const lrcPath = path.join(artistDir, 'SZA - Snooze.lrc');
    const elrcPath = path.join(artistDir, 'SZA - Snooze.elrc');
    await fs.writeFile(lrcPath, '[00:01.00]Line one\n[00:03.00]Line two\n[00:05.00]Line three\n', 'utf8');
    await fs.writeFile(elrcPath, '[00:01.00] <00:01.20>Word one\n[00:03.00] <00:03.20>Word two\n[00:05.00] <00:05.20>Word three\n', 'utf8');

    const lib = (await handle.ctx.catalogRepo.listLibraries())[0];
    await handle.ctx.catalogService.scanLibrary(lib.id);
    const songs = await handle.ctx.catalogRepo.listSongs();
    expect(songs).toHaveLength(1);
    const song = songs[0];

    // Non-admin blocked from admin metadata edits
    await request(server)
      .patch(`/api/songs/${song.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: 'Unauthorized' })
      .expect(403);

    // Admin updates metadata & tags
    const patchRes = await request(server)
      .patch(`/api/songs/${song.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Snooze (Studio)',
        album: 'SOS Deluxe',
        trackNumber: 4,
        discNumber: 1,
        year: 2023,
        genre: 'R&B',
        isrc: 'USRC12345678',
      })
      .expect(200);
    expect(patchRes.body.tagsSynced).toBe(true);
    expect(patchRes.body.song.title).toBe('Snooze (Studio)');
    expect(patchRes.body.song.album).toBe('SOS Deluxe');
    expect(patchRes.body.song.genre).toBe('R&B');

    const tags = await readMp3Metadata(mp3Path);
    expect(tags.title).toBe('Snooze (Studio)');
    expect(tags.album).toBe('SOS Deluxe');

    // Song versions endpoint
    const versionsRes = await request(server)
      .get(`/api/songs/${song.id}/versions`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(versionsRes.body.songId).toBe(song.id);
    expect(versionsRes.body.variants.original.available).toBe(true);

    // Upload song, artist, and album artwork via WebP binary body & verify SSRF blocking
    const webpBuffer = await createSampleWebp(root);
    await request(server)
      .post(`/api/songs/${song.id}/artwork`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Content-Type', 'image/webp')
      .send(webpBuffer)
      .expect(201);

    await request(server)
      .post(`/api/songs/${song.id}/artwork`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'http://127.0.0.1/evil.png' })
      .expect(400);

    await request(server)
      .post(`/api/artists/${song.artistId}/artwork`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'https://169.254.169.254/latest/meta-data/' })
      .expect(400);

    const artistArtRes = await request(server)
      .post(`/api/artists/${song.artistId}/artwork`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Content-Type', 'image/webp')
      .send(webpBuffer)
      .expect(201);
    expect(artistArtRes.body.artist.artworkVerified).toBe(true);
    expect(artistArtRes.body.artist.artworkUrl).toBe(`/api/artists/${song.artistId}/artwork`);

    await request(server).get(`/api/artists/${song.artistId}/artwork`).expect(200);

    await request(server)
      .delete(`/api/artists/${song.artistId}/artwork`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    await request(server).get(`/api/artists/${song.artistId}/artwork`).expect(404);

    if (song.albumId) {
      await request(server)
        .post(`/api/albums/${song.albumId}/artwork`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Content-Type', 'image/webp')
        .send(webpBuffer)
        .expect(201);
      await request(server).get(`/api/albums/${song.albumId}/artwork`).expect(200);
    }

    // Format-selective lyrics deletion removes only .lrc first, leaving .elrc active
    await request(server)
      .delete(`/api/songs/${song.id}/lyrics?format=bad`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(400);

    await request(server)
      .delete(`/api/songs/${song.id}/lyrics?format=lrc`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(fsSync.existsSync(lrcPath)).toBe(false);
    expect(fsSync.existsSync(elrcPath)).toBe(true);

    const lyricsAfterLrcDelete = await request(server)
      .get(`/api/songs/${song.id}/lyrics`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(lyricsAfterLrcDelete.body.lrc).toBeNull();
    expect(lyricsAfterLrcDelete.body.elrc).toContain('Word one');

    // Visibility toggle + /api/songs/hidden route precedence
    await request(server)
      .patch(`/api/songs/${song.id}/visibility`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isHidden: true })
      .expect(200);

    await request(server)
      .get(`/api/songs/${song.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(404);

    await request(server)
      .get('/api/songs/hidden')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    const hiddenRes = await request(server)
      .get('/api/songs/hidden')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(hiddenRes.body.songs).toHaveLength(1);
    expect(hiddenRes.body.songs[0].id).toBe(song.id);

    await request(server)
      .patch(`/api/songs/${song.id}/visibility`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isHidden: false })
      .expect(200);
  });

  it('supports playlist copy, M3U export, batch/clear favorites, library summary & disk usage', async () => {
    const { libraryPath, handle, server, adminToken, aliceToken } = await bootTestApp();
    const artistDir = path.join(libraryPath, 'SZA');
    await fs.mkdir(artistDir, { recursive: true });
    await fs.copyFile(resolveSampleMp3(), path.join(artistDir, 'SZA - Snooze.mp3'));

    const lib = (await handle.ctx.catalogRepo.listLibraries())[0];
    await handle.ctx.catalogService.scanLibrary(lib.id);
    const [song] = await handle.ctx.catalogRepo.listSongs();

    const createPl = await request(server)
      .post('/api/playlists')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ name: 'Late Night Mix' })
      .expect(201);
    const plId = createPl.body.playlist.id as number;

    await request(server)
      .post(`/api/playlists/${plId}/songs`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ songIds: [song.id] })
      .expect(201);

    // Admin cannot copy Alice's private unshared playlist
    await request(server)
      .post(`/api/playlists/${plId}/copy`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Stolen' })
      .expect(404);

    // Alice copies her playlist & exports M3U
    const copyRes = await request(server)
      .post(`/api/playlists/${plId}/copy`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ name: 'Late Night Copy' })
      .expect(201);
    expect(copyRes.body.playlist.name).toBe('Late Night Copy');

    const copiedDetail = await request(server)
      .get(`/api/playlists/${copyRes.body.playlist.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(copiedDetail.body.songIds).toEqual([song.id]);

    const m3uRes = await request(server)
      .get(`/api/playlists/${plId}/m3u`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(m3uRes.headers['content-type']).toContain('audio/x-mpegurl');
    const m3uText =
      typeof m3uRes.text === 'string'
        ? m3uRes.text
        : Buffer.isBuffer(m3uRes.body)
          ? m3uRes.body.toString('utf8')
          : String(m3uRes.body ?? '');
    expect(m3uText).toContain('#EXTM3U');
    expect(m3uText).toContain('#PLAYLIST:Late Night Mix');
    expect(m3uText).toContain('Snooze');

    // Batch favorites + clear
    const favPut = await request(server)
      .put('/api/favorites')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ songIds: [song.id] })
      .expect(200);
    expect(favPut.body.songIds).toEqual([song.id]);

    const favClear = await request(server)
      .delete('/api/favorites')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(favClear.body).toEqual({ ok: true, cleared: 1, songIds: [] });

    // Library summary & usage
    const userSummary = await request(server)
      .get('/api/library/summary')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(userSummary.body.totalSongs).toBe(1);
    expect(userSummary.body.hiddenSongs).toBeUndefined();

    const adminSummary = await request(server)
      .get('/api/library/summary')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminSummary.body.totalSongs).toBe(1);
    expect(adminSummary.body.hiddenSongs).toBe(0);

    await request(server)
      .get('/api/library/usage')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    const usageRes = await request(server)
      .get('/api/library/usage')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(usageRes.body.libraries).toHaveLength(1);
    expect(usageRes.body.totalDiskBytes).toBeGreaterThan(0);
  });

  it('supports blocked artists filtering, preview/similar validation, listening stats, and hides internal keys from global settings', async () => {
    const { libraryPath, handle, server, adminToken, aliceToken } = await bootTestApp();
    const artistDir = path.join(libraryPath, 'SZA');
    await fs.mkdir(artistDir, { recursive: true });
    await fs.copyFile(resolveSampleMp3(), path.join(artistDir, 'SZA - Snooze.mp3'));

    const lib = (await handle.ctx.catalogRepo.listLibraries())[0];
    await handle.ctx.catalogService.scanLibrary(lib.id);
    const [song] = await handle.ctx.catalogRepo.listSongs();

    // Blocked artists CRUD
    await request(server)
      .post('/api/discovery/blocked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ artist: 'SZA' })
      .expect(201);

    const blockedList = await request(server)
      .get('/api/discovery/blocked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(blockedList.body.artists.map((a: { artist: string }) => a.artist)).toEqual(['SZA']);
    expect(handle.ctx.memoryStore!.data.blockedArtists).toHaveLength(1);

    // Local discovery home omits blocked artist SZA for Alice, while Admin still sees SZA
    const aliceHome = await request(server)
      .get('/api/discovery/home')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(aliceHome.body.recentlyAdded).toEqual([]);

    const adminHome = await request(server)
      .get('/api/discovery/home')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminHome.body.recentlyAdded.length).toBeGreaterThanOrEqual(1);

    await request(server)
      .delete('/api/discovery/blocked?artist=SZA')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    // Preview validation check
    await request(server)
      .get('/api/discovery/preview')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(400);

    // Listening stats + playId deduplication + Year in Review
    const playRes1 = await request(server)
      .post('/api/stats/listens')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        playId: 'play-1',
        songId: song.id,
        title: 'Snooze',
        artist: 'SZA',
        genre: 'R&B',
        durationSeconds: 202,
        playedAt: '2026-06-15T12:00:00.000Z',
      })
      .expect(201);
    expect(playRes1.body.duplicate).toBe(false);

    const playResDup = await request(server)
      .post('/api/stats/listens')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        playId: 'play-1',
        songId: song.id,
        title: 'Snooze',
        artist: 'SZA',
        genre: 'R&B',
        durationSeconds: 202,
        playedAt: '2026-06-15T12:00:00.000Z',
      })
      .expect(201);
    expect(playResDup.body.duplicate).toBe(true);
    expect(playResDup.body.totalRecorded).toBe(1);

    const statsRes = await request(server)
      .get('/api/stats')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(statsRes.body.totalPlays).toBe(1);
    expect(statsRes.body.totalListeningSeconds).toBe(202);
    expect(statsRes.body.topTracks[0].songId).toBe(song.id);

    const yearRes = await request(server)
      .get('/api/stats/year?year=2026')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(yearRes.body.year).toBe(2026);
    expect(yearRes.body.totalPlays).toBe(1);
    expect(yearRes.body.topMonth).toEqual({ month: 6, plays: 1, totalSeconds: 202 });

    // Confirm blocked_artists and listen_events use dedicated store collections rather than settings JSON blobs
    expect(handle.ctx.memoryStore!.data.blockedArtists).toHaveLength(0);
    expect(handle.ctx.memoryStore!.data.listenEvents).toHaveLength(1);
    const settingsKeys = [...handle.ctx.memoryStore!.data.settings.keys()];
    expect(settingsKeys.some((k) => k.startsWith('stats:') || k.startsWith('discover:'))).toBe(false);

    const globalSettings = await request(server)
      .get('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Object.keys(globalSettings.body).some((k) => k.startsWith('stats:') || k.startsWith('discover:'))).toBe(false);

    await request(server)
      .delete('/api/stats/listens')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(handle.ctx.memoryStore!.data.listenEvents).toHaveLength(0);
  });

  it('supports single download job inspection, job/track retry, queue pause/resume, missing tracks, and OpenAPI parity', async () => {
    const { handle, server, adminToken, aliceToken, enqueuedTracks, removedTracks } = await bootTestApp();

    const created = await request(server)
      .post('/api/downloader/jobs')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        tracks: [
          {
            title: 'Retry Track 1',
            artist: 'Test Artist',
            youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          },
          {
            title: 'Retry Track 2',
            artist: 'Test Artist',
            youtubeUrl: 'https://www.youtube.com/watch?v=9bZkp7q19f0',
          },
        ],
      })
      .expect(201);

    const jobId = created.body.job.id as string;
    const [track1, track2] = created.body.tracks as Array<{ id: string }>;

    const jobDetail = await request(server)
      .get(`/api/downloader/jobs/${jobId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(jobDetail.body.tracks).toHaveLength(2);

    // Mark track 1 failed via repository
    await handle.ctx.pipelineRepo.updateDownloadTrackStatusWithOutbox({
      trackJobId: track1.id,
      status: 'failed',
      error: 'Simulated failure',
      outboxEvent: {
        eventId: 'evt-fail-1',
        eventType: 'download.track.failed',
        aggregateType: 'download_track',
        aggregateId: track1.id,
        aggregateVersion: 2,
        occurredAt: new Date().toISOString(),
        traceId: 'trace-fail-1',
        payload: { downloadJobId: jobId, trackJobId: track1.id, status: 'failed' },
      },
    });

    // Missing queue tracks exposes track 1 to owner and admin
    const missingRes = await request(server)
      .get('/api/downloader/queue/missing')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(missingRes.body.items.map((item: { trackId: string }) => item.trackId)).toEqual([track1.id]);

    // Pause / state / resume queue controls (admin only for pause/resume)
    await request(server)
      .post('/api/downloader/queue/pause')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    await request(server)
      .post('/api/downloader/queue/pause')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const statePaused = await request(server)
      .get('/api/downloader/queue/state')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(statePaused.body.paused).toBe(true);
    expect(statePaused.body.counts.failed).toBe(1);

    await request(server)
      .post('/api/downloader/queue/resume')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Retry track 1 individually
    const retryTrackRes = await request(server)
      .post(`/api/downloader/tracks/${track1.id}/retry`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({})
      .expect(200);
    expect(retryTrackRes.body.retriedCount).toBe(1);
    expect(removedTracks).toContain(track1.id);
    expect(enqueuedTracks.filter((e) => e.trackJobId === track1.id).length).toBeGreaterThanOrEqual(2);

    // Cancel job (now both tracks cancelled), then retry whole job with includeCancelled=true
    await request(server)
      .delete(`/api/downloader/jobs/${jobId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    const retryJobRes = await request(server)
      .post(`/api/downloader/jobs/${jobId}/retry`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ includeCancelled: true })
      .expect(200);
    expect(retryJobRes.body.retriedCount).toBe(2);
    expect(retryJobRes.body.retriedTracks.map((t: { id: string }) => t.id)).toEqual(
      expect.arrayContaining([track1.id, track2.id]),
    );

    // OpenAPI spec uses /api server prefix with relative paths and advertises complete Downtify parity routes + schemas
    const openApiRes = await request(server).get('/api/docs.json').expect(200);
    expect(openApiRes.body.servers?.[0]?.url).toMatch(/\/api$/);
    const pathKeys = Object.keys(openApiRes.body.paths ?? {});
    expect(pathKeys.some((p) => p.startsWith('/api/'))).toBe(false);
    expect(openApiRes.body.paths['/auth/sessions']).toBeTruthy();
    expect(openApiRes.body.paths['/songs/{id}/versions']).toBeTruthy();
    expect(openApiRes.body.paths['/playlists/{id}/m3u']).toBeTruthy();
    expect(openApiRes.body.paths['/discovery/similar']).toBeTruthy();
    expect(openApiRes.body.paths['/discovery/artists/{provider}/{externalId}']).toBeTruthy();
    expect(openApiRes.body.paths['/library/download-collection']).toBeTruthy();
    expect(openApiRes.body.paths['/stats/year']).toBeTruthy();
    expect(openApiRes.body.paths['/downloader/queue/pause']).toBeTruthy();
    expect(openApiRes.body.paths['/songs/{id}/separate']).toBeTruthy();
    expect(openApiRes.body.paths['/karaoke/sessions/{id}/play']).toBeTruthy();
    expect(openApiRes.body.paths['/youtube/cookies']).toBeTruthy();
    expect(openApiRes.body.paths['/docs.json']).toBeTruthy();
    expect(openApiRes.body.paths['/metrics']).toBeUndefined();
    expect(openApiRes.body.paths['/openapi.json']).toBeUndefined();
    expect(openApiRes.body.components?.schemas?.SongDto).toBeTruthy();
    expect(openApiRes.body.components?.schemas?.RecordListenRequest).toBeTruthy();
    expect(openApiRes.body.components?.schemas?.DownloadCollectionRequest).toBeTruthy();
  });

  it('enforces downloadQueuePaused inside worker pause sync, dispatch deferral, and TrackPipelineProcessor', async () => {
    const { handle, server, adminToken, aliceToken } = await bootTestApp();
    const downloadCalls: string[] = [];

    const created = await request(server)
      .post('/api/downloader/jobs')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        tracks: [{ title: 'Paused Track', artist: 'SZA', youtubeUrl: 'https://youtube.com/watch?v=dQw4w9WgXcQ' }],
      })
      .expect(201);
    const trackId = created.body.tracks[0].id as string;

    // Admin pauses the queue
    await request(server)
      .post('/api/downloader/queue/pause')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(await handle.ctx.pipelineRepo.isDownloadQueuePaused?.()).toBe(true);

    // syncDownloadQueuePauseState pauses BullMQ queue when persisted state is paused
    let bullPaused = false;
    const mockBullQueue = {
      isPaused: async () => bullPaused,
      pause: async () => {
        bullPaused = true;
      },
      resume: async () => {
        bullPaused = false;
      },
    };
    await syncDownloadQueuePauseState({
      pipelineRepo: handle.ctx.pipelineRepo,
      downloadQueue: mockBullQueue,
    });
    expect(bullPaused).toBe(true);

    // TrackPipelineProcessor refuses to transition or download while paused
    const workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-pause-worker-'));
    tempDirs.push(workRoot);
    const mediaRepo = new InMemoryMediaAssetRepository(handle.ctx.store!);
    const mediaStorage = new MediaAssetStorage(
      path.join(workRoot, 'media'),
      path.join(workRoot, 'staging'),
      mediaRepo,
    );
    const processor = new TrackPipelineProcessor({
      pipelineRepo: handle.ctx.pipelineRepo,
      catalogRepo: handle.ctx.catalogRepo,
      catalogService: handle.ctx.catalogService,
      mediaStorage,
      lyricsService: handle.ctx.lyricsService,
      audioEngine: { health: async () => ({ ok: false, cudaAvailable: false }) } as any,
      executor: {
        resolveQuery: async () => ({ type: 'track', tracks: [], hasMore: false, nextOffset: 0 }),
        downloadTrack: async () => {
          downloadCalls.push('called');
          throw new Error('Should not execute while paused');
        },
      },
      downloadsDir: path.join(workRoot, 'downloads'),
      defaultLibraryId: 1,
      logger: createLogger({ level: 'silent' }),
    });

    await processor.processTrackJob(trackId);
    expect(downloadCalls).toHaveLength(0);
    const trackAfterProcessor = (await handle.ctx.pipelineRepo.findDownloadTrackJob!(trackId))!.track;
    expect(trackAfterProcessor.status).toBe('queued');

    // dispatchDownloadWorkerJob invokes delayPausedJob without running processTrackJob
    let delayed = false;
    await dispatchDownloadWorkerJob(
      processor,
      { name: 'process-track', data: { trackJobId: trackId } },
      {
        pipelineRepo: handle.ctx.pipelineRepo,
        delayPausedJob: async () => {
          delayed = true;
        },
      },
    );
    expect(delayed).toBe(true);
    expect(downloadCalls).toHaveLength(0);

    // Resuming syncs BullMQ queue back to resumed
    await request(server)
      .post('/api/downloader/queue/resume')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    await syncDownloadQueuePauseState({
      pipelineRepo: handle.ctx.pipelineRepo,
      downloadQueue: mockBullQueue,
    });
    expect(bullPaused).toBe(false);
  });
  it('supports collaborative playlist editors while keeping sharing and metadata owner-only', async () => {
    const { libraryPath, handle, server, adminToken, aliceToken } = await bootTestApp();
    const artistDir = path.join(libraryPath, 'SZA');
    await fs.mkdir(artistDir, { recursive: true });
    await fs.copyFile(resolveSampleMp3(), path.join(artistDir, 'SZA - Snooze.mp3'));
    const lib = (await handle.ctx.catalogRepo.listLibraries())[0];
    await handle.ctx.catalogService.scanLibrary(lib.id);
    const [song] = await handle.ctx.catalogRepo.listSongs();

    const createdPlaylist = await request(server)
      .post('/api/playlists')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ name: 'Shared Mix' })
      .expect(201);
    const playlistId = createdPlaylist.body.playlist.id as number;

    const bobCreated = await request(server)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ username: 'bob', password: 'password123', role: 'user' })
      .expect(201);
    const bobId = bobCreated.body.user.id as number;
    const bobLogin = await request(server)
      .post('/api/auth/login')
      .send({ username: 'bob', password: 'password123' })
      .expect(200);
    const bobToken = tokenFrom(bobLogin);

    await request(server)
      .post(`/api/playlists/${playlistId}/share`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ shares: [{ userId: bobId, permission: 'edit' }] })
      .expect(201);

    const sharedDetail = await request(server)
      .get(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(sharedDetail.body.playlist.isOwner).toBe(false);
    expect(sharedDetail.body.playlist.canEdit).toBe(true);
    expect(sharedDetail.body.playlist.permission).toBe('edit');
    expect(sharedDetail.body.sharedUsers).toContainEqual({
      id: bobId,
      username: 'bob',
      permission: 'edit',
    });

    await request(server)
      .post(`/api/playlists/${playlistId}/songs`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ songIds: [song.id] })
      .expect(201);
    const afterEdit = await request(server)
      .get(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(afterEdit.body.songIds).toEqual([song.id]);

    await request(server)
      .patch(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ name: 'Bob renamed it' })
      .expect(404);
    await request(server)
      .post(`/api/playlists/${playlistId}/share`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ shares: [] })
      .expect(403);

    // The legacy userIds payload remains supported and grants view-only access.
    await request(server)
      .post(`/api/playlists/${playlistId}/share`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ userIds: [bobId] })
      .expect(201);
    const viewDetail = await request(server)
      .get(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(viewDetail.body.playlist.canEdit).toBe(false);
    expect(viewDetail.body.playlist.permission).toBe('view');
    await request(server)
      .post(`/api/playlists/${playlistId}/songs`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ songIds: [song.id] })
      .expect(403);
  });

});
