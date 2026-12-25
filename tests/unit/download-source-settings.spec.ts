import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
  DownloadSourcesSettingsSchema,
  getEnabledDownloadSourceIds,
} from '@yimsta/contracts';

describe('download source settings contract', () => {
  it('provides conservative defaults with only the existing YouTube sources enabled', () => {
    expect(DownloadSourcesSettingsSchema.parse({})).toEqual(DEFAULT_DOWNLOAD_SOURCES_SETTINGS);
    expect(getEnabledDownloadSourceIds(
      DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
      ['youtube_music', 'youtube'],
    )).toEqual(['youtube_music', 'youtube']);
  });

  it('preserves user-defined priority while excluding disabled and unavailable providers', () => {
    const settings = DownloadSourcesSettingsSchema.parse({
      fallbackEnabled: true,
      providers: [
        { id: 'soundcloud', enabled: true },
        { id: 'youtube', enabled: true },
        { id: 'youtube_music', enabled: false },
        { id: 'soulseek', enabled: true },
        { id: 'deemix', enabled: true },
      ],
    });

    expect(getEnabledDownloadSourceIds(settings, ['youtube_music', 'youtube']))
      .toEqual(['youtube']);
  });

  it('rejects duplicate provider IDs instead of silently changing priority', () => {
    expect(() => DownloadSourcesSettingsSchema.parse({
      providers: [
        { id: 'youtube_music', enabled: true },
        { id: 'youtube_music', enabled: false },
      ],
    })).toThrow(/Duplicate download source/);
  });

  it('rejects unsafe timeout and retry values', () => {
    expect(() => DownloadSourcesSettingsSchema.parse({
      providers: [{ id: 'youtube', enabled: true, timeoutMs: 100, maxAttempts: 9 }],
    })).toThrow();
  });

  it('keeps fallback opt-out explicit', () => {
    expect(DownloadSourcesSettingsSchema.parse({
      fallbackEnabled: false,
      providers: [{ id: 'youtube', enabled: true }],
    }).fallbackEnabled).toBe(false);
  });
});
