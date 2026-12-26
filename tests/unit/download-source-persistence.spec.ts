import { afterEach, describe, expect, it } from 'vitest';
import { createYimstaContext, type YimstaContext } from '../../apps/api/src/runtime/yimsta-context.js';
import { DEFAULT_DOWNLOAD_SOURCES_SETTINGS, DEFAULT_SOULSEEK_DOWNLOAD_SETTINGS } from '@yimsta/contracts';

describe('download source settings persistence', () => {
  let context: YimstaContext | undefined;

  afterEach(async () => {
    await context?.close();
    context = undefined;
  });

  it('returns conservative defaults when no preferences have been saved', async () => {
    context = await createYimstaContext({
      mode: 'memory',
      envOverride: {
        ...process.env,
        NODE_ENV: 'test',
        PREVIEW_MODE: 'true',
      },
    });

    await expect(context.settingsStore.getDownloadSourcesSettings())
      .resolves.toEqual(DEFAULT_DOWNLOAD_SOURCES_SETTINGS);
    await expect(context.settingsStore.getAll())
      .resolves.toMatchObject({ downloadSources: DEFAULT_DOWNLOAD_SOURCES_SETTINGS });
  });

  it('persists validated preferences through the existing settings store', async () => {
    context = await createYimstaContext({
      mode: 'memory',
      envOverride: {
        ...process.env,
        NODE_ENV: 'test',
        PREVIEW_MODE: 'true',
      },
    });
    const preferences = {
      fallbackEnabled: false,
      soulseek: DEFAULT_SOULSEEK_DOWNLOAD_SETTINGS,
      providers: [
        { id: 'youtube', enabled: true, timeoutMs: 45_000, maxAttempts: 3 },
        { id: 'youtube_music', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
      ],
    };

    await expect(context.settingsStore.setDownloadSourcesSettings(preferences))
      .resolves.toEqual(preferences);
    await expect(context.settingsStore.getDownloadSourcesSettings())
      .resolves.toEqual(preferences);
    await expect(context.settingsStore.setMany({ downloadSources: preferences }))
      .resolves.toMatchObject({ downloadSources: preferences });
  });

  it('rejects invalid preferences without replacing the last valid value', async () => {
    context = await createYimstaContext({
      mode: 'memory',
      envOverride: {
        ...process.env,
        NODE_ENV: 'test',
        PREVIEW_MODE: 'true',
      },
    });
    const valid = DEFAULT_DOWNLOAD_SOURCES_SETTINGS;
    await context.settingsStore.setDownloadSourcesSettings(valid);

    await expect(context.settingsStore.setDownloadSourcesSettings({
      fallbackEnabled: true,
      providers: [
        { id: 'youtube', enabled: true, timeoutMs: 100, maxAttempts: 8 },
      ],
    })).rejects.toThrow();

    await expect(context.settingsStore.getDownloadSourcesSettings()).resolves.toEqual(valid);
  });
});
