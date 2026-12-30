import { describe, expect, it } from 'vitest';
import { HealthController } from './health.controller.js';

describe('Yimzo native API health', () => {
  it('identifies the independent Downtify runtime', () => {
    expect(new HealthController().health()).toEqual({
      ok: true,
      application: 'yimzo',
      runtime: 'downtify-native',
    });
  });
});
