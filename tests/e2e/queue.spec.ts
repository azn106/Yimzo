import { expect, test } from '@playwright/test';

test('Yimzo Downloads manager renders live queue, filters failed tracks and pauses queue', async ({ page }) => {
  let paused = false;
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimly: 'https://yimly.example.invalid', yimsta: 'https://yimsta.example.invalid', yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true };
    else if (pathname === '/api/queue') payload = [
      { song: { song_id: 'active-1', url: '', artwork: '', title: 'Midnight City', artist: 'M83', album: 'Hurry Up, We’re Dreaming', duration: 244 }, status: 'downloading', progress: 62, message: '', track_job_id: 'track-active', download_job_id: 'job-active' },
      { song: { song_id: 'queued-1', url: '', artwork: '', title: 'Wait', artist: 'M83', album: 'Hurry Up, We’re Dreaming', duration: 307 }, status: 'queued', progress: 0, message: '', track_job_id: 'track-queued', download_job_id: 'job-queued' },
      { song: { song_id: 'failed-1', url: '', artwork: '', title: 'Outro', artist: 'M83', album: 'Hurry Up, We’re Dreaming', duration: 243 }, status: 'error', progress: 0, message: 'No usable source found', track_job_id: 'track-failed', download_job_id: 'job-failed' },
    ];
    else if (pathname === '/api/queue/state') payload = { paused, counts: { queued: 1, downloading: 1, processing: 0, failed: 1, cancelled: 0, ready: 0 }, bullmq: { waiting: 1, active: 1 } };
    else if (pathname === '/api/downloader/queue/missing') payload = { items: [] };
    else if (pathname === '/api/queue/pause') { paused = true; payload = { ok: true, paused: true }; }
    else if (pathname === '/api/queue/resume') { paused = false; payload = { ok: true, paused: false }; }
    else if (pathname.startsWith('/api/downloader/tracks/') && pathname.endsWith('/retry')) payload = {
      ok: true,
      job: {
        id: 'job-failed', userId: 1, libraryId: 1, sourceUrlOrQuery: 'M83',
        status: 'queued', totalTracks: 1, completedTracks: 0, failedTracks: 0,
        error: null, createdAt: '2026-12-25T00:00:00.000Z', updatedAt: '2026-12-25T00:00:00.000Z',
      },
      retriedCount: 1,
      retriedTracks: [{
        id: 'track-failed', downloadJobId: 'job-failed', title: 'Outro', artist: 'M83',
        album: 'Hurry Up, We’re Dreaming', duration: 243, spotifyUrl: null, youtubeUrl: null,
        artworkUrl: null, status: 'queued', songId: null, sessionId: null, queueItemId: null,
        error: null, aggregateVersion: 1,
        createdAt: '2026-12-25T00:00:00.000Z', updatedAt: '2026-12-25T00:00:00.000Z',
      }],
    };
    else if (pathname.startsWith('/api/downloader/')) payload = { ok: true };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/queue');
  await expect(page.locator('main[data-page="downloads"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Downloads', exact: true })).toBeVisible();
  await expect(page.getByText('Midnight City', { exact: true })).toBeVisible();
  await expect(page.getByText('1 in progress · 1 queued · 1 failed')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Queue health', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Download sources', exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Download filters' }).getByRole('button', { name: /Failed/ }).click();
  await expect(page.getByText('Outro', { exact: true })).toBeVisible();
  await expect(page.getByText('No usable source found')).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();

  await page.getByRole('button', { name: 'Pause queue' }).first().click();
  await expect(page.getByRole('status')).toContainText('Download queue paused');
});
