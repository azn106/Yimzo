import { describe, expect, it } from 'vitest';
import { InMemoryYimstaStore, type DownloadJobRecord, type DownloadTrackJobRecord } from '../../packages/db/src/index.js';
import { InMemoryPipelineRepository } from '../../packages/domain/src/in-memory-repositories.js';

function fixtures() {
  const store = new InMemoryYimstaStore();
  const repository = new InMemoryPipelineRepository(store);
  const now = new Date();
  const job: DownloadJobRecord = {
    id: 'dl_retry',
    userId: 7,
    libraryId: 1,
    sourceUrlOrQuery: 'retry test',
    status: 'ready',
    totalTracks: 2,
    completedTracks: 1,
    failedTracks: 1,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
  const failed: DownloadTrackJobRecord = {
    id: 'track_retry',
    downloadJobId: job.id,
    title: 'Failed track',
    artist: 'Test artist',
    album: null,
    duration: 0,
    spotifyUrl: null,
    youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    artworkUrl: null,
    status: 'failed',
    songId: null,
    sessionId: null,
    queueItemId: null,
    position: 0,
    progress: 63,
    error: 'temporary source error',
    aggregateVersion: 4,
    createdAt: now,
    updatedAt: now,
  };
  const ready: DownloadTrackJobRecord = {
    ...failed,
    id: 'track_ready',
    title: 'Completed track',
    status: 'ready',
    progress: 100,
    error: null,
    aggregateVersion: 2,
  };
  store.data.downloadJobs.push(job);
  store.data.downloadTrackJobs.push(failed, ready);
  return { store, repository, job, failed, ready };
}

describe('individual download track retry', () => {
  it('requeues a failed track, resets transfer state, and emits a versioned queued event', async () => {
    const { store, repository, job, failed } = fixtures();

    const retried = await repository.retryDownloadTrack(failed.id, 7);

    expect(retried).toMatchObject({
      id: failed.id,
      status: 'queued',
      progress: 0,
      retryCount: 1,
      error: null,
      aggregateVersion: 5,
    });
    expect(job.status).toBe('queued');
    expect(job.completedTracks).toBe(1);
    expect(job.failedTracks).toBe(0);
    expect(store.data.outboxEvents).toHaveLength(1);
    expect(store.data.outboxEvents[0]).toMatchObject({
      eventType: 'download.track.queued',
      aggregateType: 'download_track',
      aggregateId: failed.id,
      aggregateVersion: 5,
      traceId: job.id,
      payload: { downloadJobId: job.id, trackJobId: failed.id, status: 'queued', retry: true },
    });
  });

  it('does not retry tracks owned by another user or tracks that are not failed', async () => {
    const { repository, failed, ready } = fixtures();

    await expect(repository.retryDownloadTrack(failed.id, 99)).resolves.toBeNull();
    await expect(repository.retryDownloadTrack(ready.id, 7)).resolves.toBeNull();
    expect(failed.status).toBe('failed');
    expect(failed.aggregateVersion).toBe(4);
  });
});
