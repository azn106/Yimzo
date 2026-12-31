import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { FinderController } from './finder/finder.controller.js';
import { FinderService } from './finder/finder.service.js';

/**
 * Yimzo's native Downtify API module graph.
 *
 * Keep this graph independent from apps/api (the protected Yimsta runtime).
 * Feature modules are added here only when their native TypeScript
 * implementations and contracts are ready.
 */
@Module({
  controllers: [HealthController, FinderController],
  providers: [FinderService],
})
export class YimzoAppModule {}
