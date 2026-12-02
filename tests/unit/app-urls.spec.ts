import { describe, expect, it } from 'vitest';
import { AppUrlsSchema } from '@yimsta/contracts';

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
