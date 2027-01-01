import { describe, expect, it, vi } from 'vitest';
import { DiscoverStateService } from './discover-state.service.js';

describe('DiscoverStateService user scoping', () => {
  it('always scopes block-list reads and writes to the authenticated user', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ name: 'Artist', blocked_at: new Date('2026-01-01T00:00:00Z') }], rowCount: 1 });
    const db = { table: (name: string) => `"yimzo_native"."${name}"`, query } as never;
    const service = new DiscoverStateService(db);
    await service.blocked('user-1');
    expect(query.mock.calls[0]?.[1]).toEqual(['user-1']);
    await service.block('user-2', 'AC/DC');
    expect(query.mock.calls[1]?.[1]).toEqual(['user-2', 'acdc', 'AC/DC']);
    await service.unblock('user-3', 'ACDC');
    expect(query.mock.calls[2]?.[1]).toEqual(['user-3', 'acdc']);
  });

  it('rejects empty artist names', async () => {
    const service = new DiscoverStateService({ table: (name: string) => name, query: vi.fn() } as never);
    await expect(service.block('user-1', '???')).rejects.toThrow('name is required');
    await expect(service.recordListen('user-1', { artist: '' })).rejects.toThrow('artist is required');
  });

  it('records a listen and increments only the authenticated user aggregate', async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ play_id: 'play-1' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ name: 'Artist', plays: 3, last_played: new Date('2026-12-31T00:00:00Z') }] });
    const db = {
      table: (name: string) => `"yimzo_native"."${name}"`,
      transaction: async (work: (client: { query: typeof clientQuery }) => unknown) => work({ query: clientQuery }),
    } as never;
    const service = new DiscoverStateService(db);
    await expect(service.recordListen('user-7', { artist: 'Artist', play_id: 'play-1', title: 'Track' }))
      .resolves.toEqual({ name: 'Artist', plays: 3, last_played: '2026-12-31T00:00:00.000Z' });
    expect(clientQuery.mock.calls[0]?.[1]).toEqual(['user-7', 'play-1']);
    expect(clientQuery.mock.calls[2]?.[1]?.[0]).toBe('user-7');
  });

  it('does not count a duplicate play identifier twice', async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ name: 'Artist', plays: 2, last_played: new Date('2026-12-30T00:00:00Z') }] });
    const db = {
      table: (name: string) => name,
      transaction: async (work: (client: { query: typeof clientQuery }) => unknown) => work({ query: clientQuery }),
    } as never;
    await new DiscoverStateService(db).recordListen('user-1', { artist: 'Artist', play_id: 'duplicate' });
    expect(clientQuery).toHaveBeenCalledTimes(2);
  });
});
