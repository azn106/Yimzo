import { describe, expect, it } from 'vitest';
import {
  DownloadQueueResponseSchema,
  FailedDownloadsBySourceResponseSchema,
  MissingDownloadsResponseSchema,
} from '../../packages/contracts/src/index.js';

const queueItem = {
  id: 'track_1', downloadJobId: 'job_1', title: 'Song', artist: 'Artist', album: null,
  status: 'downloading', progress: 35, retryCount: 2, error: null, songId: null, source: 'youtube',
  sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk', position: 0,
  createdAt: '2026-12-16T00:00:00.000Z', updatedAt: '2026-12-16T00:00:01.000Z',
  sessionId: null, queueItemId: null, queuePosition: null,
};

describe('download queue API contracts', () => {
  it('validates the queue read model and transfer progress', () => {
    const result = DownloadQueueResponseSchema.parse({
      state: 'running',
      counts: { active: 1, queued: 0, done: 0, failed: 0, cancelled: 0, all: 1 },
      sourceStats: [{ source: 'youtube', total: 1, failed: 0 }],
      jobs: [{
        id: 'job_1', query: 'Song', status: 'downloading', progress: 0,
        totalTracks: 1, completedTracks: 0, failedTracks: 0, createdAt: '2026-12-16T00:00:00.000Z',
      }],
      items: [queueItem],
    });
    expect(result.items[0].progress).toBe(35);
  });

  it('validates failed-by-source and queue-origin missing responses', () => {
    expect(FailedDownloadsBySourceResponseSchema.parse({
      sourceBasis: 'submitted_source_url',
      sources: [{ source: 'youtube', total: 1, failed: 1, items: [{ ...queueItem, status: 'failed' }] }],
    }).sources).toHaveLength(1);
    expect(MissingDownloadsResponseSchema.parse({
      items: [{
        trackJobId: 'track_1', downloadJobId: 'job_1', title: 'Song', artist: 'Artist', album: null,
        source: 'youtube', error: 'No source matched', failedAt: '2026-12-16T00:00:01.000Z',
        retrying: false, retryable: true, origin: 'download_queue',
      }],
      count: 1, monitoringItemsAvailable: false,
    }).count).toBe(1);
  });
});
