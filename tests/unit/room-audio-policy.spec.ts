import { describe, expect, it } from 'vitest';
import { shouldPlayBackgroundMusic } from '../../apps/client/src/lib/room-audio-policy';

const eligible = {
  isHost: true,
  roomActive: true,
  enabled: true,
  librarySize: 12,
  queueLength: 0,
  hasCurrentSong: false,
  playbackPlaying: false,
  audioActuallyPlaying: false,
};

describe('shouldPlayBackgroundMusic', () => {
  it('allows BGM only for an active host room with an empty karaoke queue', () => {
    expect(shouldPlayBackgroundMusic(eligible)).toBe(true);
  });

  it('keeps BGM off while a karaoke song is paused', () => {
    expect(shouldPlayBackgroundMusic({ ...eligible, queueLength: 1, hasCurrentSong: true })).toBe(false);
  });

  it('keeps BGM off while songs are queued or preparing between tracks', () => {
    expect(shouldPlayBackgroundMusic({ ...eligible, queueLength: 1 })).toBe(false);
  });

  it('keeps BGM off while playback state or audio still reports active', () => {
    expect(shouldPlayBackgroundMusic({ ...eligible, playbackPlaying: true })).toBe(false);
    expect(shouldPlayBackgroundMusic({ ...eligible, audioActuallyPlaying: true })).toBe(false);
  });

  it('stops BGM when the room closes, the feature is disabled, or no tracks exist', () => {
    expect(shouldPlayBackgroundMusic({ ...eligible, roomActive: false })).toBe(false);
    expect(shouldPlayBackgroundMusic({ ...eligible, enabled: false })).toBe(false);
    expect(shouldPlayBackgroundMusic({ ...eligible, librarySize: 0 })).toBe(false);
    expect(shouldPlayBackgroundMusic({ ...eligible, isHost: false })).toBe(false);
  });
});
