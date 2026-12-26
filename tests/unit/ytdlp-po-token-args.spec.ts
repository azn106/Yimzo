import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildYtDlpAudioDownloadArgs, getYtDlpPoTokenArgs } from '../../apps/worker/src/download-processor.js';

const originalPluginDir = process.env.YTDLP_PLUGIN_DIR;
const originalProviderUrl = process.env.YTDLP_POT_PROVIDER_URL;
const tempDirs: string[] = [];

function createPluginDir(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'yimzo-ytdlp-plugin-'));
  tempDirs.push(root);
  const extractorDir = path.join(root, 'yt_dlp_plugins', 'extractor');
  mkdirSync(extractorDir, { recursive: true });
  writeFileSync(path.join(extractorDir, 'getpot_bgutil.py'), '__version__ = "2.0.2"\\n');
  return root;
}

afterEach(() => {
  if (originalPluginDir === undefined) delete process.env.YTDLP_PLUGIN_DIR;
  else process.env.YTDLP_PLUGIN_DIR = originalPluginDir;
  if (originalProviderUrl === undefined) delete process.env.YTDLP_POT_PROVIDER_URL;
  else process.env.YTDLP_POT_PROVIDER_URL = originalProviderUrl;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('yt-dlp PO Token provider arguments', () => {
  it('does not add provider arguments when no provider is configured', () => {
    delete process.env.YTDLP_POT_PROVIDER_URL;
    process.env.YTDLP_PLUGIN_DIR = path.join(os.tmpdir(), 'missing-yimzo-plugin-dir');
    expect(getYtDlpPoTokenArgs()).toEqual([]);
  });

  it('loads the plugin directory and configures the provider origin', () => {
    const pluginDir = createPluginDir();
    process.env.YTDLP_PLUGIN_DIR = pluginDir;
    process.env.YTDLP_POT_PROVIDER_URL = 'http://bgutil-pot-provider:4416';

    expect(getYtDlpPoTokenArgs()).toEqual([
      '--plugin-dirs',
      pluginDir,
      '--extractor-args',
      'youtubepot-bgutilhttp:base_url=http://bgutil-pot-provider:4416',
    ]);
  });

  it('fails fast when the provider is configured but its plugin package is missing', () => {
    process.env.YTDLP_PLUGIN_DIR = path.join(os.tmpdir(), 'missing-yimzo-plugin-dir');
    process.env.YTDLP_POT_PROVIDER_URL = 'http://bgutil-pot-provider:4416';

    expect(() => getYtDlpPoTokenArgs()).toThrow(/plugin package is missing/i);
  });

  it.each([
    'ftp://bgutil-pot-provider:4416',
    'http://user:password@bgutil-pot-provider:4416',
    'http://bgutil-pot-provider:4416/api',
    'http://bgutil-pot-provider:4416?debug=1',
  ])('rejects an unsafe provider URL: %s', (providerUrl) => {
    process.env.YTDLP_PLUGIN_DIR = createPluginDir();
    process.env.YTDLP_POT_PROVIDER_URL = providerUrl;

    expect(() => getYtDlpPoTokenArgs()).toThrow(/YTDLP_POT_PROVIDER_URL/);
  });
});


describe('provider-aware yt-dlp download arguments', () => {
  it('downloads a SoundCloud URL without applying YouTube-only extractor settings and excludes preview formats', () => {
    const args = buildYtDlpAudioDownloadArgs({
      url: 'https://soundcloud.com/artist/track',
      outputTemplate: '/tmp/yimzo-track.%(ext)s',
      format: 'mp3',
      formatSelector: 'bestaudio[format_id!*=preview]/best[format_id!*=preview]',
      useTvSamsungClient: false,
      includeRemoteEjs: false,
    });

    expect(args).toContain('https://soundcloud.com/artist/track');
    expect(args).toContain('bestaudio[format_id!*=preview]/best[format_id!*=preview]');
    expect(args).not.toContain('youtube:player_client=tv_samsung');
    expect(args).not.toContain('youtubepot-bgutilhttp:');
    expect(args).not.toContain('--remote-components');
  });
});
