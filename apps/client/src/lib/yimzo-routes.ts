export function isLocalNumericId(value?: string | null): boolean {
  return /^\d+$/.test((value || '').trim());
}

export function resolveYimzoDataPage(pathname: string): string {
  const path = (pathname || '/').replace(/\/+$/, '') || '/';

  if (path === '/') return 'home';
  if (path === '/queue' || path.startsWith('/queue/')) return 'downloads';
  if (path.startsWith('/monitor/watch/')) return 'monitor-watch';
  if (path === '/monitor' || path.startsWith('/monitor/')) return 'monitor';
  if (path === '/podcasts/show') return 'podcast-show';
  if (path === '/podcasts') return 'podcasts';
  if (path === '/stats/year' || path.startsWith('/stats/year/')) return 'year-recap';
  if (path === '/stats') return 'statistics';
  if (path === '/library/album') return 'library-album';
  if (path === '/library/artist') return 'library-artist';
  if (path === '/library/playlist') return 'library-playlist';
  if (path === '/library/manage') return 'management-library';
  if (path === '/library/upgrade' || path === '/upgrade') return 'upgrade';
  if (path === '/library/low-bitrate' || path === '/low-bitrate') return 'low-bitrate';
  if (path === '/library/youtube-upgrade' || path === '/youtube-upgrade') return 'youtube-upgrade';
  if (path === '/library/storage' || path === '/storage') return 'storage';
  if (path === '/library/trash' || path === '/trash') return 'trash';
  if (path === '/library' || path.startsWith('/library/')) return 'library';
  if (path.startsWith('/album/')) return 'album';
  if (path.startsWith('/artist/')) return 'artist';
  if (path.startsWith('/playlist/')) return 'playlist';
  if (path === '/charts' || path.startsWith('/charts/')) return 'charts';
  if (path === '/link/top-songs') return 'top-songs';
  if (path === '/link') return 'link';
  if (path === '/discover/finder/browse') return 'finder-browse';
  if (path === '/discover' || path === '/catalogue') return 'discover';
  if (path === '/search' || path.startsWith('/search/')) return 'search';
  if (path === '/songs') return 'songs';
  if (path === '/playlists') return 'playlists';
  if (path === '/maintenance') return 'maintenance';
  if (path === '/similar') return 'similar';
  if (path === '/settings' || path.startsWith('/settings/')) return 'settings';
  if (path === '/users') return 'users';
  if (path === '/download') return 'download';
  if (path === '/pipelines') return 'pipelines';
  if (path === '/admin/overview') return 'management';
  return 'home';
}

export function resolveYimzoMainBusy(pathname: string, search: string): boolean {
  if (resolveYimzoDataPage(pathname) !== 'monitor-watch') return false;
  return new URLSearchParams(search).get('preview') === 'loading';
}

export function isYimzoNavItemActive(itemTo: string, pathname: string, end = false): boolean {
  const path = (pathname || '/').replace(/\/+$/, '') || '/';
  const target = (itemTo || '/').replace(/\/+$/, '') || '/';

  if (target === '/' || end) return path === target;

  if (target === '/catalogue') {
    return path === '/catalogue' || path === '/discover' || path.startsWith('/discover/');
  }
  if (target === '/library') {
    return (
      path === '/library' ||
      (path.startsWith('/library/') && path !== '/library/manage') ||
      path.startsWith('/album/') ||
      path.startsWith('/artist/') ||
      path.startsWith('/playlist/') ||
      path === '/upgrade' ||
      path === '/low-bitrate' ||
      path === '/youtube-upgrade' ||
      path === '/storage' ||
      path === '/trash'
    );
  }
  if (target === '/playlists') {
    return path === '/playlists' || path === '/library/playlists' || path === '/library/playlist';
  }
  if (target === '/songs') {
    return path === '/songs';
  }
  if (target === '/queue') {
    return path === '/queue' || path.startsWith('/queue/') || path === '/download';
  }
  if (target === '/link') {
    return path === '/link' || path.startsWith('/link/');
  }
  return path === target || path.startsWith(`${target}/`);
}

export const YIMZO_MOBILE_MORE_ROUTES = [
  '/catalogue',
  '/discover',
  '/songs',
  '/playlists',
  '/stats',
  '/monitor',
  '/podcasts',
  '/charts',
  '/similar',
  '/pipelines',
  '/link',
  '/settings',
] as const;

export function isYimzoMobileMoreActive(pathname: string, hasAdminAccess: boolean): boolean {
  const path = (pathname || '/').replace(/\/+$/, '') || '/';
  if (YIMZO_MOBILE_MORE_ROUTES.some((route) => isYimzoNavItemActive(route, path))) {
    return true;
  }
  if (hasAdminAccess && (path === '/maintenance' || path === '/users' || path === '/admin/overview')) {
    return true;
  }
  return false;
}
