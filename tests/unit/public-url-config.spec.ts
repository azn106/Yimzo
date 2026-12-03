import { describe, expect, it } from 'vitest';
import { parseAppOrigins } from '../../packages/config/dist/env.js';

describe('Yimzo Public URL, APP_ORIGIN and Multi-Origin Parsing Suite', () => {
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
