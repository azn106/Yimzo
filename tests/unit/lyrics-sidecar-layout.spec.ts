import { describe, expect, it } from 'vitest';
import { parseLyricSidecarFilename, resolveSidecarStemPath } from '@yimsta/domain';

describe('canonical lyric sidecar layout', () => {
  it('recognizes standalone .elrc and .lrc files', () => {
    expect(parseLyricSidecarFilename('Song.elrc')).toEqual({ format: 'elrc', suffixLength: 5 });
    expect(parseLyricSidecarFilename('Song.lrc')).toEqual({ format: 'lrc', suffixLength: 4 });
  });

  it('continues to recognize legacy double-extension eLRC files', () => {
    expect(parseLyricSidecarFilename('Song.elrc.lrc')).toEqual({ format: 'elrc', suffixLength: 9 });
  });

  it('does not classify audio files as lyric sidecars', () => {
    expect(parseLyricSidecarFilename('Song.flac')).toBeNull();
  });

  it('uses the same sidecar stem for original and instrumental audio', () => {
    expect(resolveSidecarStemPath('/media/Artist/Song.flac')).toBe('/media/Artist/Song');
    expect(resolveSidecarStemPath('/media/Artist/Song - Instrumental.flac')).toBe('/media/Artist/Song');
  });
});
