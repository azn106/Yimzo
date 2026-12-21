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

test('Yimzo Podcast Show renders show controls and episode list UI', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/podcasts/show?id=preview-1&name=The%20Daily');

  await expect(page.locator('main[data-page="podcast-show"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The Daily', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Podcasts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play downloaded' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Episode retention' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Subscribed' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Episodes', exact: true })).toBeVisible();
  await expect(page.getByText('The story everyone is talking about')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download What happens next? A closer look' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Filter episodes' }).selectOption('downloaded');
  await expect(page.getByText('The story everyone is talking about')).toBeVisible();
  await expect(page.getByText('What happens next? A closer look')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Filter episodes' }).selectOption('unplayed');
  await expect(page.getByText('The week in review')).toHaveCount(0);

  await page.getByRole('button', { name: 'Subscribed' }).click();
  await expect(page.getByRole('button', { name: 'Subscribe' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Subscription paused');
  await page.getByRole('button', { name: 'More podcast options' }).click();
  await expect(page.getByRole('status')).toContainText('Podcast options');
});