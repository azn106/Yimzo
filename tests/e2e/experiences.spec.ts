test('Yimzo Search uses Downtify category endpoints and keeps local playback/download actions', async ({ page }) => {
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
  await page.route('**/api/discovery/albums/youtube/MPRE_ok_computer', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      entity: { id: 'youtube:album:MPRE_ok_computer', type: 'album', provider: 'youtube', externalId: 'MPRE_ok_computer', title: 'OK Computer', artist: 'Radiohead' },
      tracks: [{ id: 'youtube:song:airbag', type: 'song', provider: 'youtube', externalId: 'airbag', title: 'Airbag', artist: 'Radiohead', album: 'OK Computer', duration: 284 }],
      providerWarnings: [],
    }) });
  });
  const searchRequests = { songs: 0, albums: 0, artists: 0, videos: 0 };
  await page.route('**/api/songs/search?**', async route => {
    searchRequests.songs += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{
      id: 'youtube:song:radiohead-1', type: 'song', provider: 'youtube', externalId: 'no-surprises-video',
      title: 'No Surprises', subtitle: 'Radiohead', artist: 'Radiohead', album: 'OK Computer',
      artworkUrl: null, duration: 229, artists: ['Radiohead'], artistUrls: { Radiohead: 'https://music.youtube.com/channel/UCCL-yoaPLR-7bxZM1xlcQcQ' }, albumUrl: 'https://music.youtube.com/browse/MPRE_ok_computer', state: 'added_to_library', inLibrary: true, libraryEntryId: 99,
    }, {
      id: 'youtube:song:local-321', type: 'song', provider: 'youtube', externalId: 'local-321',
      title: 'Local Song', subtitle: 'Local Artist', artist: 'Local Artist', album: 'Local Album',
      artworkUrl: null, duration: 200, state: 'ready_for_playback', inLibrary: true, localSongId: 321,
    }]) });
  });
  await page.route('**/api/albums/search?**', async route => {
    searchRequests.albums += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{
      id: 'youtube:album:MPRE_ok_computer', type: 'album', provider: 'youtube', externalId: 'MPRE_ok_computer',
      title: 'OK Computer', subtitle: 'Radiohead', artist: 'Radiohead', artworkUrl: null,
      state: 'catalogue_only', inLibrary: false,
    }]) });
  });
  await page.route('**/api/artists/search?**', async route => {
    searchRequests.artists += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  await page.route('**/api/music-video/search?**', async route => {
    searchRequests.videos += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  await page.route('**/api/music-video/capabilities', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ canSave: true }) });
  });
  await page.goto('/search/Radiohead');
  await expect(page.locator('[data-page="search"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Results for “Radiohead”' })).toBeVisible();
  await expect(page.getByText('No Surprises', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Radiohead' })).toHaveAttribute(
    'href',
    '/link?url=' + encodeURIComponent('https://music.youtube.com/channel/UCCL-yoaPLR-7bxZM1xlcQcQ'),
  );
  await expect(page.locator('a[href^="/link?url="]').filter({ hasText: 'OK Computer' })).toHaveAttribute(
    'href',
    '/link?url=' + encodeURIComponent('https://music.youtube.com/browse/MPRE_ok_computer'),
  );
  await expect(page.getByRole('button', { name: 'Download No Surprises' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Local Song', description: 'Play from your Yimzo library' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Local Song' })).not.toBeVisible();
  await page.getByRole('button', { name: 'Download No Surprises' }).click();
  await expect.poll(() => songDownloadPayload).not.toBeNull();
  expect(songDownloadPayload).toMatchObject({ collectionType: 'song', provider: 'youtube', externalId: 'no-surprises-video', sourceApp: 'yimzo' });
  await expect(page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: 'Playlists', exact: true })).toHaveCount(0);
  await page.getByRole('group', { name: 'Filter results' }).getByRole('button', { name: 'Albums', exact: true }).click();
  await expect(page.getByText('OK Computer', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Download OK Computer' }).click();
  await expect.poll(() => albumDownloadPayload).not.toBeNull();
  expect(albumDownloadPayload).toMatchObject({ collectionType: 'album', provider: 'youtube', externalId: 'MPRE_ok_computer', sourceApp: 'yimzo' });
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
  expect(searchRequests).toEqual({ songs: 1, albums: 1, artists: 1, videos: 1 });
});

test('Yimzo link page renders import preview and selection UI', async ({ page }) => {
  await mockCore(page, 'yimzo');
  await page.goto('/link');
  await expect(page.locator('[data-page="link"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Open a music link', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Music URL' }).fill('https://open.spotify.com/playlist/example');
  await page.getByRole('button', { name: 'Get it', exact: true }).click();