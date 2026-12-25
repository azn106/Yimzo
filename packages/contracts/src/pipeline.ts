import { z } from 'zod';
import { SongDtoSchema } from './catalog.js';
import { DownloadSourceIdSchema } from './download-sources.js';

export const ResolveQuerySchema = z.object({
  query: z.string().trim().min(1).max(500),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ResolveQueryRequest = z.infer<typeof ResolveQuerySchema>;

export const TrackMetadataExtrasSchema = z.object({
  artists: z.array(z.string()).default([]),
  albumArtist: z.string().trim().max(200).nullable().optional(),
  trackNumber: z.number().int().positive().nullable().optional(),
  totalTracks: z.number().int().positive().nullable().optional(),
  discNumber: z.number().int().positive().nullable().optional(),
  releaseYear: z.number().int().min(1900).max(2100).nullable().optional(),
  releaseDate: z.string().trim().max(32).nullable().optional(),
  genre: z.string().trim().max(120).nullable().optional(),
  isrc: z.string().trim().max(32).nullable().optional(),
  spotifyId: z.string().trim().max(128).nullable().optional(),
  provenance: z.string().trim().max(200).nullable().optional(),
});

export const ResolvedTrackSchema = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string(),
  artists: z.array(z.string()).default([]),
  album: z.string().nullable().default(null),
  albumArtist: z.string().nullable().optional(),
  duration: z.number().int().nonnegative().default(0),
  trackNumber: z.number().int().positive().nullable().optional(),
  totalTracks: z.number().int().positive().nullable().optional(),
  discNumber: z.number().int().positive().nullable().optional(),
  releaseYear: z.number().int().nullable().optional(),
  releaseDate: z.string().nullable().optional(),
  genre: z.string().nullable().optional(),
  isrc: z.string().nullable().optional(),
  spotifyId: z.string().nullable().optional(),
  provenance: z.string().nullable().optional(),
  source: z.enum(['spotify', 'youtube']),
  spotifyUrl: z.string().optional(),
  youtubeUrl: z.string().optional(),
  sourceUrl: z.string().trim().url().optional(),
  sourceProvider: DownloadSourceIdSchema.optional(),
  artworkUrl: z.string().nullable().default(null),
}).superRefine((track, context) => {
  if (Boolean(track.sourceUrl) !== Boolean(track.sourceProvider)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['sourceUrl'],
      message: 'sourceUrl and sourceProvider must be supplied together',
    });
  }
});
export type ResolvedTrack = z.infer<typeof ResolvedTrackSchema>;

export const ResolvedCollectionPageSchema = z.object({
  type: z.enum(['track', 'album', 'playlist', 'search']),
  sourceType: z.enum(['spotify', 'youtube']).optional(),
  id: z.string().optional(),
  title: z.string().optional(),
  artworkUrl: z.string().nullable().optional(),
  totalTracks: z.number().int().nonnegative().optional(),
  tracks: z.array(ResolvedTrackSchema),
  hasMore: z.boolean(),
  nextOffset: z.number().int().nonnegative(),
});
export type ResolvedCollectionPage = z.infer<typeof ResolvedCollectionPageSchema>;

export const CreateDownloadJobSchema = z.object({
  urlOrQuery: z.string().trim().min(1).max(500).optional(),
  libraryId: z.number().int().positive().optional(),
  tracks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        artist: z.string().trim().min(1).max(200),
        artists: z.array(z.string()).optional(),
        album: z.string().trim().max(200).optional(),
        albumArtist: z.string().trim().max(200).optional(),
        duration: z.number().int().nonnegative().optional(),
        trackNumber: z.number().int().positive().optional(),
        totalTracks: z.number().int().positive().optional(),
        discNumber: z.number().int().positive().optional(),
        releaseYear: z.number().int().min(1900).max(2100).optional(),
        releaseDate: z.string().trim().max(32).optional(),
        genre: z.string().trim().max(120).optional(),
        isrc: z.string().trim().max(32).optional(),
        spotifyId: z.string().trim().max(128).optional(),
        provenance: z.string().trim().max(200).optional(),
        spotifyUrl: z.string().optional(),
        youtubeUrl: z.string().optional(),
        sourceUrl: z.string().trim().url().optional(),
        sourceProvider: DownloadSourceIdSchema.optional(),
        artworkUrl: z.string().optional(),
        metadata: z.record(z.unknown()).optional(),
        sessionId: z.string().optional(),
        queueItemId: z.number().int().positive().optional(),
      }).superRefine((track, context) => {
        if (Boolean(track.sourceUrl) !== Boolean(track.sourceProvider)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sourceUrl'],
            message: 'sourceUrl and sourceProvider must be supplied together',
          });
        }
      }),
    )
    .max(100)
    .optional(),
});
export type CreateDownloadJobRequest = z.infer<typeof CreateDownloadJobSchema>;

