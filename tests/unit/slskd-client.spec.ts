import { describe, expect, it, vi } from 'vitest';
import { classifySlskdTransferState, clearSlskdTransferSnapshotCache, SlskdClient, SlskdClientError } from '../../apps/worker/src/slskd-client.js';

function response(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

describe('classifySlskdTransferState', () => {
  it('handles slskd comma-separated state flags', () => {
    expect(classifySlskdTransferState('Queued, Remotely')).toBe('queued');
    expect(classifySlskdTransferState('InProgress, Remotely')).toBe('active');
    expect(classifySlskdTransferState('Completed, Succeeded')).toBe('succeeded');
    expect(classifySlskdTransferState('Completed')).toBe('succeeded');
    expect(classifySlskdTransferState('Completed, Errored')).toBe('failed');
    expect(classifySlskdTransferState('Completed, TimedOut')).toBe('failed');
    expect(classifySlskdTransferState('Completed, Rejected')).toBe('failed');
    expect(classifySlskdTransferState('')).toBe('unknown');
  });
});

describe('SlskdClient', () => {
  it('caches transfer snapshots for three seconds and invalidates after enqueue/cancel', async () => {
    clearSlskdTransferSnapshotCache();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input)}`);
      return init?.method === 'GET' ? response([]) : response(undefined, 204);
    }) as unknown as typeof fetch;
    const client = new SlskdClient({
      baseUrl: 'http://slskd.local',
      apiKey: 'cache-test-key',
    }, fetchImpl);
    try {
      await client.listDownloadTransfers();
      await client.listDownloadTransfers();
      expect(calls).toHaveLength(1);

      now.mockReturnValue(3_999);
      await client.listDownloadTransfers();
      expect(calls).toHaveLength(1);

      now.mockReturnValue(4_001);
      await client.listDownloadTransfers();
      expect(calls).toHaveLength(2);

      await client.enqueueDownload('peer', { filename: 'Song.mp3', size: 100 });
      await client.listDownloadTransfers();
      expect(calls).toHaveLength(4);

      await client.cancelDownload('peer', 'transfer-1');
      await client.listDownloadTransfers();
      expect(calls).toHaveLength(6);
    } finally {
      now.mockRestore();
      clearSlskdTransferSnapshotCache();
    }
  });

  it('does not dispatch a request when its signal is already aborted', async () => {
    const fetchImpl = vi.fn(async () => response({ id: 'search-1' })) as unknown as typeof fetch;
    const client = new SlskdClient({ baseUrl: 'http://slskd.local', apiKey: 'secret' }, fetchImpl);
    const controller = new AbortController();
    controller.abort();
    await expect(client.getSearchStatus('search-1', controller.signal)).rejects.toThrow(/cancelled/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('requires an HTTP(S) URL without embedded credentials and an API key', () => {
    expect(() => new SlskdClient({ baseUrl: 'ftp://localhost', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'https://user:pass@localhost', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'http://localhost/?token=bad', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'http://localhost/#fragment', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'http://localhost', apiKey: ' ' })).toThrow(/API key is required/i);
  });

  it('tests API reachability separately from Soulseek connection state', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ server: { isLoggedIn: false, isConnected: true } }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030/', apiKey: 'test-key' }, fetchMock);
    await expect(client.testConnection()).resolves.toMatchObject({ reachable: true, loggedIn: false, connected: true });
    expect(fetchMock).toHaveBeenCalledWith('http://slskd:5030/api/v0/application', expect.objectContaining({ method: 'GET', headers: { 'X-API-Key': 'test-key' } }));
  });

  it('does not expose API credentials in connection failures', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('request failed'));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'private-key' }, fetchMock);
    await expect(client.testConnection()).resolves.toEqual({ reachable: false, loggedIn: null, connected: null, message: 'Unable to reach slskd or authenticate with its API key' });
  });

  it("starts searches with Downtify's exact query filters and requires a server search ID", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ id: 'server-search-id' }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    const searchId = await client.startSearch(' Artist - Song ');
    expect(searchId).toBe('server-search-id');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      searchText: 'Artist - Song',
      filterResponses: true,
      minimumResponseFileCount: 1,
      minimumPeerUploadSpeed: 1,
    });
    await expect(client.startSearch('   ')).rejects.toThrow(/cannot be empty/i);
    const noIdClient = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, vi.fn().mockResolvedValue(response({})));
    await expect(noIdClient.startSearch('Artist Song')).rejects.toThrow(/did not return a search ID/i);
  });

  it('reads search status and response files through Downtify's separate endpoints', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ id: 'search-1', isComplete: true, fileCount: 1, lockedFileCount: 0 }))
      .mockResolvedValueOnce(response([{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [{ filename: 'Artist/Track.flac', size: 123 }] }]));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.getSearchStatus('search-1')).resolves.toMatchObject({ isComplete: true });
    await expect(client.getSearchResponses('search-1')).resolves.toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe('http://slskd:5030/api/v0/searches/search-1');
    expect(fetchMock.mock.calls[1][0]).toBe('http://slskd:5030/api/v0/searches/search-1/responses');
  });

  it('stops a search with PUT, not DELETE', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await client.stopSearch('search-1');
    expect(fetchMock.mock.calls[0][1].method).toBe('PUT');
  });

  it('deletes a search separately from stopping it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await client.deleteSearch('search-1');
    expect(fetchMock).toHaveBeenCalledWith('http://slskd:5030/api/v0/searches/search-1', expect.objectContaining({ method: 'DELETE' }));
  });

  it('enqueues a single file through Downtify per-peer endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.enqueueDownload('peer/name', { filename: 'Artist/Album/01 - Song.flac', size: 1234 })).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://slskd:5030/api/v0/transfers/downloads/peer%2Fname');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual([{ filename: 'Artist/Album/01 - Song.flac', size: 1234 }]);
    await expect(client.enqueueDownload('', { filename: 'missing-peer.mp3' })).rejects.toThrow(/peer or filename/i);
  });

  it('finds a peer transfer by exact path or matching basename', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response([{ username: 'peer', directories: [{ directory: 'downloads', files: [{ filename: 'Artist/Album/Song.flac', state: 'InProgress', bytesTransferred: 45 }] }] }]));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.findTransfer('peer', 'Artist/Album/Song.flac')).resolves.toMatchObject({ state: 'InProgress' });
    await expect(client.findTransfer('peer', 'Song.flac')).resolves.toMatchObject({ state: 'InProgress' });
  });

  it('discovers configured download roots from slskd options/application responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ directories: { downloads: '/downloads', incomplete: '/incomplete' } }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.remoteDownloadDirectories()).resolves.toEqual(['/downloads', '/incomplete']);
    expect(fetchMock.mock.calls[0][0]).toBe('http://slskd:5030/api/v0/options');
  });

  it('returns transfer lists and cancels a specific transfer using Downtify endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([{ username: 'peer', directories: [] }])).mockResolvedValueOnce(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.listDownloadTransfers()).resolves.toHaveLength(1);
    await client.cancelDownload('peer/name', 'transfer/1');
    expect(fetchMock.mock.calls[1][0]).toBe('http://slskd:5030/api/v0/transfers/downloads/peer%2Fname/transfer%2F1');
  });

  it('converts HTTP errors into status-only errors without echoing response secrets', async () => {
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, vi.fn().mockResolvedValue(response({ apiKey: 'do-not-leak' }, 401)));
    await expect(client.getSearchStatus('search-1')).rejects.toMatchObject({ name: 'SlskdClientError', statusCode: 401 });
  });
});

 
describe('Downtify-compatible slskd search queries', () => {
  it('builds ordered artist/title variants and removes featured-artist credits', async () => {
    const { buildSlskdSearchQueries } = await import('../../apps/worker/src/slskd-client.js');
    expect(buildSlskdSearchQueries({
      name: "That's It (feat. Future & Metro Boomin)",
      artists: ['Drake'],
    })).toEqual([
      'Drake That s It',
      'Drake Thats It',
      'That s It',
    ]);
  });

  it('drops filler words first when the precise phrase returns no responses', async () => {
    const { buildSlskdRelaxedSearchQueries } = await import('../../apps/worker/src/slskd-client.js');
    expect(buildSlskdRelaxedSearchQueries({
      name: 'Starting From Zero',
      artists: ['Frank Ocean'],
    }, ['Frank Ocean Starting From Zero'])).toEqual([
      'Frank Ocean Starting Zero',
      'Frank Ocean Starting From',
      'Ocean Starting From Zero',
      'Frank Ocean Starting',
      'Ocean Starting Zero',
    ]);
  });

  it('strips mix suffixes for core searches and preserves Unicode artist/title words', async () => {
    const { buildSlskdSearchQueries } = await import('../../apps/worker/src/slskd-client.js');
    const mixQueries = buildSlskdSearchQueries({
      name: 'Loud Enough - Radio Mix',
      artists: ['P!nk'],
    });
    expect(mixQueries[0]).toBe('P nk Loud Enough');
    expect(mixQueries).toContain('Pink Loud Enough');
    expect(buildSlskdSearchQueries({
      name: '夜に駆ける',
      artists: ['YOASOBI'],
    })[0]).toBe('YOASOBI 夜に駆ける');
  });

  it('does not relax a query with fewer than three search words', async () => {
    const { buildSlskdRelaxedSearchQueries } = await import('../../apps/worker/src/slskd-client.js');
    expect(buildSlskdRelaxedSearchQueries({ name: 'Home', artists: ['Daughtry'] }, [])).toEqual([]);
  });
});
