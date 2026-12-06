import { describe, expect, it, vi } from 'vitest';
import type { DbHandle } from '@yimsta/db';
import { PgCatalogRepository } from '@yimsta/domain';

describe('PostgreSQL catalogue keyset pagination', () => {
  it('filters, sorts and advances using a compound sort-value/id cursor in SQL', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 101 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    const result = await repo.listSongsPage({
      query: 'intro',
      startsWith: 'I',
      audioMode: 'original',
      sort: 'title',
      order: 'asc',
      limit: 20,
      cursorValue: 'intro',
      cursorId: 42,
    });

    expect(result).toEqual({ rows: [], total: 101 });
    expect(query).toHaveBeenCalledTimes(2);
    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain('(LOWER(s.title), s.id) > ($');
    expect(sql).toContain('ORDER BY LOWER(s.title) ASC, s.id ASC');
    expect(sql).toContain('LIMIT $');
    expect(sql).toContain('s.title ILIKE');
    expect(params).toEqual(expect.arrayContaining(['%intro%', 'I', 'intro', 42, 20]));
  });

  it('uses descending compound cursor ordering for recently added songs', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 2 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    await repo.listSongsPage({
      sort: 'recent',
      order: 'desc',
      limit: 20,
      cursorValue: '2026-12-01T00:00:00.000Z',
      cursorId: 99,
    });

    const [sql] = query.mock.calls[1];
    expect(sql).toContain('(s.created_at, s.id) < ($');
    expect(sql).toContain('ORDER BY s.created_at DESC, s.id DESC');
  });

  it('clamps page sizes to the API maximum', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 0 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const repo = new PgCatalogRepository({ query } as unknown as DbHandle);

    await repo.listSongsPage({ sort: 'duration', order: 'asc', limit: 5000 });
    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain('ORDER BY s.duration ASC, s.id ASC');
    expect(params.at(-1)).toBe(100);
  });
});