export const ReplaceAudioRequestSchema = z.object({
  youtubeUrl: z.string().trim().min(1).max(500),
  reSeparateInstrumental: z.boolean().default(true),
  refetchLyrics: z.boolean().default(false),
});
export type ReplaceAudioRequest = z.infer<typeof ReplaceAudioRequestSchema>;

export const ReplaceInstrumentalRequestSchema = z
  .object({
    refetchLyrics: z.boolean().default(false),
  })
  .optional()
  .default({ refetchLyrics: false });
export type ReplaceInstrumentalRequest = z.infer<typeof ReplaceInstrumentalRequestSchema>;

export const DownloadJobStatusSchema = z.enum([
  'queued',
  'downloading',
  'processing',
  'cancelling',
  'ready',
  'failed',
  'cancelled',
]);
export type DownloadJobStatus = z.infer<typeof DownloadJobStatusSchema>;

export const DownloadTrackJobStatusSchema = z.enum([
  'queued',
  'downloading',
  'processing',
  'cancelling',
  'ready',
  'failed',
  'cancelled',
]);
export type DownloadTrackJobStatus = z.infer<typeof DownloadTrackJobStatusSchema>;

export const ReplacementJobTypeSchema = z.enum(['replace_audio', 'replace_instrumental']);
export type ReplacementJobType = z.infer<typeof ReplacementJobTypeSchema>;

export const ReplacementJobStatusSchema = z.enum([
  'queued',
  'downloading',
  'processing',
  'separating',
  'finalising',
  'cancelling',
  'ready',
  'completed',
  'failed',
  'cancelled',
]);
export type ReplacementJobStatus = z.infer<typeof ReplacementJobStatusSchema>;

const DateTimeStringSchema = z.string().datetime();
const ProgressPercentSchema = z.number().int().min(0).max(100);

export const CanonicalDownloadTrackMetadataSchema = z.object({
  artists: z.array(z.string()).optional(),
  albumArtist: z.string().nullable().optional(),
  trackNumber: z.number().int().positive().nullable().optional(),
  totalTracks: z.number().int().positive().nullable().optional(),
  discNumber: z.number().int().positive().nullable().optional(),
  releaseYear: z.number().int().nullable().optional(),
  releaseDate: z.string().nullable().optional(),
  genre: z.string().nullable().optional(),
  isrc: z.string().nullable().optional(),
  spotifyId: z.string().nullable().optional(),
  provenance: z.string().nullable().optional(),
});
export type CanonicalDownloadTrackMetadata = z.infer<typeof CanonicalDownloadTrackMetadataSchema>;

export const DownloadJobRecordDtoSchema = z.object({
  id: z.string().min(1),
  userId: z.number().int().positive().nullable(),
  admissionKey: z.string().nullable().optional(),
  libraryId: z.number().int().positive().nullable(),
  sourceUrlOrQuery: z.string(),
  status: DownloadJobStatusSchema,
  totalTracks: z.number().int().nonnegative(),
  completedTracks: z.number().int().nonnegative(),
  failedTracks: z.number().int().nonnegative(),
  error: z.string().nullable(),
  createdAt: DateTimeStringSchema,
  updatedAt: DateTimeStringSchema,
});
export type DownloadJobRecordDto = z.infer<typeof DownloadJobRecordDtoSchema>;

export const DownloadTrackJobRecordDtoSchema = z.object({
  id: z.string().min(1),
  downloadJobId: z.string().min(1),
  title: z.string(),
  artist: z.string(),
  album: z.string().nullable(),
  duration: z.number().int().nonnegative(),
  spotifyUrl: z.string().nullable(),
  youtubeUrl: z.string().nullable(),
  artworkUrl: z.string().nullable(),
  sourceUrl: z.string().nullable().optional(),
  sourceProvider: DownloadSourceIdSchema.nullable().optional(),
  outputPath: z.string().nullable().optional(),
  progress: ProgressPercentSchema.optional(),
  metadata: CanonicalDownloadTrackMetadataSchema.nullable().optional(),
  status: DownloadTrackJobStatusSchema,
  songId: z.number().int().positive().nullable(),
  sessionId: z.string().nullable(),
  queueItemId: z.number().int().positive().nullable(),
  position: z.number().int().nonnegative().optional(),
  error: z.string().nullable(),
  aggregateVersion: z.number().int().nonnegative(),
  createdAt: DateTimeStringSchema,
  updatedAt: DateTimeStringSchema,
});
export type DownloadTrackJobRecordDto = z.infer<typeof DownloadTrackJobRecordDtoSchema>;

