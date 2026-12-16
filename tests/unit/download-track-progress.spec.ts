import { describe, expect, it } from 'vitest';
import { InMemoryYimstaStore, type DownloadJobRecord, type DownloadTrackJobRecord } from '../../packages/db/src/index.js';
import { InMemoryPipelineRepository } from '../../packages/domain/src/in-memory-repositories.js';
import { buildYtDlpAudioDownloadArgs } from '../../apps/worker/src/download-processor.js';

describe('download track transfer progress', () => {
  it('persists monotonic progress while a track is downloading and caps transfer at 99 before completion', async () => {
    const store = new InMemoryYimstaStore();
    const repository = new InMemoryPipelineRepository(store);
    const now = new Date();
    const job: DownloadJobRecord = {
      id: 'dl_progress', userId: 7, libraryId: 1, sourceUrlOrQuery: 'progress',
      status: 'downloading', totalTracks: 1, completedTracks: 0, failedTracks: 0,
      error: null, createdAt: now, updatedAt: now,
    };
    const track: DownloadTrackJobRecord = {
      id: 'track_progress', downloadJobId: job.id, title: 'Progress', artist: 'Test',
      album: null, duration: 0, spotifyUrl: null, youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      artworkUrl: null, status: 'downloading', songId: null, sessionId: null, queueItemId: null,
      position: 0, progress: 0, error: null, aggregateVersion: 2, createdAt: now, updatedAt: now,
    };
    store.data.downloadJobs.push(job);
    store.data.downloadTrackJobs.push(track);

    await expect(repository.updateDownloadTrackProgress(track.id, 27)).resolves.toBe(27);
    await expect(repository.updateDownloadTrackProgress(track.id, 12)).resolves.toBe(27);
    await expect(repository.updateDownloadTrackProgress(track.id, 100)).resolves.toBe(99);
    expect(track.progress).toBe(99);
  });

  it('does not enable yt-dlp progress output unless a progress callback is requested', () => {
    const base = {
      url: 'https://www.youtube.com/watch?v=abcdefghijk',
      outputTemplate: '/tmp/test.%(ext)s',
    };
    expect(buildYtDlpAudioDownloadArgs(base)).not.toContain('--progress-template');
    const withProgress = buildYtDlpAudioDownloadArgs({ ...base, progress: true });
    expect(withProgress).toContain('--newline');
    expect(withProgress).toContain('--progress-template');
    expect(withProgress).toContain('download:%(progress._percent)s');
  });
});
