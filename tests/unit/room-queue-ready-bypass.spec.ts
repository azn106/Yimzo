import { describe, expect, it } from 'vitest';
import { findDuplicateActiveQueueDownload, orderQueuedItemsByNextReady } from '../../packages/domain/src/session-coordinator.js';

function item(
  id: number,
  position: number,
  songId: number | null,
  downloadStatus: 'queued' | 'downloading' | 'processing' | 'ready' | 'failed' | null,
  status: 'queued' | 'playing' = 'queued',
  songTitle = `Song ${id}`,
  artistName = 'Artist',
) {
  return { id, position, songId, downloadStatus, status, songTitle, artistName } as any;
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

describe('findDuplicateActiveQueueDownload', () => {
  it('matches active queued and playing items by normalized title and artist', () => {
    const queued = item(20, 0, null, 'downloading', 'queued', '  Test   Song ', 'The Artist');
    expect(findDuplicateActiveQueueDownload([queued], 'test song', 'the artist')).toBe(queued);
    const playing = item(21, 1, 50, 'ready', 'playing', 'Test Song', 'The Artist');
    expect(findDuplicateActiveQueueDownload([playing], 'TEST SONG', 'THE ARTIST')).toBe(playing);
  });

  it('does not treat failed, played, or skipped entries as active duplicates', () => {
    const failed = item(22, 0, null, 'failed', 'queued', 'Test Song', 'The Artist');
    const played = item(23, 1, 51, 'ready', 'playing', 'Test Song', 'The Artist');
    played.status = 'played';
    expect(findDuplicateActiveQueueDownload([failed, played], 'Test Song', 'The Artist')).toBeNull();
  });

  it('does not match a different artist or title', () => {
    const queued = item(24, 0, null, 'queued', 'queued', 'Test Song', 'The Artist');
    expect(findDuplicateActiveQueueDownload([queued], 'Test Song', 'Another Artist')).toBeNull();
    expect(findDuplicateActiveQueueDownload([queued], 'Another Song', 'The Artist')).toBeNull();
  });
});
