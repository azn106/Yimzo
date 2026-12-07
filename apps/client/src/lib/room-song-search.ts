export interface ExternalRoomTrack {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  duration?: number;
  source: 'spotify' | 'youtube';
  spotifyUrl?: string;
  youtubeUrl?: string;
  artworkUrl?: string | null;
}

interface ResolveResponse {
  tracks?: ExternalRoomTrack[];
  error?: string;
  message?: string;
}

export async function searchExternalRoomTracks(
  query: string,
  guestToken: string | null,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<ExternalRoomTrack[]> {
  const response = await request('/api/downloader/resolve', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(guestToken ? { Authorization: `Bearer ${guestToken}` } : {}),
    },
    body: JSON.stringify({ query: query.trim(), limit: 20, offset: 0 }),
    signal,
  });

  const payload = (await response.json().catch(() => ({}))) as ResolveResponse;
  if (!response.ok) {
    throw new Error(payload.message || payload.error || `External search failed (HTTP ${response.status})`);
  }
  return Array.isArray(payload.tracks) ? payload.tracks : [];
}
