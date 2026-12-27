async (page) => {
  const ctx = page.context();

  const makeSvg = (bg1, bg2, label) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill="url(#g)"/>
      <circle cx="290" cy="110" r="90" fill="rgba(255,255,255,0.14)"/>
      <circle cx="110" cy="300" r="120" fill="rgba(0,0,0,0.22)"/>
      <text x="32" y="352" fill="rgba(255,255,255,0.9)" font-family="system-ui,sans-serif" font-size="38" font-weight="700">${label}</text>
    </svg>`;

  const palettes = [
    ['#f472b6', '#4c1d95', 'AURORA'],
    ['#ec4899', '#1e1b4b', 'VELVET'],
    ['#fb7185', '#312e81', 'ECHOES'],
    ['#a855f7', '#0f172a', 'MIRAGE'],
    ['#38bdf8', '#3b0764', 'DRIFT'],
    ['#f97316', '#450a0a', 'SOLAR'],
  ];

  const json = (route, data, status = 200) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(data),
    });

  const basePlaylists = [
    {
      id: 1,
      name: 'Midnight Tokyo',
      description: 'Late-night synthwave, city pop & stems ready for karaoke',
      isPublic: true,
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-20T12:00:00Z',
      coverUrl: null,
      songCount: 4,
      shared: false,
      isOwner: true,
      canEdit: true,
      permission: 'owner',
      ownerName: 'henrique',
    },
    {
      id: 2,
      name: 'Pink Neon Drive',
      description: 'Electronic and indie staples',
      isPublic: false,
      createdAt: '2026-11-18T12:00:00Z',
      updatedAt: '2026-12-19T12:00:00Z',
      coverUrl: '/art/pl-2.svg',
      songCount: 12,
      shared: true,
      isOwner: true,
      canEdit: true,
      permission: 'owner',
      ownerName: 'henrique',
    },
    {
      id: 3,
      name: 'Studio Instrumentals',
      description: 'Separated stems and clean vocal tracks',
      isPublic: false,
      createdAt: '2026-11-01T12:00:00Z',
      updatedAt: '2026-12-15T12:00:00Z',
      coverUrl: '/art/pl-3.svg',
      songCount: 8,
      shared: false,
      isOwner: true,
      canEdit: true,
      permission: 'owner',
      ownerName: 'henrique',
    },
  ];

  const baseSongs = [
    {
      id: 1,
      title: 'Midnight Static',
      artist: 'Aurora Lane',
      artists: [{ id: 10, name: 'Aurora Lane' }],
      albumId: 10,
      album: 'Glass Horizons',
      duration: 214,
      variant: 'original',
      hasOriginal: true,
      hasInstrumental: true,
      hasVocal: true,
      hasArtwork: true,
      artworkUrl: '/api/songs/1/artwork',
      genre: 'Synthpop',
      createdAt: '2026-12-20T10:00:00Z',
    },
    {
      id: 2,
      title: 'Velvet Horizon',
      artist: 'Nora Vance',
      artists: [{ id: 11, name: 'Nora Vance' }],
      albumId: 11,
      album: 'Afterlight',
      duration: 198,
      variant: 'instrumental',
      hasOriginal: true,
      hasInstrumental: true,
      hasVocal: false,
      hasArtwork: true,
      artworkUrl: '/api/songs/2/artwork',
      genre: 'Dream Pop',
      createdAt: '2026-12-19T10:00:00Z',
    },
    {
      id: 3,
      title: 'Paper Planes at Dusk',
      artist: 'Kaito Mori',
      artists: [{ id: 12, name: 'Kaito Mori' }],
      albumId: 12,
      album: 'Shibuya Rain',
      duration: 242,
      variant: 'original',
      hasOriginal: true,
      hasInstrumental: false,
      hasVocal: false,
      hasArtwork: false,
      artworkUrl: null,
      genre: 'City Pop',
      createdAt: '2026-12-18T10:00:00Z',
    },
    {
      id: 4,
      title: 'Neon Bloom',
      artist: 'Aurora Lane',
      artists: [{ id: 10, name: 'Aurora Lane' }],
      albumId: 10,
      album: 'Glass Horizons',
      duration: 185,
      variant: 'vocal',
      hasOriginal: true,
      hasInstrumental: true,
      hasVocal: true,
      hasArtwork: true,
      artworkUrl: '/api/songs/4/artwork',
      genre: 'Synthpop',
      createdAt: '2026-12-17T10:00:00Z',
    },
  ];

  const discoveryTracks = [
    {
      id: 'deezer:track:1001',
      provider: 'deezer',
      externalId: '1001',
      type: 'song',
      title: 'Midnight Static',
      artist: 'Aurora Lane',
      album: 'Glass Horizons',
      artworkUrl: '/art/t1.svg',
      duration: 214,
      trackNumber: 1,
      state: 'ready_for_playback',
      localSongId: 1,
      hasArtwork: true,
    },
    {
      id: 'deezer:track:1002',
      provider: 'deezer',
      externalId: '1002',
      type: 'song',
      title: 'Neon Bloom',
      artist: 'Aurora Lane',
      album: 'Glass Horizons',
      artworkUrl: '/art/t2.svg',
      duration: 185,
      trackNumber: 2,
      state: 'available_locally',
      localSongId: 4,
      hasArtwork: true,
    },
    {
      id: 'deezer:track:1003',
      provider: 'deezer',
      externalId: '1003',
      type: 'song',
      title: 'Subway Reflections',
      artist: 'Aurora Lane',
      album: 'Glass Horizons',
      artworkUrl: '/art/t3.svg',
      duration: 229,
      trackNumber: 3,
      state: 'catalogue_only',
    },
    {
      id: 'deezer:track:1004',
      provider: 'deezer',
      externalId: '1004',
      type: 'song',
      title: 'Harbor Signal',
      artist: 'Aurora Lane',
      album: 'Glass Horizons',
      artworkUrl: null,
      duration: 204,
      trackNumber: 4,
      state: 'downloading',
    },
  ];

  const discoveryAlbums = [
    {
      id: 'deezer:album:101',
      provider: 'deezer',
      externalId: '101',
      type: 'album',
      title: 'Glass Horizons',
      artist: 'Aurora Lane',
      subtitle: 'Aurora Lane · 2025',
      releaseDate: '2025-05-14',
      artworkUrl: '/art/alb-1.svg',
      state: 'ready_for_playback',
    },
    {
      id: 'deezer:album:102',
      provider: 'deezer',
      externalId: '102',
      type: 'album',
      title: 'Afterlight',
      artist: 'Nora Vance',
      subtitle: 'Nora Vance · 2024',
      releaseDate: '2024-11-02',
      artworkUrl: '/art/alb-2.svg',
      state: 'catalogue_only',
    },
    {
      id: 'deezer:album:103',
      provider: 'deezer',
      externalId: '103',
      type: 'album',
      title: 'Shibuya Rain',
      artist: 'Kaito Mori',
      subtitle: 'Kaito Mori · 2026',
      releaseDate: '2026-02-19',
      artworkUrl: null,
      state: 'catalogue_only',
    },
  ];

  const discoveryArtists = [
    {
      id: 'deezer:artist:201',
      provider: 'deezer',
      externalId: '201',
      type: 'artist',
      title: 'Aurora Lane',
      artist: 'Aurora Lane',
      subtitle: '142K listeners',
      artworkUrl: '/art/art-1.svg',
      artistArtworkUrl: '/art/art-1.svg',
      state: 'catalogue_only',
    },
    {
      id: 'deezer:artist:202',
      provider: 'deezer',
      externalId: '202',
      type: 'artist',
      title: 'Nora Vance',
      artist: 'Nora Vance',
      subtitle: '89K listeners',
      artworkUrl: null,
      state: 'catalogue_only',
    },
  ];

  const discoveryPlaylists = [
    {
      id: 'deezer:playlist:301',
      provider: 'deezer',
      externalId: '301',
      type: 'playlist',
      title: 'Synthwave Essentials',
      artist: 'Curated',
      subtitle: '24 tracks',
      artworkUrl: '/art/pl-4.svg',
      state: 'catalogue_only',
    },
  ];

  await ctx.addInitScript(() => {
    if (!window.localStorage.getItem('yimly_jukebox_state')) {
      window.localStorage.setItem(
        'yimly_jukebox_state',
        JSON.stringify({
          currentSong: {
            id: 1,
            title: 'Midnight Static',
            artist: 'Aurora Lane',
            artists: [{ id: 10, name: 'Aurora Lane' }],
            album: 'Glass Horizons',
            albumId: 10,
            duration: 214,
            hasArtwork: true,
            hasInstrumental: true,
            hasVocal: true,
            variant: 'original',
          },
          volume: 0.8,
          queue: [
            {
              id: 1,
              title: 'Midnight Static',
              artist: 'Aurora Lane',
              album: 'Glass Horizons',
              duration: 214,
              hasArtwork: true,
              hasInstrumental: true,
              variant: 'original',
            },
            {
              id: 2,
              title: 'Velvet Horizon',
              artist: 'Nora Vance',
              album: 'Afterlight',
              duration: 198,
              hasArtwork: true,
              hasInstrumental: true,
              variant: 'instrumental',
            },
            {
              id: 3,
              title: 'Paper Planes at Dusk',
              artist: 'Kaito Mori',
              album: 'Shibuya Rain',
              duration: 242,
              hasArtwork: false,
              hasInstrumental: false,
              variant: 'original',
            },
          ],
          queueIndex: 0,
          repeatMode: 'off',
          isShuffle: false,
        }),
      );
    }
  });

  await ctx.route('**/art/*', (route) => {
    const hash = route.request().url().split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const [c1, c2, lbl] = palettes[hash % palettes.length];
    return route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: makeSvg(c1, c2, lbl),
    });
  });

  await ctx.route('**/api/**', (route) => {
    const reqUrl = new URL(route.request().url());
    const pathname = reqUrl.pathname;

    if (pathname.endsWith('/artwork') || pathname.endsWith('/cover')) {
      const hash = pathname.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
      const [c1, c2, lbl] = palettes[hash % palettes.length];
      return route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: makeSvg(c1, c2, lbl),
      });
    }

    if (pathname === '/api/setup/status') return json(route, { setupCompleted: true });
    if (pathname === '/api/app-config') {
      return json(route, {
        appUrls: {
          yimzo: 'http://yimzo.localhost:4173',
          yimsta: 'http://yimsta.localhost:4173',
        },
      });
    }
    if (pathname === '/api/auth/me') {
      return json(route, { user: { id: 1, username: 'henrique', role: 'admin', displayName: 'Henrique' } });
    }
    if (pathname === '/api/replacement-jobs/active') return json(route, { jobs: [] });
    if (pathname === '/api/downloader/jobs') return json(route, { jobs: [] });
    if (pathname === '/api/queue') return json(route, []);
    if (pathname === '/api/favorites') return json(route, { songIds: [1, 2] });
    if (pathname === '/api/favorites/external') return json(route, { favorites: [] });

    if (pathname === '/api/library/summary') {
      return json(route, {
        totalSongs: 42,
        totalArtists: 14,
        totalAlbums: 11,
        totalPlaylists: 3,
        totalFileSizeBytes: 1280450120,
        totalFavorites: 9,
        recentAlbums: [
          { id: 10, artistId: 10, artistName: 'Aurora Lane', title: 'Glass Horizons', year: 2025, artworkUrl: '/art/alb-1.svg', songCount: 10 },
          { id: 11, artistId: 11, artistName: 'Nora Vance', title: 'Afterlight', year: 2024, artworkUrl: '/art/alb-2.svg', songCount: 8 },
          { id: 12, artistId: 12, artistName: 'Kaito Mori', title: 'Shibuya Rain', year: 2026, artworkUrl: null, songCount: 12 },
        ],
      });
    }

    if (pathname === '/api/playlists') return json(route, { playlists: basePlaylists });
    if (pathname === '/api/playlists/1') {
      return json(route, {
        playlist: basePlaylists[0],
        songs: baseSongs.map((s, idx) => ({ ...s, playlistSongId: 500 + idx, position: idx })),
        sharedUsers: [],
      });
    }
    if (pathname === '/api/songs') return json(route, { items: baseSongs, songs: baseSongs, total: baseSongs.length });
    if (pathname === '/api/songs/1/lyrics') {
      return json(route, {
        lrc: '[00:00.00] Midnight static across the skyline\n[00:10.00] Pink neon glows over the harbor rain\n[00:22.00] Keep the rhythm steady until dawn\n[00:35.00] Frequencies echo through quiet streets',
        elrc: null,
      });
    }
    if (pathname === '/api/stats/listens') {
      return json(route, {
        items: [
          { id: 'l1', songId: 1, title: 'Midnight Static', artist: 'Aurora Lane', album: 'Glass Horizons', durationSeconds: 214, playedAt: '2026-12-25T20:00:00Z' },
          { id: 'l2', songId: 2, title: 'Velvet Horizon', artist: 'Nora Vance', album: 'Afterlight', durationSeconds: 198, playedAt: '2026-12-25T19:40:00Z' },
          { id: 'l3', songId: 3, title: 'Paper Planes at Dusk', artist: 'Kaito Mori', album: 'Shibuya Rain', durationSeconds: 242, playedAt: '2026-12-25T19:10:00Z' },
        ],
      });
    }
    if (pathname === '/api/albums') {
      const items = [
        { id: 10, title: 'Glass Horizons', artistName: 'Aurora Lane', year: 2025, songCount: 10, artworkUrl: '/art/alb-1.svg' },
        { id: 11, title: 'Afterlight', artistName: 'Nora Vance', year: 2024, songCount: 8, artworkUrl: '/art/alb-2.svg' },
        { id: 12, title: 'Shibuya Rain', artistName: 'Kaito Mori', year: 2026, songCount: 12, artworkUrl: null },
      ];
      return json(route, { items, albums: items, total: items.length });
    }
    if (pathname === '/api/artists') {
      const items = [
        { id: 10, name: 'Aurora Lane', songCount: 14, artistArtworkUrl: '/art/art-1.svg', artworkUrl: '/art/art-1.svg' },
        { id: 11, name: 'Nora Vance', songCount: 8, artistArtworkUrl: null, artworkUrl: null },
      ];
      return json(route, { items, artists: items, total: items.length });
    }
    if (pathname === '/api/discovery/home') {
      return json(route, {
        trendingTracks: discoveryTracks,
        popularAlbums: discoveryAlbums,
        featuredArtists: discoveryArtists,
        curatedPlaylists: discoveryPlaylists,
        providerWarnings: [],
      });
    }
    if (pathname === '/api/discovery/recommended-artists') return json(route, { artists: discoveryArtists });
    if (pathname === '/api/discovery/latest-albums' || pathname === '/api/discovery/recommended-albums') {
      return json(route, { albums: discoveryAlbums });
    }
    if (pathname === '/api/discovery/blocked') return json(route, { artists: [] });
    if (pathname === '/api/discovery/search') {
      return json(route, {
        catalogueSongs: discoveryTracks,
        catalogueAlbums: discoveryAlbums,
        catalogueArtists: discoveryArtists,
        cataloguePlaylists: discoveryPlaylists,
        providerWarnings: [],
      });
    }
    if (pathname.startsWith('/api/discovery/albums/')) {
      return json(route, {
        entity: discoveryAlbums[0],
        tracks: discoveryTracks,
        providerWarnings: [],
      });
    }
    if (pathname.startsWith('/api/discovery/artists/')) {
      return json(route, {
        entity: discoveryArtists[0],
        tracks: discoveryTracks,
        albums: discoveryAlbums,
        relatedArtists: discoveryArtists.slice(1),
        fans: 142800,
        bio: 'Aurora Lane blends shimmering analog synths with nocturnal city-pop arrangements recorded in Tokyo and Lisbon.',
        providerWarnings: [],
      });
    }
    if (pathname === '/api/karaoke/sessions') return json(route, { sessions: [] });

    return json(route, {});
  });
}
