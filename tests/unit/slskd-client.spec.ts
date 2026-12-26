import { describe, expect, it, vi } from 'vitest';
import { SlskdClient, SlskdClientError } from '../../apps/worker/src/slskd-client.js';

function response(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

describe('SlskdClient', () => {
  it('requires an HTTP(S) URL without embedded credentials and an API key', () => {
    expect(() => new SlskdClient({ baseUrl: 'ftp://localhost', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'https://user:pass@localhost', apiKey: 'secret' })).toThrow(SlskdClientError);
    expect(() => new SlskdClient({ baseUrl: 'http://localhost', apiKey: ' ' })).toThrow(/API key is required/i);
  });

  it('tests API reachability separately from Soulseek login state', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ server: { isLoggedIn: false } }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030/', apiKey: 'test-key' }, fetchMock);
    await expect(client.testConnection()).resolves.toMatchObject({
      reachable: true,
      loggedIn: false,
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
      message: 'Unable to reach slskd or authenticate with its API key',
    });
  });

  it('starts a filtered search and requires a returned search ID', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ searchId: 'search-1' }));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.startSearch(' Artist - Song ')).resolves.toBe('search-1');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      searchText: 'Artist - Song',
      filterResponses: true,
      minimumResponseFileCount: 1,
      minimumPeerUploadSpeed: 1,
    });
    const noId = new SlskdClient(
      { baseUrl: 'http://slskd:5030', apiKey: 'key' },
      vi.fn().mockResolvedValue(response({})),
    );
    await expect(noId.startSearch('Artist - Song')).rejects.toThrow(/search ID/i);
  });

  it('enqueues only a result with a peer and filename, preserving its remote path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await client.enqueueDownload({
      username: 'peer/name',
      filename: 'Artist/Album/01 - Song.flac',
      size: 1234,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://slskd:5030/api/v0/transfers/downloads/peer%2Fname',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify([{ filename: 'Artist/Album/01 - Song.flac', size: 1234 }]),
      }),
    );
    await expect(client.enqueueDownload({ filename: 'missing-peer.mp3' })).rejects.toThrow(/peer or filename/i);
  });

  it('returns transfer lists and cancels a specific transfer', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response([{ username: 'peer', directories: [] }]))
      .mockResolvedValueOnce(response(undefined, 204));
    const client = new SlskdClient({ baseUrl: 'http://slskd:5030', apiKey: 'key' }, fetchMock);
    await expect(client.listDownloadTransfers()).resolves.toHaveLength(1);
    await client.cancelDownload('peer/name', 'transfer/1');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://slskd:5030/api/v0/transfers/downloads/peer%2Fname/transfer%2F1',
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
