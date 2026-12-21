import { expect, test, type Page } from '@playwright/test';

type Experience = 'yimly' | 'yimsta' | 'yimzo';

async function mockCore(page: Page, experience: Experience) {
  const appUrls = {
    yimly: experience === 'yimly' ? 'http://127.0.0.1:4173' : 'https://yimly.example.invalid',
    yimsta: experience === 'yimsta' ? 'http://127.0.0.1:4173' : 'https://yimsta.example.invalid',
    yimzo: experience === 'yimzo' ? 'http://127.0.0.1:4173' : 'https://yimzo.example.invalid',
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    let payload: unknown = {};

    if (pathname === '/api/setup/status') {
      payload = { setupCompleted: true };
    } else if (pathname === '/api/app-config') {
      payload = { appUrls };
    } else if (pathname === '/api/auth/me') {
      payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    } else if (pathname === '/api/health') {
      payload = { ok: true, service: 'yimzo-core' };
    } else if (pathname === '/api/discovery/home') {
      payload = {
        trendingTracks: [{
          id: 'demo-track',
          type: 'song',
          provider: 'deezer',
          externalId: 'demo-track',
          title: 'Demo Track',
          subtitle: 'Demo Artist',
          artworkUrl: null,
          state: 'catalogue_only',
          inLibrary: false,
        }],
        popularAlbums: [],
        featuredArtists: [],
        curatedPlaylists: [],
        providerWarnings: [],
      };
    } else if (pathname.startsWith('/api/karaoke/sessions') && method === 'POST') {
      payload = { session: { id: 'playwright-room', roomCode: 'TEST' } };
    } else if (pathname === '/api/karaoke/sessions') {
      payload = { sessions: [] };
    } else if (pathname.startsWith('/api/karaoke/sessions/')) {
      payload = { session: { id: 'playwright-room', name: 'Test Room', status: 'idle' }, queue: [] };
    } else if (pathname.startsWith('/api/songs')) {
      payload = { items: [], songs: [], total: 0 };
    } else if (pathname === '/api/artists') {
      payload = { artists: [] };
    } else if (pathname === '/api/albums') {
      payload = { albums: [] };
    } else if (pathname === '/api/playlists') {
      payload = { playlists: [] };
    } else if (pathname === '/api/libraries') {
      payload = { libraries: [] };
    } else if (pathname === '/api/users') {
      payload = { users: [{ id: 1, username: 'admin', role: 'admin', createdAt: '2026-01-01T00:00:00.000Z' }] };
    } else if (pathname.startsWith('/api/downloader/jobs')) {
      payload = { jobs: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload),
    });
  });
}

const experienceCases: Array<{
  experience: Experience;
  brand: string;
  landmark: RegExp;
  mobileLandmark: RegExp;
}> = [
  { experience: 'yimly', brand: 'Yimly', landmark: /Trending Tracks/, mobileLandmark: /Trending Tracks/ },
  { experience: 'yimsta', brand: 'Yimsta', landmark: /Start Session/, mobileLandmark: /Start Session/ },
  { experience: 'yimzo', brand: 'Yimzo', landmark: /Your music, all in one place./, mobileLandmark: /Home/ },
];

