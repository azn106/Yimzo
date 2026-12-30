import type { DowntifyQueueJob } from './queue.js';

export interface DowntifyQueuePrincipal {
  readonly userId: string | null;
  readonly isAdmin: boolean;
}

export interface DowntifyQueueJobAccess {
  readonly job: DowntifyQueueJob;
  /** Derived from Downtify's job_users(job), not trusted from client input. */
  readonly userIds: readonly string[];
}

/** Admins see every job; other users see only jobs they are waiting on. */
export function canSeeDowntifyQueueJob(
  principal: DowntifyQueuePrincipal,
  userIds: readonly string[],
): boolean {
  if (principal.isAdmin) return true;
  return Boolean(principal.userId && userIds.includes(principal.userId));
}

/**
 * Build the caller-visible queue in source order. Position is scoped to the
 * visible slice and counts queued/downloading jobs only, matching Downtify.
 */
export function visibleDowntifyQueue(
  principal: DowntifyQueuePrincipal,
  rows: readonly DowntifyQueueJobAccess[],
): readonly DowntifyQueueJob[] {
  let position = 0;
  const visible: DowntifyQueueJob[] = [];

  for (const row of rows) {
    if (!canSeeDowntifyQueueJob(principal, row.userIds)) continue;
    const waiting = row.job.status === 'queued' || row.job.status === 'downloading';
    if (waiting) position += 1;
    visible.push({
      ...row.job,
      position: waiting ? position : null,
      user_ids: [...row.userIds].sort(),
    });
  }

  return visible;
}
