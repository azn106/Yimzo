export interface BackgroundMusicEligibility {
  isHost: boolean;
  roomActive: boolean;
  enabled: boolean;
  librarySize: number;
  hasReadyQueuedSong: boolean;
  hasCurrentSong: boolean;
  playbackPlaying: boolean;
  audioActuallyPlaying: boolean;
}

/**
 * BGM fills the gap only when no playable karaoke song is available.
 * Pending/failed downloads do not reserve audio; a current (including paused)
 * karaoke song and a ready queued song do.
 */
export function shouldPlayBackgroundMusic(state: BackgroundMusicEligibility): boolean {
  return state.isHost &&
    state.roomActive &&
    state.enabled &&
    state.librarySize > 0 &&
    !state.hasReadyQueuedSong &&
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
