import { expect, test, type Page } from '@playwright/test';

async function mockYimzo(page: Page) {
  await page.route('**/api/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimly: 'https://yimly.example.invalid', yimsta: 'https://yimsta.example.invalid', yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true };
    else if (pathname === '/api/discovery/home') payload = { trendingTracks: [], popularAlbums: [], featuredArtists: [], curatedPlaylists: [], providerWarnings: [] };
    else if (pathname.startsWith('/api/downloader/jobs')) payload = { jobs: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
}

test('Yimzo library renders Downtify-style tabs, track list and selection controls', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library');
  await expect(page.locator('main[data-page="library"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Library categories' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Albums' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Tracks' }).click();
  await expect(page).toHaveURL(url => url.pathname === '/library/tracks');
  await expect(page.getByText('Everything In Its Right Place')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select Everything In Its Right Place' }).check();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download ZIP' }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});

test('Yimzo library collection view supports filtering and grid/list switching', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/albums');
  await expect(page.getByText('In Rainbows')).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter library' }).fill('Kid A');
  await expect(page.getByText('Kid A')).toBeVisible();
  await expect(page.getByText('OK Computer')).not.toBeVisible();
  await page.getByRole('button', { name: 'List view' }).click();
  await expect(page.getByRole('button', { name: 'List view' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Grid view' }).click();
  await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true');
});

test('Yimzo library playlist controls open create and import placeholders', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/playlists');
  await expect(page.getByRole('heading', { name: 'Your playlists' })).toBeVisible();
  await page.getByRole('button', { name: 'Create playlist' }).first().click();
  let dialog = page.getByRole('dialog', { name: 'Create playlist' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('connected during the backend phase');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Import playlist' }).click();
  dialog = page.getByRole('dialog', { name: 'Import playlist' });
  await expect(dialog.getByRole('textbox', { name: 'Playlist URL' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shared with you', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Public playlists', exact: true })).toBeVisible();
});

test('Yimzo library videos tab renders the video library layout', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/videos');
  await expect(page.getByRole('heading', { name: 'Your video library' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Continue watching' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play latest' })).toBeVisible();
});