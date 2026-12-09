import { describe, expect, it } from 'vitest';
import { scoreCandidate } from '../../packages/domain/src/resolver.js';

const spotifyTrack = {
  title: 'Snooze',
  artist: 'SZA',
  album: 'SOS',
  duration: 202,
};

function candidate(title: string) {
  return {
    id: 'video000001',
    url: 'https://www.youtube.com/watch?v=video000001',
    title: `SZA - ${title}`,
    artist: 'SZA - Topic',
    album: 'SOS',
    duration: 202,
    durationText: '3:22',
    isTopic: true,
    isOfficial: true,
    hasOfficialAudioBadge: true,
    thumbnailUrl: 'https://i.ytimg.com/vi/video000001/hqdefault.jpg',
  };
}

describe('Spotify-to-YouTube audio matching version safety', () => {
  it.each([
    'Snooze (Live)',
    'Snooze (Remix)',
    'Snooze (Acoustic)',
    'Snooze (Karaoke)',
    'Snooze (Instrumental)',
    'Snooze (Cover)',
    'Snooze (Slowed + Reverb)',
    'Snooze (Nightcore)',
    'Snooze (8D Audio)',
  ])('rejects an incompatible recording version: %s', (title) => {
    const scored = scoreCandidate(spotifyTrack, candidate(title));
    expect(scored.score).toBe(-1000);
  });

  it('still allows the matching live version when the canonical Spotify track is live', () => {
    const liveTrack = { ...spotifyTrack, title: 'Snooze (Live)' };
    const scored = scoreCandidate(liveTrack, candidate('Snooze (Live)'));
    expect(scored.score).toBeGreaterThan(40);
  });
});
