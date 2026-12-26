import { describe, expect, it } from 'vitest';
import { DEFAULT_DOWNLOAD_SOURCES_SETTINGS } from '@yimsta/contracts';
import { getImplementedDownloadSourceOrder, resolveExplicitDownloadSource } from '../../apps/worker/src/download-processor.js';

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
    expect(getImplementedDownloadSourceOrder(settings)).toEqual(['youtube', 'youtube_music']);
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
      url: 'https://soundcloud.com/artist/track?in=album',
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
