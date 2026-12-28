import { describe, expect, it } from 'vitest';
import { toDowntifySongUrlPayload } from '../../apps/api/src/modules/search.controller.js';

describe('Downtify URL resolver response contracts', () => {
  it('returns one song row for a track from /api/song/url', () => {
    const song = { title: 'Example', artist: 'Artist' };
    expect(toDowntifySongUrlPayload({
      kind: 'track',
      name: 'Example',
      tracks: [song],
      albums: [],
    })).toEqual(song);
  });

  it.each(['album', 'playlist'])('returns track rows for a %s from /api/song/url', (kind) => {
    const tracks = [{ title: 'One' }, { title: 'Two' }];
    expect(toDowntifySongUrlPayload({ kind, tracks, albums: [] })).toEqual(tracks);
  });

  it('returns release summaries for an artist from /api/song/url', () => {
    const albums = [{ title: 'First Release' }, { title: 'Second Release' }];
    expect(toDowntifySongUrlPayload({
      kind: 'artist',
      name: 'Example Artist',
      tracks: [],
      albums,
    })).toEqual(albums);
  });

  it('leaves the rich detail object intact for /api/url/resolve callers', () => {
    const details = {
      kind: 'album',
      name: 'Example Album',
      subtitle: 'Example Artist',
      cover_url: 'https://img.example/cover.jpg',
      year: '2025',
      tracks: [{ title: 'One' }],
      albums: [],
    };
    // The route deliberately bypasses this legacy mapper; unknown values are
    // also passed through unchanged rather than being silently reshaped.
    expect(toDowntifySongUrlPayload({ kind: 'unknown', ...details })).toEqual({ kind: 'unknown', ...details });
  });
});