for (const item of experienceCases) {
  test(`${item.brand} experience is selected and renders on desktop`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.brand, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(item.landmark).first()).toBeVisible();
  });

  test(`${item.brand} experience renders on a mobile viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.mobileLandmark).filter({ visible: true }).first()).toBeVisible();
  });
}

test('Yimsta Start Session sends a create-session request', async ({ page }) => {
  await mockCore(page, 'yimsta');
  await page.goto('/');
  const createRequest = page.waitForRequest((request) =>
    request.url().endsWith('/api/karaoke/sessions') && request.method() === 'POST'
  );
  await page.getByRole('button', { name: /Start Session/ }).click();
  const request = await createRequest;
  expect(JSON.parse(request.postData() || '{}')).toEqual({ name: 'Karaoke Room' });
});

test('Yimzo navigation exposes Home, Discover, Library, Charts, Downloads, Audio Studio and Users', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  await expect(page.locator('main[data-page="home"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening|night)\.$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Discover/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Library/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Charts/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Downloads/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Audio Studio/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Users', exact: true }).first()).toBeVisible();
});


test('Yimzo home search and provider-link entry route correctly', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  const entry = page.getByPlaceholder('Search songs, artists, albums or paste a link…');

  await entry.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');

  await page.goto('/');
  await entry.fill('https://open.spotify.com/track/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
});

test('Yimzo artist detail route renders the rebuilt artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/artist/Radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tracks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bio', exact: true })).toBeVisible();
  await expect(page.getByText('No tracks to display', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bio', exact: true }).click();
  await expect(page).toHaveURL(/[?&]tab=bio(?:&|$)/);

  await page.getByRole('button', { name: 'Edit artist photo' }).click();
  const artworkDialog = page.getByRole('dialog', { name: 'Edit artist artwork' });
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Profile photo' })).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Banner', exact: true }).click();
  await expect(artworkDialog.getByPlaceholder('Search images or paste an image URL')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Biography' }).click();
  await expect(artworkDialog.getByPlaceholder('Write an artist biography…')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Social links' }).click();
  await expect(artworkDialog.getByPlaceholder('https://instagram.com/…')).toBeVisible();
  await artworkDialog.getByLabel('Close').click();
  await expect(artworkDialog).not.toBeVisible();

  await expect(page.getByRole('button', { name: 'Edit artist banner' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit artist banner' }).click();
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Banner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await artworkDialog.getByLabel('Close').click();
});

test('Yimzo playlist detail route renders the rebuilt playlist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/playlist/Weekend%20Mix');
  await expect(page.getByRole('heading', { name: 'Weekend Mix', exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search playlist tracks' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play playlist' })).toBeVisible();
  await expect(page.getByText('This playlist is empty', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Play playlist' }).click();
  await expect(page.getByRole('button', { name: 'Pause playlist' })).toBeVisible();
  await page.getByRole('button', { name: 'Add songs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add songs to playlist' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Song selection will be connected in the backend phase.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel('Sort playlist tracks').selectOption('title');
  await expect(page).toHaveURL(/\/playlist\/Weekend%20Mix$/);
});

test('Yimzo search page renders its discovery and results UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/search');
  await expect(page.locator('main[data-page="search"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Find songs', exact: true })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search music', exact: true });
  await search.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');
  await expect(page.getByRole('heading', { name: 'Results for “Radiohead”' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: /^Albums/ }).click();
  await expect(page.getByRole('region', { name: 'Albums' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).not.toBeVisible();
});

test('Yimzo link page renders import preview and selection UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link');
  await expect(page.locator('main[data-page="link"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open a music link', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Music URL' }).fill('https://open.spotify.com/playlist/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
  await expect(page.getByRole('heading', { name: 'Music collection', exact: true })).toBeVisible();
  await expect(page.getByText('Spotify · Link preview')).toBeVisible();
  await page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' }).click();
  await expect(page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox', { name: 'Select placeholder track 1' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download new' }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});

test('Yimzo top songs page renders ranked tracks and UI-only selection controls', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link/top-songs?url=https%3A%2F%2Fopen.spotify.com%2Fartist%2Fradiohead');
  await expect(page.locator('main[data-page="top-songs"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs of Radiohead' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Popular tracks' })).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'Not downloaded' }).click();
  await expect(page.getByText('No Surprises')).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).not.toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'All tracks' }).click();
  await page.getByRole('checkbox', { name: 'Select No Surprises' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download selected', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});


test('Yimzo Finder Browse renders its three-column discovery UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover/finder/browse');
  await expect(page.getByRole('heading', { name: 'Browse results', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Artist column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Discography column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tracks column' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('In Rainbows');
  await expect(page.getByRole('button', { name: /In Rainbows/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /OK Computer/ })).not.toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByRole('separator', { name: 'Resize artist column' })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Resize discography column' })).toBeVisible();
  await page.getByRole('separator', { name: 'Resize artist column' }).press('ArrowRight');
  await page.getByRole('button', { name: /OK Computer/ }).click();
  await expect(page.getByRole('heading', { name: 'OK Computer', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Paranoid Android by Radiohead (6:23)' })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Artist' }).click();
  await expect(page.getByRole('button', { name: 'Expand Artist' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset columns' }).click();
  await expect(page.getByRole('button', { name: 'Collapse Artist' })).toBeVisible();
});

test('Yimzo Statistics renders the full listening report UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/stats');
  await expect(page.locator('main[data-page="statistics"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Statistics', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Your statistics start here')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Listening activity chart placeholder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top artists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top albums' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Genres' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Downloads by artist' })).toBeVisible();
  await expect(page.getByText('Your year in music')).toBeVisible();
});

test('Yimzo Discover Hub renders recommendation shelves and hidden-artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover');
  await expect(page.locator('main[data-page="discover"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discover music', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search artists, albums and songs' })).toBeVisible();
  await expect(page.getByText('Your Discover shelves are empty', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Hidden artists/ })).toBeVisible();
  await page.getByRole('button', { name: /Hidden artists/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Hidden artists' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Artist name to hide' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).not.toBeVisible();
});


test('Yimzo Year Recap renders the full yearly listening UI and opens from Statistics', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const year = new Date().getFullYear();
  await page.goto('/stats');
  await page.getByRole('link', { name: /Your year in music/ }).click();
  await expect(page).toHaveURL(new RegExp(`/stats/year/${year}import { expect, test, type Page } from '@playwright/test';

type Experience = 'yimly' | 'yimsta' | 'yimzo';

async function mockCore(page: Page, experience: Experience) {
  const appUrls = {
    yimly: experience === 'yimly' ? 'http://127.0.0.1:4173' : 'https://yimly.example.invalid',
    yimsta: experience === 'yimsta' ? 'http://127.0.0.1:4173' : 'https://yimsta.example.invalid',
    yimzo: experience === 'yimzo' ? 'http://127.0.0.1:4173' : 'https://yimzo.example.invalid',
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    let payload: unknown = {};

    if (pathname === '/api/setup/status') {
      payload = { setupCompleted: true };
    } else if (pathname === '/api/app-config') {
      payload = { appUrls };
    } else if (pathname === '/api/auth/me') {
      payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    } else if (pathname === '/api/health') {
      payload = { ok: true, service: 'yimzo-core' };
    } else if (pathname === '/api/discovery/home') {
      payload = {
        trendingTracks: [{
          id: 'demo-track',
          type: 'song',
          provider: 'deezer',
          externalId: 'demo-track',
          title: 'Demo Track',
          subtitle: 'Demo Artist',
          artworkUrl: null,
          state: 'catalogue_only',
          inLibrary: false,
        }],
        popularAlbums: [],
        featuredArtists: [],
        curatedPlaylists: [],
        providerWarnings: [],
      };
    } else if (pathname.startsWith('/api/karaoke/sessions') && method === 'POST') {
      payload = { session: { id: 'playwright-room', roomCode: 'TEST' } };
    } else if (pathname === '/api/karaoke/sessions') {
      payload = { sessions: [] };
    } else if (pathname.startsWith('/api/karaoke/sessions/')) {
      payload = { session: { id: 'playwright-room', name: 'Test Room', status: 'idle' }, queue: [] };
    } else if (pathname.startsWith('/api/songs')) {
      payload = { items: [], songs: [], total: 0 };
    } else if (pathname === '/api/artists') {
      payload = { artists: [] };
    } else if (pathname === '/api/albums') {
      payload = { albums: [] };
    } else if (pathname === '/api/playlists') {
      payload = { playlists: [] };
    } else if (pathname === '/api/libraries') {
      payload = { libraries: [] };
    } else if (pathname === '/api/users') {
      payload = { users: [{ id: 1, username: 'admin', role: 'admin', createdAt: '2026-01-01T00:00:00.000Z' }] };
    } else if (pathname.startsWith('/api/downloader/jobs')) {
      payload = { jobs: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload),
    });
  });
}

