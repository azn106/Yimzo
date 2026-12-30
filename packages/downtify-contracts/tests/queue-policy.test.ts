import { describe, expect, it } from 'vitest';
import { canSeeDowntifyQueueJob, visibleDowntifyQueue } from '../src/queue-policy.js';

describe('Downtify queue policy', () => {
  it('limits non-admins to their own jobs and lets admins see all jobs', () => {
    expect(canSeeDowntifyQueueJob({ userId: 'u1', isAdmin: false }, ['u1', 'u2'])).toBe(true);
    expect(canSeeDowntifyQueueJob({ userId: 'u3', isAdmin: false }, ['u1', 'u2'])).toBe(false);
    expect(canSeeDowntifyQueueJob({ userId: null, isAdmin: false }, ['u1'])).toBe(false);
    expect(canSeeDowntifyQueueJob({ userId: null, isAdmin: true }, [])).toBe(true);
  });

  it('assigns positions only to visible waiting jobs and sorts waiter ids', () => {
    const rows = [
      { job: { status: 'queued', position: null, user_ids: [] }, userIds: ['u2', 'u1'] },
      { job: { status: 'done', position: null, user_ids: [] }, userIds: ['u1'] },
      { job: { status: 'downloading', position: null, user_ids: [] }, userIds: ['u2'] },
      { job: { status: 'queued', position: null, user_ids: [] }, userIds: ['u3'] },
    ] as const;

    expect(visibleDowntifyQueue({ userId: 'u1', isAdmin: false }, rows)).toEqual([
      { status: 'queued', position: 1, user_ids: ['u1', 'u2'] },
      { status: 'done', position: null, user_ids: ['u1'] },
    ]);
    expect(visibleDowntifyQueue({ userId: null, isAdmin: true }, rows).map((row) => row.position))
      .toEqual([1, null, 2, 3]);
  });
});
