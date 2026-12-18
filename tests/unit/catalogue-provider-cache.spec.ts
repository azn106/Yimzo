import { describe, expect, it, vi } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import {
  CatalogueDiscoveryService,
  InMemoryCatalogRepository,
  InMemoryPipelineRepository,
  CatalogService,
  PipelineService,
  InMemoryUserRepository,
} from '@yimsta/domain';

function createHarness(
  fetcher: (url: string) => Promise<any>,
  providerCache: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ttlSeconds: number): Promise<void>;
  },
) {
  const store = new InMemoryYimstaStore();
  const catalogRepo = new InMemoryCatalogRepository(store);
  const pipelineRepo = new InMemoryPipelineRepository(store);
  const catalogService = new CatalogService(catalogRepo, '/tmp/yimly-test-artwork');
  const pipelineService = new PipelineService(pipelineRepo, {
    downloader: { primaryClient: 'tv_samsung', fallbackClient: 'web', usePoToken: false, maxRetries: 3, proxyUrl: null },
    lyricProviders: { providers: ['lrclib'], leadInMs: 0 },
  });
  const discovery = new CatalogueDiscoveryService(
    catalogRepo,
    catalogService,
    pipelineRepo,
    pipelineService,
    { fetcher, providerCache },
  );
  return { store, catalogRepo, catalogService, pipelineRepo, pipelineService, discovery };
}

async function createUser(store: InMemoryYimstaStore) {
  return new InMemoryUserRepository(store).createUser({
    username: 'provider-cache-test',
    passwordHash: 'hash',
    role: 'admin',
  });
}

describe('Catalogue provider shared cache', () => {
  it('shares successful provider responses across service instances', async () => {
    const shared = new Map<string, string>();
    let sharedTtlSeconds = 0;
    const providerCache = {
      get: async (key: string) => shared.get(key) ?? null,
      set: async (key: string, value: string, ttlSeconds: number) => {
        shared.set(key, value);
        sharedTtlSeconds = ttlSeconds;
      },
    };
    const firstFetcher = vi.fn(async () => ({
      data: [{
        id: 8801,
        title: 'Shared Cache Release',
        release_date: '2026-12-01',
        nb_tracks: 9,
        artist: { id: 880, name: 'Shared Cache Artist' },
        cover_big: 'https://cdn.example/shared-cache.jpg',
      }],
    }));
    const fx = createHarness(firstFetcher, providerCache);
    const user = await createUser(fx.store);
    const first = await fx.discovery.getLatestAlbums(user.id);
    expect(first.albums[0]?.title).toBe('Shared Cache Release');
    expect(firstFetcher).toHaveBeenCalledTimes(1);
    expect(shared.size).toBe(1);
    expect(sharedTtlSeconds).toBe(24 * 60 * 60 + 2 * 60);

    const secondFetcher = vi.fn(async () => { throw new Error('Deezer temporarily unavailable'); });
    const secondDiscovery = new CatalogueDiscoveryService(
      fx.catalogRepo,
      fx.catalogService,
      fx.pipelineRepo,
      fx.pipelineService,
      { fetcher: secondFetcher, providerCache },
    );
    const second = await secondDiscovery.getLatestAlbums(user.id);
    expect(second.albums[0]?.title).toBe('Shared Cache Release');
    expect(secondFetcher).not.toHaveBeenCalled();
  });

  it('warms shared catalogue endpoints independently and tolerates provider failures', async () => {
    const shared = new Map<string, string>();
    const providerCache = {
      get: async (key: string) => shared.get(key) ?? null,
      set: async (key: string, value: string) => { shared.set(key, value); },
    };
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/editorial/0/releases')) throw new Error('Deezer releases unavailable');
      return { data: [] };
    });
    const fx = createHarness(fetcher, providerCache);

    await expect(fx.discovery.warmSharedCatalogueCache()).resolves.toEqual({ attempted: 6, unavailable: 1 });
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(shared.size).toBe(5);
    expect([...shared.keys()].some((key) => key.includes('/chart/0/tracks'))).toBe(true);
  });

  it('continues discovery when the shared provider cache is unavailable', async () => {
    const providerCache = {
      get: async () => { throw new Error('Redis unavailable'); },
      set: async () => { throw new Error('Redis unavailable'); },
    };
    const fetcher = vi.fn(async () => ({
      data: [{
        id: 8802,
        title: 'Redis Offline Release',
        artist: { id: 881, name: 'Fallback Artist' },
        cover_big: 'https://cdn.example/fallback.jpg',
      }],
    }));
    const fx = createHarness(fetcher, providerCache);
    const user = await createUser(fx.store);
    await expect(fx.discovery.getLatestAlbums(user.id)).resolves.toMatchObject({
      albums: [expect.objectContaining({ title: 'Redis Offline Release' })],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
