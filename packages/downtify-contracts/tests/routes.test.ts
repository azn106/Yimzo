import { describe, expect, it } from 'vitest';
import {
  DOWNTIFY_COMPATIBILITY_REDIRECTS,
  DOWNTIFY_ROUTES,
  getDowntifyRoute,
} from '../src/routes.js';

describe('Downtify route contract', () => {
  it('covers all 23 canonical routed views', () => {
    expect(DOWNTIFY_ROUTES).toHaveLength(23);
    expect(new Set(DOWNTIFY_ROUTES.map((route) => route.id)).size).toBe(23);
  });

  it('keeps the canonical route names and path patterns', () => {
    expect(getDowntifyRoute('home').path).toBe('/');
    expect(getDowntifyRoute('search').path).toBe('/search/:query?');
    expect(getDowntifyRoute('queue').path).toContain('active|queued|done|failed|missing|all');
    expect(getDowntifyRoute('library').path).toContain('tracks|albums|artists|playlists|videos');
    expect(getDowntifyRoute('monitor').adminOnly).toBe(true);
    expect(getDowntifyRoute('maintenance').adminOnly).toBe(true);
  });

  it('preserves legacy bookmarks as redirects, not separate product pages', () => {
    expect(DOWNTIFY_COMPATIBILITY_REDIRECTS).toContainEqual({
      from: '/download',
      to: '/queue',
    });
    expect(DOWNTIFY_COMPATIBILITY_REDIRECTS).toContainEqual({
      from: '/player',
      to: '/?np=1',
    });
  });

  it('fails explicitly for unknown route identifiers', () => {
    expect(() => getDowntifyRoute('not-a-route' as never)).toThrow(
      'Unknown Downtify route: not-a-route',
    );
  });
});
