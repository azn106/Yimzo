import { describe, expect, it } from 'vitest';
import { orderQueuedItemsByNextReady } from '../../packages/domain/src/session-coordinator.js';

function item(
  id: number,
  position: number,
  songId: number | null,
  downloadStatus: 'queued' | 'downloading' | 'processing' | 'ready' | 'failed' | null,
  status: 'queued' | 'playing' = 'queued',
) {
  return { id, position, songId, downloadStatus, status } as any;
}

describe('orderQueuedItemsByNextReady', () => {
  it('moves the first ready song ahead of unready downloads without losing their order', () => {
    const ordered = orderQueuedItemsByNextReady([
      item(10, 0, null, 'downloading'),
      item(11, 1, null, 'processing'),
      item(12, 2, 42, 'ready'),
      item(13, 3, 43, 'ready'),
    ]);

    expect(ordered).toEqual([12, 10, 11, 13]);
  });

  it('leaves the queue unchanged when its first item is ready', () => {
    expect(orderQueuedItemsByNextReady([
      item(10, 0, 40, 'ready'),
      item(11, 1, null, 'downloading'),
      item(12, 2, 41, 'ready'),
    ])).toEqual([10, 11, 12]);
  });

  it('does not discard or reorder downloads when nothing is ready', () => {
    expect(orderQueuedItemsByNextReady([
      item(10, 0, null, 'downloading'),
      item(11, 1, null, 'processing'),
      item(12, 2, null, 'queued'),
    ])).toEqual([10, 11, 12]);
  });

  it('ignores the currently playing item and orders only upcoming songs', () => {
    expect(orderQueuedItemsByNextReady([
      item(9, -1, 39, 'ready', 'playing'),
      item(10, 0, null, 'downloading'),
      item(11, 1, 41, 'ready'),
    ])).toEqual([11, 10]);
  });
});
