import { describe, expect, it, vi } from 'vitest';
import { classifySlskdTransferState, SlskdClient, SlskdClientError } from '../../apps/worker/src/slskd-client.js';

function response(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

describe('classifySlskdTransferState', () => {
  it('handles slskd comma-separated state flags', () => {
    expect(classifySlskdTransferState('Queued, Remotely')).toBe('queued');
    expect(classifySlskdTransferState('InProgress, Remotely')).toBe('active');
    expect(classifySlskdTransferState('Completed, Succeeded')).toBe('succeeded');
    expect(classifySlskdTransferState('Completed, TimedOut')).toBe('failed');
    expect(classifySlskdTransferState('Completed, Rejected')).toBe('failed');
    expect(classifySlskdTransferState('')).toBe('unknown');
  });
});

describe('SlskdClient', () => {
  it('requires an HTTP(S) URL without embedded credentials and an API key', () => {
    expect(() => new SlskdClient({ baseUrl: 'ftp://localhost', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'https://user:pass@localhost', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'http://localhost', apiKey: ' ' })).toThrow(/API key is required/i);
  });

  it('tests API reachability separately from Soulseek connection state', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ server: { isLoggedIn: false, isConnected: true } }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030/', apiKey: 'test-key' }, fetchMock);
    await expect(client.testConnection()).resolves.toMatchObject({
      reachable: true,
      loggedIn: false,
      connected: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://slskd:5030/api/v0/application',
      expect.objectContaining({
        method: 'GET',
        headers: { 'X-API-Key': 'test-key' },
      }),
    );
  });

  it('does not expose API credentials in connection failures', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('request failed'));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'private-key' }, fetchMock);
    await expect(client.testConnection()).resolves.toEqual({
      reachable: false,
      loggedIn: null,
      connected: null,
      message: 'Unable to reach slskd or authenticate with its API key',
    });
  });

  it('starts a bounded search with a client-generated ID', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ id: 'server-search-id' }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    const searchId = await client.startSearch(' Artist - Song ', undefined, 90_000);
    expect(searchId).toBe('server-search-id');
    const submitted = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(submitted).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      searchText: 'Artist - Song',
      searchTimeout: 60_000,
      fileLimit: 10_000,
      responseLimit: 500,
      filterResponses: true,
      maximumPeerQueueLength: 100,
      minimumResponseFileCount: 1,
    });
    await expect(client.startSearch('   ')).rejects.toThrow(/cannot be empty/i);
  });

  it('reads completion and responses from the includeResponses search detail', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({
      id: 'search-1',
      isComplete: true,
      responses: [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [{ filename: 'Artist/Track.flac', size: 123 }] }],
    }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.getSearchResponses('search-1')).resolves.toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toContain('?includeResponses=true');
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
    expect(fetchMock).toHaveBeenCalledWith(
      'http://slskd:5030/api/v0/searches/search-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('enqueues a file through the current batch endpoint and preserves partial-failure details', async () => {
    const batchResponse = {
      batch: { id: 'batch-1', username: 'peer/name', transfers: [{ id: 'transfer-1', filename: 'Artist/Album/01 - Song.flac', state: 'Queued' }] },
      failures: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(response(batchResponse, 201));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.enqueueDownload('peer/name', {
      filename: 'Artist/Album/01 - Song.flac',
      size: 1234,
    }, undefined, 'search-1')).resolves.toEqual(batchResponse);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://slskd:5030/api/v0/transfers/downloads/batches');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      searchId: 'search-1',
      username: 'peer/name',
      files: [{ filename: 'Artist/Album/01 - Song.flac', size: 1234 }],
    });
    await expect(client.enqueueDownload('', { filename: 'missing-peer.mp3' })).rejects.toThrow(/peer or filename/i);
  });

  it('returns HTTP 200 batch responses so callers can inspect total enqueue failure', async () => {
    const failureResponse = { failures: [{ filename: 'Artist/Song.mp3', message: 'Peer rejected the request' }] };
    const fetchMock = vi.fn().mockResolvedValue(response(failureResponse, 200));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.enqueueDownload('peer', { filename: 'Artist/Song.mp3', size: 100 })).resolves.toEqual(failureResponse);
  });

  it('fetches a batch with its associated transfer progress records', async () => {
    const batch = {
      id: 'batch-1',
      searchId: 'search-1',
      username: 'peer',
      transfers: [{
        id: 'transfer-1',
        filename: 'Artist/Album/Song.flac',
        state: 'InProgress',
        size: 1000,
        bytesTransferred: 450,
        averageSpeed: 128000,
        stateDescription: 'Downloading',
        startedAt: '2026-12-26T00:00:00Z',
      }],
    };
    const fetchMock = vi.fn().mockResolvedValue(response(batch));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.getDownloadBatch('batch-1')).resolves.toEqual(batch);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://slskd:5030/api/v0/transfers/downloads/batches/batch-1',
      expect.objectContaining({ method: 'GET' }),
    );
    await expect(client.getDownloadBatch('  ')).rejects.toThrow(/batch ID is required/i);
  });

  it('returns transfer lists and cancels a specific transfer', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response([{ username: 'peer', directories: [] }]))
      .mockResolvedValueOnce(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.listDownloadTransfers()).resolves.toHaveLength(1);
    await client.cancelDownload('peer/name', 'transfer/1');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://slskd:5030/api/v0/transfers/downloads/peer%2Fname/transfer%2F1?remove=true',
    );
  });

  it('converts HTTP errors into status-only errors without echoing response secrets', async () => {
    const client = new SlskdClient(
      { baseUrl: 'http://slskd:5030', apiKey: 'key' },
      vi.fn().mockResolvedValue(response({ apiKey: 'do-not-leak' }, 401)),
    );
    await expect(client.getSearchStatus('search-1')).rejects.toMatchObject({
      name: 'SlskdClientError',
      statusCode: 401,
    });
  });
});
