import { describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import {
  CatalogueDiscoveryService,
  CatalogService,
  InMemoryCatalogRepository,
  InMemoryPipelineRepository,
  InMemoryUserRepository,
  PipelineService,
} from '@yimsta/domain';

async function createHarness(fetcher: (url: string) => Promise<any>) {
  const store = new InMemoryYimstaStore();
  const catalogRepo = new InMemoryCatalogRepository(store);
  const pipelineRepo = new InMemoryPipelineRepository(store);
  const catalogService = new CatalogService(catalogRepo, '/tmp/yimzo-recommendation-test');
  const pipelineService = new PipelineService(pipelineRepo, {
    downloader: { primaryClient: 'tv_samsung', fallbackClient: 'web', usePoToken: false, maxRetries: 3, proxyUrl: null },
    lyricProviders: { providers: ['lrclib'], leadInMs: 0 },
  });
  const discovery = new CatalogueDiscoveryService(catalogRepo, catalogService, pipelineRepo, pipelineService, { fetcher });
  const user = await new InMemoryUserRepository(store).createUser({
    username: 'recommendation-test',
    passwordHash: 'hash',
    role: 'user',
  });
  await catalogRepo.recordListenEvent!({
    id: 'recent-listen-1',
    userId: user.id,
    songId: null,
    title: 'Played Track',
    artist: 'Seed Artist',
    album: 'Played Album',
    genre: 'Rock',
    durationSeconds: 210,
    playedAt: new Date(),
  });
  return { discovery, user };
}

describe('Personalized album and song recommendations', () => {
  it('recommends albums from listened artists, excluding albums already in recent history and blocked artists', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/search/artist?')) return { data: [{ id: 42, name: 'Seed Artist' }] };
      if (url.includes('/artist/42/albums')) {
        return { data: [
          { id: 100, title: 'Played Album', artist: { id: 42, name: 'Seed Artist' } },
          { id: 101, title: 'Recommended Album', artist: { id: 42, name: 'Seed Artist' } },
          { id: 102, title: 'Blocked Album', artist: { id: 43, name: 'Blocked Artist' } },
        ] };
      }
      return { data: [] };
    });
    const { discovery, user } = await createHarness(fetcher);
    const result = await discovery.getRecommendedAlbums(user.id, {
      blockedArtists: new Set(['blocked artist']),
      limit: 12,
    });
    expect(result.basedOn).toBe(1);
    expect(result.albums.map((item) => item.title)).toEqual(['Recommended Album']);
    expect(result.albums[0]).toMatchObject({ type: 'album', provider: 'deezer', externalId: '101' });
  });

  it('recommends top tracks from listened artists, excluding recently played songs and blocked artists', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/search/artist?')) return { data: [{ id: 42, name: 'Seed Artist' }] };
      if (url.includes('/artist/42/top')) {
        return { data: [
          { id: 200, title: 'Played Track', artist: { id: 42, name: 'Seed Artist' }, album: { id: 300, title: 'Played Album' }, duration: 210 },
          { id: 201, title: 'Fresh Track', artist: { id: 42, name: 'Seed Artist' }, album: { id: 301, title: 'Fresh Album' }, duration: 205 },
          { id: 202, title: 'Blocked Track', artist: { id: 43, name: 'Blocked Artist' }, album: { id: 302, title: 'Blocked Album' }, duration: 205 },
        ] };
      }
      return { data: [] };
    });
    const { discovery, user } = await createHarness(fetcher);
    const result = await discovery.getRecommendedSongs(user.id, {
      blockedArtists: new Set(['blocked artist']),
      limit: 12,
    });
    expect(result.basedOn).toBe(1);
    expect(result.songs.map((item) => item.title)).toEqual(['Fresh Track']);
    expect(result.songs[0]).toMatchObject({ type: 'song', provider: 'deezer', externalId: '201' });
  });
});
