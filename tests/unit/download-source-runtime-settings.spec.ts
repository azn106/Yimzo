import { describe, expect, it } from 'vitest';
import { DEFAULT_DOWNLOAD_SOURCES_SETTINGS } from '@yimsta/contracts';
import { InMemoryYimstaStore } from '@yimsta/db';
import { InMemoryPipelineRepository } from '@yimsta/domain';

describe('download source runtime settings', () => {
  it('uses conservative defaults when no source preferences are stored', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);

    await expect(repository.getRuntimePipelineSettings()).resolves.toMatchObject({
      downloadSources: DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
    });
  });

  it('loads validated provider priority and fallback preferences for the worker', async () => {
    const store = new InMemoryYimstaStore();
    const preferences = {
      fallbackEnabled: false,
      providers: [
        { id: 'youtube', enabled: true, timeoutMs: 45_000, maxAttempts: 4 },
        { id: 'youtube_music', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
        { id: 'soundcloud', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
      ],
    };
    store.data.settings.set('downloadSources', preferences);
    const repository = new InMemoryPipelineRepository(store);

    await expect(repository.getRuntimePipelineSettings()).resolves.toMatchObject({
      downloadSources: preferences,
    });
  });

  it('falls back to safe defaults for malformed persisted source preferences', async () => {
    const store = new InMemoryYimstaStore();
    store.data.settings.set('downloadSources', {
      fallbackEnabled: true,
      providers: [{ id: 'unknown-provider', enabled: true }],
    });
    const repository = new InMemoryPipelineRepository(store);

    await expect(repository.getRuntimePipelineSettings()).resolves.toMatchObject({
      downloadSources: DEFAULT_DOWNLOAD_SOURCES_SETTINGS,
    });
  });
});
