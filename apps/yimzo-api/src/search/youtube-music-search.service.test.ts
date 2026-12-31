import { describe, expect, it, vi } from 'vitest';
import { YouTubeMusicSearchService } from './youtube-music-search.service.js';

function shelf(contents: unknown[]) { return { contents }; }
function item(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { id, name, title: name, thumbnails: [{ url: 'https://img.example/art.jpg' }], ...extra };
}
describe('YouTubeMusicSearchService', () => {
  function serviceFor(result: Record<string, unknown>) {
    const search = vi.fn().mockResolvedValue(result);
    const service = new YouTubeMusicSearchService();
    (service as unknown as { clientPromise: Promise<unknown> }).clientPromise =
      Promise.resolve({ music: { search } });
    return { service, search };
  }
  it('maps song search to Downtify song rows', async () => {
    const { service, search } = serviceFor({ songs: shelf([item('v1', 'Song', {
      artists: [{ name: 'Artist' }], album: { name: 'Album' }, duration: { seconds: 190, text: '3:10' },
    })]) });
    await expect(service.searchSongs(' Artist Song ')).resolves.toEqual([{
      song_id: 'v1', name: 'Song', artists: ['Artist'], album_name: 'Album',
      cover_url: 'https://img.example/art.jpg', duration: 190,
      url: 'https://music.youtube.com/watch?v=v1', explicit: false,
      source: 'youtube', download_by_metadata: true,
    }]);
    expect(search).toHaveBeenCalledWith('Artist Song', { type: 'song' });
  });
  it('maps album, artist and video shelves independently', async () => {
    const { service } = serviceFor({
      albums: shelf([item('MPREb_album', 'Album', { title: { text: 'Album' }, thumbnails: undefined, thumbnail: [{ url: 'https://img.example/album.jpg' }], artists: [{ name: 'Artist' }], year: '2024' })]),
      artists: shelf([item('UC_artist', 'Artist', { title: { text: 'Artist' }, thumbnails: undefined, thumbnail: [{ url: 'https://img.example/artist.jpg' }] })]),
      videos: shelf([item('video1', 'Video', { artists: [{ name: 'Artist' }], duration: { seconds: 212, text: '3:32' } })]),
    });
    await expect(service.searchAlbums('Album')).resolves.toMatchObject([{ album_id: 'MPREb_album', name: 'Album', artist: 'Artist', year: '2024', cover_url: 'https://img.example/album.jpg' }]);
    await expect(service.searchArtists('Artist')).resolves.toMatchObject([{ artist_id: 'UC_artist', name: 'Artist', cover_url: 'https://img.example/artist.jpg' }]);
    await expect(service.searchVideos('Video')).resolves.toMatchObject([{ video_id: 'video1', title: 'Video', song_artists: ['Artist'] }]);
  });
  it('does not call provider for an empty query', async () => {
    const { service } = serviceFor({});
    await expect(service.searchSongs('   ')).resolves.toEqual([]);
  });
});
