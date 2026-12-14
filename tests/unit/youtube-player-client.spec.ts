import { afterEach, describe, expect, it } from 'vitest';
import { getYtDlpYouTubeExtractorArgs } from '../../apps/worker/src/download-processor.js';

describe('Yimzo YouTube player client configuration', () => {
  const originalProviderUrl = process.env.YTDLP_POT_PROVIDER_URL;
  const originalPluginDir = process.env.YTDLP_PLUGIN_DIR;

  afterEach(() => {
    if (originalProviderUrl === undefined) delete process.env.YTDLP_POT_PROVIDER_URL;
    else process.env.YTDLP_POT_PROVIDER_URL = originalProviderUrl;
    if (originalPluginDir === undefined) delete process.env.YTDLP_PLUGIN_DIR;
    else process.env.YTDLP_PLUGIN_DIR = originalPluginDir;
  });

  it('pins YouTube extraction to tv_samsung without replacing optional PO-token arguments', () => {
    delete process.env.YTDLP_POT_PROVIDER_URL;
    delete process.env.YTDLP_PLUGIN_DIR;

    const args = getYtDlpYouTubeExtractorArgs();
    const index = args.indexOf('--extractor-args');

    expect(index).toBeGreaterThanOrEqual(0);
    expect(args[index + 1]).toBe('youtube:player_client=tv_samsung');
    expect(args.filter((arg) => arg === '--extractor-args')).toHaveLength(1);
  });
});
