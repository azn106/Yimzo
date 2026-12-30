import { describe, expect, it } from 'vitest';
import { classifySearchInput } from '../../apps/client/src/lib/search-input';

describe('classifySearchInput', () => {
  it('keeps ordinary text as a catalogue search', () => {
    expect(classifySearchInput('Chris Brown')).toEqual({
      type: 'search',
      query: 'Chris Brown',
    });
  });

  it('recognises a YouTube Music channel URL as an artist', () => {
    expect(
      classifySearchInput('https://music.youtube.com/channel/UCCL-yoaPLR-7bxZM1xlcQcQ'),
    ).toEqual({
      type: 'link',
      source: 'youtube',
      kind: 'artist',
      url: 'https://music.youtube.com/channel/UCCL-yoaPLR-7bxZM1xlcQcQ',
    });
  });

  it('matches Downtify playlist and album URL rules', () => {
    expect(classifySearchInput('https://music.youtube.com/browse/MPREb_123')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'album',
    });
    expect(classifySearchInput('https://music.youtube.com/playlist?list=OLAK5uy_album')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'album',
    });
    expect(classifySearchInput('https://music.youtube.com/playlist?list=PL123')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'playlist',
    });
    expect(classifySearchInput('https://www.youtube.com/browse/VL123')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'playlist',
    });
    expect(classifySearchInput('https://m.youtube.com/playlist?list=PL123')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'playlist',
    });
    expect(classifySearchInput('https://music.youtube.com/playlist?list=RD123')).toMatchObject({
      type: 'unsupported', source: 'web', kind: null,
    });
    expect(classifySearchInput('https://music.youtube.com/playlist?list=RDCLAK5uy_123')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'playlist',
    });
    expect(classifySearchInput('https://music.youtube.com/watch?v=abc&list=PL123')).toMatchObject({
      type: 'link', source: 'youtube', kind: 'track',
    });
  });

  it('recognises Spotify entity URLs and normalises locale paths', () => {
    expect(classifySearchInput('https://open.spotify.com/intl-en/artist/abc123')).toEqual({
      type: 'link',
      source: 'spotify',
      kind: 'artist',
      url: 'https://open.spotify.com/artist/abc123',
    });
  });

  it('recognises Deezer entities', () => {
    expect(classifySearchInput('https://www.deezer.com/us/album/123')).toMatchObject({
      type: 'link',
      source: 'deezer',
      kind: 'album',
    });
  });

  it('recognises SoundCloud track URLs but not profile tabs', () => {
    expect(classifySearchInput('https://soundcloud.com/artist/track')).toMatchObject({
      type: 'link',
      source: 'soundcloud',
      kind: 'track',
    });
    expect(classifySearchInput('https://soundcloud.com/artist/likes')).toEqual({
      type: 'unsupported',
      source: 'web',
      kind: null,
    });
  });

  it('rejects unsupported web and Spotify entity links', () => {
    expect(classifySearchInput('https://example.com/music')).toEqual({
      type: 'unsupported',
      source: 'web',
      kind: null,
    });
    expect(classifySearchInput('https://open.spotify.com/show/abc')).toEqual({
      type: 'unsupported',
      source: 'spotify',
      kind: 'show',
    });
  });
});
