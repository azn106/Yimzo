import { describe, expect, it } from 'vitest';
import { DEFAULT_DOWNLOAD_SOURCES_SETTINGS } from '@yimsta/contracts';
import { getImplementedDownloadSourceOrder } from '../../apps/worker/src/download-processor.js';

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
