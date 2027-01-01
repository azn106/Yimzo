import { Controller, Get, Query } from '@nestjs/common';
import { FinderService } from './finder.service.js';

@Controller('finder')
export class FinderController {
  constructor(private readonly finder: FinderService) {}

  @Get('search')
  search(@Query('query') query = '', @Query('limit') rawLimit?: string) {
    const parsed = rawLimit === undefined ? 25 : Number(rawLimit);
    const limit = Number.isFinite(parsed) ? Math.max(1, Math.min(Math.trunc(parsed), 50)) : 25;
    return this.finder.search(query, limit);
  }

  @Get('artist')
  artist(@Query('artist_id') artistId = '', @Query('lang') lang = 'en') {
    return this.finder.artist(artistId, lang.slice(0, 16));
  }

  @Get('artist/songs')
  artistSongs(@Query('artist_id') artistId = '', @Query('name') name = '') {
    return this.finder.artistSongs(artistId, name);
  }

  @Get('artist/albums')
  artistAlbums(@Query('artist_id') artistId = '') {
    return this.finder.artistAlbums(artistId);
  }

  @Get('albums/track_counts')
  albumTrackCounts(@Query('ids') ids = '') {
    return this.finder.albumTrackCounts(ids);
  }

  @Get('album')
  album(@Query('album_id') albumId = '') {
    return this.finder.albumDetails(albumId);
  }
}
