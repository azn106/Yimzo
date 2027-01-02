import { Injectable } from '@nestjs/common';
import { YimzoDatabase } from '../database/yimzo-database.service.js';

type SummaryRow = {
  track_count: string | number;
  album_count: string | number;
  artist_count: string | number;
  size: string | number;
};
type RecentAlbumRow = {
  artist: string;
  title: string;
  year: string;
  added: string | Date;
  track_count: string | number;
  cover_url: string;
};

@Injectable()
export class LibraryService {
  constructor(private readonly database: YimzoDatabase) {}

  async summary() {
    const result = await this.database.query<SummaryRow>(`
      SELECT
        COUNT(*)::bigint AS track_count,
        COUNT(DISTINCT (lower(btrim(artist)) || E'\\x1f' || lower(btrim(album))))
          FILTER (WHERE btrim(artist) <> '' AND btrim(album) <> '')::bigint AS album_count,
        COUNT(DISTINCT lower(btrim(artist)))
          FILTER (WHERE btrim(artist) <> '')::bigint AS artist_count,
        COALESCE(SUM(file_size_bytes), 0)::bigint AS size
      FROM library_tracks
    `);
    const row = result.rows[0] ?? { track_count: 0, album_count: 0, artist_count: 0, size: 0 };
    const recent = await this.database.query<RecentAlbumRow>(`
      SELECT MIN(artist) AS artist, MIN(album) AS title, MAX(year) AS year,
             MAX(added_at) AS added, COUNT(*)::bigint AS track_count,
             (ARRAY_AGG(cover_url ORDER BY added_at DESC)
               FILTER (WHERE cover_url <> ''))[1] AS cover_url
      FROM library_tracks
      WHERE btrim(artist) <> '' AND btrim(album) <> ''
      GROUP BY lower(btrim(artist)), lower(btrim(album))
      ORDER BY MAX(added_at) DESC, lower(album), lower(artist)
      LIMIT 12
    `);
    return {
      track_count: Number(row.track_count) || 0,
      album_count: Number(row.album_count) || 0,
      artist_count: Number(row.artist_count) || 0,
      size: Number(row.size) || 0,
      recent_albums: recent.rows.map(album => ({
        artist: album.artist,
        title: album.title,
        year: album.year || '',
        added: (album.added instanceof Date ? album.added.getTime() : new Date(album.added).getTime()) / 1000,
        track_count: Number(album.track_count) || 0,
        cover_url: album.cover_url || '',
      })),
    };
  }
}
