import { expect, test, type Page } from '@playwright/test';

const librarySong = {
  id: 101,
  title: 'Everything In Its Right Place',
  artist: 'Radiohead',
  album: 'Kid A',
  albumId: 11,
  duration: 251,
  variant: 'original',
  hasArtwork: true,
  artworkUrl: '/api/songs/101/artwork',
  hasInstrumental: true,
  hasVocal: true,
  createdAt: '2026-12-20T12:00:00.000Z',
};

const libraryAlbums = [
  { id: 11, title: 'Kid A', artistName: 'Radiohead', year: 2000, songCount: 10, artworkUrl: null },
  { id: 12, title: 'In Rainbows', artistName: 'Radiohead', year: 2007, songCount: 10, artworkUrl: null },
  { id: 13, title: 'OK Computer', artistName: 'Radiohead', year: 1997, songCount: 12, artworkUrl: null },
];

async function mockYimzo(page: Page) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    let payload: unknown = {};
    if (pathname === '/api/setup/status') payload = { setupCompleted: true };
    else if (pathname === '/api/app-config') payload = { appUrls: { yimly: 'https://yimly.example.invalid', yimsta: 'https://yimsta.example.invalid', yimzo: 'http://127.0.0.1:4173' } };
    else if (pathname === '/api/auth/me') payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    else if (pathname === '/api/health') payload = { ok: true };
    else if (pathname === '/api/discovery/home') payload = { trendingTracks: [], popularAlbums: [], featuredArtists: [], curatedPlaylists: [], providerWarnings: [] };
    else if (pathname === '/api/songs') payload = { items: [librarySong], total: 1, nextCursor: null };
    else if (pathname === '/api/albums') payload = { albums: libraryAlbums };
    else if (pathname === '/api/artists') payload = { artists: [{ id: 21, name: 'Radiohead', songCount: 37, artworkUrl: null }] };
    else if (pathname === '/api/playlists' && method === 'GET') payload = { playlists: [{ id: 31, name: 'Late Night', songCount: 4, isPublic: false, isOwner: true, canEdit: true }, { id: 32, name: 'Shared Mix', songCount: 6, isPublic: false, isOwner: false, canEdit: false, ownerName: 'Friend' }, { id: 33, name: 'Public Mix', songCount: 8, isPublic: true, isOwner: false, canEdit: false, ownerName: 'Another Listener' }] };
    else if (pathname === '/api/playlists' && method === 'POST') payload = { playlist: { id: 77, name: 'Test Playlist', songCount: 0, isPublic: false, isOwner: true, canEdit: true } };
    else if (pathname === '/api/favorites') payload = { songIds: [] };
    else if (pathname === '/api/playlists/local-files') payload = { playlists: [{
      libraryId: 2, relativePath: 'Mixes/Night Drive.m3u8', name: 'Night Drive',
      totalEntries: 3, matchedEntries: 2, missingEntries: 1, repeatedEntries: 0,
      sourceHash: 'a'.repeat(64), entries: [],
    }] };
    else if (pathname === '/api/playlists/import-local-files' && method === 'POST') payload = { ok: true, playlists: [{ playlistId: 88, name: 'Night Drive', imported: 2, missing: 1, repeated: 0 }] };
    else if (pathname === '/api/library/videos') payload = { videos: [] };
    else if (pathname.startsWith('/api/downloader/jobs')) payload = { jobs: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
}

