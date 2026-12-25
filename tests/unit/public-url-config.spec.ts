import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, parseAppOrigins } from '../../packages/config/dist/env.js';

describe('Yimzo Public URL, APP_ORIGIN and Multi-Origin Parsing Suite', () => {
  it('loads both active app URLs and the legacy Yimly origin from environment variables', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      YIMLY_URL: 'https://jukebox.example.test',
      YIMZO_URL: 'https://manager.example.test',
      YIMSTA_URL: 'https://karaoke.example.test',
      APP_ORIGIN: 'http://localhost:5173',
    });

    expect(config.appUrls).toEqual({
      yimly: 'https://jukebox.example.test',
      yimzo: 'https://manager.example.test',
      yimsta: 'https://karaoke.example.test',
    });
    const allowedOrigins = parseAppOrigins(config.appOrigin);
    expect(allowedOrigins.has('https://jukebox.example.test')).toBe(true);
    expect(allowedOrigins.has('https://manager.example.test')).toBe(true);
    expect(allowedOrigins.has('https://karaoke.example.test')).toBe(true);
  });

  it('includes active app URLs and the legacy Yimly origin when APP_ORIGIN is omitted or empty', () => {
    const withEmptyOrigin = loadConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: '',
      YIMLY_URL: 'https://yimly.example.net',
      YIMSTA_URL: 'https://yimsta.example.net',
      YIMZO_URL: 'https://yimzo.example.net',
    });

    expect(withEmptyOrigin.appOrigin.startsWith(',')).toBe(false);
    const parsedEmpty = parseAppOrigins(withEmptyOrigin.appOrigin);
    expect(parsedEmpty.has('https://yimly.example.net')).toBe(true);
    expect(parsedEmpty.has('https://yimsta.example.net')).toBe(true);
    expect(parsedEmpty.has('https://yimzo.example.net')).toBe(true);

    const withoutOrigin = loadConfig({
      NODE_ENV: 'test',
      YIMLY_URL: 'https://jukebox.example.org',
      YIMSTA_URL: 'https://karaoke.example.org',
      YIMZO_URL: 'https://manage.example.org',
    });
    const parsedOmitted = parseAppOrigins(withoutOrigin.appOrigin);
    expect(parsedOmitted.has('http://localhost:5173')).toBe(true);
    expect(parsedOmitted.has('https://jukebox.example.org')).toBe(true);
    expect(parsedOmitted.has('https://karaoke.example.org')).toBe(true);
    expect(parsedOmitted.has('https://manage.example.org')).toBe(true);
  });

  it('uses documented defaults when public URL variables are omitted', () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    expect(config.appUrls.yimly).toBe('https://yimly.robinhort.link');
    expect(config.appUrls.yimzo).toBe('https://yimzo.robinhort.link');
    expect(config.appUrls.yimsta).toBe('https://yimsta.robinhort.link');
  });

  it('parses APP_ORIGIN with two active origins, the legacy origin and localhost', () => {
    const raw = 'https://yimly.robinhort.link,https://yimsta.robinhort.link,https://yimzo.robinhort.link,http://localhost:5173';
    const parsed = parseAppOrigins(raw);

    expect(parsed.has('https://yimly.robinhort.link')).toBe(true);
    expect(parsed.has('https://yimsta.robinhort.link')).toBe(true);
    expect(parsed.has('https://yimzo.robinhort.link')).toBe(true);
    expect(parsed.has('http://localhost:5173')).toBe(true);
  });

  it('handles backwards compatibility with single origin and undefined/empty origins', () => {
    const single = parseAppOrigins('https://single.example.com');
    expect(single.has('https://single.example.com')).toBe(true);

    const empty = parseAppOrigins(undefined);
    expect(empty.has('http://localhost:5173')).toBe(true);
  });
});

describe('Yimzo deployment launcher & APP_ORIGIN validation consistency', () => {
  const root = process.cwd();
  const readRepoFile = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

  it('aligns deploy-yimzo.ps1 Test-EnvComplete with setup-yimzo.ps1 and @yimsta/config without requiring APP_ORIGIN to duplicate public URLs', () => {
    const deployPs1 = readRepoFile('deploy-yimzo.ps1');
    const setupPs1 = readRepoFile('setup-yimzo.ps1');

    const requiredMatch = deployPs1.match(/\$required\s*=\s*@\(([^)]+)\)/);
    expect(requiredMatch).toBeTruthy();
    expect(requiredMatch![1]).not.toContain('APP_ORIGIN');
    expect(requiredMatch![1]).toContain('YIMSTA_URL');
    expect(requiredMatch![1]).toContain('YIMZO_URL');
    expect(requiredMatch![1]).not.toContain('YIMLY_URL');
    expect(deployPs1).toContain("$activeUrls = @($env['YIMSTA_URL'], $env['YIMZO_URL'])");
    expect(setupPs1).not.toContain("Enter Yimly Jukebox public URL");
    expect(setupPs1).toContain('Legacy Yimly origin');
    expect(deployPs1).not.toContain('APP_ORIGIN does not include');

    // Both setup and deploy reject identical JWT_SECRET and GUEST_JWT_SECRET and share placeholder detection
    expect(deployPs1).toContain("$env['JWT_SECRET'] -eq $env['GUEST_JWT_SECRET']");
    expect(setupPs1).toContain("$map['GUEST_JWT_SECRET'] -eq $map['JWT_SECRET']");
    expect(setupPs1).toContain('your[-_ ]?(secret|password)|placeholder');
    expect(deployPs1).toContain('your[-_ ]?(secret|password)|placeholder');

    // Both reject query/fragment markers even when trailing '?' or '#' has empty Uri.Query/Fragment
    expect(setupPs1).toContain(".Contains('?')");
    expect(deployPs1).toContain(".Contains('?')");
  });

  it('uses the three-script launcher names consistently with no stale batch launcher references', () => {
    const yimzoBat = readRepoFile('Yimzo.bat');
    const compose = readRepoFile('docker-compose.yml');
    const scriptsReadme = readRepoFile('scripts/README.md');
    const archOverview = readRepoFile('docs/architecture/overview.md');

    expect(yimzoBat).toContain('deploy-yimzo.ps1');
    expect(compose).toContain('Run Yimzo.bat to generate .env secrets');

    for (const content of [compose, scriptsReadme, archOverview, readRepoFile('README.md'), readRepoFile('.env.example')]) {
      expect(content).not.toMatch(/\b(deploy-yimzo\.bat|update-yimzo\.bat|install-yimzo\.bat)\b/i);
    }
  });
});