const experienceCases: Array<{
  experience: Experience;
  brand: string;
  landmark: RegExp;
  mobileLandmark: RegExp;
}> = [
  { experience: 'yimly', brand: 'Yimly', landmark: /Trending Tracks/, mobileLandmark: /Trending Tracks/ },
  { experience: 'yimsta', brand: 'Yimsta', landmark: /Start Session/, mobileLandmark: /Start Session/ },
  { experience: 'yimzo', brand: 'Yimzo', landmark: /Your music, all in one place./, mobileLandmark: /Home/ },
];

for (const item of experienceCases) {
  test(`${item.brand} experience is selected and renders on desktop`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.brand, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(item.landmark).first()).toBeVisible();
  });

  test(`${item.brand} experience renders on a mobile viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.mobileLandmark).filter({ visible: true }).first()).toBeVisible();
  });
}

test('Yimsta Start Session sends a create-session request', async ({ page }) => {
  await mockCore(page, 'yimsta');
  await page.goto('/');
  const createRequest = page.waitForRequest((request) =>
    request.url().endsWith('/api/karaoke/sessions') && request.method() === 'POST'
  );
  await page.getByRole('button', { name: /Start Session/ }).click();
  const request = await createRequest;
  expect(JSON.parse(request.postData() || '{}')).toEqual({ name: 'Karaoke Room' });
});

test('Yimzo navigation exposes Home, Discover, Library, Charts, Downloads, Audio Studio and Users', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  await expect(page.locator('main[data-page="home"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening|night)\.$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Discover/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Library/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Charts/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Downloads/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Audio Studio/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Users', exact: true }).first()).toBeVisible();
});


test('Yimzo home search and provider-link entry route correctly', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  const entry = page.getByPlaceholder('Search songs, artists, albums or paste a link…');

  await entry.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');

  await page.goto('/');
  await entry.fill('https://open.spotify.com/track/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
});

test('Yimzo artist detail route renders the rebuilt artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/artist/Radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tracks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bio', exact: true })).toBeVisible();
  await expect(page.getByText('No tracks to display', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bio', exact: true }).click();
  await expect(page).toHaveURL(/[?&]tab=bio(?:&|$)/);

  await page.getByRole('button', { name: 'Edit artist photo' }).click();
  const artworkDialog = page.getByRole('dialog', { name: 'Edit artist artwork' });
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Profile photo' })).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Banner', exact: true }).click();
  await expect(artworkDialog.getByPlaceholder('Search images or paste an image URL')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Biography' }).click();
  await expect(artworkDialog.getByPlaceholder('Write an artist biography…')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Social links' }).click();
  await expect(artworkDialog.getByPlaceholder('https://instagram.com/…')).toBeVisible();
  await artworkDialog.getByLabel('Close').click();
  await expect(artworkDialog).not.toBeVisible();

  await expect(page.getByRole('button', { name: 'Edit artist banner' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit artist banner' }).click();
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Banner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await artworkDialog.getByLabel('Close').click();
});

test('Yimzo playlist detail route renders the rebuilt playlist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/playlist/Weekend%20Mix');
  await expect(page.getByRole('heading', { name: 'Weekend Mix', exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search playlist tracks' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play playlist' })).toBeVisible();
  await expect(page.getByText('This playlist is empty', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Play playlist' }).click();
  await expect(page.getByRole('button', { name: 'Pause playlist' })).toBeVisible();
  await page.getByRole('button', { name: 'Add songs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add songs to playlist' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Song selection will be connected in the backend phase.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel('Sort playlist tracks').selectOption('title');
  await expect(page).toHaveURL(/\/playlist\/Weekend%20Mix$/);
});

test('Yimzo search page renders its discovery and results UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/search');
  await expect(page.locator('main[data-page="search"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Find songs', exact: true })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search music', exact: true });
  await search.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');
  await expect(page.getByRole('heading', { name: 'Results for “Radiohead”' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: /^Albums/ }).click();
  await expect(page.getByRole('region', { name: 'Albums' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).not.toBeVisible();
});

test('Yimzo link page renders import preview and selection UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link');
  await expect(page.locator('main[data-page="link"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open a music link', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Music URL' }).fill('https://open.spotify.com/playlist/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
  await expect(page.getByRole('heading', { name: 'Music collection', exact: true })).toBeVisible();
  await expect(page.getByText('Spotify · Link preview')).toBeVisible();
  await page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' }).click();
  await expect(page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox', { name: 'Select placeholder track 1' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download new' }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});

test('Yimzo top songs page renders ranked tracks and UI-only selection controls', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link/top-songs?url=https%3A%2F%2Fopen.spotify.com%2Fartist%2Fradiohead');
  await expect(page.locator('main[data-page="top-songs"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs of Radiohead' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Popular tracks' })).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'Not downloaded' }).click();
  await expect(page.getByText('No Surprises')).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).not.toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'All tracks' }).click();
  await page.getByRole('checkbox', { name: 'Select No Surprises' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download selected', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});


test('Yimzo Finder Browse renders its three-column discovery UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover/finder/browse');
  await expect(page.getByRole('heading', { name: 'Browse results', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Artist column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Discography column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tracks column' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('In Rainbows');
  await expect(page.getByRole('button', { name: /In Rainbows/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /OK Computer/ })).not.toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByRole('separator', { name: 'Resize artist column' })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Resize discography column' })).toBeVisible();
  await page.getByRole('separator', { name: 'Resize artist column' }).press('ArrowRight');
  await page.getByRole('button', { name: /OK Computer/ }).click();
  await expect(page.getByRole('heading', { name: 'OK Computer', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Paranoid Android by Radiohead (6:23)' })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Artist' }).click();
  await expect(page.getByRole('button', { name: 'Expand Artist' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset columns' }).click();
  await expect(page.getByRole('button', { name: 'Collapse Artist' })).toBeVisible();
});

test('Yimzo Statistics renders the full listening report UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/stats');
  await expect(page.locator('main[data-page="statistics"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Statistics', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Your statistics start here')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Listening activity chart placeholder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top artists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top albums' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Genres' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Downloads by artist' })).toBeVisible();
  await expect(page.getByText('Your year in music')).toBeVisible();
});

test('Yimzo Discover Hub renders recommendation shelves and hidden-artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover');
  await expect(page.locator('main[data-page="discover"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discover music', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search artists, albums and songs' })).toBeVisible();
  await expect(page.getByText('Your Discover shelves are empty', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Hidden artists/ })).toBeVisible();
  await page.getByRole('button', { name: /Hidden artists/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Hidden artists' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Artist name to hide' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).not.toBeVisible();
});


test('Yimzo Year Recap renders the full yearly listening UI and opens from Statistics', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const year = new Date().getFullYear();
  await page.goto('/stats');
  await page.getByRole('link', { name: /Your year in music/ }).click();
  await expect(page).toHaveURL());
  await expect(page.locator('main[data-page="year-recap"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your year in music', exact: true })).toBeVisible();
  await expect(page.getByLabel('Choose year')).toHaveValue(String(year));
  await page.getByLabel('Choose year').selectOption(String(year - 1));
  await expect(page).toHaveURL(new RegExp(`/stats/year/${year - 1}import { expect, test, type Page } from '@playwright/test';

type Experience = 'yimly' | 'yimsta' | 'yimzo';

async function mockCore(page: Page, experience: Experience) {
  const appUrls = {
    yimly: experience === 'yimly' ? 'http://127.0.0.1:4173' : 'https://yimly.example.invalid',
    yimsta: experience === 'yimsta' ? 'http://127.0.0.1:4173' : 'https://yimsta.example.invalid',
    yimzo: experience === 'yimzo' ? 'http://127.0.0.1:4173' : 'https://yimzo.example.invalid',
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    let payload: unknown = {};

    if (pathname === '/api/setup/status') {
      payload = { setupCompleted: true };
    } else if (pathname === '/api/app-config') {
      payload = { appUrls };
    } else if (pathname === '/api/auth/me') {
      payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    } else if (pathname === '/api/health') {
      payload = { ok: true, service: 'yimzo-core' };
    } else if (pathname === '/api/discovery/home') {
      payload = {
        trendingTracks: [{
          id: 'demo-track',
          type: 'song',
          provider: 'deezer',
          externalId: 'demo-track',
          title: 'Demo Track',
          subtitle: 'Demo Artist',
          artworkUrl: null,
          state: 'catalogue_only',
          inLibrary: false,
        }],
        popularAlbums: [],
        featuredArtists: [],
        curatedPlaylists: [],
        providerWarnings: [],
      };
    } else if (pathname.startsWith('/api/karaoke/sessions') && method === 'POST') {
      payload = { session: { id: 'playwright-room', roomCode: 'TEST' } };
    } else if (pathname === '/api/karaoke/sessions') {
      payload = { sessions: [] };
    } else if (pathname.startsWith('/api/karaoke/sessions/')) {
      payload = { session: { id: 'playwright-room', name: 'Test Room', status: 'idle' }, queue: [] };
    } else if (pathname.startsWith('/api/songs')) {
      payload = { items: [], songs: [], total: 0 };
    } else if (pathname === '/api/artists') {
      payload = { artists: [] };
    } else if (pathname === '/api/albums') {
      payload = { albums: [] };
    } else if (pathname === '/api/playlists') {
      payload = { playlists: [] };
    } else if (pathname === '/api/libraries') {
      payload = { libraries: [] };
    } else if (pathname === '/api/users') {
      payload = { users: [{ id: 1, username: 'admin', role: 'admin', createdAt: '2026-01-01T00:00:00.000Z' }] };
    } else if (pathname.startsWith('/api/downloader/jobs')) {
      payload = { jobs: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload),
    });
  });
}

