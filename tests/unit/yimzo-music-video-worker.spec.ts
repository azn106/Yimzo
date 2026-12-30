import { describe, expect, it } from 'vitest';
import {
  chooseOfficialVideo,
  validYimzoMusicVideoId,
} from '../../apps/worker/src/yimzo-music-video-worker.js';
import type { YouTubeMusicSearchResult } from '../../packages/domain/src/youtube-music-search-parser.js';

function video(input: Partial<YouTubeMusicSearchResult> = {}): YouTubeMusicSearchResult {
  return {
    resultType: 'video',
    title: 'Closing Time',
    videoId: 'abcdefghijk',
    artists: [{ name: 'Semisonic', id: null }],
    thumbnails: [],
    durationSeconds: 240,
    videoType: 'MUSIC_VIDEO_TYPE_OMV',
    ...input,
  };
}

describe('Yimzo music video matching', () => {
  it('accepts only valid 11-character YouTube video ids', () => {
    expect(validYimzoMusicVideoId('abcdefghijk')).toBe(true);
    expect(validYimzoMusicVideoId('abc')).toBe(false);
    expect(validYimzoMusicVideoId('abcdefghij!')).toBe(false);
    expect(validYimzoMusicVideoId(null)).toBe(false);
  });

  it('prefers the official music video when the title, artist and duration match', () => {
    const selected = chooseOfficialVideo([
      video({ videoId: 'abcdefghijk', videoType: 'MUSIC_VIDEO_TYPE_UGC', durationSeconds: 240 }),
      video({ videoId: 'lmnopqrstuv', title: 'Closing Time (Official Music Video)', durationSeconds: 245 }),
    ], 'Closing Time', 'Semisonic', 240);
    expect(selected).toBe('lmnopqrstuv');
  });

  it('rejects live, lyric, cover and wrong-artist versions', () => {
    const selected = chooseOfficialVideo([
      video({ title: 'Closing Time (Live)' }),
      video({ title: 'Closing Time Lyrics' }),
      video({ title: 'Closing Time Cover' }),
      video({ artists: [{ name: 'Other Artist', id: null }] }),
    ], 'Closing Time', 'Semisonic', 240);
    expect(selected).toBeNull();
  });

  it('chooses the closest duration when official status is equal', () => {
    const selected = chooseOfficialVideo([
      video({ videoId: 'abcdefghijk', durationSeconds: 270, videoType: 'MUSIC_VIDEO_TYPE_UGC' }),
      video({ videoId: 'lmnopqrstuv', durationSeconds: 242, videoType: 'MUSIC_VIDEO_TYPE_UGC' }),
    ], 'Closing Time', 'Semisonic', 240);
    expect(selected).toBe('lmnopqrstuv');
  });

  it('rejects candidates with a materially different duration', () => {
    const selected = chooseOfficialVideo([
      video({ durationSeconds: 310 }),
    ], 'Closing Time', 'Semisonic', 240);
    expect(selected).toBeNull();
  });
});
