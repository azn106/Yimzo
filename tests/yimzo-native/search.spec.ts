import { expect, test } from '@playwright/test';

test('native Yimzo shell exposes the Downtify navigation independently', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Yimzo home' })).toBeVisible();
  for (const label of ['Home', 'Search', 'Discover', 'Charts', 'Podcasts', 'Library', 'Queue', 'Monitor', 'Stats', 'Maintenance', 'Settings']) {
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('search', { name: '' })).toBeVisible();
});

test('native Search requests separate song, album, artist and video resources', async ({ page }) => {
  const requests: string[] = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    const results: Record<string, unknown> = {
      '/api/songs/search': [{ song_id: 's1', name: 'No Surprises', artists: ['Radiohead'], duration: 229 }],
      '/api/albums/search': [{ album_id: 'a1', name: 'OK Computer', artist: 'Radiohead', year: '1997' }],
      '/api/artists/search': [{ artist_id: 'r1', name: 'Radiohead', cover_url: '' }],
      '/api/music-video/search': [{ video_id: 'v1', title: 'No Surprises (Official Video)', song_title: 'No Surprises', song_artists: ['Radiohead'] }],
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(results[url.pathname] ?? []) });
  });

  await page.goto('/search/Radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByText('No Surprises', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('OK Computer', { exact: true })).toBeVisible();
  await expect(page.getByText('Radiohead', { exact: true }).first()).toBeVisible();
  await expect(page.locator('.search-video-card').getByText('No Surprises', { exact: true })).toBeVisible();
  expect(requests).toEqual(expect.arrayContaining([
    '/api/songs/search',
    '/api/albums/search',
    '/api/artists/search',
    '/api/music-video/search',
  ]));
  expect(requests).not.toContain('/api/finder/search');
});

test('native Search reports independent provider failures without hiding successful sections', async ({ page }) => {
  await page.route('**/api/songs/search**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([{ song_id: 's1', name: 'No Surprises', artists: ['Radiohead'] }]),
  }));
  await page.route('**/api/albums/search**', route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Album provider unavailable' }),
  }));
  await page.route('**/api/artists/search**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify([]),
  }));
  await page.route('**/api/music-video/search**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify([]),
  }));

  await page.goto('/search/Radiohead');
  await expect(page.getByText('No Surprises', { exact: true })).toBeVisible();
  await expect(page.getByText(/Album search unavailable: Album provider unavailable/)).toBeVisible();
});

test('native Search preserves literal percent characters in the query', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify([]),
  }));
  await page.goto('/search/50%25');
  await expect(page.getByRole('heading', { name: '50%', exact: true })).toBeVisible();
});

test('native Home loads real chart shelves and keeps the global search workflow', async ({ page }) => {
  let chartRequests = 0;
  await page.route('**/api/discover/chart?limit=12', async route => {
    chartRequests += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      tracks: [{ song_id: 'deezer-1', name: 'Midnight City', artists: ['M83'], album_name: 'Hurry Up, We’re Dreaming', duration: 244, cover_url: '' }],
      albums: [{ album_id: 'a1', name: 'Hurry Up, We’re Dreaming', artist: 'M83', cover_url: '' }],
      artists: [{ artist_id: 'm83', name: 'M83', cover_url: '' }],
      playlists: [{ playlist_id: 'p1', name: 'Global Hits', owner: 'Deezer', cover_url: '' }],
    }) });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trending tracks' })).toBeVisible();
  await expect(page.getByText('Midnight City', { exact: true })).toBeVisible();
  await expect(page.getByText('Hurry Up, We’re Dreaming', { exact: true })).toBeVisible();
  await expect(page.getByText('Global Hits', { exact: true })).toBeVisible();
  expect(chartRequests).toBe(1);
});

test('native Home shows a provider error instead of inventing empty library data', async ({ page }) => {
  await page.route('**/api/discover/chart?limit=12', route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Chart provider unavailable' }),
  }));
  await page.goto('/');
  await expect(page.getByRole('alert').getByText(/Trending chart unavailable: Chart provider unavailable/)).toBeVisible();
});