const experienceCases: Array<{
  experience: Experience;
  brand: string;
  landmark: RegExp;
  mobileLandmark: RegExp;
}> = [
  { experience: 'yimly', brand: 'Yimly', landmark: /Trending Tracks/, mobileLandmark: /Trending Tracks/ },
  { experience: 'yimsta', brand: 'Yimsta', landmark: /Start Session/, mobileLandmark: /Start Session/ },
  { experience: 'yimzo', brand: 'Yimzo', landmark: /Your music, all in one place./, mobileLandmark: /Home/ },
];

for (const item of experienceCases) {
  test(`${item.brand} experience is selected and renders on desktop`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.brand, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(item.landmark).first()).toBeVisible();
  });

  test(`${item.brand} experience renders on a mobile viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.mobileLandmark).filter({ visible: true }).first()).toBeVisible();
  });
}

test('Yimsta Start Session sends a create-session request', async ({ page }) => {
  await mockCore(page, 'yimsta');
  await page.goto('/');
  const createRequest = page.waitForRequest((request) =>
    request.url().endsWith('/api/karaoke/sessions') && request.method() === 'POST'
  );
  await page.getByRole('button', { name: /Start Session/ }).click();
  const request = await createRequest;
  expect(JSON.parse(request.postData() || '{}')).toEqual({ name: 'Karaoke Room' });
});

test('Yimzo navigation exposes Home, Discover, Library, Charts, Downloads, Audio Studio and Users', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  await expect(page.locator('main[data-page="home"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening|night)\.$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Discover/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Library/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Charts/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Downloads/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Audio Studio/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Users', exact: true }).first()).toBeVisible();
});


test('Yimzo home search and provider-link entry route correctly', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  const entry = page.getByPlaceholder('Search songs, artists, albums or paste a link…');

  await entry.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');

  await page.goto('/');
  await entry.fill('https://open.spotify.com/track/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
});

test('Yimzo artist detail route renders the rebuilt artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/artist/Radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tracks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bio', exact: true })).toBeVisible();
  await expect(page.getByText('No tracks to display', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bio', exact: true }).click();
  await expect(page).toHaveURL(/[?&]tab=bio(?:&|$)/);

  await page.getByRole('button', { name: 'Edit artist photo' }).click();
  const artworkDialog = page.getByRole('dialog', { name: 'Edit artist artwork' });
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Profile photo' })).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Banner', exact: true }).click();
  await expect(artworkDialog.getByPlaceholder('Search images or paste an image URL')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Biography' }).click();
  await expect(artworkDialog.getByPlaceholder('Write an artist biography…')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Social links' }).click();
  await expect(artworkDialog.getByPlaceholder('https://instagram.com/…')).toBeVisible();
  await artworkDialog.getByLabel('Close').click();
  await expect(artworkDialog).not.toBeVisible();

  await expect(page.getByRole('button', { name: 'Edit artist banner' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit artist banner' }).click();
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Banner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await artworkDialog.getByLabel('Close').click();
});

test('Yimzo playlist detail route renders the rebuilt playlist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/playlist/Weekend%20Mix');
  await expect(page.getByRole('heading', { name: 'Weekend Mix', exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search playlist tracks' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play playlist' })).toBeVisible();
  await expect(page.getByText('This playlist is empty', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Play playlist' }).click();
  await expect(page.getByRole('button', { name: 'Pause playlist' })).toBeVisible();
  await page.getByRole('button', { name: 'Add songs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add songs to playlist' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Song selection will be connected in the backend phase.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel('Sort playlist tracks').selectOption('title');
  await expect(page).toHaveURL(/\/playlist\/Weekend%20Mix$/);
});

test('Yimzo search page renders its discovery and results UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/search');
  await expect(page.locator('main[data-page="search"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Find songs', exact: true })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search music', exact: true });
  await search.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');
  await expect(page.getByRole('heading', { name: 'Results for “Radiohead”' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: /^Albums/ }).click();
  await expect(page.getByRole('region', { name: 'Albums' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).not.toBeVisible();
});

test('Yimzo link page renders import preview and selection UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link');
  await expect(page.locator('main[data-page="link"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open a music link', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Music URL' }).fill('https://open.spotify.com/playlist/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
  await expect(page.getByRole('heading', { name: 'Music collection', exact: true })).toBeVisible();
  await expect(page.getByText('Spotify · Link preview')).toBeVisible();
  await page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' }).click();
  await expect(page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox', { name: 'Select placeholder track 1' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download new' }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});

test('Yimzo top songs page renders ranked tracks and UI-only selection controls', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link/top-songs?url=https%3A%2F%2Fopen.spotify.com%2Fartist%2Fradiohead');
  await expect(page.locator('main[data-page="top-songs"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs of Radiohead' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Popular tracks' })).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'Not downloaded' }).click();
  await expect(page.getByText('No Surprises')).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).not.toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'All tracks' }).click();
  await page.getByRole('checkbox', { name: 'Select No Surprises' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download selected', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});


test('Yimzo Finder Browse renders its three-column discovery UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover/finder/browse');
  await expect(page.getByRole('heading', { name: 'Browse results', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Artist column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Discography column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tracks column' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('In Rainbows');
  await expect(page.getByRole('button', { name: /In Rainbows/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /OK Computer/ })).not.toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByRole('separator', { name: 'Resize artist column' })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Resize discography column' })).toBeVisible();
  await page.getByRole('separator', { name: 'Resize artist column' }).press('ArrowRight');
  await page.getByRole('button', { name: /OK Computer/ }).click();
  await expect(page.getByRole('heading', { name: 'OK Computer', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Paranoid Android by Radiohead (6:23)' })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Artist' }).click();
  await expect(page.getByRole('button', { name: 'Expand Artist' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset columns' }).click();
  await expect(page.getByRole('button', { name: 'Collapse Artist' })).toBeVisible();
});

test('Yimzo Statistics renders the full listening report UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/stats');
  await expect(page.locator('main[data-page="statistics"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Statistics', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Your statistics start here')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Listening activity chart placeholder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top artists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top albums' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Genres' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Downloads by artist' })).toBeVisible();
  await expect(page.getByText('Your year in music')).toBeVisible();
});

test('Yimzo Discover Hub renders recommendation shelves and hidden-artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover');
  await expect(page.locator('main[data-page="discover"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discover music', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search artists, albums and songs' })).toBeVisible();
  await expect(page.getByText('Your Discover shelves are empty', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Hidden artists/ })).toBeVisible();
  await page.getByRole('button', { name: /Hidden artists/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Hidden artists' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Artist name to hide' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).not.toBeVisible();
});


test('Yimzo Year Recap renders the full yearly listening UI and opens from Statistics', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const year = new Date().getFullYear();
  await page.goto('/stats');
  await page.getByRole('link', { name: /Your year in music/ }).click();
  await expect(page).toHaveURL(new RegExp(`/stats/year/${year}import { expect, test, type Page } from '@playwright/test';

type Experience = 'yimly' | 'yimsta' | 'yimzo';

async function mockCore(page: Page, experience: Experience) {
  const appUrls = {
    yimly: experience === 'yimly' ? 'http://127.0.0.1:4173' : 'https://yimly.example.invalid',
    yimsta: experience === 'yimsta' ? 'http://127.0.0.1:4173' : 'https://yimsta.example.invalid',
    yimzo: experience === 'yimzo' ? 'http://127.0.0.1:4173' : 'https://yimzo.example.invalid',
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    let payload: unknown = {};

    if (pathname === '/api/setup/status') {
      payload = { setupCompleted: true };
    } else if (pathname === '/api/app-config') {
      payload = { appUrls };
    } else if (pathname === '/api/auth/me') {
      payload = { user: { id: 1, username: 'admin', role: 'admin' } };
    } else if (pathname === '/api/health') {
      payload = { ok: true, service: 'yimzo-core' };
    } else if (pathname === '/api/discovery/home') {
      payload = {
        trendingTracks: [{
          id: 'demo-track',
          type: 'song',
          provider: 'deezer',
          externalId: 'demo-track',
          title: 'Demo Track',
          subtitle: 'Demo Artist',
          artworkUrl: null,
          state: 'catalogue_only',
          inLibrary: false,
        }],
        popularAlbums: [],
        featuredArtists: [],
        curatedPlaylists: [],
        providerWarnings: [],
      };
    } else if (pathname.startsWith('/api/karaoke/sessions') && method === 'POST') {
      payload = { session: { id: 'playwright-room', roomCode: 'TEST' } };
    } else if (pathname === '/api/karaoke/sessions') {
      payload = { sessions: [] };
    } else if (pathname.startsWith('/api/karaoke/sessions/')) {
      payload = { session: { id: 'playwright-room', name: 'Test Room', status: 'idle' }, queue: [] };
    } else if (pathname.startsWith('/api/songs')) {
      payload = { items: [], songs: [], total: 0 };
    } else if (pathname === '/api/artists') {
      payload = { artists: [] };
    } else if (pathname === '/api/albums') {
      payload = { albums: [] };
    } else if (pathname === '/api/playlists') {
      payload = { playlists: [] };
    } else if (pathname === '/api/libraries') {
      payload = { libraries: [] };
    } else if (pathname === '/api/users') {
      payload = { users: [{ id: 1, username: 'admin', role: 'admin', createdAt: '2026-01-01T00:00:00.000Z' }] };
    } else if (pathname.startsWith('/api/downloader/jobs')) {
      payload = { jobs: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload),
    });
  });
}

