import { describe, expect, it } from 'vitest';
import {
  InMemoryYimstaStore,
  type DownloadJobRecord,
  type DownloadTrackJobRecord,
} from '../../packages/db/src/index.js';
import { InMemoryPipelineRepository } from '../../packages/domain/src/in-memory-repositories.js';

describe('download track cancellation outbox', () => {
  it('emits one versioned cancellation event when a track is finalised', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const now = new Date();

    const job: DownloadJobRecord = {
      id: 'dl_test',
      userId: 7,
      libraryId: 1,
      sourceUrlOrQuery: 'test',
      status: 'cancelling',
      totalTracks: 1,
      completedTracks: 0,
      failedTracks: 0,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    const track: DownloadTrackJobRecord = {
      id: 'track_test',
      downloadJobId: job.id,
      title: 'Test track',
      artist: 'Test artist',
      album: null,
      duration: 0,
      spotifyUrl: null,
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      artworkUrl: null,
      status: 'cancelling',
      songId: null,
      sessionId: null,
      queueItemId: null,
      progress: 0,
      error: null,
      aggregateVersion: 4,
      createdAt: now,
      updatedAt: now,
    };
    store.data.downloadJobs.push(job);
    store.data.downloadTrackJobs.push(track);

    await repository.finalizeCancelledDownloadTrack(track.id);
    await repository.finalizeCancelledDownloadTrack(track.id);

    expect(track.status).toBe('cancelled');
    expect(track.aggregateVersion).toBe(5);
    expect(job.status).toBe('cancelled');
    expect(store.data.outboxEvents).toHaveLength(1);
    expect(store.data.outboxEvents[0]).toMatchObject({
      eventType: 'download.track.cancelled',
      aggregateType: 'download_track',
      aggregateId: track.id,
      aggregateVersion: 5,
      traceId: job.id,
      payload: {
        downloadJobId: job.id,
        trackJobId: track.id,
        status: 'cancelled',
      },
    });
  });

  it('cancels one queued track and emits a versioned event without cancelling its siblings', async () => {
    const store = new InMemoryYimzoStore();
    const repository = new InMemoryPipelineRepository(store);
    const now = new Date();
    const job: DownloadJobRecord = {
      id: 'dl_individual',
      userId: 7,
      libraryId: 1,
      sourceUrlOrQuery: 'test',
      status: 'queued',
      totalTracks: 2,
      completedTracks: 0,
      failedTracks: 0,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    const makeTrack = (id: string): DownloadTrackJobRecord => ({
      id,
      downloadJobId: job.id,
      title: id,
      artist: 'Test artist',
      album: null,
      duration: 0,
      spotifyUrl: null,
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      artworkUrl: null,
      status: 'queued',
      songId: null,
      sessionId: null,
      queueItemId: null,
      progress: 0,
      error: null,
      aggregateVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    const cancelled = makeTrack('track_cancelled');
    const sibling = makeTrack('track_sibling');
    store.data.downloadJobs.push(job);
    store.data.downloadTrackJobs.push(cancelled, sibling);

    await expect(repository.cancelDownloadTrack(cancelled.id, 7)).resolves.toBe(true);
    await expect(repository.cancelDownloadTrack(cancelled.id, 7)).resolves.toBe(false);

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.aggregateVersion).toBe(1);
    expect(sibling.status).toBe('queued');
    expect(job.status).toBe('queued');
    expect(store.data.outboxEvents).toHaveLength(1);
    expect(store.data.outboxEvents[0]).toMatchObject({
      eventType: 'download.track.cancelled',
      aggregateId: cancelled.id,
      aggregateVersion: 1,
    });
  });

  it('marks an active individual track as cancelling for worker finalisation', async () => {
    const store = new InMemoryYimzoStore();
    const repository = new InMemoryPipelineRepository(store);
    const now = new Date();
    const job: DownloadJobRecord = {
      id: 'dl_active_individual',
      userId: 7,
      libraryId: 1,
      sourceUrlOrQuery: 'test',
      status: 'downloading',
      totalTracks: 1,
      completedTracks: 0,
      failedTracks: 0,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    const track: DownloadTrackJobRecord = {
      id: 'track_active',
      downloadJobId: job.id,
      title: 'Active track',
      artist: 'Test artist',
      album: null,
      duration: 0,
      spotifyUrl: null,
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      artworkUrl: null,
      status: 'downloading',
      songId: null,
      sessionId: null,
      queueItemId: null,
      progress: 12,
      error: null,
      aggregateVersion: 2,
      createdAt: now,
      updatedAt: now,
    };
    store.data.downloadJobs.push(job);
    store.data.downloadTrackJobs.push(track);

    await expect(repository.cancelDownloadTrack(track.id, 7)).resolves.toBe(true);

    expect(track.status).toBe('cancelling');
    expect(job.status).toBe('cancelling');
    expect(store.data.outboxEvents).toHaveLength(0);
  });
});
