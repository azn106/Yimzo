import { expect, test, type Page } from '@playwright/test';

type Experience = 'yimsta' | 'yimzo';

async function mockCore(page: Page, experience: Experience) {
  const appUrls = {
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
    } else if (pathname === '/api/library/summary') {
      payload = { totalSongs: 0, totalArtists: 0, totalAlbums: 0, totalPlaylists: 0, totalFileSizeBytes: 0, totalFavorites: 0, recentAlbums: [] };
    } else if (pathname === '/api/stats/listens') {
      payload = { items: [] };
    } else if (pathname === '/api/queue') {
      payload = [];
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

test('legacy Yimly app selection now opens the Yimzo experience', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/?app=yimly');
  await expect(page.getByText('Yimzo', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Your music, all in one place\./).first()).toBeVisible();
});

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
  await expect(page.locator('[data-page="home"]')).toBeVisible();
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
  const entry = page.getByRole('textbox', { name: 'Search or paste music link' });

  await entry.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');

  await page.goto('/');
  await entry.fill('https://open.spotify.com/track/example');
  await page.getByRole('button', { name: 'Get it', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
});

test('Yimzo artist detail loads from the API on direct links and refresh', async ({ page }) => {
  await mockCore(page, 'yimzo');
  let detailRequests = 0;
  await page.route('**/api/discovery/artists/deezer/radiohead', async route => {
    detailRequests += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:artist:radiohead', type: 'artist', provider: 'deezer', externalId: 'radiohead', title: 'Radiohead', subtitle: 'Alternative rock', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      tracks: [{ id: 'deezer:song:1', type: 'song', provider: 'deezer', externalId: '1', title: 'No Surprises', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null, duration: 229, state: 'catalogue_only', inLibrary: false }],
      albums: [{ id: 'deezer:album:1', type: 'album', provider: 'deezer', externalId: '1', title: 'OK Computer', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null, state: 'catalogue_only', inLibrary: false }],
      relatedArtists: [], bio: 'An English rock band.', fans: 12345,
    }) });
  });
  await page.goto('/artist/deezer/radiohead');
  await expect(page.locator('[data-page="artist"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByText('No Surprises', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Albums', exact: true }).click();
  await expect(page.getByRole('button', { name: /OK Computer/ })).toBeVisible();
  await page.getByRole('button', { name: 'Biography', exact: true }).click();
  await expect(page.getByText('An English rock band.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  expect(detailRequests).toBeGreaterThanOrEqual(2);
});

