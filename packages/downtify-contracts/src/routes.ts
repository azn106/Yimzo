/**
 * Canonical route inventory transcribed from Downtify router/index.js at
 * 6bf6cf4f0fd2090b368431661c80d7fa64c5738b.
 *
 * This is the route contract for the native Yimzo frontend. Keep route
 * identity and parameter semantics stable; route components are implemented
 * independently in React/TSX.
 */
export type DowntifyRouteId =
  | 'home'
  | 'search'
  | 'link'
  | 'top-songs'
  | 'queue'
  | 'maintenance'
  | 'library'
  | 'storage'
  | 'trash'
  | 'album'
  | 'artist'
  | 'playlist'
  | 'monitor-watch'
  | 'monitor'
  | 'discover'
  | 'finder-browse'
  | 'stats'
  | 'stats-year'
  | 'podcasts'
  | 'podcast-show'
  | 'charts'
  | 'similar'
  | 'settings';

export interface DowntifyRouteContract {
  readonly id: DowntifyRouteId;
  readonly path: string;
  readonly auth: 'signed-in';
  readonly adminOnly?: boolean;
  readonly description: string;
}

export const DOWNTIFY_ROUTES: readonly DowntifyRouteContract[] = [
  { id: 'home', path: '/', auth: 'signed-in', description: 'Home and player' },
  { id: 'search', path: '/search/:query?', auth: 'signed-in', description: 'Global music search' },
  { id: 'link', path: '/link', auth: 'signed-in', description: 'Resolve a pasted provider link' },
  { id: 'top-songs', path: '/link/top-songs', auth: 'signed-in', description: 'Select popular tracks for an artist' },
  { id: 'queue', path: '/queue/:tab(active|queued|done|failed|missing|all)?', auth: 'signed-in', description: 'Download queue and history' },
  { id: 'maintenance', path: '/maintenance', auth: 'signed-in', adminOnly: true, description: 'Maintenance jobs and diagnostics' },
  { id: 'library', path: '/library/:tab(tracks|albums|artists|playlists|videos)?', auth: 'signed-in', description: 'Personal music library' },
  { id: 'storage', path: '/library/storage', auth: 'signed-in', adminOnly: true, description: 'Library storage and usage' },
  { id: 'trash', path: '/library/trash', auth: 'signed-in', adminOnly: true, description: 'Recoverable deleted library items' },
  { id: 'album', path: '/library/album', auth: 'signed-in', description: 'Album detail' },
  { id: 'artist', path: '/library/artist', auth: 'signed-in', description: 'Artist detail' },
  { id: 'playlist', path: '/library/playlist', auth: 'signed-in', description: 'Playlist detail' },
  { id: 'monitor-watch', path: '/monitor/watch/:id(\\d+)', auth: 'signed-in', adminOnly: true, description: 'One monitored artist watch' },
  { id: 'monitor', path: '/monitor/:tab(playlists|artists|wanted)?', auth: 'signed-in', adminOnly: true, description: 'Monitored playlists, artists and wanted releases' },
  { id: 'discover', path: '/discover', auth: 'signed-in', description: 'Discovery and Finder' },
  { id: 'finder-browse', path: '/discover/finder/browse', auth: 'signed-in', description: 'Browse Finder artist, album and tracks' },
  { id: 'stats', path: '/stats', auth: 'signed-in', description: 'Listening and download statistics' },
  { id: 'stats-year', path: '/stats/year/:year', auth: 'signed-in', description: 'Year in music recap' },
  { id: 'podcasts', path: '/podcasts', auth: 'signed-in', description: 'Podcast subscriptions and episodes' },
  { id: 'podcast-show', path: '/podcasts/show', auth: 'signed-in', description: 'Podcast show detail' },
  { id: 'charts', path: '/charts/:tab(tracks|albums|artists|playlists)?', auth: 'signed-in', description: 'Provider charts' },
  { id: 'similar', path: '/similar', auth: 'signed-in', description: 'Similar tracks' },
  { id: 'settings', path: '/settings/:section?', auth: 'signed-in', description: 'Application settings' },
] as const;

export const DOWNTIFY_COMPATIBILITY_REDIRECTS = [
  { from: '/download', to: '/queue' },
  { from: '/player', to: '/?np=1' },
  { from: '/settings/doctor', to: '/maintenance#doctor' },
  { from: '/library/upgrade', to: '/maintenance#library-upgrade' },
  { from: '/library/low-bitrate', to: '/maintenance#low-bitrate' },
  { from: '/library/youtube-upgrade', to: '/maintenance#youtube-upgrade' },
] as const;

export function getDowntifyRoute(id: DowntifyRouteId): DowntifyRouteContract {
  const route = DOWNTIFY_ROUTES.find((candidate) => candidate.id === id);
  if (!route) throw new Error(`Unknown Downtify route: ${id}`);
  return route;
}
