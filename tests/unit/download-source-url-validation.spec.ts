import { describe, expect, it } from 'vitest';
import { validateDownloadSourceUrl } from '@yimsta/shared';

describe('provider-specific download source URL validation', () => {
  it('accepts canonical YouTube URLs for YouTube providers', () => {
    expect(validateDownloadSourceUrl('youtube_music', 'https://music.youtube.com/watch?v=abcdefghijk')).toMatchObject({
      valid: true,
      canonicalUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    });
    expect(validateDownloadSourceUrl('youtube', 'https://youtu.be/abcdefghijk')).toMatchObject({
      valid: true,
      canonicalUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    });
  });

  it('accepts Unicode SoundCloud user and track slugs', () => {
    expect(validateDownloadSourceUrl('soundcloud', 'https://soundcloud.com/宇多田ヒカル/first-love')).toMatchObject({
      valid: true,
      canonicalUrl: 'https://soundcloud.com/宇多田ヒカル/first-love',
    });
  });

  it('accepts HTTPS SoundCloud track URLs and canonicalizes the host', () => {
    expect(validateDownloadSourceUrl('soundcloud', 'https://www.soundcloud.com/artist/track?in=album')).toMatchObject({
      valid: true,
      canonicalUrl: 'https://soundcloud.com/artist/track',
    });
  });

  it.each([
    ['SoundCloud set', 'https://soundcloud.com/artist/sets/mix'],
    ['SoundCloud user tab', 'https://soundcloud.com/artist/likes'],
    ['SoundCloud user page', 'https://soundcloud.com/artist'],
    ['SoundCloud short link', 'https://on.soundcloud.com/abc123'],
    ['wrong provider host', 'https://example.com/artist/track'],
    ['HTTP SoundCloud URL', 'http://soundcloud.com/artist/track'],
    ['credential-bearing URL', 'https://user:pass@soundcloud.com/artist/track'],
    ['non-standard port', 'https://soundcloud.com:8443/artist/track'],
    ['private host', 'https://localhost/artist/track'],
    ['malformed URL', 'https://soundcloud.com'],
  ])('rejects %s for SoundCloud', (_label, url) => {
    expect(validateDownloadSourceUrl('soundcloud', url).valid).toBe(false);
  });

  it.each(['soulseek', 'deemix'] as const)('rejects arbitrary direct URLs for %s', (provider) => {
    expect(validateDownloadSourceUrl(provider, 'https://example.com/track').valid).toBe(false);
  });

  it('rejects a SoundCloud URL supplied as a YouTube source', () => {
    expect(validateDownloadSourceUrl('youtube', 'https://soundcloud.com/artist/track').valid).toBe(false);
  });
});
