import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HealthController } from './health.controller.js';
import { FinderController } from './finder/finder.controller.js';
import { FinderService } from './finder/finder.service.js';
import { SearchController } from './search/search.controller.js';
import { YouTubeMusicSearchService } from './search/youtube-music-search.service.js';
import { DiscoverController } from './discover/discover.controller.js';
import { DiscoverService } from './discover/discover.service.js';
import { YimzoDatabaseModule } from './database/database.module.js';
import { AuthController } from './auth/auth.controller.js';
import { YimzoAuthService } from './auth/auth.service.js';
import { YimzoAuthGuard } from './auth/auth.guard.js';
import { DiscoverStateController } from './discover/discover-state.controller.js';
import { DiscoverStateService } from './discover/discover-state.service.js';
import { DiscoverRecommendationsController } from './discover/discover-recommendations.controller.js';
import { DiscoverRecommendationsService } from './discover/discover-recommendations.service.js';
import { DiscoverDeezerCollectionsController } from './discover/discover-deezer-collections.controller.js';
import { DiscoverDeezerCollectionsService } from './discover/discover-deezer-collections.service.js';
import { DiscoverSpotifyCollectionsController } from './discover/discover-spotify-collections.controller.js';
import { DiscoverSpotifyCollectionsService } from './discover/discover-spotify-collections.service.js';
import { LibraryController } from './library/library.controller.js';
import { LibraryService } from './library/library.service.js';

/**
 * Yimzo's native Downtify API module graph.
 *
 * Keep this graph independent from apps/api (the protected Yimsta runtime).
 * Feature modules are added here only when their native TypeScript
 * implementations and contracts are ready.
 */
@Module({
  imports: [YimzoDatabaseModule],
  controllers: [HealthController, AuthController, FinderController, SearchController, DiscoverController, DiscoverStateController, DiscoverRecommendationsController, DiscoverDeezerCollectionsController, DiscoverSpotifyCollectionsController, LibraryController],
  providers: [FinderService, YouTubeMusicSearchService, DiscoverService, YimzoAuthService, DiscoverStateService, DiscoverRecommendationsService, DiscoverDeezerCollectionsService, DiscoverSpotifyCollectionsService, LibraryService, { provide: APP_GUARD, useClass: YimzoAuthGuard }],
})
export class YimzoAppModule {}
