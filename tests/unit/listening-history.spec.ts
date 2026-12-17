import { describe, expect, it, vi } from 'vitest';
import { submitListeningHistory } from '../../apps/client/src/lib/listeningHistory.ts';

const payload = { playId: 'play-1', songId: 42, title: 'Test Track', artist: 'Test Artist', durationSeconds: 30 };

describe('listening history submission', () => {
  it('clears the in-flight flag after a rejected request so playback can retry', async () => {
    const state = { recorded: false, recording: false };
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response);

    await expect(submitListeningHistory(state, payload, fetcher)).rejects.toThrow('network unavailable');
    expect(state).toEqual({ recorded: false, recording: false });

    await expect(submitListeningHistory(state, payload, fetcher)).resolves.toBeUndefined();
    expect(state).toEqual({ recorded: true, recording: false });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('treats non-2xx responses as failures and allows a later retry', async () => {
    const state = { recorded: false, recording: false };
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response);

    await expect(submitListeningHistory(state, payload, fetcher)).rejects.toThrow('503');
    expect(state).toEqual({ recorded: false, recording: false });
    await submitListeningHistory(state, payload, fetcher);
    expect(state.recorded).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not send duplicate requests while one submission is in flight', async () => {
    const state = { recorded: false, recording: false };
    let resolveRequest!: (response: Response) => void;
    const fetcher = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>((resolve) => { resolveRequest = resolve; }));

    const first = submitListeningHistory(state, payload, fetcher);
    await expect(submitListeningHistory(state, payload, fetcher)).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(state).toEqual({ recorded: false, recording: true });

    resolveRequest({ ok: true, status: 200 } as Response);
    await first;
    expect(state).toEqual({ recorded: true, recording: false });
  });
});
