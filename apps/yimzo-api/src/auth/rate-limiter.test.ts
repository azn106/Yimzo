import { describe, expect, it } from 'vitest';
import { LoginRateLimiter } from './rate-limiter.js';

describe('LoginRateLimiter', () => {
  it('allows ten failures and blocks the next attempt for the remaining window', () => {
    const limiter = new LoginRateLimiter(10, 300_000);
    for (let i = 0; i < 10; i++) limiter.fail('203.0.113.4', 1_000 + i);
    expect(limiter.retryAfter('203.0.113.4', 1_010)).toBeGreaterThan(0);
    expect(limiter.retryAfter('203.0.113.5', 1_010)).toBe(0);
  });

  it('expires old failures and clears successful sign-ins', () => {
    const limiter = new LoginRateLimiter(2, 1_000);
    limiter.fail('client', 100);
    limiter.fail('client', 200);
    expect(limiter.retryAfter('client', 300)).toBe(1);
    expect(limiter.retryAfter('client', 1_201)).toBe(0);
    limiter.fail('client', 1_300);
    limiter.reset('client');
    expect(limiter.retryAfter('client', 1_301)).toBe(0);
  });
});
