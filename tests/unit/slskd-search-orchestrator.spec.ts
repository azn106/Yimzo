import { describe, expect, it } from 'vitest';
import {
  searchSlskdCandidates,
  SlskdConcurrencyGate,
  type SlskdSearchClientPort,
} from '../../apps/worker/src/slskd-search-orchestrator.js';
import type { SlskdSearchResponseGroup } from '../../apps/worker/src/slskd-client.js';
import { buildSlskdSearchQueries, buildSlskdRelaxedSearchQueries } from '../../apps/worker/src/slskd-client.js';

class FakeSlskdClient implements SlskdSearchClientPort {
  readonly queries: string[] = [];
  readonly deleted: string[] = [];
  private readonly queryById = new Map<string, string>();
  constructor(private readonly respond: (query: string) => SlskdSearchResponseGroup[]) {}
  async startSearch(query: string): Promise<string> {
    const id = `search-${this.queries.length + 1}`;
    this.queries.push(query);
    this.queryById.set(id, query);
    return id;
  }
  async getSearchStatus(searchId: string) {
    const rows = this.respond(this.queryById.get(searchId) ?? '');
    const fileCount = rows.reduce((sum, row) => sum + Number(row.fileCount ?? 0), 0);
    const lockedFileCount = rows.reduce((sum, row) => sum + Number(row.lockedFiles?.length ?? 0), 0);
    return { isComplete: true, fileCount, lockedFileCount };
  }
  async getSearchResponses(searchId: string): Promise<SlskdSearchResponseGroup[]> {
    return this.respond(this.queryById.get(searchId) ?? '');
  }
  async deleteSearch(searchId: string): Promise<void> {
    this.deleted.push(searchId);
  }
}

const song = { name: 'Blinding Lights', artists: ['The Weeknd'], album_name: 'After Hours', duration: 200 };
const freeResult = (): SlskdSearchResponseGroup[] => [{
  username: 'peer',
  fileCount: 1,
  hasFreeUploadSlot: true,
  files: [{ filename: 'The Weeknd - Blinding Lights.mp3', length: 200, bitRate: 320 }],
}];

describe('searchSlskdCandidates', () => {
  it('runs the first viable Downtify query, applies score/quality gates, and retains search for transfer', async () => {
    const client = new FakeSlskdClient(() => freeResult());
    const result = await searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, gate: new SlskdConcurrencyGate(),
    });
    expect(result.status).toBe('selected');
    if (result.status !== 'selected') return;
    expect(result.query).toBe('The Weeknd Blinding Lights');
    expect(result.selected[0].filename).toBe('The Weeknd - Blinding Lights.mp3');
    expect(client.deleted).toEqual([]);
    await result.cleanup();
    result.release();
    expect(client.deleted).toEqual(['search-1']);
  });

  it('reports a completed search with no files as no_results, not search_timeout', async () => {
    const client = new FakeSlskdClient(() => []);
    const result = await searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, gate: new SlskdConcurrencyGate(),
    });
    expect(result).toMatchObject({ status: 'miss', reason: 'no_results' });
  });

  it('uses a busy peer only after no free-slot peer has a viable candidate', async () => {
    const client = new FakeSlskdClient(() => [{
      username: 'busy-peer',
      fileCount: 1,
      hasFreeUploadSlot: false,
      files: [{ filename: 'The Weeknd - Blinding Lights.mp3', length: 200, bitRate: 320 }],
    }]);
    const result = await searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, gate: new SlskdConcurrencyGate(),
    });
    expect(result.status).toBe('selected');
    if (result.status === 'selected') {
      expect(result.selected[0].username).toBe('busy-peer');
      await result.cleanup();
      result.release();
    }
  });

  it('uses extended-mix candidates only as a free-peer last resort', async () => {
    const client = new FakeSlskdClient(() => [{
      username: 'peer',
      fileCount: 1,
      hasFreeUploadSlot: true,
      files: [{ filename: 'The Weeknd - Blinding Lights Extended Mix.mp3', length: 280, bitRate: 320 }],
    }]);
    const result = await searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, gate: new SlskdConcurrencyGate(),
    });
    expect(result.status).toBe('selected');
    if (result.status === 'selected') {
      expect(result.selected[0].filename).toContain('Extended Mix');
      await result.cleanup();
      result.release();
    }
  });

  it('adds relaxed phrase searches only when no search returned any peers', async () => {
    const initial = buildSlskdSearchQueries(song);
    const relaxed = buildSlskdRelaxedSearchQueries(song, initial);
    expect(relaxed.length).toBeGreaterThan(0);
    const client = new FakeSlskdClient((query) => query === relaxed[0] ? freeResult() : []);
    const result = await searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, gate: new SlskdConcurrencyGate(),
    });
    expect(result.status).toBe('selected');
    expect(client.queries).toContain(relaxed[0]);
    if (result.status === 'selected') {
      expect(result.query).toBe(relaxed[0]);
      await result.cleanup();
      result.release();
    }
  });

  it('does not run relaxed searches after any peer has answered', async () => {
    const initial = buildSlskdSearchQueries(song);
    const client = new FakeSlskdClient((query) => query === initial[0] ? [{
      username: 'wrong-peer', fileCount: 1, hasFreeUploadSlot: true,
      files: [{ filename: 'Unrelated Artist - Unrelated Song.mp3', length: 200 }],
    }] : []);
    const result = await searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, gate: new SlskdConcurrencyGate(),
    });
    expect(result.status).toBe('miss');
    expect(client.queries).toEqual(initial);
  });

  it('reports low confidence and quality-filtered misses distinctly', async () => {
    const lowClient = new FakeSlskdClient(() => freeResult());
    const low = await searchSlskdCandidates({
      client: lowClient, song, settings: { search_retries: 1, match_min_score: 50 }, gate: new SlskdConcurrencyGate(),
    });
    expect(low).toMatchObject({ status: 'miss', reason: 'low_confidence' });

    const qualityClient = new FakeSlskdClient(() => freeResult());
    const quality = await searchSlskdCandidates({
      client: qualityClient, song,
      settings: { search_retries: 1, extensions: ['flac'], extensions_whitelist: true },
      gate: new SlskdConcurrencyGate(),
    });
    expect(quality).toMatchObject({ status: 'miss', reason: 'quality_filtered' });
  });

  it('cleans up searches and releases its slot when cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const gate = new SlskdConcurrencyGate();
    const client = new FakeSlskdClient(() => freeResult());
    await expect(searchSlskdCandidates({
      client, song, settings: { search_retries: 1 }, signal: controller.signal, gate,
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(client.queries).toEqual([]);
    const release = await gate.acquire(1);
    release();
  });
});
