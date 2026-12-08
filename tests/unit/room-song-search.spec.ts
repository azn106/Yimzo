import { describe, expect, it, vi } from 'vitest';
import { searchExternalRoomTracks } from '../../apps/client/src/lib/room-song-search';

describe('searchExternalRoomTracks', () => {
  it('calls the downloader resolver with the query and guest credentials', async () => {
    const tracks = [{
      id: 'yt_123',
      title: 'Test Song',
      artist: 'Test Artist',
      duration: 180,
      source: 'youtube' as const,
      youtubeUrl: 'https://www.youtube.com/watch?v=123',
      artworkUrl: null,
    }];
    const request = vi.fn(async () => new Response(JSON.stringify({ tracks }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
    const controller = new AbortController();

    const result = await searchExternalRoomTracks('  Test Song  ', 'guest-token', controller.signal, request);

    expect(result).toEqual(tracks);
    expect(request).toHaveBeenCalledOnce();
    const [url, init] = (request as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('/api/downloader/resolve');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ query: 'Test Song', limit: 20, offset: 0 });
    expect(init.headers.Authorization).toBe('Bearer guest-token');
  });

  it('reports resolver errors instead of silently treating them as no matches', async () => {
    const request = vi.fn(async () => new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;

    await expect(searchExternalRoomTracks('Test Song', null, new AbortController().signal, request))
      .rejects.toThrow('RATE_LIMITED');
  });
});