test('Yimzo artist detail connects external favourites, playlist adds and downloads', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/playlists', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ playlists: [{ id: 7, name: 'Artist Mix', canEdit: true }] }) });
  });
  await page.route('**/api/discovery/artists/deezer/radiohead', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:artist:radiohead', type: 'artist', provider: 'deezer', externalId: 'radiohead', title: 'Radiohead', subtitle: '', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      tracks: [{ id: 'deezer:song:1', type: 'song', provider: 'deezer', externalId: '1', title: 'No Surprises', subtitle: 'Radiohead', artist: 'Radiohead', album: 'OK Computer', artworkUrl: null, duration: 229, state: 'catalogue_only', inLibrary: false }],
      albums: [], relatedArtists: [], bio: null,
    }) });
  });
  let favoritePayload: Record<string, unknown> | null = null;
  let downloadPayload: Record<string, unknown> | null = null;
  await page.route('**/api/favorites/external', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ favorites: [] }) });
      return;
    }
    favoritePayload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    downloadPayload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, reusedLocalSongIds: [], tracks: [{ action: 'queued' }] }) });
  });
  await page.goto('/artist/deezer/radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  const more = page.getByRole('button', { name: 'More options for No Surprises' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect(page.getByRole('status')).toContainText('Added “No Surprises” to favourites.');
  expect(favoritePayload).toMatchObject({ provider: 'deezer', externalId: '1', title: 'No Surprises', artist: 'Radiohead' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Artist Mix' }).click();
  await expect(page.getByRole('status')).toContainText('Queued “No Surprises” for “Artist Mix”.');
  expect(downloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: '1', targetPlaylistId: 7 });
  await page.getByRole('button', { name: 'Download No Surprises' }).click();
  await expect(page.getByRole('status')).toContainText('Queued “No Surprises” for download.');
  expect(downloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: '1' });
});
test('YouTube Music channel links open the matching artist detail page', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const channelId = 'UCCL-yoaPLR-7bxZM1xlcQcQ';
  await page.route(`**/api/discovery/artists/youtube/${channelId}`, async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: `youtube:artist:${channelId}`, type: 'artist', provider: 'youtube', externalId: channelId, title: 'YouTube Music Artist', subtitle: '', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      tracks: [], albums: [], relatedArtists: [], bio: null,
    }) });
  });
  const url = `https://music.youtube.com/channel/${channelId}`;
  await page.goto(`/link?url=${encodeURIComponent(url)}`);
  await expect(page).toHaveURL(new RegExp(`/artist/youtube/${channelId}import { expect, test, type Page } from '@playwright/test';

type Experience = 'yimsta' | 'yimzo';

async function mockCore(page: Page, experience: Experience) {
  const appUrls = {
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
    } else if (pathname === '/api/library/summary') {
      payload = { totalSongs: 0, totalArtists: 0, totalAlbums: 0, totalPlaylists: 0, totalFileSizeBytes: 0, totalFavorites: 0, recentAlbums: [] };
    } else if (pathname === '/api/stats/listens') {
      payload = { items: [] };
    } else if (pathname === '/api/queue') {
      payload = [];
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

test('legacy Yimly app selection now opens the Yimzo experience', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/?app=yimly');
  await expect(page.getByText('Yimzo', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Your music, all in one place\./).first()).toBeVisible();
});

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
  await expect(page.locator('[data-page="home"]')).toBeVisible();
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
  const entry = page.getByRole('textbox', { name: 'Search or paste music link' });

  await entry.fill('Radiohead');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/search/Radiohead');

  await page.goto('/');
  await entry.fill('https://open.spotify.com/track/example');
  await page.getByRole('button', { name: 'Get it', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/link' && url.searchParams.has('url'));
});

test('Yimzo artist detail loads from the API on direct links and refresh', async ({ page }) => {
  await mockCore(page, 'yimzo');
  let detailRequests = 0;
  await page.route('**/api/discovery/artists/deezer/radiohead', async route => {
    detailRequests += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:artist:radiohead', type: 'artist', provider: 'deezer', externalId: 'radiohead', title: 'Radiohead', subtitle: 'Alternative rock', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      tracks: [{ id: 'deezer:song:1', type: 'song', provider: 'deezer', externalId: '1', title: 'No Surprises', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null, duration: 229, state: 'catalogue_only', inLibrary: false }],
      albums: [{ id: 'deezer:album:1', type: 'album', provider: 'deezer', externalId: '1', title: 'OK Computer', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null, state: 'catalogue_only', inLibrary: false }],
      relatedArtists: [], bio: 'An English rock band.', fans: 12345,
    }) });
  });
  await page.goto('/artist/deezer/radiohead');
  await expect(page.locator('[data-page="artist"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page.getByText('No Surprises', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Albums', exact: true }).click();
  await expect(page.getByRole('button', { name: /OK Computer/ })).toBeVisible();
  await page.getByRole('button', { name: 'Biography', exact: true }).click();
  await expect(page.getByText('An English rock band.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  expect(detailRequests).toBeGreaterThanOrEqual(2);
});

test('Yimzo artist detail connects external favourites, playlist adds and downloads', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/playlists', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ playlists: [{ id: 7, name: 'Artist Mix', canEdit: true }] }) });
  });
  await page.route('**/api/discovery/artists/deezer/radiohead', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:artist:radiohead', type: 'artist', provider: 'deezer', externalId: 'radiohead', title: 'Radiohead', subtitle: '', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      tracks: [{ id: 'deezer:song:1', type: 'song', provider: 'deezer', externalId: '1', title: 'No Surprises', subtitle: 'Radiohead', artist: 'Radiohead', album: 'OK Computer', artworkUrl: null, duration: 229, state: 'catalogue_only', inLibrary: false }],
      albums: [], relatedArtists: [], bio: null,
    }) });
  });
  let favoritePayload: Record<string, unknown> | null = null;
  let downloadPayload: Record<string, unknown> | null = null;
  await page.route('**/api/favorites/external', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ favorites: [] }) });
      return;
    }
    favoritePayload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    downloadPayload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, reusedLocalSongIds: [], tracks: [{ action: 'queued' }] }) });
  });
  await page.goto('/artist/deezer/radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  const more = page.getByRole('button', { name: 'More options for No Surprises' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect(page.getByRole('status')).toContainText('Added “No Surprises” to favourites.');
  expect(favoritePayload).toMatchObject({ provider: 'deezer', externalId: '1', title: 'No Surprises', artist: 'Radiohead' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Artist Mix' }).click();
  await expect(page.getByRole('status')).toContainText('Queued “No Surprises” for “Artist Mix”.');
  expect(downloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: '1', targetPlaylistId: 7 });
  await page.getByRole('button', { name: 'Download No Surprises' }).click();
  await expect(page.getByRole('status')).toContainText('Queued “No Surprises” for download.');
  expect(downloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: '1' });
});
));
  await expect(page.getByRole('heading', { name: 'YouTube Music Artist', exact: true })).toBeVisible();
});

test('Yimzo legacy artist links resolve by catalogue search', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/discovery/search?**', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      catalogueArtists: [{ id: 'deezer:artist:radiohead', type: 'artist', provider: 'deezer', externalId: 'radiohead', title: 'Radiohead', subtitle: '', artworkUrl: null, state: 'catalogue_only', inLibrary: false }],
    }) });
  });
  await page.route('**/api/discovery/artists/deezer/radiohead', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:artist:radiohead', type: 'artist', provider: 'deezer', externalId: 'radiohead', title: 'Radiohead', subtitle: '', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      tracks: [], albums: [], relatedArtists: [], bio: null,
    }) });
  });
  await page.goto('/artist/Radiohead');
  await expect(page.getByRole('heading', { name: 'Radiohead', exact: true })).toBeVisible();
  await expect(page).toHaveURL('/artist/deezer/radiohead');
});

test('Yimzo playlist detail connects playlist editing, local and external song adds, and track removal', async ({ page }) => {
  await mockCore(page, 'yimzo');
  let songs = [{ id: 88, playlistSongId: 501, position: 0, title: 'Existing Song', artist: 'Local Artist', album: 'Local Album', duration: 180, artworkUrl: null }];
  let editPayload: Record<string, unknown> | null = null;
  let localAddPayload: Record<string, unknown> | null = null;
  let externalDownloadPayload: Record<string, unknown> | null = null;
  let removedOccurrence = false;
  await page.route('**/api/playlists/17', async route => {
    if (route.request().method() === 'PATCH') {
      editPayload = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ playlist: { id: 17, name: 'Weekend Mix Updated', description: 'Updated details', isPublic: true, isOwner: true, canEdit: true, permission: 'owner' } }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      playlist: { id: 17, name: 'Weekend Mix', description: 'A test playlist', isPublic: false, isOwner: true, canEdit: true, permission: 'owner' },
      songs, sharedUsers: [],
    }) });
  });
  await page.route('**/api/discovery/search?**', async route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ catalogueSongs: [
      { id: 'local-song-1', type: 'song', provider: 'local', externalId: 'local-321', localSongId: 321, title: 'Local Search Result', artist: 'Local Artist', subtitle: 'Local Artist', state: 'available_locally', inLibrary: true },
      { id: 'deezer-song-2', type: 'song', provider: 'deezer', externalId: 'deezer-456', title: 'External Search Result', artist: 'External Artist', subtitle: 'External Artist', state: 'catalogue_only', inLibrary: false },
    ] }),
  }));
  await page.route('**/api/playlists/17/songs', async route => {
    localAddPayload = route.request().postDataJSON() as Record<string, unknown>;
    songs = [...songs, { id: 321, playlistSongId: 502, position: 1, title: 'Local Search Result', artist: 'Local Artist', album: 'Local Album', duration: 200, artworkUrl: null }];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    externalDownloadPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, tracks: [] }) });
  });
  await page.route('**/api/playlists/17/occurrences/501', async route => {
    removedOccurrence = route.request().method() === 'DELETE';
    songs = songs.filter(song => song.playlistSongId !== 501);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await page.goto('/playlist/17');
  await expect(page.getByRole('heading', { name: 'Weekend Mix', exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search playlist tracks' })).toBeVisible();
  await expect(page.getByText('Existing Song', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add songs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add songs to playlist' });
  await dialog.getByRole('textbox', { name: 'Search songs to add' }).fill('Local Search');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect.poll(() => localAddPayload).not.toBeNull();
  expect(localAddPayload).toEqual({ songIds: [321] });

  await dialog.getByRole('textbox', { name: 'Search songs to add' }).fill('External Search');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).last().click();
  await expect.poll(() => externalDownloadPayload).not.toBeNull();
  expect(externalDownloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: 'deezer-456', targetPlaylistId: 17 });
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('button', { name: 'Remove Existing Song from playlist' }).click();
  await expect.poll(() => removedOccurrence).toBe(true);

  await page.getByRole('button', { name: 'Edit details' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit playlist details' });
  await editDialog.getByLabel('Name').fill('Weekend Mix Updated');
  await editDialog.getByLabel('Description').fill('Updated details');
  await editDialog.getByLabel('Make playlist public').check();
  await editDialog.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => editPayload).not.toBeNull();
  expect(editPayload).toMatchObject({ name: 'Weekend Mix Updated', description: 'Updated details', isPublic: true });
  await expect(page.getByRole('heading', { name: 'Weekend Mix Updated', exact: true })).toBeVisible();
});

test('Yimzo Search uses the global search and loads unified catalogue results', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/playlists', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      playlists: [{ id: 42, name: 'Road Trip', canEdit: true }],
    }) });
  });
  const favoriteRequests: string[] = [];
  await page.route('**/api/favorites/external', async route => {
    if (route.request().method() === 'PUT') favoriteRequests.push(route.request().method());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ favorites: [], ok: true }) });
  });
  let playlistDownload: Record<string, unknown> | null = null;
  let songDownloadPayload: Record<string, unknown> | null = null;
  let albumDownloadPayload: Record<string, unknown> | null = null;
  let removedLibraryEntry = false;
  await page.route('**/api/library/entries/99', async route => {
    if (route.request().method() === 'DELETE') removedLibraryEntry = true;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: 99 }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    if (payload.collectionType === 'album') albumDownloadPayload = payload;
    else if (typeof payload.targetPlaylistId === 'number') playlistDownload = payload;
    else songDownloadPayload = payload;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, tracks: [] }) });
  });
  await page.route('**/api/discovery/albums/deezer/ok-computer', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:album:ok-computer', type: 'album', provider: 'deezer', externalId: 'ok-computer', title: 'OK Computer', artist: 'Radiohead' },
      tracks: [{ id: 'deezer:song:airbag', type: 'song', provider: 'deezer', externalId: 'airbag', title: 'Airbag', artist: 'Radiohead', album: 'OK Computer', duration: 284 }],
      providerWarnings: [],
    }) });
  });
  let searchRequests = 0;
  await page.route('**/api/music-video/search?**', async route => {
    searchRequests += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      query: 'Radiohead',
      provider: 'youtube_music',
      canSave: true,
      catalogueSongs: [{
        id: 'deezer:song:radiohead-1', type: 'song', provider: 'deezer', externalId: 'radiohead-1',
        title: 'No Surprises', subtitle: 'Radiohead', artist: 'Radiohead', album: 'OK Computer',
        artworkUrl: null, duration: 229, state: 'added_to_library', inLibrary: true, libraryEntryId: 99,
      }, {
        id: 'youtube:song:local-321', type: 'song', provider: 'youtube', externalId: 'local-321',
        title: 'Local Song', subtitle: 'Local Artist', artist: 'Local Artist', album: 'Local Album',
        artworkUrl: null, duration: 200, state: 'ready_for_playback', inLibrary: true, localSongId: 321,
      }],
      catalogueAlbums: [{
        id: 'deezer:album:ok-computer', type: 'album', provider: 'deezer', externalId: 'ok-computer',
        title: 'OK Computer', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null,
        state: 'catalogue_only', inLibrary: false,
      }],
      catalogueArtists: [],
      cataloguePlaylists: [{
        id: 'deezer:playlist:radiohead-essentials', type: 'playlist', provider: 'deezer', externalId: 'radiohead-essentials',
        title: 'Radiohead Essentials', subtitle: 'Deezer playlist', artworkUrl: null,
        state: 'catalogue_only', inLibrary: false,
      }],
      catalogueVideos: [],
      videos: [],
      providerWarnings: [],
    }) });
  });
  await page.goto('/search/Radiohead');
  await expect(page.locator('[data-page="search"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Results for “Radiohead”' })).toBeVisible();
  await expect(page.getByText('No Surprises', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download No Surprises' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Local Song' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Local Song' })).not.toBeVisible();
  await page.getByRole('button', { name: 'Download No Surprises' }).click();
  await expect.poll(() => songDownloadPayload).not.toBeNull();
  expect(songDownloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: 'radiohead-1', sourceApp: 'yimzo' });
  await expect(page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: 'Playlists', exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: 'Playlists', exact: true }).click();
  await expect(page.getByText('Radiohead Essentials', { exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: 'Albums', exact: true }).click();
  await expect(page.getByText('OK Computer', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Download OK Computer' }).click();
  await expect.poll(() => albumDownloadPayload).not.toBeNull();
  expect(albumDownloadPayload).toMatchObject({ collectionType: 'album', provider: 'deezer', externalId: 'ok-computer', sourceApp: 'yimzo' });
  await expect(page.getByText('No Surprises', { exact: true })).not.toBeVisible();
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: 'Songs', exact: true }).click();
  await expect(page.getByText('No Surprises', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'More options for No Surprises' }).click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect.poll(() => favoriteRequests.length).toBe(1);
  await page.getByRole('button', { name: 'More options for No Surprises' }).click();
  await page.getByRole('menuitem', { name: 'Road Trip' }).click();
  await expect.poll(() => playlistDownload).not.toBeNull();
  expect(playlistDownload?.targetPlaylistId).toBe(42);
  await page.getByRole('button', { name: 'More options for No Surprises' }).click();
  await page.getByRole('menuitem', { name: 'Remove from library' }).click();
  await expect.poll(() => removedLibraryEntry).toBe(true);
  await expect(page.getByText('No Surprises', { exact: true })).not.toBeVisible();
  expect(searchRequests).toBe(1);
});test('Yimzo link page renders import preview and selection UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link');
  await expect(page.locator('[data-page="link"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open a music link', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Music URL' }).fill('https://open.spotify.com/playlist/example');
  await page.getByRole('button', { name: 'Get it', exact: true }).click();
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
  await expect(page.locator('[data-page="top-songs"]')).toBeVisible();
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
  await expect(page.locator('[data-page="statistics"]')).toBeVisible();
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
  await expect(page.locator('[data-page="discover"]')).toBeVisible();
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

test('Yimzo Discover connects local playback and external track downloads', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const detail = {
    entity: {
      id: 'deezer:artist:artist-42', type: 'artist', provider: 'deezer',
      externalId: 'artist-42', title: 'Discover Test Artist', subtitle: 'Artist',
      artist: 'Discover Test Artist', artworkUrl: null, state: 'catalogue_only', inLibrary: false,
    },
    tracks: [
      {
        id: 'deezer:song:external-99', type: 'song', provider: 'deezer', externalId: 'external-99',
        title: 'External Test Song', subtitle: 'Discover Test Artist', artist: 'Discover Test Artist',
        album: 'Test Album', artworkUrl: null, duration: 210, state: 'catalogue_only', inLibrary: false,
      },
      {
        id: 'deezer:song:local-42', type: 'song', provider: 'deezer', externalId: 'local-42',
        title: 'Local Test Song', subtitle: 'Discover Test Artist', artist: 'Discover Test Artist',
        album: 'Test Album', artworkUrl: null, duration: 180, state: 'ready_for_playback',
        inLibrary: true, localSongId: 42,
      },
    ],
    albums: [], relatedArtists: [], providerWarnings: [],
  };
  await page.route('**/api/discovery/artists/deezer/artist-42', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(detail) });
  });
  const downloadBodies: Array<Record<string, unknown>> = [];
  let favoriteBody: Record<string, unknown> | null = null;
  await page.route('**/api/playlists', async route => {
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ playlists: [{ id: 7, name: 'Discover Test Playlist', canEdit: true }] }),
    });
  });
  await page.route('**/api/favorites/external', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ favorites: [] }) });
      return;
    }
    favoriteBody = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    downloadBodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ queuedCount: 1, reusedLocalSongIds: [], tracks: [{ title: "External Test Song", artist: "Discover Test Artist", action: "queued" }] }),
    });
  });

  await page.goto('/discover?type=artist&provider=deezer&id=artist-42');
  await expect(page.getByRole('heading', { name: 'Discover Test Artist', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Local Test Song' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Play External Test Song' })).toHaveCount(0);
  const download = page.getByRole('button', { name: 'Download External Test Song' });
  const moreOptions = page.getByRole('button', { name: 'More options for External Test Song' });
  await expect(moreOptions).toBeVisible();
  await moreOptions.click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added “External Test Song” to favourites.' })).toBeVisible();
  expect(favoriteBody).toMatchObject({
    provider: 'deezer', externalId: 'external-99', title: 'External Test Song',
    artist: 'Discover Test Artist',
  });

  await moreOptions.click();
  await page.getByRole('menuitem', { name: 'Discover Test Playlist' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Queued “External Test Song” for “Discover Test Playlist”.' })).toBeVisible();
  expect(downloadBodies[0]).toMatchObject({
    collectionType: 'song', provider: 'deezer', externalId: 'external-99',
    targetPlaylistId: 7,
    tracks: [{ externalId: 'external-99', title: 'External Test Song', artist: 'Discover Test Artist' }],
  });

  await expect(download).toBeEnabled();
  await download.click();
  await expect(page.getByRole('status').filter({ hasText: 'Queued “External Test Song” for download.' })).toBeVisible();
  expect(downloadBodies[1]).toMatchObject({
    collectionType: 'song',
    provider: 'deezer',
    externalId: 'external-99',
    title: 'External Test Song',
    tracks: [{ externalId: 'external-99', title: 'External Test Song', artist: 'Discover Test Artist' }],
  });
});

test('Yimzo Year Recap renders the full yearly listening UI and opens from Statistics', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const year = new Date().getFullYear();
  await page.goto('/stats');
  await page.getByRole('link', { name: /Your year in music/ }).click();
  await expect(page).toHaveURL(new RegExp(`/stats/year/${year}$`));
  await expect(page.locator('[data-page="year-recap"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your year in music', exact: true })).toBeVisible();
  await expect(page.getByLabel('Choose year')).toHaveValue(String(year));
  await page.getByLabel('Choose year').selectOption(String(year - 1));
  await expect(page).toHaveURL(new RegExp(`/stats/year/${year - 1}$`));
  await expect(page.getByText(`Your ${year - 1} recap is waiting`)).toBeVisible();
  await expect(page.getByText('Your total listening time in')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top artists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top songs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top albums' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top genres' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Listening by month' })).toBeVisible();
  await expect(page.getByText('Busiest day', { exact: true })).toBeVisible();
  await expect(page.getByText('Longest streak', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share recap' })).toBeDisabled();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Statistics' }).click();
  await expect(page).toHaveURL(/\/stats$/);
});


test('Yimzo Charts renders loading, ranked chart tabs and empty states', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/discovery/home', async route => {
    await new Promise(resolve => setTimeout(resolve, 250));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      trendingTracks: [{ id: 'chart-track', type: 'song', provider: 'deezer', externalId: 'chart-track', title: 'Chart Track', subtitle: 'Chart Artist', artworkUrl: null, state: 'catalogue_only', inLibrary: false }],
      popularAlbums: [], featuredArtists: [], curatedPlaylists: [], providerWarnings: [],
    }) });
  });
  await page.goto('/charts/tracks');
  await expect(page.locator('[data-page="charts"]')).toBeVisible();
  await expect(page.getByLabel('Loading charts')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trending tracks', exact: true })).toBeVisible();
  await expect(page.getByText('Chart Track', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Albums' }).click();
  await expect(page).toHaveURL(url => url.pathname === '/charts/albums');
  await expect(page.getByText('No trending albums yet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Artists' }).click();
  await expect(page.getByText('No trending artists yet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Playlists' }).click();
  await expect(page.getByText('No trending playlists yet', { exact: true })).toBeVisible();
});

test('Yimzo Similar Music renders the discovery form and UI-only result state', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/similar');
  await expect(page.locator('[data-page="similar"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Similar music', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create a similar mix' })).toBeVisible();
  const artist = page.getByRole('textbox', { name: /Artist/ });
  const track = page.getByRole('textbox', { name: /Track/ });
  const find = page.getByRole('button', { name: 'Find similar' });
  await expect(find).toBeDisabled();
  await artist.fill('Radiohead');
  await expect(find).toBeEnabled();
  await find.click();
  await expect(page.getByRole('heading', { name: 'Your similar mix' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Similar tracks are coming in the backend phase');
  await page.getByRole('button', { name: 'Start another mix' }).click();
  await expect(page.getByRole('heading', { name: 'Discover your next favourite' })).toBeVisible();
  await track.fill('Weird Fishes / Arpeggi');
  await find.click();
  await expect(page.getByText('Weird Fishes / Arpeggi')).toBeVisible();
});


test('Yimzo Storage renders overview, files and growth UI-only views', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/storage');
  await expect(page.locator('[data-page="storage"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Storage', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Storage usage' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Storage forecast' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Storage by category' })).toBeVisible();
  await page.getByRole('tab', { name: 'Files' }).click();
  await expect(page.getByRole('heading', { name: 'Largest files and folders' })).toBeVisible();
  await expect(page.getByText('No file data available')).toBeVisible();
  await page.getByRole('tab', { name: 'Growth' }).click();
  await expect(page.getByRole('heading', { name: 'Library growth history' })).toBeVisible();
  await expect(page.getByText('Growth history is not available yet')).toBeVisible();
  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByText('Growth data for the last 90 days will appear here.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export report' })).toBeDisabled();
});

test('Yimzo Trash renders deleted-file and download-exclusion views', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/trash');
  await expect(page.locator('[data-page="trash"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trash', exact: true })).toBeVisible();
  await expect(page.getByText('Retention period', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deleted files' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trash item statuses' })).toBeVisible();
  await expect(page.getByRole('paragraph').filter({ hasText: 'Waiting to move' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search trash' }).fill('missing song');
  await expect(page.getByText('No matching deleted songs')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByText('Your trash is empty')).toBeVisible();

  await page.getByRole('tab', { name: 'Kept out of downloads' }).click();
  await expect(page.getByRole('heading', { name: 'Kept out of downloads' })).toBeVisible();
  await expect(page.getByText('No excluded songs')).toBeVisible();
  await page.getByRole('tab', { name: 'Trash' }).click();
  await expect(page.getByRole('heading', { name: 'Deleted files' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Filter by state' }).selectOption('Stopped — files kept');
  await expect(page.getByRole('button', { name: 'Restore selected' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeDisabled();
});

test('Yimzo Maintenance renders memory, task preview and job views', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/maintenance');
  await expect(page.locator('[data-page="maintenance"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Maintenance', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Memory budget', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Running jobs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Waiting jobs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Interrupted jobs' })).toBeVisible();
  await page.getByRole('button', { name: 'Artwork refresh' }).click();
  await expect(page.getByText('This action is a UI preview and will not start a job.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start task' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Jobs' }).click();
  await expect(page.getByRole('heading', { name: 'Job history' })).toBeVisible();
  await expect(page.getByText('No maintenance history yet')).toBeVisible();
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByRole('heading', { name: 'Start a maintenance task' })).toBeVisible();
});

test('Yimzo Settings supports responsive sections and searchable settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockCore(page, 'yimzo');
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sources', exact: true })).toBeVisible();

  const search = page.getByRole('combobox', { name: 'Search settings' });
  await search.fill('System health');
  await expect(page.getByRole('option', { name: /System health/ })).toBeVisible();
  await page.getByRole('option', { name: /System health/ }).click();
  await expect(page.getByRole('heading', { name: 'Doctor', exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});


test('Yimzo library upgrade exposes scan options, progress and maintenance sections', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/upgrade');
  await expect(page.locator('[data-page="upgrade"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Upgrade library', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Upgrade' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('What should be upgraded?', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Artwork target size')).toHaveValue('600px');
  await page.getByLabel('Artwork target size').selectOption('1200px');
  await expect(page.getByLabel('Artwork target size')).toHaveValue('1200px');
  await page.getByRole('button', { name: 'Lyrics only' }).click();
  await page.getByRole('button', { name: 'Preview scan' }).click();
  await expect(page.getByRole('status')).toContainText('No library scan has started');
  await expect(page.getByRole('heading', { name: 'Upgrade progress' })).toBeVisible();

  await page.getByRole('tab', { name: 'ISRCs' }).click();
  await expect(page.getByRole('heading', { name: 'Look up missing ISRCs' })).toBeVisible();
  await page.getByRole('tab', { name: 'ReplayGain' }).click();
  await expect(page.getByRole('heading', { name: 'ReplayGain for older songs' })).toBeVisible();
  await page.getByRole('tab', { name: 'Music videos' }).click();
  await expect(page.getByRole('heading', { name: 'Find music videos for older songs' })).toBeVisible();
  await expect(page.getByText(/UI-only upgrade workspace/)).toBeVisible();
});

test('Yimzo library upgrade remains usable on a mobile viewport', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/upgrade');
  await expect(page.locator('[data-page="upgrade"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Upgrade library', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Upgrade' })).toBeVisible();
  await page.getByRole('tab', { name: 'ISRCs' }).click();
  await expect(page.getByRole('heading', { name: 'Add ISRCs' })).toBeVisible();
});

test('Yimzo Low-bitrate report renders filters, selectable tracks and safe replacement previews', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/low-bitrate');
  await expect(page.locator('[data-page="low-bitrate"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Low-bitrate report', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Report filters' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Low-bitrate tracks' })).toBeVisible();
  await expect(page.getByText('High and Dry', { exact: true })).toBeVisible();
  await page.getByLabel('List files below').selectOption('192 kbps');
  await expect(page.getByText('High and Dry', { exact: true })).toBeVisible();
  await expect(page.getByText('Digital Love', { exact: true })).not.toBeVisible();
  await page.getByLabel('List files below').selectOption('256 kbps');
  await page.getByLabel('Audio format').selectOption('AAC');
  await expect(page.getByText('Dreams', { exact: true })).toBeVisible();
  await expect(page.getByText('High and Dry', { exact: true })).not.toBeVisible();
  await page.getByLabel('Audio format').selectOption('All formats');
  await page.getByRole('searchbox', { name: 'Search low-bitrate tracks' }).fill('Radiohead');
  await expect(page.getByText('High and Dry', { exact: true })).toBeVisible();
  await expect(page.getByText('Dreams', { exact: true })).not.toBeVisible();
  await page.getByRole('searchbox', { name: 'Search low-bitrate tracks' }).fill('');
  await page.getByLabel('Select High and Dry').check();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Find better copies' }).click();
  await expect(page.getByRole('status')).toContainText('No files were searched, downloaded or replaced');
  await expect(page.getByRole('link', { name: 'Open Trash' })).toHaveAttribute('href', '/trash');
});

test('Yimzo Low-bitrate report remains usable on a mobile viewport', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/low-bitrate');
  await expect(page.locator('[data-page="low-bitrate"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Low-bitrate report', exact: true })).toBeVisible();
  await expect(page.getByLabel('List files below')).toBeVisible();
  await expect(page.getByText('High and Dry', { exact: true })).toBeVisible();
  await page.getByLabel('Select Dreams').check();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Replace selected' })).toBeVisible();
});

test('Yimzo YouTube upgrade workspace exposes run controls, skipped reasons and history', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/youtube-upgrade');
  await expect(page.locator('[data-page="youtube-upgrade"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'YouTube upgrade', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The true quality of YouTube audio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start upgrade' })).toBeVisible();
  await page.getByLabel('Keep going each night').check();
  await expect(page.getByLabel('Keep going each night')).toBeChecked();
  await page.getByRole('button', { name: 'Recheck songs' }).click();
  await expect(page.getByRole('status')).toContainText('No library files were checked, downloaded or replaced');
  await page.getByRole('button', { name: 'Left as YouTube copy' }).click();
  await expect(page.getByRole('heading', { name: 'Songs left as the YouTube copy' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nobody shared it' })).toBeVisible();
  await page.getByRole('button', { name: 'Show songs' }).first().click();
  await expect(page.getByText('Radiohead — Everything In Its Right Place')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page.getByRole('status')).toContainText('No library files were checked, downloaded or replaced');
  await page.getByRole('button', { name: 'Recently upgraded' }).click();
  await expect(page.getByRole('heading', { name: 'Recently upgraded' })).toBeVisible();
  await expect(page.getByText('Midnight City · M83')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Trash' })).toHaveAttribute('href', '/trash');
});

test('Yimzo YouTube upgrade workspace fits a mobile viewport', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/youtube-upgrade');
  await expect(page.locator('[data-page="youtube-upgrade"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'YouTube upgrade', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start upgrade' })).toBeVisible();
  await page.getByRole('button', { name: 'Left as YouTube copy' }).click();
  await expect(page.getByRole('heading', { name: 'Songs left as the YouTube copy' })).toBeVisible();
  await page.getByRole('button', { name: 'Recently upgraded' }).click();
  await expect(page.getByText('Midnight City · M83')).toBeVisible();
});


test('Yimzo keyboard shortcuts match the Downtify dialog', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Seek', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Shuffle', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Repeat', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Equalizer', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Find in playlist', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Show all shortcuts', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Go to Discover', { exact: true })).not.toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).not.toBeVisible();
  await page.keyboard.press('?');
  await expect(dialog).toBeVisible();
});


test('Yimzo album detail loads from the API on direct links and refresh', async ({ page }) => {
  await mockCore(page, 'yimzo');
  let detailRequests = 0;
  let downloadPayload: Record<string, unknown> | null = null;
  await page.route('**/api/discovery/albums/deezer/album-1', async route => {
    detailRequests += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'deezer:album:album-1', type: 'album', provider: 'deezer', externalId: 'album-1', title: 'OK Computer', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null, releaseYear: 1997, trackCount: 1, state: 'catalogue_only', inLibrary: false },
      tracks: [{ id: 'deezer:song:track-1', type: 'song', provider: 'deezer', externalId: 'track-1', title: 'Airbag', subtitle: 'Radiohead', artist: 'Radiohead', album: 'OK Computer', artworkUrl: null, duration: 284, trackNumber: 1, state: 'catalogue_only', inLibrary: false }],
      providerWarnings: [],
    }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    downloadPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, tracks: [] }) });
  });
  await page.goto('/album/deezer/album-1');
  await expect(page.locator('[data-page="album"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'OK Computer', exact: true })).toBeVisible();
  await expect(page.getByText('Airbag', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Download Airbag' }).click();
  await expect.poll(() => downloadPayload).not.toBeNull();
  expect(downloadPayload?.collectionType).toBe('song');
  expect(downloadPayload?.externalId).toBe('track-1');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'OK Computer', exact: true })).toBeVisible();
  expect(detailRequests).toBeGreaterThanOrEqual(2);
});


test('Yimzo Songs page loads the external chart and wires download and favourites', async ({ page }) => {
  await mockCore(page, 'yimzo');
  let downloadPayload: Record<string, unknown> | null = null;
  let favoriteMethod = '';
  await page.route('**/api/discovery/home', async route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ trendingTracks: [
      { id: 'demo-track', type: 'song', provider: 'deezer', externalId: 'demo-track', title: 'Demo Track', subtitle: 'Demo Artist', artist: 'Demo Artist', artworkUrl: null, state: 'catalogue_only', inLibrary: false },
      { id: 'local-track', type: 'song', provider: 'local', externalId: 'local-123', localSongId: 123, title: 'Local Track', subtitle: 'Local Artist', artist: 'Local Artist', artworkUrl: null, state: 'available_locally', inLibrary: true, libraryEntryId: 77 },
    ], providerWarnings: [] }),
  }));
  let localFavoriteMethod = '';
  let localPlaylistPayload: Record<string, unknown> | null = null;
  await page.route('**/api/favorites', async route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ songIds: [] }),
  }));
  await page.route('**/api/favorites/123', async route => {
    localFavoriteMethod = route.request().method();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/playlists/41/songs', async route => {
    localPlaylistPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/playlists', async route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ playlists: [{ id: 41, name: 'Road Trip', canEdit: true }] }),
  }));
  await page.route('**/api/favorites/external', async route => {
    favoriteMethod = route.request().method();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    downloadPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, tracks: [] }) });
  });

  await page.goto('/songs');
  await expect(page.locator('[data-page="songs"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Songs', exact: true })).toBeVisible();
  await expect(page.getByText('Demo Track', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Demo Track' })).toBeVisible();
  await page.getByRole('button', { name: 'Download Demo Track' }).click();
  await expect.poll(() => downloadPayload).not.toBeNull();
  expect(downloadPayload?.collectionType).toBe('song');
  expect(downloadPayload?.externalId).toBe('demo-track');

  await page.getByRole('button', { name: 'More options for Demo Track' }).click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect.poll(() => favoriteMethod).toBe('PUT');
  await page.getByRole('button', { name: 'More options for Local Track' }).click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect.poll(() => localFavoriteMethod).toBe('POST');
  await page.getByRole('button', { name: 'More options for Local Track' }).click();
  await page.getByRole('menuitem', { name: 'Road Trip' }).click();
  await expect.poll(() => localPlaylistPayload).not.toBeNull();
  expect(localPlaylistPayload).toEqual({ songIds: [123] });
  await expect(page.getByRole('status')).toContainText('Added “Local Track” to “Road Trip”.');

  await page.getByRole('button', { name: 'More options for Demo Track' }).click();
  await page.getByRole('menuitem', { name: 'Road Trip' }).click();
  await expect.poll(() => downloadPayload).not.toBeNull();
  expect(downloadPayload?.targetPlaylistId).toBe(41);

  await page.getByRole('button', { name: /Not on server/ }).click();
  await expect(page.getByText('Demo Track', { exact: true })).toBeVisible();
});



test('Yimzo Playlists page shows server and curated playlists and opens a direct playlist link', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/playlists', async route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ playlists: [{ id: 42, name: 'Road Trip', songCount: 2, isPublic: false }] }),
  }));
  await page.route('**/api/discovery/home', async route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ curatedPlaylists: [{
      id: 'deezer:external-mix', type: 'playlist', provider: 'deezer', externalId: 'external-mix',
      title: 'External Mix', subtitle: 'Curated collection', artworkUrl: null,
      state: 'catalogue_only', inLibrary: false,
    }], providerWarnings: [] }),
  }));
  await page.route('**/api/playlists/42', async route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ playlist: { id: 42, name: 'Road Trip', isPublic: false }, songs: [{
      id: 9, title: 'Drive', artist: 'The Cars', album: 'Candy-O', duration: 220,
    }] }),
  }));

  await page.goto('/playlists');
  await expect(page.getByRole('heading', { name: 'Playlists', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your playlists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discover playlists' })).toBeVisible();
  await expect(page.getByText('Road Trip', { exact: true })).toBeVisible();
  await expect(page.getByText('External Mix', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Open playlist Road Trip' }).click();
  await expect(page).toHaveURL(/playlist.42$/);
  await expect(page.getByRole('heading', { name: 'Road Trip', exact: true })).toBeVisible();
  await expect(page.getByText('Drive', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Road Trip', exact: true })).toBeVisible();
  await expect(page.getByText('Drive', { exact: true })).toBeVisible();
});

test('Yimzo Downloads page shows live queue state and retries a failed track', async ({ page }) => {
  await mockCore(page, 'yimzo');
  const queueItems = [
    { song: { song_id: 'track-active', title: 'Midnight City', artist: 'M83', album: 'Hurry Up, We’re Dreaming', duration: 244, url: '', artwork: '' }, status: 'downloading', progress: 62, message: '', track_job_id: 'track-active', download_job_id: 'job-active' },
    { song: { song_id: 'track-queued', title: 'Wait', artist: 'M83', album: 'Hurry Up, We’re Dreaming', duration: 307, url: '', artwork: '' }, status: 'queued', progress: 0, message: '', track_job_id: 'track-queued', download_job_id: 'job-queued' },
    { song: { song_id: 'track-failed', title: 'Outro', artist: 'M83', album: 'Hurry Up, We’re Dreaming', duration: 243, url: '', artwork: '' }, status: 'error', progress: 0, message: 'No usable source found', track_job_id: 'track-failed', download_job_id: 'job-failed' },
  ];
  await page.route('**/api/queue', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(queueItems) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, cancelledJobs: 0 }) });
  });
  await page.route('**/api/queue/state', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ paused: false, counts: { queued: 1, downloading: 1, processing: 0, failed: 1, cancelled: 0, ready: 0 }, bullmq: { waiting: 1, active: 1 } }),
  }));
  await page.route('**/api/downloader/queue/missing', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }),
  }));
  let retriedTrack = '';
  await page.route('**/api/downloader/tracks/*/retry', async route => {
    retriedTrack = new URL(route.request().url()).pathname.split('/').at(-2) || '';
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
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
    }) });
  });
  await page.route('**/api/queue/pause', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, paused: true }),
  }));

  await page.goto('/queue');
  await expect(page.locator('[data-page="downloads"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Downloads', exact: true })).toBeVisible();
  await expect(page.getByText('Midnight City', { exact: true })).toBeVisible();
  await expect(page.getByText('62%')).toHaveCount(0);
  await expect(page.getByText('1 in progress · 1 queued · 1 failed')).toBeVisible();

  await page.getByRole('button', { name: /Failed/ }).click();
  await expect(page.getByText('Outro', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.poll(() => retriedTrack).toBe('track-failed');

  const pauseRequest = page.waitForRequest(request =>
    request.url().endsWith('/api/queue/pause') && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Pause queue' }).click();
  await pauseRequest;
});

test('Yimzo Settings reports media library API failures instead of silently succeeding', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/libraries', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ libraries: [] }) });
      return;
    }
    await route.fulfill({
      status: 400, contentType: 'application/json',
      body: JSON.stringify({ error: 'Library path is outside the allowed media root.' }),
    });
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await page.getByPlaceholder('e.g. Main Karaoke Collection').fill('External Music');
  await page.getByPlaceholder('e.g. /media').fill('/outside/media');
  await page.getByRole('button', { name: 'Add Library', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Library path is outside the allowed media root.');
  await expect(page.getByPlaceholder('e.g. Main Karaoke Collection')).toHaveValue('External Music');
});


test('Yimzo Settings reports karaoke defaults server sync failures', async ({ page }) => {
  await mockCore(page, 'yimzo');
  let savePayload: Record<string, unknown> | null = null;
  await page.route('**/api/karaoke/settings/karaoke-defaults', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ settings: { audioMode: 'instrumental', lyricsMode: 'elrc' } }),
      });
      return;
    }
    savePayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 503, contentType: 'application/json',
      body: JSON.stringify({ error: 'Karaoke settings service is unavailable.' }),
    });
  });

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Apps', exact: true }).click();
  await page.getByTestId('audio-mode-original-btn').click();
  await expect.poll(() => savePayload).not.toBeNull();
  expect(savePayload).toEqual({ settings: { audioMode: 'original', lyricsMode: 'elrc' } });
  await expect(page.getByText('Saved on this device only — server sync failed. Retry to sync.')).toBeVisible();
});

test('Yimzo album detail connects external favourites, playlist adds and downloads', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.route('**/api/playlists', async route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ playlists: [{ id: 17, name: 'Album Mix', canEdit: true }] }),
  }));
  await page.route('**/api/discovery/albums/deezer/album-actions', async route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      entity: { id: 'deezer:album:album-actions', type: 'album', provider: 'deezer', externalId: 'album-actions', title: 'In Rainbows', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null, releaseYear: 2007, trackCount: 1, state: 'catalogue_only', inLibrary: false },
      tracks: [{ id: 'deezer:song:track-actions', type: 'song', provider: 'deezer', externalId: 'track-actions', title: 'Nude', subtitle: 'Radiohead', artist: 'Radiohead', album: 'In Rainbows', artworkUrl: null, duration: 255, trackNumber: 3, state: 'catalogue_only', inLibrary: false }],
      providerWarnings: [],
    }),
  }));
  let favoritePayload: Record<string, unknown> | null = null;
  let downloadPayload: Record<string, unknown> | null = null;
  await page.route('**/api/favorites/external', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ favorites: [] }) });
      return;
    }
    favoritePayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/library/download-collection', async route => {
    downloadPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queuedCount: 1, tracks: [] }) });
  });

  await page.goto('/album/deezer/album-actions');
  await expect(page.getByRole('heading', { name: 'In Rainbows', exact: true })).toBeVisible();
  const more = page.getByRole('button', { name: 'More options for Nude' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Add/remove favourite' }).click();
  await expect(page.getByRole('status')).toContainText('Added “Nude” to favourites.');
  expect(favoritePayload).toMatchObject({ provider: 'deezer', externalId: 'track-actions', title: 'Nude', artist: 'Radiohead' });

  await more.click();
  await page.getByRole('menuitem', { name: 'Album Mix' }).click();
  await expect(page.getByRole('status')).toContainText('Queued “Nude” for “Album Mix”.');
  expect(downloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: 'track-actions', targetPlaylistId: 17 });

  await page.getByRole('button', { name: 'Download Nude' }).click();
  await expect(page.getByRole('status')).toContainText('Queued “Nude” for download.');
  expect(downloadPayload).toMatchObject({ collectionType: 'song', provider: 'deezer', externalId: 'track-actions' });
});
