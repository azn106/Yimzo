import { describe, expect, it } from 'vitest';
import { InMemoryYimstaStore, type DownloadJobRecord, type DownloadTrackJobRecord } from '../../packages/db/src/index.js';
import { InMemoryPipelineRepository } from '../../packages/domain/src/in-memory-repositories.js';

function addJob(store: InMemoryYimstaStore, id: string, userId: number, status: DownloadJobRecord['status']) {
  const now = new Date();
  const job: DownloadJobRecord = {
    id, userId, libraryId: 1, sourceUrlOrQuery: id, status, totalTracks: 1,
    completedTracks: status === 'ready' ? 1 : 0, failedTracks: status === 'failed' ? 1 : 0,
    error: null, createdAt: now, updatedAt: now,
  };
  const track: DownloadTrackJobRecord = {
    id: `track_${id}`, downloadJobId: id, title: id, artist: 'Test artist',
    album: null, duration: 0, spotifyUrl: null, youtubeUrl: null, artworkUrl: null,
    status: status === 'ready' ? 'ready' : status === 'failed' ? 'failed' : 'queued',
    songId: null, sessionId: null, queueItemId: null, position: 0, progress: 0,
    error: null, aggregateVersion: 1, createdAt: now, updatedAt: now,
  };
  store.data.downloadJobs.push(job);
  store.data.downloadTrackJobs.push(track);
  return { job, track };
}

describe('download queue management repository', () => {
  it('lists every job for management without limiting the queue to the recent 50', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    for (let i = 0; i < 55; i += 1) addJob(store, `job_${i}`, i % 2 ? 7 : 8, 'queued');

    const all = await repository.listDownloadJobsForQueueManagement();
    const owned = await repository.listDownloadJobsForQueueManagement(7);

    expect(all).toHaveLength(55);
    expect(owned).toHaveLength(27);
    expect(owned.every((entry) => entry.job.userId === 7)).toBe(true);
  });

  it('clears completed parent jobs only and preserves failed and active jobs', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const completed = addJob(store, 'completed', 7, 'ready');
    const failed = addJob(store, 'failed', 7, 'failed');
    const active = addJob(store, 'active', 7, 'queued');
    const mixed = addJob(store, 'mixed', 7, 'ready');
    mixed.job.totalTracks = 2;
    mixed.job.failedTracks = 1;
    const mixedFailure: DownloadTrackJobRecord = {
      ...mixed.track,
      id: 'track_mixed_failed',
      status: 'failed',
      progress: 42,
      error: 'source unavailable',
    };
    store.data.downloadTrackJobs.push(mixedFailure);
    const otherUser = addJob(store, 'other_user', 8, 'ready');

    await expect(repository.clearCompletedDownloadHistory(7)).resolves.toBe(2);
    expect(store.data.downloadJobs.map((job) => job.id).sort()).toEqual(['active', 'failed', 'mixed', 'other_user']);
    expect(store.data.downloadTrackJobs.some((track) => track.id === completed.track.id)).toBe(false);
    expect(store.data.downloadTrackJobs.some((track) => track.id === failed.track.id)).toBe(true);
    expect(store.data.downloadTrackJobs.some((track) => track.id === active.track.id)).toBe(true);
    expect(store.data.downloadTrackJobs.some((track) => track.id === mixedFailure.id)).toBe(true);
    expect(mixed.job.status).toBe('failed');
    expect(mixed.job.totalTracks).toBe(1);
    expect(mixed.job.failedTracks).toBe(1);
    expect(store.data.downloadJobs.some((job) => job.id === otherUser.job.id)).toBe(true);
  });
});
