import { describe, expect, it } from 'vitest';
import {
  ActiveReplacementJobsResponseSchema,
  CreateDownloadJobSchema,
  DownloadJobListItemDtoSchema,
  DownloadQueueStateDtoSchema,
  MissingDownloadTracksResponseSchema,
  ReplacementJobRecordDtoSchema,
  ResolvedCollectionPageSchema,
} from '@yimsta/contracts';

const timestamp = '2026-12-25T00:00:00.000Z';

const jobEntry = {
  id: 'dl_job_1',
  query: 'Artist - Track',
  status: 'completed' as const,
  progress: 100,
  errorMessage: null,
  createdAt: timestamp,
  job: {
    id: 'dl_job_1',
    userId: 7,
    admissionKey: null,
    libraryId: 1,
    sourceUrlOrQuery: 'Artist - Track',
    status: 'ready' as const,
    totalTracks: 1,
    completedTracks: 1,
    failedTracks: 0,
    error: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  tracks: [{
    id: 'dl_track_1',
    downloadJobId: 'dl_job_1',
    title: 'Track',
    artist: 'Artist',
    album: null,
    duration: 180,
    spotifyUrl: null,
    youtubeUrl: 'https://www.youtube.com/watch?v=example',
    artworkUrl: null,
    sourceUrl: 'https://www.youtube.com/watch?v=example',
    outputPath: '/media/Artist/Track.mp3',
    progress: 100,
    metadata: { artists: ['Artist'], albumArtist: 'Artist' },
    status: 'ready' as const,
    songId: 15,
    sessionId: null,
    queueItemId: null,
    position: 0,
    error: null,
    aggregateVersion: 2,
    createdAt: timestamp,
    updatedAt: timestamp,
  }],
};

describe('shared pipeline response contracts', () => {
  it('validates the resolver collection page returned by downloader resolve', () => {
    expect(ResolvedCollectionPageSchema.parse({
      type: 'playlist',
      sourceType: 'youtube',
      id: 'playlist-1',
      title: 'Road Trip',
      artworkUrl: null,
      totalTracks: 1,
      tracks: [{
        id: 'youtube:video-1',
        title: 'Track',
        artist: 'Artist',
        artists: ['Artist'],
        album: null,
        duration: 180,
        source: 'youtube',
        artworkUrl: null,
      }],
      hasMore: false,
      nextOffset: 1,
    })).toMatchObject({ type: 'playlist', totalTracks: 1, hasMore: false });
  });

  it('accepts provider-neutral source references while retaining legacy YouTube fields', () => {
    const request = CreateDownloadJobSchema.parse({
      tracks: [{
        title: 'Track',
        artist: 'Artist',
        sourceProvider: 'soundcloud',
        sourceUrl: 'https://soundcloud.com/example/track',
      }],
    });
    expect(request.tracks?.[0]).toMatchObject({
      sourceProvider: 'soundcloud',
      sourceUrl: 'https://soundcloud.com/example/track',
    });
    expect(() => CreateDownloadJobSchema.parse({
      tracks: [{
        title: 'Track',
        artist: 'Artist',
        sourceProvider: 'unknown-provider',
        sourceUrl: 'https://example.com/track',
      }],
    })).toThrow();
    expect(() => CreateDownloadJobSchema.parse({
      tracks: [{
        title: 'Track',
        artist: 'Artist',
        sourceUrl: 'https://soundcloud.com/example/track',
      }],
    })).toThrow();
  });

  it('rejects incomplete provider references in resolved tracks', () => {
    const baseTrack = {
      id: 'track-1',
      title: 'Track',
      artist: 'Artist',
      source: 'youtube' as const,
      artworkUrl: null,
    };
    expect(() => ResolvedCollectionPageSchema.parse({
      type: 'track',
      tracks: [{ ...baseTrack, sourceUrl: 'https://soundcloud.com/example/track' }],
      hasMore: false,
      nextOffset: 1,
    })).toThrow();
    expect(ResolvedCollectionPageSchema.parse({
      type: 'track',
      tracks: [{
        ...baseTrack,
        sourceProvider: 'soundcloud',
        sourceUrl: 'https://soundcloud.com/example/track',
      }],
      hasMore: false,
      nextOffset: 1,
    })).toMatchObject({ tracks: [{ sourceProvider: 'soundcloud' }] });
  });

  it('validates download job list items including raw job and track records', () => {
    expect(DownloadJobListItemDtoSchema.parse(jobEntry)).toMatchObject({
      id: 'dl_job_1',
      status: 'completed',
      job: { status: 'ready', libraryId: 1 },
      tracks: [{ status: 'ready', progress: 100 }],
    });
  });

  it('rejects impossible progress values in download job summaries', () => {
    expect(() => DownloadJobListItemDtoSchema.parse({ ...jobEntry, progress: 101 })).toThrow();
  });

  it('validates queue state counts and nullable BullMQ diagnostics', () => {
    expect(DownloadQueueStateDtoSchema.parse({
      paused: false,
      counts: { queued: 1, downloading: 2, processing: 0, failed: 0, cancelled: 0, ready: 4 },
      bullmq: { waiting: 1, active: 2, completed: 4, failed: 0 },
    })).toMatchObject({ paused: false, counts: { queued: 1, ready: 4 } });
  });

  it('validates missing-download records with their full track detail', () => {
    expect(MissingDownloadTracksResponseSchema.parse({
      items: [{
        jobId: 'dl_job_1',
        trackId: 'dl_track_1',
        title: 'Track',
        artist: 'Artist',
        status: 'failed',
        error: 'No source found',
        libraryId: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
        track: { ...jobEntry.tracks[0], status: 'failed', error: 'No source found' },
      }],
    })).toMatchObject({ items: [{ trackId: 'dl_track_1', status: 'failed' }] });
  });

  it('validates replacement-job records and the active replacement projection', () => {
    const replacement = {
      id: 'rep_inst_1',
      songId: 15,
      type: 'replace_instrumental' as const,
      youtubeUrl: null,
      reSeparateInstrumental: true,
      refetchLyrics: false,
      status: 'queued' as const,
      progress: 0,
      message: 'Queued instrumental regeneration',
      error: null,
      rollbackError: null,
      postCommitError: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    expect(ReplacementJobRecordDtoSchema.parse(replacement)).toMatchObject({ type: 'replace_instrumental', status: 'queued' });
    expect(ActiveReplacementJobsResponseSchema.parse({
      jobs: [{
        jobId: replacement.id,
        songId: replacement.songId,
        type: replacement.type,
        status: 'separating',
        progress: 50,
        message: 'Separating stems',
        startedAt: timestamp,
        updatedAt: timestamp,
      }],
    })).toMatchObject({ jobs: [{ status: 'separating', progress: 50 }] });
  });
});
