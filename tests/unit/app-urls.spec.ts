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

describe('Yimzo and Yimsta app identity resolution, manifests, and redirect hardening', () => {
  it('maps each application domain and configured URL to its distinct identity and accent color', () => {
    expect(APP_IDENTITIES.yimsta.accent).toBe('#F472B6');
    expect(APP_IDENTITIES.yimzo.accent).toBe('#F472B6');

    expect(resolveAppExperienceFromInputs({ host: 'yimly.robinhort.link', hostname: 'yimly.robinhort.link' })).toBe('yimzo');
    expect(resolveAppExperienceFromInputs({
      host: 'yimly.robinhort.link',
      hostname: 'yimly.robinhort.link',
      // The API retains the old URL as an origin alias, but it must not select a third UI.
      appUrls: {
        yimly: 'https://yimly.robinhort.link',
        yimsta: 'https://yimsta.robinhort.link',
        yimzo: 'https://yimzo.robinhort.link',
      } as any,
    })).toBe('yimzo');
    expect(Object.keys(APP_IDENTITIES).sort()).toEqual(['yimsta', 'yimzo']);
    expect(resolveAppExperienceFromInputs({ host: 'yimsta.robinhort.link', hostname: 'yimsta.robinhort.link' })).toBe('yimsta');
    expect(resolveAppExperienceFromInputs({ host: 'yimzo.robinhort.link', hostname: 'yimzo.robinhort.link' })).toBe('yimzo');

    expect(
      resolveAppExperienceFromInputs({
        host: 'music.custom.org',
        hostname: 'music.custom.org',
        appUrls: { yimsta: 'https://sing.custom.org', yimzo: 'https://music.custom.org' },
      }),
    ).toBe('yimzo');

    expect(
      resolveAppExperienceFromInputs({
        host: 'localhost:3000',
        hostname: 'localhost',
        search: '?app=yimly',
      }),
    ).toBe('yimzo');
    expect(
      resolveAppExperienceFromInputs({
        host: 'localhost:3000',
        hostname: 'localhost',
        search: '?app=yimly',
        storedExperience: 'yimsta',
      }),
    ).toBe('yimzo');
    expect(
      resolveAppExperienceFromInputs({
        host: 'localhost:3000',
        hostname: 'localhost',
        search: '?app=yimsta',
        storedExperience: 'yimzo',
      }),
    ).toBe('yimsta');
  });

  it('provides distinct PWA manifest files and icons for Yimsta and Yimzo only', () => {
    const publicDir = path.resolve(process.cwd(), 'apps/client/public');
    for (const id of ['yimsta', 'yimzo'] as const) {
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

    // Existing Yimly PWA installs keep their manifest URL, but now update to Yimzo branding.
    const legacyManifest = JSON.parse(fsSync.readFileSync(path.join(publicDir, 'manifest-yimly.webmanifest'), 'utf8'));
    expect(legacyManifest.name).toBe('Yimzo');
    expect(legacyManifest.id).toBe('/?app=yimly');
    expect(legacyManifest.start_url).toBe('/?app=yimzo');
    expect(legacyManifest.icons.every((icon: { src: string }) => icon.src.includes('yimzo'))).toBe(true);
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
