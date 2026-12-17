import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Check, Loader2, Mic, Music, Plus, Radio, Search } from 'lucide-react';
import LyricBadges from '../components/LyricBadges';
import { getGuestToken } from '../lib/auth';
import { searchExternalRoomTracks, type ExternalRoomTrack } from '../lib/room-song-search';

type Song = {
  id: number;
  title: string;
  artist?: string;
  album?: string | null;
  duration?: number;
  artworkUrl?: string | null;
  hasLrc?: boolean;
  hasElrc?: boolean;
};

type Session = {
  id: string;
  roomCode?: string;
  name?: string;
};

export default function KaraokeLibrary() {
  const navigate = useNavigate();
  const [songs, setSongs] = useState<Song[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [search, setSearch] = useState('');
  const [librarySearchResults, setLibrarySearchResults] = useState<Song[]>([]);
  const [externalSearchResults, setExternalSearchResults] = useState<ExternalRoomTrack[]>([]);
  const [externalSearchError, setExternalSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [addingSongId, setAddingSongId] = useState<number | null>(null);
  const [addedSongIds, setAddedSongIds] = useState<Set<number>>(new Set());
  const [addingExternalIds, setAddingExternalIds] = useState<Set<string>>(new Set());
  const [addedExternalIds, setAddedExternalIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [songsResponse, sessionsResponse] = await Promise.all([
          fetch('/api/songs?limit=500&sort=artist&order=asc', { credentials: 'include' }),
          fetch('/api/karaoke/sessions', { credentials: 'include' }),
        ]);
        if (!songsResponse.ok) throw new Error('Could not load the music library');
        if (!sessionsResponse.ok) throw new Error('Could not load active karaoke sessions');
        const [songPayload, sessionPayload] = await Promise.all([
          songsResponse.json(),
          sessionsResponse.json(),
        ]);
        if (cancelled) return;
        setSongs(Array.isArray(songPayload?.items) ? songPayload.items : []);
        const active = Array.isArray(sessionPayload?.sessions) ? sessionPayload.sessions : [];
        setSessions(active);
        setSessionId(active[0]?.id || '');
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Could not load the karaoke library');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, []);

  // Match the room's Add Songs search: query the shared catalogue and external
  // downloader independently so one source can still return results if the other fails.
  useEffect(() => {
    const trimmed = search.trim();
    if (!trimmed) {
      setLibrarySearchResults([]);
      setExternalSearchResults([]);
      setExternalSearchError(null);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsSearching(true);
    setExternalSearchError(null);
    const handler = window.setTimeout(() => {
      const guestJwt = getGuestToken(sessionId);
      const headers = guestJwt ? { Authorization: `Bearer ${guestJwt}` } : {};
      const catalogueRequest = fetch(`/api/songs?query=${encodeURIComponent(trimmed)}&limit=50`, {
        credentials: 'include',
        headers,
        signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error(`Catalogue search failed (HTTP ${response.status})`);
        const data = await response.json();
        return (Array.isArray(data) ? data : data.items || data.songs || []) as Song[];
      });
      const externalRequest = searchExternalRoomTracks(trimmed, guestJwt, controller.signal);

      Promise.allSettled([catalogueRequest, externalRequest]).then(([catalogueResult, externalResult]) => {
        if (cancelled) return;
        if (catalogueResult.status === 'fulfilled') {
          setLibrarySearchResults(catalogueResult.value);
        } else if (catalogueResult.reason?.name !== 'AbortError') {
          console.error('Failed to search catalogue songs:', catalogueResult.reason);
          setLibrarySearchResults([]);
          setError(catalogueResult.reason instanceof Error ? catalogueResult.reason.message : 'Library search failed');
        }
        if (externalResult.status === 'fulfilled') {
          setExternalSearchResults(externalResult.value);
          setExternalSearchError(null);
        } else if (externalResult.reason?.name !== 'AbortError') {
          console.error('Failed to search downloadable songs:', externalResult.reason);
          setExternalSearchResults([]);
          setExternalSearchError(externalResult.reason instanceof Error
            ? externalResult.reason.message
            : 'External download search is unavailable.');
        }
      }).finally(() => {
        if (!cancelled) setIsSearching(false);
      });
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(handler);
      controller.abort();
    };
  }, [search, sessionId]);

  const visibleLibrarySongs = useMemo(() => {
    if (search.trim()) return librarySearchResults;
    return songs;
  }, [songs, search, librarySearchResults]);

  const startSession = async () => {
    if (starting) return;
    setStarting(true);
    setError(null);
    try {
      const response = await fetch('/api/karaoke/sessions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Karaoke Room' }),
      });
      const payload = await response.json().catch(() => ({}));
      const session = payload?.session || payload?.state?.session;
      if (!response.ok || !session?.id) throw new Error(payload?.error || 'Could not start a karaoke session');
      navigate(`/rooms/${session.id}?role=host`);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Could not start a karaoke session');
    } finally {
      setStarting(false);
    }
  };

  const addToQueue = async (song: Song) => {
    if (!sessionId || addingSongId !== null) return;
    setAddingSongId(song.id);
    setError(null);
    try {
      const response = await fetch(`/api/karaoke/sessions/${sessionId}/queue`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songId: song.id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'Could not add song to the karaoke queue');
      setAddedSongIds(previous => new Set(previous).add(song.id));
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : 'Could not add song to the karaoke queue');
    } finally {
      setAddingSongId(null);
    }
  };

  const addExternalToQueue = async (track: ExternalRoomTrack) => {
    if (!sessionId) return;
    const trackId = `dl_${track.title}_${track.artist}`;
    if (addingExternalIds.has(trackId) || addedExternalIds.has(trackId)) return;
    setAddingExternalIds(previous => new Set(previous).add(trackId));
    setError(null);
    try {
      const guestJwt = getGuestToken(sessionId);
      const controllerId = (() => {
        try { return localStorage.getItem(`yimly_controller_${sessionId}`) || undefined; }
        catch { return undefined; }
      })();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (guestJwt) headers.Authorization = `Bearer ${guestJwt}`;
      const response = await fetch(`/api/karaoke/sessions/${sessionId}/queue`, {
        method: 'POST',
        credentials: 'include',
        headers,
        // This is the same on-demand download payload used by the room session.
        body: JSON.stringify({ ...track, controllerId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || `Could not download and queue song (HTTP ${response.status})`);
      setAddedExternalIds(previous => new Set(previous).add(trackId));
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : 'Could not download and queue song');
    } finally {
      setAddingExternalIds(previous => {
        const next = new Set(previous);
        next.delete(trackId);
        return next;
      });
    }
  };

  const formatDuration = (seconds?: number) => {
    if (!seconds || !Number.isFinite(seconds)) return '--:--';
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  };

  const formatExternalDuration = (seconds?: number) => {
    if (!seconds || !Number.isFinite(seconds)) return '';
    return formatDuration(seconds);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-5 md:p-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
            <Music className="h-4 w-4" /> Yimsta Library
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">Choose songs</h1>
          <p className="mt-2 max-w-xl text-sm text-zinc-400">Search your library or find songs to download and add to the karaoke queue.</p>
        </div>
        <button type="button" onClick={startSession} disabled={starting}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-[var(--accent-hover)] disabled:cursor-wait disabled:opacity-60">
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
          Start Session
        </button>
      </header>

      <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#141622] p-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <label htmlFor="karaoke-library-search" className="mb-1.5 block text-xs font-semibold text-zinc-400">Search library and external songs</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input id="karaoke-library-search" value={search} onChange={event => setSearch(event.target.value)}
              placeholder="Song, artist or album"
              className="w-full rounded-xl border border-white/10 bg-[#0D0E15] py-3 pl-10 pr-4 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-[var(--accent)]" />
          </div>
        </div>
        <div className="sm:w-64">
          <label htmlFor="karaoke-library-room" className="mb-1.5 block text-xs font-semibold text-zinc-400">Add to room</label>
          <select id="karaoke-library-room" value={sessionId} onChange={event => setSessionId(event.target.value)}
            disabled={sessions.length === 0}
            className="w-full rounded-xl border border-white/10 bg-[#0D0E15] px-3 py-3 text-sm text-white outline-none focus:border-[var(--accent)] disabled:opacity-50">
            {sessions.length === 0 && <option value="">No active rooms</option>}
            {sessions.map(session => <option key={session.id} value={session.id}>{session.name || 'Karaoke Room'}{session.roomCode ? ` • ${session.roomCode}` : ''}</option>)}
          </select>
        </div>
      </section>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}

      {sessions.length === 0 && !loading && (
        <div className="rounded-2xl border border-dashed border-white/20 bg-white/[0.03] p-6 text-center">
          <Radio className="mx-auto mb-2 h-7 w-7 text-[var(--accent)]" />
          <h2 className="font-semibold text-white">Start a session to queue songs</h2>
          <p className="mt-1 text-sm text-zinc-400">Your library is ready. Start a karaoke room, then add songs here.</p>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#11121A]">
        <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
          <h2 className="text-sm font-bold text-white">{search.trim() ? 'In Your Library' : 'Songs'}</h2>
          <span className="text-xs text-zinc-500">{visibleLibrarySongs.length} shown</span>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />Loading library…</div>
        ) : visibleLibrarySongs.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">{search.trim() ? 'No matching songs in your library.' : 'No songs are available in the library yet.'}</div>
        ) : (
          <div className="divide-y divide-white/5">
            {visibleLibrarySongs.map(song => {
              const added = addedSongIds.has(song.id);
              const adding = addingSongId === song.id;
              return (
                <div key={song.id} className="flex items-center gap-3 px-4 py-3 transition hover:bg-white/[0.03]">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#202131]">
                    {song.artworkUrl ? <img src={song.artworkUrl} alt="" className="h-full w-full object-cover" /> : <Music className="h-5 w-5 text-zinc-500" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-white">{song.title}</span>
                      <LyricBadges hasLrc={song.hasLrc} hasElrc={song.hasElrc} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">{song.artist || 'Unknown Artist'}{song.album ? ` • ${song.album}` : ''}</p>
                  </div>
                  <span className="hidden shrink-0 font-mono text-xs text-zinc-500 sm:block">{formatDuration(song.duration)}</span>
                  <button type="button" onClick={() => void addToQueue(song)} disabled={!sessionId || adding || added}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${added ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-white/15 bg-white/5 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white'}`}>
                    {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    {added ? 'Queued' : adding ? 'Adding' : 'Add'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {search.trim() && (
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#11121A]">
          <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
            <h2 className="text-sm font-bold text-white">Available for Download</h2>
            <span className="text-xs text-zinc-500">{externalSearchResults.length} found</span>
          </div>
          {externalSearchResults.length > 0 && (
            <div className="divide-y divide-white/5">
              {externalSearchResults.map(track => {
                const trackId = `dl_${track.title}_${track.artist}`;
                const adding = addingExternalIds.has(trackId);
                const added = addedExternalIds.has(trackId);
                return (
                  <div key={trackId} className="flex items-center gap-3 px-4 py-3 transition hover:bg-white/[0.03]">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#202131]">
                      {track.artworkUrl ? <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" /> : <Music className="h-5 w-5 text-zinc-500" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{track.title}</p>
                      <p className="mt-0.5 truncate text-xs text-zinc-400">{track.artist || 'Unknown Artist'}{track.album ? ` • ${track.album}` : ''}{formatExternalDuration(track.duration) ? ` • ${formatExternalDuration(track.duration)}` : ''}</p>
                    </div>
                    <span className="hidden shrink-0 rounded-md bg-white/5 px-2 py-1 text-[10px] font-semibold uppercase text-zinc-400 sm:block">{track.source}</span>
                    <button type="button" onClick={() => void addExternalToQueue(track)} disabled={!sessionId || adding || added}
                      title="Download and queue"
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${added ? 'border-pink-500/30 bg-pink-500/10 text-pink-300' : 'border-pink-500/30 bg-pink-500/10 text-pink-300 hover:bg-pink-500 hover:text-white'}`}>
                      {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {added ? 'Queued' : adding ? 'Queuing' : 'DL & Queue'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {externalSearchError && <div role="status" className="m-4 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">Download search unavailable: {externalSearchError}</div>}
          {isSearching && <div className="flex items-center justify-center gap-2 p-6 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />Searching library and external sources…</div>}
          {!isSearching && !externalSearchError && externalSearchResults.length === 0 && <div className="p-8 text-center text-sm text-zinc-500">No external matches found.</div>}
        </section>
      )}
    </div>
  );
}
