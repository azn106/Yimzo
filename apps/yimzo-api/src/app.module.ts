import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { FinderController } from './finder/finder.controller.js';
import { FinderService } from './finder/finder.service.js';
import { SearchController } from './search/search.controller.js';
import { YouTubeMusicSearchService } from './search/youtube-music-search.service.js';
import { DiscoverController } from './discover/discover.controller.js';
import { DiscoverService } from './discover/discover.service.js';
import { YimzoDatabaseModule } from './database/database.module.js';

/**
 * Yimzo's native Downtify API module graph.
 *
 * Keep this graph independent from apps/api (the protected Yimsta runtime).
 * Feature modules are added here only when their native TypeScript
 * implementations and contracts are ready.
 */
@Module({
  imports: [YimzoDatabaseModule],
  controllers: [HealthController, FinderController, SearchController, DiscoverController],
  providers: [FinderService, YouTubeMusicSearchService, DiscoverService],
})
export class YimzoAppModule {}
