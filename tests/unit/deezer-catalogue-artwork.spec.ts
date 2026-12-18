import { describe, expect, it } from 'vitest';
import {
  normalizeDeezerMatch,
  pickDeezerAlbumImage,
  pickDeezerArtistImage,
  pickDeezerTrackImage,
} from '../../apps/api/src/modules/catalog.controller.js';

describe('Deezer catalogue artwork mapping', () => {
  it('normalizes accents, punctuation and spacing for conservative exact matching', () => {
    expect(normalizeDeezerMatch('  Beyoncé — Crazy in Love! ')).toBe('beyonce crazy in love');
  });

  it('uses the same artist portrait priority as Discover', () => {
    expect(pickDeezerArtistImage({
      picture_xl: 'https://cdn-images.dzcdn.net/artist-xl.jpg',
      picture_big: 'https://cdn-images.dzcdn.net/artist-big.jpg',
      picture_medium: 'https://cdn-images.dzcdn.net/artist-medium.jpg',
    })).toBe('https://cdn-images.dzcdn.net/artist-xl.jpg');
    expect(pickDeezerArtistImage({
      picture_big: 'https://cdn-images.dzcdn.net/artist-big.jpg',
      picture_medium: 'https://cdn-images.dzcdn.net/artist-medium.jpg',
    })).toBe('https://cdn-images.dzcdn.net/artist-big.jpg');
  });

  it('uses the same album cover priority as Discover', () => {
    expect(pickDeezerAlbumImage({
      cover_xl: 'https://cdn-images.dzcdn.net/cover-xl.jpg',
      cover_big: 'https://cdn-images.dzcdn.net/cover-big.jpg',
      cover_medium: 'https://cdn-images.dzcdn.net/cover-medium.jpg',
    })).toBe('https://cdn-images.dzcdn.net/cover-xl.jpg');
    expect(pickDeezerAlbumImage({
      cover_medium: 'https://cdn-images.dzcdn.net/cover-medium.jpg',
    })).toBe('https://cdn-images.dzcdn.net/cover-medium.jpg');
  });

  it('prefers the track album cover and falls back to the Deezer artist picture', () => {
    expect(pickDeezerTrackImage({
      album: { cover_big: 'https://cdn-images.dzcdn.net/album.jpg' },
      artist: { picture_big: 'https://cdn-images.dzcdn.net/artist.jpg' },
    })).toBe('https://cdn-images.dzcdn.net/album.jpg');
    expect(pickDeezerTrackImage({
      album: {},
      artist: { picture_big: 'https://cdn-images.dzcdn.net/artist.jpg' },
    })).toBe('https://cdn-images.dzcdn.net/artist.jpg');
  });

  it('returns no artwork rather than inventing a fallback', () => {
    expect(pickDeezerArtistImage({})).toBeNull();
    expect(pickDeezerAlbumImage({})).toBeNull();
    expect(pickDeezerTrackImage({ album: {}, artist: {} })).toBeNull();
  });
});
