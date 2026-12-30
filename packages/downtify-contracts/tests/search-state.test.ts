import { describe, expect, it, vi } from 'vitest';
import { DowntifySearchCoordinator } from '../src/search-state.js';
import type { DowntifySearchApi } from '../src/search.js';

function mockApi() {
  return {
    searchSongs: vi.fn(),
    searchAlbums: vi.fn(),
    searchArtists: vi.fn(),
    searchMusicVideos: vi.fn(),
  } as unknown as DowntifySearchApi;
}

describe('Downtify search coordination', () => {
  it('loads four independent result groups and retains optional-section failures', async () => {
    const api = mockApi();
    vi.mocked(api.searchSongs).mockResolvedValue([{ name: 'Song' }]);
    vi.mocked(api.searchAlbums).mockRejectedValue(new Error('Album provider unavailable'));
    vi.mocked(api.searchArtists).mockResolvedValue([{ name: 'Artist' }]);
    vi.mocked(api.searchMusicVideos).mockResolvedValue([{ video_id: 'v1', title: 'Video' }]);
    const coordinator = new DowntifySearchCoordinator(api);
    await coordinator.searchFor('Song', { searchAlbums: true });
    expect(coordinator.state).toMatchObject({
      query: 'Song',
      songs: [{ name: 'Song' }],
      albums: [],
      artists: [{ name: 'Artist' }],
      videos: [{ video_id: 'v1', title: 'Video' }],
      loading: false,
      error: '',
    });
  });

  it('surfaces song-search failure while preserving successful optional results', async () => {
    const api = mockApi();
    vi.mocked(api.searchSongs).mockRejectedValue(new Error('Search offline'));
    vi.mocked(api.searchAlbums).mockResolvedValue([{ name: 'Album' }]);
    vi.mocked(api.searchArtists).mockResolvedValue([]);
    vi.mocked(api.searchMusicVideos).mockResolvedValue([]);
    const coordinator = new DowntifySearchCoordinator(api);
    await coordinator.searchFor('Song');
    expect(coordinator.state.error).toBe('Search offline');
    expect(coordinator.state.albums).toEqual([{ name: 'Album' }]);
  });

  it('does not request albums when disabled or videos in library-only mode', async () => {
    const api = mockApi();
    vi.mocked(api.searchSongs).mockResolvedValue([]);
    vi.mocked(api.searchAlbums).mockResolvedValue([]);
    vi.mocked(api.searchArtists).mockResolvedValue([]);
    vi.mocked(api.searchMusicVideos).mockResolvedValue([]);
    const coordinator = new DowntifySearchCoordinator(api);
    await coordinator.searchFor('Song', { searchAlbums: false, libraryOnly: true });
    expect(api.searchAlbums).not.toHaveBeenCalled();
    expect(api.searchMusicVideos).not.toHaveBeenCalled();
  });

  it('ignores stale responses after a newer search', async () => {
    const api = mockApi();
    let finishOld!: (value: readonly { name: string }[]) => void;
    vi.mocked(api.searchSongs)
      .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockResolvedValueOnce([{ name: 'New' }]);
    vi.mocked(api.searchAlbums).mockResolvedValue([]);
    vi.mocked(api.searchArtists).mockResolvedValue([]);
    vi.mocked(api.searchMusicVideos).mockResolvedValue([]);
    const coordinator = new DowntifySearchCoordinator(api);
    const oldRequest = coordinator.searchFor('Old');
    await coordinator.searchFor('New');
    finishOld([{ name: 'Old' }]);
    await oldRequest;
    expect(coordinator.state.query).toBe('New');
    expect(coordinator.state.songs).toEqual([{ name: 'New' }]);
  });
});
