export interface ListenSubmissionState {
  recorded: boolean;
  recording: boolean;
}

export type ListenHistoryFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Submit one listen at a time; failed requests remain eligible for retry. */
export async function submitListeningHistory(
  state: ListenSubmissionState,
  payload: Record<string, unknown>,
  fetcher: ListenHistoryFetcher = fetch,
): Promise<void> {
  if (state.recorded || state.recording) return;

  state.recording = true;
  try {
    const response = await fetcher('/api/stats/listens', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`Listening history request failed (${response.status})`);
    }
    state.recorded = true;
    state.recording = false;
  } catch (error) {
    state.recording = false;
    throw error;
  }
}
