import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Innertube } from 'youtubei.js';

type SearchKind = 'song' | 'album' | 'artist' | 'video';
type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord {
  return value !== null && typeof value === 'object' ? value as UnknownRecord : {};
}
function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  const item = record(value);
  if (typeof item.text === 'string') return item.text.trim();
  const runs = list(item.runs).map(run => text(record(run).text)).filter(Boolean);
  return runs.join('').trim();
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function thumbnails(item: UnknownRecord): string {
  const values = list(item.thumbnails).length ? list(item.thumbnails) : list(item.thumbnail);
  const last = values.map(record).filter(Boolean).at(-1);
  return text(last?.url);
}
function endpointId(item: UnknownRecord, key: string): string {
  const endpoint = record(item.endpoint);
  const payload = record(endpoint.payload);
  const direct = text(item.id);
  return direct || text(payload[key]);
}
function artistNames(item: UnknownRecord): string[] {
  return list(item.artists).map(value => text(record(value).name)).filter(Boolean);
}
function itemsFrom(shelf: unknown): UnknownRecord[] {
  const contents = list(record(shelf).contents);
  return contents.map(record).filter(item => Object.keys(item).length > 0);
}

@Injectable()
export class YouTubeMusicSearchService {
  private clientPromise?: Promise<Innertube>;

  private client(): Promise<Innertube> {
    this.clientPromise ??= Innertube.create({ lang: 'en', location: 'SG' }).catch(error => {
      this.clientPromise = undefined;
      throw error;
    });
    return this.clientPromise;
  }

  async searchSongs(query: string, limit = 20): Promise<UnknownRecord[]> {
    return this.search(query, 'song', limit, item => {
      const id = endpointId(item, 'videoId');
      const name = text(item.name) || text(item.title);
      if (!id || !name) return null;
      const artists = artistNames(item);
      const album = record(item.album);
      const duration = record(item.duration);
      return {
        song_id: id, name, artists, album_name: text(album.name),
        cover_url: thumbnails(item), duration: typeof duration.seconds === 'number' ? duration.seconds : undefined,
        url: `https://music.youtube.com/watch?v=${id}`, explicit: false,
        source: 'youtube', download_by_metadata: true,
      };
    });
  }

  async searchAlbums(query: string, limit = 25): Promise<UnknownRecord[]> {
    return this.search(query, 'album', limit, item => {
      const id = endpointId(item, 'browseId');
      const name = text(item.title) || text(item.name);
      if (!id || !name) return null;
      const artists = artistNames(item);
      return {
        album_id: id, name, artists, artist: artists.join(', '),
        cover_url: thumbnails(item), year: text(item.year),
        explicit: false, url: `https://music.youtube.com/browse/${id}`,
        source: 'youtube', release_type: text(item.item_type) || 'Album',
      };
    });
  }

  async searchArtists(query: string, limit = 10): Promise<UnknownRecord[]> {
    return this.search(query, 'artist', limit, item => {
      const author = record(item.author);
      const id = text(item.id) || text(author.channel_id) || endpointId(item, 'browseId');
      const name = text(item.name) || text(item.title) || text(author.name);
      if (!id || !name) return null;
      return {
        artist_id: id, name, cover_url: thumbnails(item),
        url: `https://music.youtube.com/channel/${id}`, source: 'youtube',
      };
    });
  }

  async searchVideos(query: string, limit = 20): Promise<UnknownRecord[]> {
    return this.search(query, 'video', limit, item => {
      const id = endpointId(item, 'videoId');
      const title = text(item.name) || text(item.title);
      if (!id || !title) return null;
      const artists = artistNames(item);
      const duration = record(item.duration);
      return {
        video_id: id, title, song_title: title, song_artists: artists,
        artists, duration: text(duration.text),
        duration_seconds: typeof duration.seconds === 'number' ? duration.seconds : undefined,
        thumbnail_url: thumbnails(item), official: false,
        url: `https://music.youtube.com/watch?v=${id}`,
      };
    });
  }

  private async search(
    query: string,
    kind: SearchKind,
    limit: number,
    map: (item: UnknownRecord) => UnknownRecord | null,
  ): Promise<UnknownRecord[]> {
    const term = query.trim();
    if (!term) return [];
    try {
      const client = await this.client();
      const result = await client.music.search(term, { type: kind });
      const shelf = kind === 'song' ? result.songs
        : kind === 'album' ? result.albums
        : kind === 'artist' ? result.artists
        : result.videos;
      return itemsFrom(shelf).map(map).filter((item): item is UnknownRecord => item !== null).slice(0, limit);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown YouTube Music provider error';
      throw new ServiceUnavailableException(`YouTube Music ${kind} search failed: ${detail}`);
    }
  }
}
