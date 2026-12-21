import { expect, test } from '@playwright/test';

test('Yimzo queue page renders Downtify-style filters, controls and sidebar panels', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimly: 'https://yimly.example.invalid', yimsta: 'https://yimsta.example.invalid', yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true };
    else if (pathname.startsWith('/api/downloader/jobs')) payload = { jobs: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/queue');
  await expect(page.locator('main[data-page="queue"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Download queue', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Queue filters' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'In progress downloads', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Download exclusions', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Playlist downloads', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Slskd misses', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Watched collections', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Import queue', exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Queue filters' }).getByRole('button', { name: /Failed/ }).click();
  await expect(page).toHaveURL('/queue/failed');
  await expect(page.getByRole('heading', { name: 'Failed downloads', exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Group failures by source' }).check();
  await expect(page.getByText('Source breakdown will appear when queue data is connected.')).toBeVisible();

  await page.getByRole('button', { name: 'View exclusion rules' }).click();
  await expect(page.getByText('No exclusion rules loaded.')).toBeVisible();
  await page.getByRole('button', { name: 'Pause queue' }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});