test('Yimzo library loads catalogue tracks and supports selection playback', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library');
  await expect(page.locator('[data-page="library"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Library categories' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Albums' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Tracks' }).click();
  await expect(page).toHaveURL(url => url.pathname === '/library/tracks');
  await expect(page.getByText('Everything In Its Right Place')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select Everything In Its Right Place' }).check();
  await expect(page.getByText('1 selected')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
});

test('Yimzo library collection view supports filtering and grid/list switching', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/albums');
  await expect(page.getByText('In Rainbows')).toBeVisible();
  await expect(page.locator('[data-virtualized="grid"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Kid A' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter library' }).fill('Kid A');
  await expect(page.getByText('Kid A')).toBeVisible();
  await expect(page.getByText('OK Computer')).not.toBeVisible();
  await page.locator('[aria-label="Library view mode"]').getByRole('radio', { name: 'List' }).click();
  await expect(page.locator('[aria-label="Library view mode"]').getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[aria-label="Library view mode"]').getByRole('radio', { name: 'Grid' }).click();
  await expect(page.locator('[aria-label="Library view mode"]').getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true');
});

test('Yimzo library playlist creation is connected to the playlist API', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/playlists');
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  await expect(page.getByText('Late Night', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Create playlist' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Create playlist' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Playlist name' }).fill('Test Playlist');
  await dialog.getByRole('button', { name: 'Create playlist', exact: true }).click();
  await expect(page).toHaveURL(/\/playlist\/77$/);
});

test('Yimzo Library separates shared playlists from the public playlist directory', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/playlists');
  await expect(page.getByRole('heading', { name: 'Shared with you' })).toBeVisible();
  await expect(page.getByText('Shared Mix', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Public playlists' })).toBeVisible();
  await expect(page.getByText('Public Mix').first()).toBeVisible();
  await expect(page.getByText('Late Night', { exact: true }).first()).toBeVisible();
});

test('Yimzo Library previews and imports selected M3U playlists from registered folders', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/playlists');
  await page.getByRole('button', { name: 'Scan folders' }).click();
  await expect(page.getByText('Night Drive.m3u8')).toBeVisible();
  await expect(page.getByText('2/3 matched · 1 missing')).toBeVisible();
  await page.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('Selected folder playlists were imported.')).toBeVisible();
});

test('Yimzo library videos tab loads the registered-library video catalogue', async ({ page }) => {
  await mockYimzo(page);
  await page.goto('/library/videos');
  await expect(page.getByRole('heading', { name: 'No saved music videos' })).toBeVisible();
  await expect(page.getByText(/Videos named alongside a song as/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play latest' })).toHaveCount(0);
});



test('Yimzo Library loads additional album pages on demand', async ({ page }) => {
  await mockYimzo(page);
  let requests = 0;
  await page.route('**/api/albums*', async route => {
    requests += 1;
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    const albums = cursor
      ? [{ id: 502, title: 'Second Page', artistName: 'Test Artist', year: 2001, songCount: 9, artworkUrl: null }]
      : [{ id: 501, title: 'First Page', artistName: 'Test Artist', year: 2000, songCount: 10, artworkUrl: null }];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: albums, total: 2, nextCursor: cursor ? null : 'album-page-2' }),
    });
  });
  await page.goto('/library/albums');
  await expect(page.getByText('First Page')).toBeVisible();
  await expect(page.getByText('Second Page')).toHaveCount(0);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByText('Second Page')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  expect(requests).toBe(2);
});

test('Yimzo library virtualizes large collection grids', async ({ page }) => {
  await mockYimzo(page);
  await page.route('**/api/albums*', async route => {
    const albums = Array.from({ length: 500 }, (_, index) => ({
      id: index + 1,
      title: `Album ${String(index + 1).padStart(3, '0')}`,
      artistName: 'Test Artist',
      year: 2000,
      songCount: 10,
      artworkUrl: null,
    }));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ albums }),
    });
  });
  await page.goto('/library/albums');
  const grid = page.locator('[data-virtualized="grid"]');
  await expect(grid).toBeVisible();
  await expect(grid.locator('article').first()).toBeVisible();
  const mountedTiles = await grid.locator('article').count();
  expect(mountedTiles).toBeGreaterThan(0);
  expect(mountedTiles).toBeLessThan(500);
  await page.locator('[aria-label="Library view mode"]').getByRole('button', { name: 'List' }).click();
  const list = page.locator('[data-virtualized="list"]');
  await expect(list).toBeVisible();
  const mountedRows = await list.locator('article, [class*="flex h-full"]').count();
  expect(mountedRows).toBeGreaterThan(0);
  expect(mountedRows).toBeLessThan(500);
});
