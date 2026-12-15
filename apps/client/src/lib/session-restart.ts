export interface CloseSessionErrorPayload {
  error?: string;
  message?: string;
  code?: string;
}

export interface ClosePreviousSessionOutcome {
  previousSessionClosed: boolean;
}

const CONFIRMED_ALREADY_CLOSED_CODES = new Set([
  'SESSION_NOT_FOUND',
  'SESSION_NOT_ACTIVE',
  'SESSION_ALREADY_CLOSED',
  'SESSION_EXPIRED',
]);

async function safeReadJson(res: Response): Promise<CloseSessionErrorPayload> {
  const contentType = res.headers?.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return {};
  }
  try {
    const parsed = await res.json();
    return parsed && typeof parsed === 'object' ? (parsed as CloseSessionErrorPayload) : {};
  } catch {
    return {};
  }
}

function formatErrorMessage(
  status: number,
  payload: CloseSessionErrorPayload,
  fallback: string,
): string {
  return payload.error || payload.message || `${fallback} (HTTP ${status})`;
}

/**
 * Closes an existing karaoke session before starting a new one.
 * Only confirmed closed, expired, or not-found sessions may proceed to restart.
 * Authentication (401), permission (403), malformed request (400), active conflict (409),
 * unexpected server errors (5xx), and network failures stop the restart cleanly.
 */
export async function closePreviousSessionForRestart(params: {
  sessionId: string;
  headers: Record<string, string>;
  fetchFn?: typeof fetch;
}): Promise<ClosePreviousSessionOutcome> {
  const fetchImpl = params.fetchFn ?? fetch;
  const closeHeaders = {
    ...params.headers,
    'Content-Type': 'application/json',
  };

  let endRes: Response;
  try {
    endRes = await fetchImpl(`/api/karaoke/sessions/${params.sessionId}/close`, {
      method: 'POST',
      credentials: 'include',
      headers: closeHeaders,
    });
  } catch (err) {
    const detail = err instanceof Error && err.message ? `: ${err.message}` : '';
    throw new Error(`Network error while verifying previous session state${detail}`);
  }

  if (endRes.ok) {
    return { previousSessionClosed: true };
  }

  const payload = await safeReadJson(endRes);
  const code = typeof payload.code === 'string' ? payload.code.toUpperCase() : '';

  if (endRes.status === 401) {
    throw new Error(
      formatErrorMessage(401, payload, 'Your session has expired. Please sign in again'),
    );
  }

  if (endRes.status === 403) {
    throw new Error(
      formatErrorMessage(403, payload, 'You do not have permission to close this session'),
    );
  }

  if (endRes.status === 400) {
    throw new Error(
      formatErrorMessage(400, payload, 'Invalid close-session request'),
    );
  }

  if (endRes.status === 404) {
    if (!code || CONFIRMED_ALREADY_CLOSED_CODES.has(code)) {
      return { previousSessionClosed: true };
    }
    throw new Error(formatErrorMessage(404, payload, 'Unable to verify previous session'));
  }

  if (endRes.status === 409) {
    if (CONFIRMED_ALREADY_CLOSED_CODES.has(code)) {
      return { previousSessionClosed: true };
    }

    // For STALE_FENCE_TOKEN or other 409 conflicts, inspect the actual session state
    // before deciding whether the previous session is truly closed or expired.
    if (code === 'STALE_FENCE_TOKEN') {
      let stateRes: Response;
      try {
        stateRes = await fetchImpl(`/api/karaoke/sessions/${params.sessionId}/state`, {
          method: 'GET',
          credentials: 'include',
          headers: params.headers,
        });
      } catch (err) {
        const detail = err instanceof Error && err.message ? `: ${err.message}` : '';
        throw new Error(`Unable to verify room state after fence-token conflict${detail}`);
      }

      const statePayload = await safeReadJson(stateRes) as {
        state?: { session?: { status?: string } };
        session?: { status?: string };
        code?: string;
        error?: string;
        message?: string;
      };
      const stateCode = typeof statePayload.code === 'string' ? statePayload.code.toUpperCase() : '';

      if (
        stateRes.status === 404 &&
        (!stateCode || CONFIRMED_ALREADY_CLOSED_CODES.has(stateCode))
      ) {
        return { previousSessionClosed: true };
      }

      if (stateRes.ok) {
        const status = statePayload.state?.session?.status ?? statePayload.session?.status;
        if (status && status !== 'active') {
          return { previousSessionClosed: true };
        }
        throw new Error(
          'This room session is still controlled by a newer host window. Reload the room before starting a new session.',
        );
      }

      throw new Error(
        formatErrorMessage(
          stateRes.status,
          statePayload,
          'Could not verify session state after conflict',
        ),
      );
    }

    throw new Error(
      formatErrorMessage(409, payload, 'Session state conflict prevented starting a new session'),
    );
  }

  throw new Error(
    formatErrorMessage(
      endRes.status,
      payload,
      'Failed to close previous session cleanly',
    ),
  );
}
