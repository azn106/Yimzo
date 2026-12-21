import { expect, test, type Page } from '@playwright/test';

async function mockYimzo(page: Page) {
  await page.route('**/api/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimly: 'https://yimly.example.invalid', yimsta: 'https://yimsta.example.invalid', yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true, service: 'yimzo-core' };
    else if (pathname === '/api/downloader/jobs') payload = { jobs: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
}

test('Yimzo Podcasts page renders search, preview, subscription and empty states', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/podcasts');
  await expect(page.locator('main[data-page="podcasts"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Podcasts', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add a podcast', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your podcasts', exact: true })).toBeVisible();
  await expect(page.getByText('No podcasts yet', { exact: true })).toBeVisible();

  await page.getByRole('textbox', { name: 'Podcast name or RSS feed URL' }).fill('The Daily');
  await page.getByRole('button', { name: 'Find podcast' }).click();
  await expect(page.getByText('UI preview result')).toBeVisible();
  await page.getByRole('button', { name: /The Daily/ }).click();
  await expect(page.getByRole('region', { name: 'Podcast preview' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Episode retention' })).toBeVisible();
  await page.getByLabel('Episode retention').selectOption('5');
  await page.getByLabel('Podcast refresh interval').selectOption('720');
  await page.getByRole('button', { name: 'Subscribe', exact: true }).click();

  await expect(page.getByRole('status')).toContainText('added in this UI preview');
  await expect(page.getByRole('link', { name: /The Daily/ })).toBeVisible();
  await expect(page.getByText('1 subscription')).toBeVisible();
  await page.getByRole('button', { name: 'More options for The Daily' }).click();
  await expect(page.getByRole('status')).toContainText('Show management');
});
