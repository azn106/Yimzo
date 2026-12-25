import { describe, expect, it } from 'vitest';
import { InMemoryYimstaStore } from '@yimsta/db';
import { InMemoryPipelineRepository, PipelineService } from '@yimsta/domain';

describe('download track source persistence', () => {
  it('retains a selected provider URL and output metadata when a job is reloaded', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const now = new Date('2026-12-26T00:00:00.000Z');

    await repository.createDownloadJobWithTracksAndOutbox({
      job: {
        id: 'job-source-persistence',
        userId: 1,
        admissionKey: null,
        libraryId: null,
        sourceUrlOrQuery: 'SZA - Snooze',
        status: 'queued',
        totalTracks: 1,
        completedTracks: 0,
        failedTracks: 0,
        error: null,
        createdAt: now,
        updatedAt: now,
      },
      tracks: [{
        id: 'track-source-persistence',
        downloadJobId: 'job-source-persistence',
        title: 'Snooze',
        artist: 'SZA',
        album: 'SOS',
        duration: 202,
        spotifyUrl: null,
        youtubeUrl: null,
        artworkUrl: null,
        sourceUrl: 'https://soundcloud.com/example/snooze',
        sourceProvider: 'soundcloud',
        outputPath: '/downloads/SZA/SOS/Snooze.mp3',
        progress: 37,
        metadata: null,
        status: 'queued',
        songId: null,
        sessionId: null,
        queueItemId: null,
        position: 0,
        error: null,
        aggregateVersion: 1,
        createdAt: now,
        updatedAt: now,
      }],
      outboxEvents: [],
    });

    const reloaded = await repository.findDownloadJob('job-source-persistence');

    expect(reloaded?.tracks[0]).toMatchObject({
      sourceUrl: 'https://soundcloud.com/example/snooze',
      sourceProvider: 'soundcloud',
      youtubeUrl: null,
      outputPath: '/downloads/SZA/SOS/Snooze.mp3',
      progress: 37,
    });
  });

  it('copies provider-neutral source identity from the request into the persisted track record', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const service = new PipelineService(
      repository,
      { resolveQuery: async () => [] },
      { enqueueDownloadTrack: async () => {}, enqueueReplacement: async () => {} },
    );

    const created = await service.createDownloadJob({
      userId: 1,
      defaultLibraryId: 1,
      request: {
        tracks: [{
          title: 'Snooze',
          artist: 'SZA',
          sourceUrl: 'https://soundcloud.com/example/snooze',
          sourceProvider: 'soundcloud',
        }],
      },
    });

    expect(created.tracks[0]).toMatchObject({
      sourceUrl: 'https://soundcloud.com/example/snooze',
      sourceProvider: 'soundcloud',
    });
    const reloaded = await repository.findDownloadJob(created.job.id);
    expect(reloaded?.tracks[0]).toMatchObject({
      sourceUrl: 'https://soundcloud.com/example/snooze',
      sourceProvider: 'soundcloud',
    });
  });

  it('propagates provider identity returned by the resolver into the persisted download job', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const service = new PipelineService(
      repository,
      {
        resolveQuery: async () => [{
          id: 'resolved-soundcloud-snooze',
          title: 'Snooze',
          artist: 'SZA',
          artists: ['SZA'],
          album: 'SOS',
          duration: 202,
          source: 'spotify',
          sourceUrl: 'https://soundcloud.com/example/snooze',
          sourceProvider: 'soundcloud',
          artworkUrl: null,
        }],
      },
    );

    const created = await service.createDownloadJob({
      userId: 1,
      defaultLibraryId: 1,
      request: { urlOrQuery: 'SZA - Snooze' },
    });

    expect(created.tracks[0]).toMatchObject({
      sourceUrl: 'https://soundcloud.com/example/snooze',
      sourceProvider: 'soundcloud',
    });
    const reloaded = await repository.findDownloadJob(created.job.id);
    expect(reloaded?.tracks[0]).toMatchObject({
      sourceUrl: 'https://soundcloud.com/example/snooze',
      sourceProvider: 'soundcloud',
    });
  });

  it('keeps legacy YouTube-only records valid when no generic source URL exists', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const now = new Date('2026-12-26T00:00:00.000Z');

    await repository.createDownloadJobWithTracksAndOutbox({
      job: {
        id: 'job-legacy-source',
        userId: 1,
        admissionKey: null,
        libraryId: null,
        sourceUrlOrQuery: 'Legacy YouTube download',
        status: 'queued',
        totalTracks: 1,
        completedTracks: 0,
        failedTracks: 0,
        error: null,
        createdAt: now,
        updatedAt: now,
      },
      tracks: [{
        id: 'track-legacy-source',
        downloadJobId: 'job-legacy-source',
        title: 'Legacy track',
        artist: 'Legacy artist',
        album: null,
        duration: 180,
        spotifyUrl: null,
        youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
        artworkUrl: null,
        status: 'queued',
        songId: null,
        sessionId: null,
        queueItemId: null,
        position: 0,
        error: null,
        aggregateVersion: 1,
        createdAt: now,
        updatedAt: now,
      }],
      outboxEvents: [],
    });

    const reloaded = await repository.findDownloadJob('job-legacy-source');

    expect(reloaded?.tracks[0]).toMatchObject({
      youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    });
    expect(reloaded?.tracks[0]).not.toHaveProperty('sourceUrl');
  });
  it('rejects provider URLs that do not belong to the declared provider before persistence', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const service = new PipelineService(repository);

    await expect(service.createDownloadJob({
      userId: 1,
      defaultLibraryId: 1,
      request: {
        tracks: [{
          title: 'Spoofed track',
          artist: 'Unknown',
          sourceUrl: 'https://example.com/track',
          sourceProvider: 'soundcloud',
        }],
      },
    })).rejects.toMatchObject({
      statusCode: 400,
      code: 'DISALLOWED_PROVIDER_SOURCE_URL',
    });

    expect(await repository.listDownloadJobs()).toHaveLength(0);
  });

  it('rejects direct URL references for query/API-backed providers until adapters exist', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const service = new PipelineService(repository);

    await expect(service.createDownloadJob({
      userId: 1,
      defaultLibraryId: 1,
      request: {
        tracks: [{
          title: 'Track',
          artist: 'Artist',
          sourceUrl: 'https://example.com/track',
          sourceProvider: 'soulseek',
        }],
      },
    })).rejects.toMatchObject({
      statusCode: 400,
      code: 'DISALLOWED_PROVIDER_SOURCE_URL',
    });

    expect(await repository.listDownloadJobs()).toHaveLength(0);
  });

});