const experienceCases: Array<{
  experience: Experience;
  brand: string;
  landmark: RegExp;
  mobileLandmark: RegExp;
}> = [
  { experience: 'yimly', brand: 'Yimly', landmark: /Trending Tracks/, mobileLandmark: /Trending Tracks/ },
  { experience: 'yimsta', brand: 'Yimsta', landmark: /Start Session/, mobileLandmark: /Start Session/ },
  { experience: 'yimzo', brand: 'Yimzo', landmark: /Your music, all in one place./, mobileLandmark: /Home/ },
];

for (const item of experienceCases) {
  test(`${item.brand} experience is selected and renders on desktop`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.brand, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(item.landmark).first()).toBeVisible();
  });

  test(`${item.brand} experience renders on a mobile viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCore(page, item.experience);
    await page.goto('/');
    await expect(page.getByText(item.mobileLandmark).filter({ visible: true }).first()).toBeVisible();
  });
}

test('Yimsta Start Session sends a create-session request', async ({ page }) => {
  await mockCore(page, 'yimsta');
  await page.goto('/');
  const createRequest = page.waitForRequest((request) =>
    request.url().endsWith('/api/karaoke/sessions') && request.method() === 'POST'
  );
  await page.getByRole('button', { name: /Start Session/ }).click();
  const request = await createRequest;
  expect(JSON.parse(request.postData() || '{}')).toEqual({ name: 'Karaoke Room' });
});

test('Yimzo navigation exposes Home, Discover, Library, Charts, Downloads, Audio Studio and Users', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  await expect(page.locator('main[data-page="home"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening|night)\.$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Discover/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Library/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Charts/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Downloads/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Audio Studio/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Users', exact: true }).first()).toBeVisible();
});


test('Yimzo home search and provider-link entry route correctly', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/');
  const entry = page.getByPlaceholder('Search songs, artists, albums or paste a link…');

  await entry.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');

  await page.goto('/');
  await entry.fill('https://open.spotify.com/track/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
});

test('Yimzo artist detail route renders the rebuilt artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/artist/Radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tracks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bio', exact: true })).toBeVisible();
  await expect(page.getByText('No tracks to display', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bio', exact: true }).click();
  await expect(page).toHaveURL(/[?&]tab=bio(?:&|$)/);

  await page.getByRole('button', { name: 'Edit artist photo' }).click();
  const artworkDialog = page.getByRole('dialog', { name: 'Edit artist artwork' });
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Profile photo' })).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Banner', exact: true }).click();
  await expect(artworkDialog.getByPlaceholder('Search images or paste an image URL')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Biography' }).click();
  await expect(artworkDialog.getByPlaceholder('Write an artist biography…')).toBeVisible();
  await artworkDialog.getByRole('button', { name: 'Social links' }).click();
  await expect(artworkDialog.getByPlaceholder('https://instagram.com/…')).toBeVisible();
  await artworkDialog.getByLabel('Close').click();
  await expect(artworkDialog).not.toBeVisible();

  await expect(page.getByRole('button', { name: 'Edit artist banner' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit artist banner' }).click();
  await expect(artworkDialog).toBeVisible();
  await expect(artworkDialog.getByRole('button', { name: 'Banner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await artworkDialog.getByLabel('Close').click();
});

test('Yimzo playlist detail route renders the rebuilt playlist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/playlist/Weekend%20Mix');
  await expect(page.getByRole('heading', { name: 'Weekend Mix', exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search playlist tracks' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play playlist' })).toBeVisible();
  await expect(page.getByText('This playlist is empty', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Play playlist' }).click();
  await expect(page.getByRole('button', { name: 'Pause playlist' })).toBeVisible();
  await page.getByRole('button', { name: 'Add songs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add songs to playlist' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Song selection will be connected in the backend phase.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel('Sort playlist tracks').selectOption('title');
  await expect(page).toHaveURL(/\/playlist\/Weekend%20Mix$/);
});

test('Yimzo search page renders its discovery and results UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/search');
  await expect(page.locator('main[data-page="search"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Find songs', exact: true })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search music', exact: true });
  await search.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');
  await expect(page.getByRole('heading', { name: 'Results for “Radiohead”' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: /^Albums/ }).click();
  await expect(page.getByRole('region', { name: 'Albums' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Songs' })).not.toBeVisible();
});

test('Yimzo link page renders import preview and selection UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link');
  await expect(page.locator('main[data-page="link"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open a music link', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Music URL' }).fill('https://open.spotify.com/playlist/example');
  await page.getByRole('button', { name: 'Open link', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
  await expect(page.getByRole('heading', { name: 'Music collection', exact: true })).toBeVisible();
  await expect(page.getByText('Spotify · Link preview')).toBeVisible();
  await page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' }).click();
  await expect(page.getByRole('group', { name: 'Filter link tracks' }).getByRole('button', { name: 'New' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox', { name: 'Select placeholder track 1' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download new' }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});

test('Yimzo top songs page renders ranked tracks and UI-only selection controls', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link/top-songs?url=https%3A%2F%2Fopen.spotify.com%2Fartist%2Fradiohead');
  await expect(page.locator('main[data-page="top-songs"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs of Radiohead' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Popular tracks' })).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'Not downloaded' }).click();
  await expect(page.getByText('No Surprises')).toBeVisible();
  await expect(page.getByText('Everything In Its Right Place')).not.toBeVisible();
  await page.getByRole('group', { name: 'Filter top songs by availability' }).getByRole('button', { name: 'All tracks' }).click();
  await page.getByRole('checkbox', { name: 'Select No Surprises' }).click();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Download selected', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('will be connected during the backend phase');
});


test('Yimzo Finder Browse renders its three-column discovery UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover/finder/browse');
  await expect(page.getByRole('heading', { name: 'Browse results', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Artist column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Discography column' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tracks column' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('In Rainbows');
  await expect(page.getByRole('button', { name: /In Rainbows/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /OK Computer/ })).not.toBeVisible();
  await page.getByRole('textbox', { name: 'Filter albums' }).fill('');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByRole('separator', { name: 'Resize artist column' })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Resize discography column' })).toBeVisible();
  await page.getByRole('separator', { name: 'Resize artist column' }).press('ArrowRight');
  await page.getByRole('button', { name: /OK Computer/ }).click();
  await expect(page.getByRole('heading', { name: 'OK Computer', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Paranoid Android by Radiohead (6:23)' })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Artist' }).click();
  await expect(page.getByRole('button', { name: 'Expand Artist' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset columns' }).click();
  await expect(page.getByRole('button', { name: 'Collapse Artist' })).toBeVisible();
});

test('Yimzo Statistics renders the full listening report UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/stats');
  await expect(page.locator('main[data-page="statistics"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Statistics', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Your statistics start here')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Listening activity chart placeholder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top artists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top albums' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Genres' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Downloads by artist' })).toBeVisible();
  await expect(page.getByText('Your year in music')).toBeVisible();
});

test('Yimzo Discover Hub renders recommendation shelves and hidden-artist UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/discover');
  await expect(page.locator('main[data-page="discover"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discover music', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search artists, albums and songs' })).toBeVisible();
  await expect(page.getByText('Your Discover shelves are empty', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Hidden artists/ })).toBeVisible();
  await page.getByRole('button', { name: /Hidden artists/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Hidden artists' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Artist name to hide' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).not.toBeVisible();
});


test('Yimzo Year Recap renders the full yearly listening UI and opens from Statistics', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const year = new Date().getFullYear();
  await page.goto('/stats');
  await page.getByRole('link', { name: /Your year in music/ }).click();
  await expect(page).toHaveURL(new RegExp(`/stats/year/\${year}$`));
  await expect(page.locator('main[data-page="year-recap"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your year in music', exact: true })).toBeVisible();
  await expect(page.getByLabel('Choose year')).toHaveValue(String(year));
  await page.getByLabel('Choose year').selectOption(String(year - 1));
  await expect(page).toHaveURL(new RegExp(`/stats/year/\${year - 1}$`));
  await expect(page.getByText(`Your \${year - 1} recap is waiting`)).toBeVisible();
  await expect(page.getByText('Your total listening time in')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top artists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top albums' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top genres' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Listening by month' })).toBeVisible();
  await expect(page.getByText('Busiest day', { exact: true })).toBeVisible();
  await expect(page.getByText('Longest streak', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share recap' })).toBeDisabled();
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page).toHaveURL(/\/stats$/);
});
