import { describe, expect, it } from 'vitest';
import { loadConfig, parseAppOrigins } from '../../packages/config/dist/env.js';

describe('Yimzo Public URL, APP_ORIGIN and Multi-Origin Parsing Suite', () => {
  it('loads the three independent public app URLs from environment variables', () => {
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

  it('uses documented defaults when public URL variables are omitted', () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    expect(config.appUrls.yimly).toBe('https://yimly.robinhort.link');
    expect(config.appUrls.yimzo).toBe('https://yimzo.robinhort.link');
    expect(config.appUrls.yimsta).toBe('https://yimsta.robinhort.link');
  });

  it('parses APP_ORIGIN with three public origins and backwards compatibility', () => {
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