export const ReplacementJobRecordDtoSchema = z.object({
  id: z.string().min(1),
  songId: z.number().int().positive(),
  type: ReplacementJobTypeSchema,
  youtubeUrl: z.string().nullable(),
  reSeparateInstrumental: z.boolean(),
  refetchLyrics: z.boolean(),
  status: ReplacementJobStatusSchema,
  progress: ProgressPercentSchema,
  message: z.string().nullable(),
  error: z.string().nullable(),
  rollbackError: z.string().nullable().optional(),
  postCommitError: z.string().nullable().optional(),
  createdAt: DateTimeStringSchema,
  updatedAt: DateTimeStringSchema,
});
export type ReplacementJobRecordDto = z.infer<typeof ReplacementJobRecordDtoSchema>;

export const ResolvedCollectionPageResponseSchema = ResolvedCollectionPageSchema;

export const DownloadJobListItemDtoSchema = z.object({
  id: z.string().min(1),
  query: z.string(),
  status: z.enum(['queued', 'downloading', 'processing', 'cancelling', 'completed', 'failed', 'cancelled']),
  progress: ProgressPercentSchema,
  errorMessage: z.string().nullable(),
  createdAt: DateTimeStringSchema,
  job: DownloadJobRecordDtoSchema,
  tracks: z.array(DownloadTrackJobRecordDtoSchema),
});
export type DownloadJobListItemDto = z.infer<typeof DownloadJobListItemDtoSchema>;

export const DownloadJobsResponseSchema = z.object({
  jobs: z.array(DownloadJobListItemDtoSchema),
});
export type DownloadJobsResponse = z.infer<typeof DownloadJobsResponseSchema>;
export const DownloadJobResponseSchema = DownloadJobListItemDtoSchema;
export type DownloadJobResponse = DownloadJobListItemDto;

export const CreateDownloadJobResponseSchema = z.object({
  job: DownloadJobRecordDtoSchema,
  tracks: z.array(DownloadTrackJobRecordDtoSchema),
});
export type CreateDownloadJobResponse = z.infer<typeof CreateDownloadJobResponseSchema>;

export const RetryDownloadJobResponseSchema = z.object({
  ok: z.literal(true),
  job: DownloadJobRecordDtoSchema,
  retriedCount: z.number().int().nonnegative(),
  retriedTracks: z.array(DownloadTrackJobRecordDtoSchema),
});
export type RetryDownloadJobResponse = z.infer<typeof RetryDownloadJobResponseSchema>;

export const DownloadQueueItemDtoSchema = z.object({
  song: z.object({
    song_id: z.string(),
    url: z.string(),
    title: z.string(),
    artist: z.string(),
    album: z.string(),
    duration: z.number().int().nonnegative(),
    artwork: z.string(),
  }),
  status: z.enum(['queued', 'downloading', 'done', 'error']),
  progress: ProgressPercentSchema,
  filename: z.string().optional(),
  message: z.string(),
  position: z.number().int().nonnegative().optional(),
  provider: z.string().optional(),
  track_job_id: z.string(),
  download_job_id: z.string(),
});
export type DownloadQueueItemDto = z.infer<typeof DownloadQueueItemDtoSchema>;

export const DownloadQueueStateDtoSchema = z.object({
  paused: z.boolean(),
  counts: z.object({
    queued: z.number().int().nonnegative(),
    downloading: z.number().int().nonnegative(),
    processing: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    ready: z.number().int().nonnegative(),
  }),
  bullmq: z.record(z.number()).nullable(),
});
export type DownloadQueueStateDto = z.infer<typeof DownloadQueueStateDtoSchema>;

export const MissingDownloadTrackDtoSchema = z.object({
  jobId: z.string(),
  trackId: z.string(),
  title: z.string(),
  artist: z.string(),
  status: DownloadTrackJobStatusSchema,
  error: z.string().nullable(),
  libraryId: z.number().int().positive().nullable(),
  createdAt: DateTimeStringSchema,
  updatedAt: DateTimeStringSchema,
  track: DownloadTrackJobRecordDtoSchema,
});
export type MissingDownloadTrackDto = z.infer<typeof MissingDownloadTrackDtoSchema>;

