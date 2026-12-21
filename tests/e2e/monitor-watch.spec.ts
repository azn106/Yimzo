import { expect, test } from '@playwright/test';

test('Yimzo monitor watch detail renders Downtify-style activity and song controls', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true, service: 'yimzo-core' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/monitor/watch/42');
  await expect(page.locator('main[data-page="monitor-watch"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Monitored item', exact: true })).toBeVisible();
  await expect(page.locator('main[data-page="monitor-watch"]').getByRole('link', { name: 'Monitor', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Watch summary' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Activity chart placeholder' })).toBeVisible();
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');

  await expect(page.getByRole('heading', { name: 'Source breakdown' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Failed items' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Songs', exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Filter monitored songs' }).getByRole('button', { name: /^Failed/ }).click();
  await expect(page.getByRole('group', { name: 'Filter monitored songs' }).getByRole('button', { name: /^Failed/ })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('textbox', { name: 'Search monitored songs' }).fill('Radiohead');
  await expect(page.getByRole('textbox', { name: 'Search monitored songs' })).toHaveValue('Radiohead');
  await page.getByRole('button', { name: 'Select all' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Play selected songs will be connected');

  await page.getByRole('button', { name: /Diagnostics and watch details Show/ }).click();
  await expect(page.getByText('Watch ID')).toBeVisible();
  await expect(page.getByText('42', { exact: true }).last()).toBeVisible();
});


test('Yimzo artist Monitor Watch renders artist-specific release UI', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true, service: 'yimzo-core' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/monitor/watch/43?kind=artist&name=Radiohead');
  await expect(page.locator('main[data-page="monitor-watch"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Artist releases', exact: true })).toBeVisible();
  await expect(page.getByText('Latest release', { exact: true })).toBeVisible();
  await expect(page.getByText('Upcoming release', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Diagnostics and watch details Show/ }).click();
  await expect(page.getByText('Artist', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Open in library' }).click();
  await expect(page.getByRole('status')).toContainText('Open in library will be connected');
});


test('Yimzo Monitor Watch shows a loading skeleton state', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true, service: 'yimzo-core' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/monitor/watch/44?preview=loading');
  const main = page.locator('main[data-page="monitor-watch"]');
  await expect(main).toBeVisible();
  await expect(main).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByText('Loading monitor watch details')).toBeAttached();
  await expect(main.locator('.animate-pulse').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toHaveCount(0);
});

test('Yimzo Monitor Watch shows a not-found state with a return path', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true, service: 'yimzo-core' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/monitor/watch/404?preview=not-found');
  await expect(page.getByRole('heading', { name: 'Watch not found', exact: true })).toBeVisible();
  await expect(page.getByText('This monitored item may have been removed or the link may be invalid.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to Monitor' }).click();
  await expect(page).toHaveURL(/\\/monitor$/);
});
