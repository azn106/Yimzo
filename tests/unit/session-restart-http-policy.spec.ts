import { describe, expect, it } from 'vitest';
import { canContinueAfterSessionClose } from '../../apps/client/src/lib/session-restart';

describe('session restart close-response policy', () => {
  it('continues when the previous session closes successfully', () => {
    expect(canContinueAfterSessionClose(200, { session: { status: 'closed' } })).toBe(true);
  });

  it.each(['SESSION_NOT_FOUND', 'SESSION_NOT_ACTIVE'])(
    'continues only for a confirmed unavailable prior session (%s)',
    (code) => {
      expect(canContinueAfterSessionClose(404, { code, error: 'Session unavailable' })).toBe(true);
    },
  );

  it('does not treat arbitrary 404 responses as a closed session', () => {
    expect(canContinueAfterSessionClose(404, { code: 'ROUTE_NOT_FOUND' })).toBe(false);
  });

  it('does not ignore validation errors or arbitrary HTTP 400 responses', () => {
    expect(canContinueAfterSessionClose(400, { code: 'VALIDATION_ERROR' })).toBe(false);
    expect(canContinueAfterSessionClose(400, { error: 'Bad Request' })).toBe(false);
  });

  it('does not bypass authentication or authorization failures', () => {
    expect(canContinueAfterSessionClose(401, { code: 'UNAUTHORIZED' })).toBe(false);
    expect(canContinueAfterSessionClose(403, { code: 'FORBIDDEN_HOST_OR_ADMIN' })).toBe(false);
  });

  it('does not ignore stale fencing or other conflict responses', () => {
    expect(canContinueAfterSessionClose(409, { code: 'STALE_FENCE_TOKEN' })).toBe(false);
    expect(canContinueAfterSessionClose(409, { code: 'ROOM_COORDINATION_CONFLICT' })).toBe(false);
  });

  it('does not ignore server errors or unclassified responses', () => {
    expect(canContinueAfterSessionClose(500, { code: 'INTERNAL_SERVER_ERROR' })).toBe(false);
    expect(canContinueAfterSessionClose(503, { code: 'COORDINATION_UNAVAILABLE' })).toBe(false);
  });
});
