import { describe, expect, it, vi } from 'vitest';
import { DowntifyDownloadApi } from '../src/downloads.js';
import { DowntifyHttpClient } from '../src/http.js';

describe('Downtify download API contract', () => {
  it('sends URL downloads with a stable client id and optional song hints', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const post = vi.spyOn(http, 'post').mockResolvedValue('song.mp3');
    const api = new DowntifyDownloadApi(http, 'session-1');
    const song = { url: 'https://music.youtube.com/watch?v=abc', name: 'Song', artists: ['Artist'] };
    await api.downloadUrl(song);
    expect(post).toHaveBeenCalledWith('/api/download/url', song, {
      query: { url: song.url, client_id: 'session-1' },
    });
  });

  it('keeps batch payload and album query contracts intact', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const post = vi.spyOn(http, 'post').mockResolvedValue({});
    const api = new DowntifyDownloadApi(http, 'session-1');
    const batch = { songs: [{ name: 'Song', url: 'https://music.youtube.com/watch?v=abc' }] };
    await api.downloadBatch(batch);
    await api.downloadAlbum('https://music.youtube.com/browse/album-id');
    expect(post.mock.calls).toEqual([
      ['/api/download/batch', batch],
      ['/api/download/album', null, { query: { url: 'https://music.youtube.com/browse/album-id' } }],
    ]);
  });

  it('uses repeated artist query values and preserves the video id', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const get = vi.spyOn(http, 'get').mockResolvedValue({});
    const api = new DowntifyDownloadApi(http, 'session-1');
    await api.musicVideoSong({
      title: 'Song',
      artists: ['Artist One', 'Artist Two'],
      duration: 190,
      video_id: 'video-id',
    });
    expect(get).toHaveBeenCalledWith('/api/music-video/song', {
      query: {
        title: 'Song',
        artist: ['Artist One', 'Artist Two'],
        duration: 190,
        video_id: 'video-id',
      },
    });
  });

  it('builds a seekable video-preview URL and saves a selected video', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const post = vi.spyOn(http, 'post').mockResolvedValue({ file: 'song.mp3', video: 'video.mp4', video_id: 'v1' });
    const api = new DowntifyDownloadApi(http, 'session-1');
    expect(api.musicVideoPreviewUrl('v1', 183)).toBe('/api/music-video/preview?video_id=v1&duration=183');
    await api.saveMusicVideo('v1', 'song.mp3');
    expect(post).toHaveBeenCalledWith('/api/music-video/download', { video_id: 'v1', file: 'song.mp3' });
  });
});
