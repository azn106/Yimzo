import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';

/**
 * Yimzo's native Downtify API module graph.
 *
 * Keep this graph independent from apps/api (the protected Yimsta runtime).
 * Feature modules are added here only when their native TypeScript
 * implementations and contracts are ready.
 */
@Module({
  controllers: [HealthController],
})
export class YimzoAppModule {}
