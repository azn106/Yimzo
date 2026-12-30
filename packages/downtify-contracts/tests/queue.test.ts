import { describe, expect, it, vi } from 'vitest';
import { DowntifyHttpClient } from '../src/http.js';
import { DowntifyQueueApi } from '../src/queue.js';

describe('Downtify queue API', () => {
  it('uses the pinned queue routes and query parameter names', async () => {
    const http = new DowntifyHttpClient('', vi.fn() as unknown as typeof fetch);
    const get = vi.spyOn(http, 'get').mockResolvedValue([]);
    const post = vi.spyOn(http, 'post').mockResolvedValue({});
    const del = vi.spyOn(http, 'delete').mockResolvedValue({});
    const api = new DowntifyQueueApi(http);

    await api.list();
    await api.state();
    await api.missing();
    await api.remove('song-1');
    await api.clear();
    await api.clearCompleted();
    await api.pause();
    await api.resume();

    expect(get.mock.calls).toEqual([
      ['/api/queue'],
      ['/api/queue/state'],
      ['/api/queue/missing'],
    ]);
    expect(del.mock.calls).toEqual([
      ['/api/queue/item', { query: { song_id: 'song-1' } }],
      ['/api/queue'],
      ['/api/queue/completed'],
    ]);
    expect(post.mock.calls).toEqual([
      ['/api/queue/pause'],
      ['/api/queue/resume'],
    ]);
  });
});