export const MissingDownloadTracksResponseSchema = z.object({
  items: z.array(MissingDownloadTrackDtoSchema),
});
export type MissingDownloadTracksResponse = z.infer<typeof MissingDownloadTracksResponseSchema>;

export const QueueActionResponseSchema = z.object({ ok: z.literal(true) });
export type QueueActionResponse = z.infer<typeof QueueActionResponseSchema>;

export const ClearQueueResponseSchema = z.object({
  ok: z.literal(true),
  cancelledJobs: z.number().int().nonnegative(),
});
export type ClearQueueResponse = z.infer<typeof ClearQueueResponseSchema>;

export const ClearDownloadHistoryResponseSchema = z.object({
  ok: z.literal(true),
  deletedJobs: z.number().int().nonnegative(),
});
export type ClearDownloadHistoryResponse = z.infer<typeof ClearDownloadHistoryResponseSchema>;

export const PauseDownloadQueueResponseSchema = z.object({
  ok: z.literal(true),
  paused: z.literal(true),
});
export type PauseDownloadQueueResponse = z.infer<typeof PauseDownloadQueueResponseSchema>;
export const ResumeDownloadQueueResponseSchema = z.object({
  ok: z.literal(true),
  paused: z.literal(false),
});
export type ResumeDownloadQueueResponse = z.infer<typeof ResumeDownloadQueueResponseSchema>;

export const CancelDownloadJobResponseSchema = z.object({
  ok: z.literal(true),
  status: DownloadJobStatusSchema,
  cancellationRequested: z.literal(true),
  cancelled: z.boolean(),
});
export type CancelDownloadJobResponse = z.infer<typeof CancelDownloadJobResponseSchema>;

export const ReplacementJobResponseSchema = z.object({
  job: ReplacementJobRecordDtoSchema,
});
export type ReplacementJobResponse = z.infer<typeof ReplacementJobResponseSchema>;
export const ReplacementJobsResponseSchema = z.object({
  jobs: z.array(ReplacementJobRecordDtoSchema),
});
export type ReplacementJobsResponse = z.infer<typeof ReplacementJobsResponseSchema>;

export const ActiveReplacementJobDtoSchema = z.object({
  jobId: z.string(),
  songId: z.number().int().positive(),
  type: ReplacementJobTypeSchema,
  status: z.enum(['queued', 'downloading', 'separating', 'finalising']),
  progress: ProgressPercentSchema,
  message: z.string(),
  error: z.string().optional(),
  startedAt: DateTimeStringSchema,
  updatedAt: DateTimeStringSchema,
});
export type ActiveReplacementJobDto = z.infer<typeof ActiveReplacementJobDtoSchema>;

export const ActiveReplacementJobsResponseSchema = z.object({
  jobs: z.array(ActiveReplacementJobDtoSchema),
});
export type ActiveReplacementJobsResponse = z.infer<typeof ActiveReplacementJobsResponseSchema>;

export const CancelReplacementJobResponseSchema = z.object({
  ok: z.literal(true),
  status: ReplacementJobStatusSchema,
  cancellationRequested: z.literal(true),
  cancelled: z.boolean(),
});
export type CancelReplacementJobResponse = z.infer<typeof CancelReplacementJobResponseSchema>;

export const SeparationSongsResponseSchema = z.object({
  songs: z.array(SongDtoSchema),
});
export type SeparationSongsResponse = z.infer<typeof SeparationSongsResponseSchema>;

export const SeparationQueuedResponseSchema = z.object({
  song: SongDtoSchema,
  jobId: z.string(),
  queued: z.literal(true),
});
export type SeparationQueuedResponse = z.infer<typeof SeparationQueuedResponseSchema>;

// Strictly excludes retired downloader_concurrency setting
export const DownloaderSettingsSchema = z.object({
  autoSeparateInstrumental: z.boolean().default(true),
  autoFetchLyrics: z.boolean().default(true),
  audioBitrateKbps: z.number().int().min(128).max(320).default(320),
});
export type DownloaderSettings = z.infer<typeof DownloaderSettingsSchema>;

export const RetryDownloadJobSchema = z
  .object({
    includeCancelled: z.boolean().optional().default(false),
  })
  .optional()
  .default({ includeCancelled: false });
export type RetryDownloadJobRequest = z.infer<typeof RetryDownloadJobSchema>;

