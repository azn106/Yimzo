import { describe, expect, it } from 'vitest';
import { selectMatchingItunesResult } from '@yimsta/domain';

describe('canonical iTunes metadata enrichment matching', () => {
  const correct = {
    trackName: 'Snooze',
    artistName: 'SZA',
    collectionName: 'SOS',
    trackTimeMillis: 202_000,
    artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/art/100x100bb.jpg',
  };

  it('accepts a title, primary-artist and duration match', () => {
    expect(selectMatchingItunesResult(
      [correct],
      'Snooze',
      'SZA',
      202,
    )).toBe(correct);
  });

  it('rejects a same-title result by a different artist', () => {
    const wrongArtist = { ...correct, artistName: 'A Different Artist' };
    expect(selectMatchingItunesResult(
      [wrongArtist],
      'Snooze',
      'SZA',
      202,
    )).toBeNull();
  });

  it('does not fall back to the first unrelated search result', () => {
    const unrelatedFirst = {
      trackName: 'Different Song',
      artistName: 'Different Artist',
      collectionName: 'Wrong Album',
      trackTimeMillis: 180_000,
    };
    expect(selectMatchingItunesResult(
      [unrelatedFirst, correct],
      'Snooze',
      'SZA',
      202,
    )).toBe(correct);
    expect(selectMatchingItunesResult(
      [unrelatedFirst],
      'Snooze',
      'SZA',
      202,
    )).toBeNull();
  });

  it('rejects a title-and-artist match with a materially different duration', () => {
    expect(selectMatchingItunesResult(
      [{ ...correct, trackTimeMillis: 260_000 }],
      'Snooze',
      'SZA',
      202,
    )).toBeNull();
  });

  it('accepts small title formatting differences without relaxing artist matching', () => {
    const formatted = { ...correct, trackName: 'Snooze (Explicit)' };
    expect(selectMatchingItunesResult(
      [formatted],
      'Snooze',
      'SZA',
      202,
    )).toBe(formatted);
  });
});
