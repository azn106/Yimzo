import { describe, expect, it, vi } from 'vitest';
import { isAutoplayBlockedError, shouldPlayBackgroundMusic, stopKaraokeAudio } from '../../apps/client/src/lib/room-audio-policy';

const eligible = {
  isHost: true,
  roomActive: true,
  enabled: true,
  librarySize: 12,
  hasReadyQueuedSong: false,
  hasCurrentSong: false,
  playbackPlaying: false,
  audioActuallyPlaying: false,
};

describe('shouldPlayBackgroundMusic', () => {
  it('allows BGM when no playable karaoke song is available', () => {
    expect(shouldPlayBackgroundMusic(eligible)).toBe(true);
  });

  it('keeps BGM off while a karaoke song is paused', () => {
    expect(shouldPlayBackgroundMusic({ ...eligible, hasCurrentSong: true })).toBe(false);
  });

  it('plays BGM while queued songs are still downloading or processing', () => {
    expect(shouldPlayBackgroundMusic(eligible)).toBe(true);
  });

  it('keeps BGM off when a playable queued song is ready to start', () => {
    expect(shouldPlayBackgroundMusic({ ...eligible, hasReadyQueuedSong: true })).toBe(false);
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

describe('stopKaraokeAudio', () => {
  it('pauses and resets the outgoing karaoke source before another audio source starts', () => {
    const audio = {
      pause: vi.fn(),
      currentTime: 42.5,
    };
    expect(stopKaraokeAudio(audio)).toBe(true);
    expect(audio.pause).toHaveBeenCalledOnce();
    expect(audio.currentTime).toBe(0);
  });

  it('safely handles a missing audio element', () => {
    expect(stopKaraokeAudio(null)).toBe(false);
  });
});

describe('isAutoplayBlockedError', () => {
  it('recognises browser autoplay/security policy rejections', () => {
    expect(isAutoplayBlockedError({ name: 'NotAllowedError' })).toBe(true);
    expect(isAutoplayBlockedError({ name: 'SecurityError' })).toBe(true);
  });

  it('does not mistake interrupted track-transition requests for autoplay blocks', () => {
    expect(isAutoplayBlockedError({ name: 'AbortError' })).toBe(false);
    expect(isAutoplayBlockedError(new Error('network failure'))).toBe(false);
    expect(isAutoplayBlockedError(null)).toBe(false);
  });
});
