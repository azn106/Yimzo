import { describe, expect, it } from 'vitest';
import { DEFAULT_DOWNLOAD_SOURCES_SETTINGS } from '@yimsta/contracts';
import { getImplementedDownloadSourceOrder, isYouTubeDownloadSource, parseSoundCloudTrackMetadata, resolveExplicitDownloadSource, scoreSoundCloudCandidate } from '../../apps/worker/src/download-processor.js';

describe('implemented download source priority', () => {
  it('preserves the configured order for implemented enabled providers', () => {
    const settings = {
      ...DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
      providers: [
        { id: 'youtube', enabled: true, timeoutMs: 45_000, maxAttempts: 3 },
        { id: 'soundcloud', enabled: true, timeoutMs: 30_000, maxAttempts: 2 },
        { id: 'youtube_music', enabled: true, timeoutMs: 30_000, maxAttempts: 2 },
        { id: 'soulseek', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
      ],
    };
    expect(getImplementedDownloadSourceOrder(settings)).toEqual(['youtube', 'soundcloud', 'youtube_music']);
  });

  it('omits disabled and not-yet-implemented providers', () => {
    const settings = {
      ...DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
      providers: [
        { id: 'deemix', enabled: true, timeoutMs: 30_000, maxAttempts: 2 },
        { id: 'youtube_music', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
        { id: 'youtube', enabled: true, timeoutMs: 30_000, maxAttempts: 2 },
      ],
    };
    expect(getImplementedDownloadSourceOrder(settings)).toEqual(['youtube']);
  });
});


describe('verified YouTube source persistence', () => {
  it.each(['youtube_music', 'youtube'] as const)('allows %s sources', (source) => {
    expect(isYouTubeDownloadSource(source)).toBe(true);
  });

  it('never treats SoundCloud as a YouTube source', () => {
    expect(isYouTubeDownloadSource('soundcloud')).toBe(false);
    expect(isYouTubeDownloadSource(null)).toBe(false);
    expect(isYouTubeDownloadSource(undefined)).toBe(false);
  });
});

describe('explicit persisted download source identity', () => {
  it('uses an explicitly selected YouTube provider URL and preserves its identity', () => {
    expect(resolveExplicitDownloadSource({
      sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk',
      sourceProvider: 'youtube_music',
      youtubeUrl: null,
    })).toEqual({
      provider: 'youtube_music',
      url: 'https://www.youtube.com/watch?v=abcdefghijk',
    });
  });

  it('rejects a source URL without its provider identity', () => {
    expect(() => resolveExplicitDownloadSource({
      sourceUrl: 'https://soundcloud.com/artist/track',
      sourceProvider: null,
      youtubeUrl: null,
    })).toThrow(/must be supplied together/i);
  });

  it('rejects a provider identity without its source URL', () => {
    expect(() => resolveExplicitDownloadSource({
      sourceUrl: null,
      sourceProvider: 'youtube',
      youtubeUrl: null,
    })).toThrow(/must be supplied together/i);
  });

  it('preserves explicit SoundCloud identity for the provider-aware executor', () => {
    expect(resolveExplicitDownloadSource({
      sourceUrl: 'https://www.soundcloud.com/artist/track?in=album',
      sourceProvider: 'soundcloud',
      youtubeUrl: null,
    })).toEqual({
      provider: 'soundcloud',
      url: 'https://soundcloud.com/artist/track',
    });
  });

  it.each(['soulseek', 'deemix'] as const)('rejects direct URLs for query-backed provider %s', (provider) => {
    expect(() => resolveExplicitDownloadSource({
      sourceUrl: 'https://example.com/track',
      sourceProvider: provider,
      youtubeUrl: null,
    })).toThrow(/does not accept direct source URLs/i);
  });

  it('rejects conflicting explicit and legacy YouTube URLs', () => {
    expect(() => resolveExplicitDownloadSource({
      sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      sourceProvider: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=zyxwvutsrqp',
    })).toThrow(/Conflicting YouTube source URLs/i);
  });
});


describe('Downtify-style SoundCloud track metadata', () => {
  it('resolves credited artist, album fallback, release date and preferred 500px artwork', () => {
    expect(parseSoundCloudTrackMetadata({
      id: 'track-123',
      title: 'Closing Time',
      artists: ['Semisonic'],
      uploader: 'Label Uploads',
      duration: 269.4,
      release_timestamp: 1704067200,
      genres: ['Alternative'],
      thumbnails: [
        { id: 'small', url: 'https://i1.sndcdn.com/artworks/small.jpg' },
        { id: 't500x500', url: 'https://i1.sndcdn.com/artworks/large.jpg' },
      ],
      webpage_url: 'https://www.soundcloud.com/semisonic/closing-time?in=album',
    }, 'https://soundcloud.com/semisonic/closing-time')).toEqual({
      title: 'Closing Time',
      artist: 'Semisonic',
      album: 'Closing Time',
      duration: 269,
      year: 2024,
      releaseDate: '2024-01-01',
      genre: 'Alternative',
      artworkUrl: 'https://i1.sndcdn.com/artworks/large.jpg',
      url: 'https://soundcloud.com/semisonic/closing-time',
    });
  });

  it('rejects metadata without a title or a valid track URL', () => {
    expect(parseSoundCloudTrackMetadata({}, 'https://soundcloud.com/artist/track')).toBeNull();
    expect(parseSoundCloudTrackMetadata({
      title: 'Track',
      webpage_url: 'https://soundcloud.com/artist/sets/mix',
    }, 'https://soundcloud.com/artist/sets/mix')).toBeNull();
  });
});

describe('Downtify-style SoundCloud candidate matching', () => {
  const target = { title: 'Closing Time', artist: 'Semisonic', duration: 269 };

  it('accepts a close title with matching artist and duration', () => {
    expect(scoreSoundCloudCandidate(target.title, target.artist, target.duration, {
      url: 'https://soundcloud.com/semisonic/closing-time',
      title: 'Closing Time',
      artist: 'Semisonic',
      duration: 270,
    })).toBeGreaterThanOrEqual(0.72);
  });

  it('matches artists written in non-Latin scripts', () => {
    expect(scoreSoundCloudCandidate('First Love', '宇多田ヒカル', 300, {
      url: 'https://soundcloud.com/utada/first-love',
      title: 'First Love',
      artist: '宇多田ヒカル',
      duration: 300,
    })).toBeGreaterThanOrEqual(0.72);
  });

  it('rejects artist mismatches', () => {
    expect(scoreSoundCloudCandidate(target.title, target.artist, target.duration, {
      url: 'https://soundcloud.com/other/closing-time',
      title: 'Closing Time',
      artist: 'Another Artist',
      duration: 269,
    })).toBeNull();
  });

  it.each(['Remix', 'Live', 'Cover', 'Karaoke', 'Instrumental', 'Sped Up', 'Nightcore'])(
    'rejects an unwanted %s alternate version',
    (version) => {
      expect(scoreSoundCloudCandidate(target.title, target.artist, target.duration, {
        url: 'https://soundcloud.com/semisonic/closing-time',
        title: `Closing Time ${version}`,
        artist: 'Semisonic',
        duration: 269,
      })).toBeNull();
    },
  );

  it('rejects duration mismatches outside 30 seconds or 20 percent', () => {
    expect(scoreSoundCloudCandidate(target.title, target.artist, target.duration, {
      url: 'https://soundcloud.com/semisonic/closing-time',
      title: 'Closing Time',
      artist: 'Semisonic',
      duration: 350,
    })).toBeNull();
  });
});
