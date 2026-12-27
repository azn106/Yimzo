import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isLocalNumericId,
  isYimzoMobileMoreActive,
  isYimzoNavItemActive,
  resolveYimzoDataPage,
  resolveYimzoMainBusy,
} from './yimzo-routes.ts';

test('isLocalNumericId matches strictly positive digit strings', () => {
  assert.equal(isLocalNumericId('42'), true);
  assert.equal(isLocalNumericId(' 108 '), true);
  assert.equal(isLocalNumericId('deezer'), false);
  assert.equal(isLocalNumericId('Radiohead'), false);
  assert.equal(isLocalNumericId('12abc'), false);
  assert.equal(isLocalNumericId(''), false);
  assert.equal(isLocalNumericId(undefined), false);
});

test('resolveYimzoDataPage maps all Yimzo routes including queue downloads and monitor-watch', () => {
  assert.equal(resolveYimzoDataPage('/'), 'home');
  assert.equal(resolveYimzoDataPage('/queue'), 'downloads');
  assert.equal(resolveYimzoDataPage('/queue/failed'), 'downloads');
  assert.equal(resolveYimzoDataPage('/monitor/watch/12'), 'monitor-watch');
  assert.equal(resolveYimzoDataPage('/monitor'), 'monitor');
  assert.equal(resolveYimzoDataPage('/monitor/releases'), 'monitor');
  assert.equal(resolveYimzoDataPage('/podcasts'), 'podcasts');
  assert.equal(resolveYimzoDataPage('/podcasts/show'), 'podcast-show');
  assert.equal(resolveYimzoDataPage('/stats'), 'statistics');
  assert.equal(resolveYimzoDataPage('/stats/year/2025'), 'year-recap');
  assert.equal(resolveYimzoDataPage('/charts/albums'), 'charts');
  assert.equal(resolveYimzoDataPage('/link'), 'link');
  assert.equal(resolveYimzoDataPage('/link/top-songs'), 'top-songs');
  assert.equal(resolveYimzoDataPage('/catalogue'), 'discover');
  assert.equal(resolveYimzoDataPage('/discover/finder/browse'), 'finder-browse');
  assert.equal(resolveYimzoDataPage('/search/daft%20punk'), 'search');
  assert.equal(resolveYimzoDataPage('/album/15'), 'album');
  assert.equal(resolveYimzoDataPage('/artist/deezer/27'), 'artist');
  assert.equal(resolveYimzoDataPage('/library/storage'), 'storage');
  assert.equal(resolveYimzoDataPage('/maintenance'), 'maintenance');
  assert.equal(resolveYimzoDataPage('/users'), 'users');
  assert.equal(resolveYimzoDataPage('/settings/lyrics'), 'settings');
});

test('resolveYimzoMainBusy enables aria-busy only on monitor-watch preview=loading', () => {
  assert.equal(resolveYimzoMainBusy('/monitor/watch/5', '?preview=loading'), true);
  assert.equal(resolveYimzoMainBusy('/monitor/watch/5', '?preview=empty'), false);
  assert.equal(resolveYimzoMainBusy('/monitor/watch/5', ''), false);
  assert.equal(resolveYimzoMainBusy('/queue', '?preview=loading'), false);
});

test('isYimzoNavItemActive handles parent and child route relationships', () => {
  assert.equal(isYimzoNavItemActive('/', '/', true), true);
  assert.equal(isYimzoNavItemActive('/', '/search', true), false);
  assert.equal(isYimzoNavItemActive('/catalogue', '/discover', false), true);
  assert.equal(isYimzoNavItemActive('/catalogue', '/discover/finder/browse', false), true);
  assert.equal(isYimzoNavItemActive('/monitor', '/monitor/watch/7', false), true);
  assert.equal(isYimzoNavItemActive('/podcasts', '/podcasts/show', false), true);
  assert.equal(isYimzoNavItemActive('/stats', '/stats/year/2025', false), true);
  assert.equal(isYimzoNavItemActive('/library', '/album/12', false), true);
  assert.equal(isYimzoNavItemActive('/library', '/artist/deezer/1', false), true);
  assert.equal(isYimzoNavItemActive('/library', '/library/manage', false), false);
  assert.equal(isYimzoNavItemActive('/queue', '/download', false), true);
});

test('isYimzoMobileMoreActive highlights More tab on overflow and admin routes', () => {
  assert.equal(isYimzoMobileMoreActive('/', false), false);
  assert.equal(isYimzoMobileMoreActive('/search', false), false);
  assert.equal(isYimzoMobileMoreActive('/library', false), false);
  assert.equal(isYimzoMobileMoreActive('/queue', false), false);
  assert.equal(isYimzoMobileMoreActive('/songs', false), true);
  assert.equal(isYimzoMobileMoreActive('/playlists', false), true);
  assert.equal(isYimzoMobileMoreActive('/podcasts/show', false), true);
  assert.equal(isYimzoMobileMoreActive('/settings/appearance', false), true);
  assert.equal(isYimzoMobileMoreActive('/maintenance', false), false);
  assert.equal(isYimzoMobileMoreActive('/maintenance', true), true);
  assert.equal(isYimzoMobileMoreActive('/users', true), true);
});
