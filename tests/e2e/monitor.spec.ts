import { expect, test } from '@playwright/test';

async function openMonitor(page: import('@playwright/test').Page, path = '/monitor') {
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true, service: 'yimzo-core' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
  await page.goto(path);
  await expect(page.locator('main[data-page="monitor"]')).toBeVisible();
}

test('Yimzo monitor playlist UI renders Downtify-style overview and controls', async ({ page }) => {
  await openMonitor(page);
  let watchPayload: Record<string, unknown> | null = null;
  const validPlaylistUrl = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M';
  await page.route('**/api/monitor/playlists', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    watchPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
      id: 77, name: 'Example Playlist', url: validPlaylistUrl, kind: 'playlist', provider: 'spotify', enabled: true,
    }) });
  });
  await expect(page.getByRole('heading', { name: 'Monitor', exact: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Monitor categories' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Playlists/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Paste a playlist URL' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Check interval' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Watch playlist' })).toBeDisabled();
  await expect(page.getByRole('region', { name: 'Monitoring progress summary' })).toBeVisible();
  await expect(page.locator('[aria-label="Monitoring statistics period"]')).toBeVisible();
  await page.getByRole('radio', { name: '90 days' }).click();
  await expect(page.getByRole('radio', { name: '90 days' })).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('textbox', { name: 'Paste a playlist URL' }).fill(validPlaylistUrl);
  await page.getByRole('button', { name: 'Watch playlist' }).click();
  await expect.poll(() => watchPayload).not.toBeNull();
  expect(watchPayload).toMatchObject({ url: validPlaylistUrl });

  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Monitor bulk actions' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select all shown' }).check();
  await expect(page.getByText('1 selected')).toBeVisible();

  await page.getByRole('group', { name: 'Monitor status filters' }).getByRole('button', { name: 'Paused' }).click();
  await expect(page.getByRole('heading', { name: 'No matching monitored items' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText('Example Playlist', { exact: true })).toBeVisible();
});

test('Yimzo monitor artist and wanted tabs render their UI-only controls', async ({ page }) => {
  await openMonitor(page, '/monitor/artists');
  await expect(page.getByRole('tab', { name: /Artists/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Artist name or Spotify artist link' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Watch artist' })).toBeDisabled();
  await expect(page.getByText('Release filters')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'New releases only' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Artists to follow' })).toBeVisible();

  await page.goto('/monitor/wanted');
  await expect(page).toHaveURL(/\/monitor\/wanted$/);
  await expect(page.locator('main[data-page="monitor"]')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Wanted/ })).toHaveAttribute('aria-selected', 'true');
  const wantedFilter = page.getByRole('searchbox', { name: 'Filter wanted releases' });
  await expect(wantedFilter).toBeVisible();
  await wantedFilter.fill('Radiohead');
  await expect(page.getByText('No matching wanted releases', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByText('No wanted releases', { exact: true })).toBeVisible();
});
