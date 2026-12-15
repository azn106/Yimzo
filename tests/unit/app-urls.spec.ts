import fsSync from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AppUrlsSchema } from '@yimsta/contracts';
import {
  APP_IDENTITIES,
  buildLoginRedirectUrl,
  resolveAppExperienceFromInputs,
  sanitizeRedirectPath,
} from '../../apps/client/src/lib/app-identity.ts';

describe('Yimzo first-run public app URL normalization', () => {
  it('accepts bare domains and HTTP(S) URLs, then stores HTTPS origins without trailing slashes', () => {
    expect(AppUrlsSchema.parse({
      yimly: 'jukebox.example.com',
      yimsta: 'http://karaoke.example.com/',
      yimzo: 'https://manage.example.com/',
    })).toEqual({
      yimly: 'https://jukebox.example.com',
      yimsta: 'https://karaoke.example.com',
      yimzo: 'https://manage.example.com',
    });
  });

  it('preserves an explicitly supplied public port while enforcing HTTPS', () => {
    expect(AppUrlsSchema.parse({
      yimly: 'jukebox.example.com:8443',
      yimsta: 'http://karaoke.example.com:8080',
      yimzo: 'https://manage.example.com:9443/',
    })).toEqual({
      yimly: 'https://jukebox.example.com:8443',
      yimsta: 'https://karaoke.example.com:8080',
      yimzo: 'https://manage.example.com:9443',
    });
  });

  it.each([
    'https://example.com/path',
    'https://example.com/?next=elsewhere',
    'https://example.com?',
    'https://example.com/#fragment',
    'https://example.com#',
    'https://user:password@example.com',
    'ftp://example.com',
    'not a valid host',
  ])('rejects URL values containing unsupported parts: %s', (value) => {
    expect(() => AppUrlsSchema.parse({
      yimly: value,
      yimsta: 'karaoke.example.com',
      yimzo: 'manage.example.com',
    })).toThrow();
  });
});

describe('Independent app identity resolution, manifests, and redirect hardening', () => {
  it('maps each application domain and configured URL to its distinct identity and accent color', () => {
    expect(APP_IDENTITIES.yimly.accent).toBe('#7B2CFF');
    expect(APP_IDENTITIES.yimsta.accent).toBe('#A12BFF');
    expect(APP_IDENTITIES.yimzo.accent).toBe('#27C99A');

    expect(resolveAppExperienceFromInputs({ host: 'yimly.robinhort.link', hostname: 'yimly.robinhort.link' })).toBe('yimly');
    expect(resolveAppExperienceFromInputs({ host: 'yimsta.robinhort.link', hostname: 'yimsta.robinhort.link' })).toBe('yimsta');
    expect(resolveAppExperienceFromInputs({ host: 'yimzo.robinhort.link', hostname: 'yimzo.robinhort.link' })).toBe('yimzo');

    expect(
      resolveAppExperienceFromInputs({
        host: 'music.custom.org',
        hostname: 'music.custom.org',
        appUrls: { yimly: 'https://music.custom.org', yimsta: 'https://sing.custom.org', yimzo: 'https://ctrl.custom.org' },
      }),
    ).toBe('yimly');

    expect(
      resolveAppExperienceFromInputs({
        host: 'localhost:3000',
        hostname: 'localhost',
        search: '?app=yimly',
      }),
    ).toBe('yimly');
  });

  it('provides distinct PWA manifest files and icons for Yimly, Yimsta, and Yimzo', () => {
    const publicDir = path.resolve(process.cwd(), 'apps/client/public');
    for (const id of ['yimly', 'yimsta', 'yimzo'] as const) {
      const cfg = APP_IDENTITIES[id];
      const manifestPath = path.join(publicDir, cfg.manifest.replace(/^\//, ''));
      expect(fsSync.existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(fsSync.readFileSync(manifestPath, 'utf8'));
      expect(manifest.name).toBe(cfg.name);
      expect(manifest.theme_color).toBe(cfg.accent);
      expect(fsSync.existsSync(path.join(publicDir, cfg.favicon.replace(/^\//, '')))).toBe(true);
      expect(fsSync.existsSync(path.join(publicDir, cfg.icon192.replace(/^\//, '')))).toBe(true);
      expect(fsSync.existsSync(path.join(publicDir, cfg.icon512.replace(/^\//, '')))).toBe(true);
      expect(fsSync.existsSync(path.join(publicDir, cfg.appleTouchIcon.replace(/^\//, '')))).toBe(true);
    }
  });

  it('prevents open redirects while preserving valid relative targets across login', () => {
    expect(sanitizeRedirectPath('https://evil.example.com/phish')).toBe('/');
    expect(sanitizeRedirectPath('//evil.example.com')).toBe('/');
    expect(sanitizeRedirectPath('/\\evil.example.com')).toBe('/');
    expect(sanitizeRedirectPath('/login?redirect=/library')).toBe('/');
    expect(sanitizeRedirectPath('/library?tab=songs')).toBe('/library?tab=songs');
    expect(buildLoginRedirectUrl('/rooms/abc-123', '?role=host')).toBe('/login?redirect=%2Frooms%2Fabc-123%3Frole%3Dhost');
  });
});
