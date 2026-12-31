import { Controller, Get, Query } from '@nestjs/common';
import { YouTubeMusicSearchService } from './youtube-music-search.service.js';

function boundedLimit(value: string | undefined, fallback: number, maximum: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? Math.max(1, Math.min(maximum, parsed)) : fallback;
}

@Controller()
export class SearchController {
  constructor(private readonly search: YouTubeMusicSearchService) {}

  @Get('songs/search')
  searchSongs(@Query('query') query = '') {
    return this.search.searchSongs(query, 20);
  }

  @Get('albums/search')
  searchAlbums(@Query('query') query = '', @Query('limit') limit?: string) {
    return this.search.searchAlbums(query, boundedLimit(limit, 25, 50));
  }

  @Get('artists/search')
  searchArtists(@Query('query') query = '') {
    return this.search.searchArtists(query, 10);
  }

  @Get('music-video/search')
  searchVideos(@Query('query') query = '') {
    return this.search.searchVideos(query, 20);
  }
}
