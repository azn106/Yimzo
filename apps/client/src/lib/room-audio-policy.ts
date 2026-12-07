export interface BackgroundMusicEligibility {
  isHost: boolean;
  roomActive: boolean;
  enabled: boolean;
  librarySize: number;
  queueLength: number;
  hasCurrentSong: boolean;
  playbackPlaying: boolean;
  audioActuallyPlaying: boolean;
}

/**
 * BGM is allowed only when the room is active and the karaoke queue is truly empty.
 * A paused current song and queued/preparing downloads still reserve the room for karaoke.
 */
export function shouldPlayBackgroundMusic(state: BackgroundMusicEligibility): boolean {
  return state.isHost &&
    state.roomActive &&
    state.enabled &&
    state.librarySize > 0 &&
    state.queueLength === 0 &&
    !state.hasCurrentSong &&
    !state.playbackPlaying &&
    !state.audioActuallyPlaying;
}
/** Stop the outgoing karaoke media source before BGM is allowed to resume. */
export function stopKaraokeAudio(
  audio: Pick<HTMLAudioElement, 'pause' | 'currentTime'> | null,
): boolean {
  if (!audio) return false;
  try {
    audio.pause();
    audio.currentTime = 0;
    return true;
  } catch {
    return false;
  }
}

/** Only a genuine browser policy rejection should show the user an audio-unlock prompt. */
export function isAutoplayBlockedError(error: unknown): boolean {
  return !!error && typeof error === 'object' &&
    'name' in error &&
    ((error as { name?: unknown }).name === 'NotAllowedError' ||
      (error as { name?: unknown }).name === 'SecurityError');
}
