export type HeartbeatDecision =
  | { kind: 'ok'; fenceToken: number | null }
  | { kind: 'resync'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'not_found'; message: string }
  | { kind: 'unauthorized'; message: string }
  | { kind: 'transient_error'; status?: number; message: string };

export function mergeFenceToken(current: number, incoming: unknown): number {
  const safeCurrent = Number.isFinite(current) && current >= 0 ? Math.trunc(current) : 0;
  if (typeof incoming !== 'number' && typeof incoming !== 'string') {
    return safeCurrent;
  }
  const parsed = Number(incoming);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return safeCurrent;
  }
  return Math.max(safeCurrent, Math.trunc(parsed));
}

function readErrorField(body: unknown, key: 'code' | 'message' | 'error'): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const val = (body as Record<string, unknown>)[key];
  return typeof val === 'string' && val.trim().length > 0 ? val : undefined;
}

export function interpretHeartbeatHttpResponse(status: number, body: unknown): HeartbeatDecision {
  const code = readErrorField(body, 'code');
  const message = readErrorField(body, 'message') ?? readErrorField(body, 'error');

  if (status >= 200 && status < 300) {
    const rawToken =
      body && typeof body === 'object' ? (body as Record<string, unknown>).fenceToken : undefined;
    const fenceToken =
      typeof rawToken === 'number' && Number.isFinite(rawToken) && rawToken >= 0
        ? Math.trunc(rawToken)
        : null;
    return { kind: 'ok', fenceToken };
  }

  if (
    status === 410 ||
    (status === 404 && (code === 'SESSION_NOT_ACTIVE' || code === 'SESSION_CLOSED'))
  ) {
    return {
      kind: 'expired',
      message: message || 'This karaoke room has ended or expired.',
    };
  }

  if (status === 404) {
    return {
      kind: 'not_found',
      message: message || 'The requested karaoke room does not exist.',
    };
  }

  if (status === 401 || status === 403) {
    return {
      kind: 'unauthorized',
      message: message || 'Host session is no longer valid.',
    };
  }

  if (status === 409) {
    return {
      kind: 'resync',
      message: message || 'Host fence token out of sync; resyncing room state.',
    };
  }

  return {
    kind: 'transient_error',
    status,
    message: message || `Heartbeat failed with status ${status}.`,
  };
}

export async function sendHostHeartbeatRequest(params: {
  sessionId: string;
  fenceToken?: number;
  fetchImpl?: typeof fetch;
}): Promise<HeartbeatDecision> {
  const fetchFn = params.fetchImpl ?? fetch;
  const hasFence =
    typeof params.fenceToken === 'number' &&
    Number.isFinite(params.fenceToken) &&
    params.fenceToken > 0;

  try {
    const res = await fetchFn(
      `/api/karaoke/sessions/${encodeURIComponent(params.sessionId)}/heartbeat`,
      {
        method: 'POST',
        credentials: 'include',
        headers: hasFence ? { 'Content-Type': 'application/json' } : undefined,
        body: hasFence ? JSON.stringify({ fenceToken: Math.trunc(params.fenceToken!) }) : undefined,
      },
    );
    const payload = await res.json().catch(() => ({}));
    return interpretHeartbeatHttpResponse(res.status, payload);
  } catch (error) {
    return {
      kind: 'transient_error',
      message: error instanceof Error ? error.message : 'Network error during host heartbeat.',
    };
  }
}
