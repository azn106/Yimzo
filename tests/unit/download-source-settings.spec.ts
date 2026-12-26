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

  it('provides Downtify-equivalent Soulseek search, transfer, and quality defaults', () => {
    expect(DownloadSourcesSettingsSchema.parse({}).soulseek).toMatchObject({
      timeoutSeconds: 20,
      searchRetries: 5,
      searchPollSeconds: 15,
      downloadTimeoutSeconds: 600,
      queuedTimeoutSeconds: 180,
      maxParallelDownloads: 3,
      pollIntervalSeconds: 5,
      pollMaxAttempts: 60,
      matchMinScore: 5,
      durationToleranceSeconds: 10,
      durationTolerancePercent: 15,
      mixDurationTolerancePercent: 50,
      extensions: ['mp3', 'flac'],
      downloadAttempts: 5,
      unknownBitrate: 'auto',
    });
  });

  it('rejects unsafe Soulseek concurrency, polling, duration, and bitrate settings', () => {
    expect(() => DownloadSourcesSettingsSchema.parse({
      soulseek: { maxParallelDownloads: 9 },
    })).toThrow();
    expect(() => DownloadSourcesSettingsSchema.parse({
      soulseek: { searchRetries: 0 },
    })).toThrow();
    expect(() => DownloadSourcesSettingsSchema.parse({
      soulseek: { durationTolerancePercent: 101 },
    })).toThrow();
    expect(() => DownloadSourcesSettingsSchema.parse({
      soulseek: { formatMinBitrate: { mp3: 10_001 } },
    })).toThrow();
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
