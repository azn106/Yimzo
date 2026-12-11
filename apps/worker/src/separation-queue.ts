import type { Queue, QueueEvents } from 'bullmq';
import type {
  AsyncSongSeparationParams,
  InstrumentalSeparationParams,
  SeparationQueuePort,
} from './download-processor.js';

const ACTIVE_OR_QUEUED_STATES = new Set([
  'waiting',
  'active',
  'delayed',
  'prioritized',
  'waiting-children',
]);

/**
 * Enqueues separation jobs on the dedicated GPU separation queue:
 * - `separate`: synchronous child job used by replacement flows (waits for result)
 * - `enqueueSongSeparation`: fire-and-forget async dual-stem job keyed deterministically
 *   as `sep-song-<songId>` so original recordings become playable immediately.
 */
export class BullMqSeparationQueue implements SeparationQueuePort {
  constructor(
    private readonly queue: Pick<Queue, 'add' | 'getJob'>,
    private readonly events: QueueEvents,
  ) {}

  async separate(params: InstrumentalSeparationParams): Promise<string | null> {
    const requestId = params.requestId?.trim();
    if (!requestId) {
      throw new Error('A stable requestId is required for separation queue jobs');
    }
    const jobId = `sep-${requestId.replace(/[^A-Za-z0-9_-]/g, '-')}`;
    const payload = { ...params };
    delete payload.signal;

    let job = await this.queue.getJob(jobId);
    if (job) {
      if (await job.getState() === 'failed') {
        try {
          await job.retry('failed');
        } catch (retryError) {
          // Another producer may have won the failed-job retry race.
          const state = await job.getState();
          const retryableStates: string[] = ['waiting', 'active', 'delayed', 'prioritized', 'completed'];
          if (!retryableStates.includes(state)) {
            throw retryError;
          }
        }
      }
    } else {
      job = await this.queue.add('separate-instrumental', payload, {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      });
    }

    const result: unknown = await job.waitUntilFinished(this.events);
    if (result === null) return null;
    if (typeof result !== 'string' || !result.trim()) {
      throw new Error('Separation worker completed without an instrumental output path');
    }
    return result;
  }

  async enqueueSongSeparation(params: AsyncSongSeparationParams): Promise<string> {
    const jobId = `sep-song-${params.songId}`;
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (ACTIVE_OR_QUEUED_STATES.has(state)) {
        return jobId;
      }
      if (typeof (existing as { remove?: () => Promise<void> }).remove === 'function') {
        await (existing as { remove: () => Promise<void> }).remove().catch(() => {});
      }
    }

    await this.queue.add(
      'separate-song-stems',
      {
        songId: params.songId,
        trackJobId: params.trackJobId ?? null,
        forceRegenerate: Boolean(params.forceRegenerate),
        requestId: params.requestId ?? jobId,
      },
      {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    );
    return jobId;
  }
}
