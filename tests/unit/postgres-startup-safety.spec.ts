import { describe, expect, it } from 'vitest';
import { createYimstaContext } from '../../apps/api/src/runtime/yimsta-context.js';

describe('PostgreSQL startup fail-closed safety', () => {
  it('refuses silent fallback to in-memory store when postgres mode fails', async () => {
    await expect(
      createYimstaContext({
        mode: 'postgres',
        envOverride: {
          ...process.env,
          NODE_ENV: 'production',
          PREVIEW_MODE: 'false',
          DATABASE_URL: 'postgresql://yimzo:wrong@127.0.0.1:1/yimzo',
          REDIS_URL: 'redis://127.0.0.1:1',
          JWT_SECRET: 'production-test-jwt-secret-at-least-32-chars',
          GUEST_JWT_SECRET: 'production-test-guest-jwt-secret-at-least-32',
        },
      }),
    ).rejects.toThrow();
  });

  it('forbids in-memory storage overrides when NODE_ENV=production', async () => {
    await expect(
      createYimstaContext({
        mode: 'memory',
        envOverride: {
          ...process.env,
          NODE_ENV: 'production',
          PREVIEW_MODE: 'false',
          DATABASE_URL: 'postgresql://yimzo:wrong@127.0.0.1:1/yimzo',
          REDIS_URL: 'redis://127.0.0.1:1',
          JWT_SECRET: 'production-test-jwt-secret-at-least-32-chars',
          GUEST_JWT_SECRET: 'production-test-guest-jwt-secret-at-least-32',
        },
      }),
    ).rejects.toThrow('In-memory storage mode is forbidden when NODE_ENV=production');
  });
});
