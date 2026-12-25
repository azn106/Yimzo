import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildYtDlpAudioDownloadArgs, getYtDlpYouTubeExtractorArgs } from '../../apps/worker/src/download-processor.js';

describe('Yimzo YouTube player client configuration', () => {
  const originalProviderUrl = process.env.YTDLP_POT_PROVIDER_URL;
  const originalPluginDir = process.env.YTDLP_PLUGIN_DIR;

  afterEach(() => {
    if (originalProviderUrl === undefined) delete process.env.YTDLP_POT_PROVIDER_URL;
    else process.env.YTDLP_POT_PROVIDER_URL = originalProviderUrl;
    if (originalPluginDir === undefined) delete process.env.YTDLP_PLUGIN_DIR;
    else process.env.YTDLP_PLUGIN_DIR = originalPluginDir;
  });

  it('pins YouTube extraction to tv_samsung', () => {
    delete process.env.YTDLP_POT_PROVIDER_URL;
    delete process.env.YTDLP_PLUGIN_DIR;

    const args = getYtDlpYouTubeExtractorArgs();
    const index = args.indexOf('--extractor-args');

    expect(index).toBeGreaterThanOrEqual(0);
    expect(args[index + 1]).toBe('youtube:player_client=tv_samsung');
    expect(args.filter((arg) => arg === '--extractor-args')).toHaveLength(1);
  });

  it('keeps the EJS challenge solver enabled when falling back from tv_samsung to yt-dlp defaults', () => {
    delete process.env.YTDLP_POT_PROVIDER_URL;
    delete process.env.YTDLP_PLUGIN_DIR;

    const args = buildYtDlpAudioDownloadArgs({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      outputTemplate: '/tmp/yimzo-test.%(ext)s',
      useTvSamsungClient: false,
    });
    const remoteComponentsIndex = args.indexOf('--remote-components');

    expect(remoteComponentsIndex).toBeGreaterThanOrEqual(0);
    expect(args[remoteComponentsIndex + 1]).toBe('ejs:github');
    expect(args).not.toContain('youtube:player_client=tv_samsung');
  });

  it('preserves the optional bgutil PO Token provider in the same extractor-args value', async () => {
    const pluginDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-ytdlp-plugin-'));
    try {
      await fs.mkdir(path.join(pluginDir, 'yt_dlp_plugins', 'extractor'), { recursive: true });
      await fs.writeFile(path.join(pluginDir, 'yt_dlp_plugins', 'extractor', 'getpot_bgutil.py'), '# test plugin');
      process.env.YTDLP_PLUGIN_DIR = pluginDir;
      process.env.YTDLP_POT_PROVIDER_URL = 'http://127.0.0.1:4416';

      const args = getYtDlpYouTubeExtractorArgs();
      const index = args.indexOf('--extractor-args');

      expect(args.filter((arg) => arg === '--extractor-args')).toHaveLength(1);
      expect(args[index + 1]).toBe(
        'youtube:player_client=tv_samsung;youtubepot-bgutilhttp:base_url=http://127.0.0.1:4416',
      );
    } finally {
      await fs.rm(pluginDir, { recursive: true, force: true });
    }
  });
});
