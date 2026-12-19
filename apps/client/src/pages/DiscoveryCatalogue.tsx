import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Disc3, Download, Heart, ListPlus, Loader2, MoreVertical, Music2, Play, RefreshCw, Search, Sparkles, Users, ImagePlus, Save, X } from 'lucide-react';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import { usePlayback } from '../context/PlaybackContext';
import type { DiscoveryItemDto } from '../types/catalogue';

export type CatalogueTrack = DiscoveryItemDto & { duration?: number; previewUrl?: string | null; hasLrc?: boolean; hasElrc?: boolean };
type DiscoveryHome = {
  trendingTracks: CatalogueTrack[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  recentlyAdded: Array<{ id: number; title: string; artist: string; album?: string | null; artworkUrl?: string | null; duration?: number | null }>;
  providerWarnings: string[];
  cachedAt?: string;
};
type SearchResults = {
  catalogueSongs: CatalogueTrack[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  cataloguePlaylists: DiscoveryItemDto[];
  providerWarnings: string[];
};
type CatalogueFilter = 'all' | 'song' | 'album' | 'artist' | 'playlist';

const FILTERS: Array<{ value: CatalogueFilter; label: string }> = [
  { value: 'all', label: 'All results' }, { value: 'song', label: 'Songs' },
  { value: 'album', label: 'Albums' }, { value: 'artist', label: 'Artists' },
  { value: 'playlist', label: 'Playlists' },
];

function formatDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function isDiscoveryItem(value: unknown): value is DiscoveryItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<DiscoveryItemDto>;
  return typeof item.id === 'string' && typeof item.title === 'string' &&
    typeof item.type === 'string' && typeof item.provider === 'string';
}

function availability(item: DiscoveryItemDto): { label: string; className: string; detail: string } {
  switch (item.state) {
    case 'ready_for_playback':
    case 'available_locally':
      return { label: 'Available on server', className: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300', detail: 'A matching local item is present on this Yimzo server.' };
    case 'processing':
      return { label: 'Processing', className: 'border-amber-300/25 bg-amber-300/10 text-amber-200', detail: 'This item is being processed on the server.' };
    case 'download_queued':
      return { label: 'Queued', className: 'border-amber-300/25 bg-amber-300/10 text-amber-200', detail: 'A download is queued on the server.' };
    case 'downloading':
      return { label: 'Downloading', className: 'border-sky-300/25 bg-sky-300/10 text-sky-200', detail: 'The server is downloading this item.' };
    case 'download_failed':
      return { label: 'Download failed', className: 'border-rose-300/25 bg-rose-300/10 text-rose-200', detail: item.downloadError || 'The latest download attempt failed.' };
    case 'added_to_library':
      return { label: 'In library · audio unverified', className: 'border-violet-300/25 bg-violet-300/10 text-violet-200', detail: 'This catalogue item is saved, but usable local audio has not been confirmed.' };
    default:
      return { label: 'Not on server', className: 'border-white/10 bg-white/[0.04] text-zinc-400', detail: 'Found in the external catalogue; no matching local audio is confirmed.' };
  }
}

function AvailabilityBadge({ item, compact = false }: { item: DiscoveryItemDto; compact?: boolean }) {
  const status = availability(item);
  return (
    <span title={status.detail} className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${compact ? 'text-[9px]' : 'text-[10px]'} ${status.className}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{status.label}</span>
    </span>
  );
}

export function ItemGrid({ items, kind }: { items: DiscoveryItemDto[]; kind: 'song' | 'album' | 'artist' | 'playlist' }) {
  if (!items.length) return <p className="py-5 text-sm text-zinc-500">Nothing to show yet.</p>;
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {items.map((item) => (
        <article key={item.id} className="group min-w-0 rounded-2xl border border-white/[0.06] bg-[#121419] p-3 transition duration-200 hover:-translate-y-0.5 hover:border-white/[0.14] hover:bg-[#171a20]">
          <div className={kind === 'artist' ? 'mx-auto aspect-square w-full max-w-[220px] overflow-hidden rounded-full' : 'aspect-square overflow-hidden rounded-xl'}>
            <SafeArtwork src={item.artworkUrl} alt={item.title} kind={kind} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.025]" iconClassName="h-10 w-10 text-zinc-600" />
          </div>
          <div className="mt-3 min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-100" title={item.title}>{item.title}</p>
            <p className="mt-1 truncate text-xs text-zinc-500" title={item.subtitle}>{item.subtitle || item.artist || item.provider}</p>
            <div className="mt-2"><AvailabilityBadge item={item} compact /></div>
            <div className="mt-3 flex items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
              <button type="button" disabled title="Playback will be connected in the next integration phase" aria-label={"Play " + item.title} className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.035] text-[10px] font-semibold text-zinc-400 opacity-75"><Play className="h-3 w-3" />Play</button>
              <button type="button" disabled title="Downloads will be connected in the next integration phase" aria-label={"Download " + item.title} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-zinc-400 opacity-75"><Download className="h-3.5 w-3.5" /></button>
              <button type="button" disabled title="Playlist actions will be connected in the next integration phase" aria-label={"Add " + item.title + " to playlist"} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-zinc-400 opacity-75"><ListPlus className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export function TrackList({ tracks }: { tracks: CatalogueTrack[] }) {
  const { playSong } = usePlayback();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [states, setStates] = useState<Record<string, CatalogueTrack['state']>>({});
  const [entryIds, setEntryIds] = useState<Record<string, number | null>>({});
  const [jobIds, setJobIds] = useState<Record<string, string>>({});
  const [localSongIds, setLocalSongIds] = useState<Record<string, number | null>>({});
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [playlists, setPlaylists] = useState<Array<{ id: number; name: string }>>([]);
  const [playlistChooserId, setPlaylistChooserId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [isAdmin, setIsAdmin] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [metadataDraft, setMetadataDraft] = useState({ title: '', artist: '', album: '', genre: '', year: '', isrc: '' });
  const [replacementTrackId, setReplacementTrackId] = useState<string | null>(null);
  const [replacementUrl, setReplacementUrl] = useState('');
  const [replacementReseparate, setReplacementReseparate] = useState(true);
  const [replacementRefetchLyrics, setReplacementRefetchLyrics] = useState(false);
  const [replacementJobs, setReplacementJobs] = useState<Record<string, { jobId: string; type: string; status: string; progress: number; message: string; error?: string }>>({});
  const getState = (track: CatalogueTrack) => states[track.id] ?? track.state;

  const request = async (url: string, init?: RequestInit) => {
    const response = await fetch(url, { credentials: 'include', ...init });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
    return payload;
  };

  useEffect(() => {
    let active = true;
    void fetch('/api/auth/me', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(async (response) => response.ok ? response.json().catch(() => ({})) : null)
      .then((payload) => { if (active) setIsAdmin(payload?.user?.role === 'admin'); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch('/api/favorites/external', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) return null;
        const payload = await response.json().catch(() => ({}));
        return Array.isArray(payload?.favorites) ? payload.favorites : [];
      })
      .then((items) => {
        if (!active || !items) return;
        const next: Record<string, boolean> = {};
        for (const item of items) {
          if (item?.provider && item?.externalId) next[`${item.provider}:${item.externalId}`] = true;
        }
        setFavorites(next);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch('/api/playlists', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) return [];
        const payload = await response.json().catch(() => ({}));
        return Array.isArray(payload?.playlists) ? payload.playlists : [];
      })
      .then((items) => {
        if (active) setPlaylists(items.filter((item: any) => Number.isSafeInteger(Number(item?.id)) && typeof item?.name === 'string').map((item: any) => ({ id: Number(item.id), name: item.name })));
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const runAdminSongAction = async (track: CatalogueTrack, action: 'separate' | 'artwork') => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    if (!songId || !isAdmin) return;
    setBusyIds((value) => ({ ...value, [track.id]: action }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    setMessages((value) => ({ ...value, [track.id]: '' }));
    try {
      const payload = await request(
        action === 'separate' ? `/api/songs/${songId}/separate` : `/api/songs/${songId}/artwork/refetch`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
      );
      if (action === 'separate') {
        if (!payload?.queued && !payload?.jobId) throw new Error('Stem generation was not queued.');
        setMessages((value) => ({ ...value, [track.id]: 'Instrumental and vocal generation queued.' }));
      } else {
        setMessages((value) => ({ ...value, [track.id]: payload?.status === 'saved' ? 'Artwork refreshed.' : 'No verified artwork match was found.' }));
      }
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'The song action failed.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const monitorReplacement = async (track: CatalogueTrack, jobId: string, type: string) => {
    const terminal = new Set(['ready', 'completed', 'failed', 'cancelled']);
    for (let attempt = 0; attempt < 180; attempt += 1) {
      try {
        const payload = await request(`/api/replacement-jobs/${encodeURIComponent(jobId)}`);
        const job = payload?.job ?? {};
        const status = String(job.status ?? 'queued').toLowerCase();
        setReplacementJobs((value) => ({
          ...value,
          [track.id]: {
            jobId,
            type,
            status,
            progress: Math.max(0, Math.min(100, Number(job.progress ?? 0) || 0)),
            message: String(job.message ?? ''),
            error: job.error ? String(job.error) : undefined,
          },
        }));
        if (terminal.has(status)) {
          if (status === 'ready' || status === 'completed') {
            setMessages((value) => ({ ...value, [track.id]: type === 'replace_audio' ? 'Original audio replaced successfully.' : 'Instrumental audio replaced successfully.' }));
          } else if (status === 'failed') {
            setErrors((value) => ({ ...value, [track.id]: String(job.error ?? 'Audio replacement failed.') }));
          } else {
            setMessages((value) => ({ ...value, [track.id]: 'Audio replacement was cancelled.' }));
          }
          return;
        }
      } catch (error) {
        setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Could not refresh replacement status.' }));
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
    }
    setMessages((value) => ({ ...value, [track.id]: 'Replacement is still running. You can check its progress here later.' }));
  };

  const startReplacement = async (track: CatalogueTrack, type: 'replace_audio' | 'replace_instrumental') => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    if (!songId || !isAdmin) return;
    if (type === 'replace_audio' && !replacementUrl.trim()) {
      setErrors((value) => ({ ...value, [track.id]: 'Enter a YouTube URL before replacing the original audio.' }));
      return;
    }
    setBusyIds((value) => ({ ...value, [track.id]: 'replacement' }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    setMessages((value) => ({ ...value, [track.id]: '' }));
    try {
      const endpoint = type === 'replace_audio'
        ? `/api/songs/${songId}/replace-audio`
        : `/api/songs/${songId}/replace-instrumental`;
      const body = type === 'replace_audio'
        ? { youtubeUrl: replacementUrl.trim(), reSeparateInstrumental: replacementReseparate, refetchLyrics: replacementRefetchLyrics }
        : { refetchLyrics: replacementRefetchLyrics };
      const payload = await request(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const jobId = String(payload?.job?.id ?? '');
      if (!jobId) throw new Error('The replacement service did not return a job ID.');
      setReplacementJobs((value) => ({
        ...value,
        [track.id]: {
          jobId,
          type,
          status: String(payload?.job?.status ?? 'queued'),
          progress: Number(payload?.job?.progress ?? 0) || 0,
          message: String(payload?.job?.message ?? 'Replacement queued.'),
        },
      }));
      setMessages((value) => ({ ...value, [track.id]: type === 'replace_audio' ? 'Original audio replacement queued.' : 'Instrumental replacement queued.' }));
      setReplacementUrl('');
      void monitorReplacement(track, jobId, type);
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Could not queue audio replacement.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const cancelReplacement = async (track: CatalogueTrack) => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    const job = replacementJobs[track.id];
    if (!songId || !job?.jobId || !isAdmin) return;
    setBusyIds((value) => ({ ...value, [track.id]: 'cancel-replacement' }));
    try {
      await request(`/api/songs/${songId}/replacement-jobs/${encodeURIComponent(job.jobId)}`, { method: 'DELETE' });
      setReplacementJobs((value) => ({ ...value, [track.id]: { ...job, status: 'cancelling', message: 'Cancellation requested.' } }));
      setMessages((value) => ({ ...value, [track.id]: 'Cancellation requested.' }));
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Could not cancel replacement.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const openMetadataEditor = (track: CatalogueTrack) => {
    const metadata = track as CatalogueTrack & { genre?: string | null; year?: number | null; isrc?: string | null };
    setMetadataDraft({
      title: track.title || '',
      artist: track.artist || track.subtitle || '',
      album: track.album || '',
      genre: metadata.genre || '',
      year: metadata.year ? String(metadata.year) : track.releaseYear ? String(track.releaseYear) : '',
      isrc: metadata.isrc || '',
    });
    setEditingTrackId(track.id);
  };

  const saveMetadata = async (track: CatalogueTrack) => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    if (!songId || !isAdmin) return;
    setBusyIds((value) => ({ ...value, [track.id]: 'metadata' }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    setMessages((value) => ({ ...value, [track.id]: '' }));
    try {
      const year = metadataDraft.year.trim() ? Number(metadataDraft.year) : null;
      if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) {
        throw new Error('Year must be a whole number between 1900 and 2100.');
      }
      await request(`/api/songs/${songId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: metadataDraft.title.trim(),
          artist: metadataDraft.artist.trim(),
          album: metadataDraft.album.trim() || null,
          genre: metadataDraft.genre.trim() || null,
          year,
          isrc: metadataDraft.isrc.trim() || null,
          writeTags: true,
        }),
      });
      setMessages((value) => ({ ...value, [track.id]: 'Song metadata saved and audio tags synced.' }));
      setEditingTrackId(null);
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Metadata could not be saved.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const uploadArtwork = async (track: CatalogueTrack, file?: File) => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    if (!songId || !isAdmin || !file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrors((value) => ({ ...value, [track.id]: 'Choose a JPEG, PNG, or WebP image.' }));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrors((value) => ({ ...value, [track.id]: 'Artwork must be 5 MB or smaller.' }));
      return;
    }
    setBusyIds((value) => ({ ...value, [track.id]: 'artwork-upload' }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    setMessages((value) => ({ ...value, [track.id]: '' }));
    try {
      const form = new FormData();
      form.append('file', file);
      await request(`/api/songs/${songId}/artwork`, { method: 'POST', body: form });
      setMessages((value) => ({ ...value, [track.id]: 'Artwork uploaded successfully.' }));
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Artwork upload failed.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const fetchLyrics = async (track: CatalogueTrack) => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    if (!songId) return;
    setBusyIds((value) => ({ ...value, [track.id]: 'lyrics' }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    setMessages((value) => ({ ...value, [track.id]: '' }));
    try {
      const payload = await request(`/api/songs/${songId}/lyrics/fetch`, { method: 'POST' });
      if (!payload?.success) throw new Error(payload?.message || 'No matching lyrics were found.');
      setMessages((value) => ({ ...value, [track.id]: 'Lyrics updated successfully.' }));
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Lyrics could not be fetched.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const addToPlaylist = async (track: CatalogueTrack, playlistId: number) => {
    const songId = localSongIds[track.id] ?? track.localSongId;
    if (!songId) {
      setErrors((value) => ({ ...value, [track.id]: 'Download this song before adding it to a local playlist.' }));
      return;
    }
    setBusyIds((value) => ({ ...value, [track.id]: 'playlist' }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    try {
      await request(`/api/playlists/${playlistId}/songs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songIds: [songId] }),
      });
      setPlaylistChooserId(null);
      setOpenMenuId(null);
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Could not add this song to the playlist.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  const saveToLibrary = async (track: CatalogueTrack, downloadJobId?: string) => {
    const payload = await request('/api/library/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entryType: 'song',
        provider: track.provider,
        externalId: track.externalId,
        title: track.title,
        artist: track.artist || track.subtitle || '',
        album: track.album ?? null,
        artworkUrl: track.artworkUrl ?? null,
        duration: Math.max(0, Math.round(track.duration ?? 0)),
        isrc: track.isrc ?? null,
        versionTag: track.versionTag ?? null,
        releaseYear: track.releaseYear ?? null,
        externalUrl: track.externalUrl ?? null,
        downloadJobId: downloadJobId ?? track.downloadJobId ?? null,
      }),
    });
    const id = Number(payload?.entry?.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Yimzo did not return the saved library entry.');
    setEntryIds((value) => ({ ...value, [track.id]: id }));
    return id;
  };

  const monitorJob = async (track: CatalogueTrack, jobId: string) => {
    try {
      for (let attempt = 0; attempt < 180; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const payload = await request(`/api/downloader/jobs/${encodeURIComponent(jobId)}`);
        const status = String(payload?.status ?? payload?.job?.status ?? '').toLowerCase();
        if (status === 'completed' || status === 'ready') {
          const library = await request('/api/library/entries');
          const entries = Array.isArray(library?.entries) ? library.entries : [];
          const match = entries.find((entry: any) =>
            entry?.provider === track.provider &&
            String(entry?.externalId) === String(track.externalId),
          );
          const localId = Number(match?.localSong?.id ?? match?.songId);
          if (Number.isSafeInteger(localId) && localId > 0) {
            setLocalSongIds((value) => ({ ...value, [track.id]: localId }));
            setStates((value) => ({ ...value, [track.id]: 'ready_for_playback' }));
          } else {
            setStates((value) => ({ ...value, [track.id]: (localSongIds[track.id] ?? track.localSongId) ? 'ready_for_playback' : 'added_to_library' }));
            setErrors((value) => ({ ...value, [track.id]: 'Download finished, but Yimzo has not linked a playable local song yet. Refresh the catalogue shortly.' }));
          }
          return;
        }
        if (status === 'failed' || status === 'cancelled') {
          setStates((value) => ({ ...value, [track.id]: 'download_failed' }));
          const message = payload?.errorMessage ?? payload?.job?.error ?? 'The download did not complete.';
          setErrors((value) => ({ ...value, [track.id]: String(message) }));
          return;
        }
        if (status === 'downloading') setStates((value) => ({ ...value, [track.id]: 'downloading' }));
        else if (status === 'processing') setStates((value) => ({ ...value, [track.id]: 'processing' }));
        else setStates((value) => ({ ...value, [track.id]: 'download_queued' }));
      }
      setErrors((value) => ({ ...value, [track.id]: 'Download is still running. Check the Downloads page for live progress.' }));
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'Could not refresh download status.' }));
    }
  };

  const runAction = async (track: CatalogueTrack, action: 'save' | 'remove' | 'download' | 'retry' | 'favorite') => {
    setBusyIds((value) => ({ ...value, [track.id]: action }));
    setErrors((value) => ({ ...value, [track.id]: '' }));
    try {
      if (action === 'favorite') {
        const key = `${track.provider}:${track.externalId}`;
        if (favorites[key]) {
          await request(`/api/favorites/external/${encodeURIComponent(track.provider)}/${encodeURIComponent(track.externalId)}`, { method: 'DELETE' });
          setFavorites((value) => ({ ...value, [key]: false }));
        } else {
          await request('/api/favorites/external', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider: track.provider,
              externalId: track.externalId,
              title: track.title,
              artist: track.artist || track.subtitle || '',
              album: track.album ?? null,
              artworkUrl: track.artworkUrl ?? null,
              duration: Math.max(0, Math.round(track.duration ?? 0)),
              externalUrl: track.externalUrl ?? null,
            }),
          });
          setFavorites((value) => ({ ...value, [key]: true }));
        }
      } else if (action === 'save') {
        await saveToLibrary(track);
        setStates((value) => ({ ...value, [track.id]: 'added_to_library' }));
      } else if (action === 'remove') {
        const id = track.libraryEntryId ?? entryIds[track.id];
        if (!id) throw new Error('Could not identify the saved entry. Refresh the catalogue and try again.');
        await request(`/api/library/entries/${id}`, { method: 'DELETE' });
        setEntryIds((value) => ({ ...value, [track.id]: null }));
        setStates((value) => ({ ...value, [track.id]: (localSongIds[track.id] ?? track.localSongId) ? 'ready_for_playback' : 'catalogue_only' }));
      } else if (action === 'retry') {
        const retryJobId = jobIds[track.id] ?? track.downloadJobId;
        if (!retryJobId) throw new Error('No previous download job is linked to this song. Start a new download instead.');
        await request(`/api/downloader/jobs/${encodeURIComponent(retryJobId)}/retry`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        setStates((value) => ({ ...value, [track.id]: 'download_queued' }));
        void monitorJob(track, retryJobId);
      } else {
        const query = `${track.title} ${track.artist || track.subtitle || ''}`.trim();
        const payload = await request('/api/downloader/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urlOrQuery: query }),
        });
        const jobId = payload?.job?.id ?? payload?.jobId;
        if (!jobId) throw new Error('The download service did not return a job ID.');
        await saveToLibrary(track, String(jobId));
        setJobIds((value) => ({ ...value, [track.id]: String(jobId) }));
        setStates((value) => ({ ...value, [track.id]: 'download_queued' }));
        void monitorJob(track, String(jobId));
      }
    } catch (error) {
      setErrors((value) => ({ ...value, [track.id]: error instanceof Error ? error.message : 'The action failed.' }));
    } finally {
      setBusyIds((value) => { const next = { ...value }; delete next[track.id]; return next; });
    }
  };

  if (!tracks.length) return <p className="py-5 text-sm text-zinc-500">No tracks available.</p>;
  return (
    <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#121419]">
      {tracks.map((track, index) => {
        const state = getState(track);
        const isAvailable = state === 'available_locally' || state === 'ready_for_playback';
        const isBusy = state === 'download_queued' || state === 'downloading' || state === 'processing';
        const busy = Boolean(busyIds[track.id]);
        const primaryLabel = isAvailable ? 'Play' : state === 'download_failed' ? 'Retry Download' : state === 'download_queued' ? 'Queued' : state === 'downloading' ? 'Downloading' : state === 'processing' ? 'Processing' : 'Download';
        const saved = track.inLibrary || track.libraryEntryId != null || entryIds[track.id] != null || state === 'added_to_library';
        const localSongId = localSongIds[track.id] ?? track.localSongId;
        return (
          <div key={track.id} className="flex min-w-0 items-center gap-3 px-3 py-3 transition-colors hover:bg-white/[0.025] sm:px-4">
            <span className="w-5 shrink-0 text-center text-xs tabular-nums text-zinc-600">{index + 1}</span>
            <SafeArtwork src={track.artworkUrl} alt={track.title} kind="song" className="h-11 w-11 shrink-0 rounded-lg" iconClassName="h-5 w-5 text-zinc-600" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-zinc-100">{track.title}</p>
              <p className="mt-0.5 truncate text-xs text-zinc-500">{track.artist || track.subtitle}{track.album ? ` · ${track.album}` : ''}</p>
              {errors[track.id] && <p role="alert" className="mt-1 truncate text-[10px] text-rose-300">{errors[track.id]}</p>}
              {messages[track.id] && <p role="status" className="mt-1 truncate text-[10px] text-emerald-300">{messages[track.id]}</p>}
            </div>
            <span className="hidden shrink-0 text-xs text-zinc-600 sm:block">{formatDuration(track.duration)}</span>
            <div className="hidden sm:block"><AvailabilityBadge item={{ ...track, state }} compact /></div>
            <div className="relative flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={busy || isBusy || (isAvailable && !localSongId)}
                onClick={() => isAvailable && localSongId
                  ? playSong({ id: localSongId, title: track.title, artist: track.artist || track.subtitle || '', album: track.album ?? undefined, duration: track.duration ?? 0 })
                  : void runAction(track, state === 'download_failed' ? 'retry' : 'download')}
                title={isAvailable ? (localSongId ? 'Play from Yimzo library' : 'Local song match is unavailable') : isBusy ? primaryLabel : primaryLabel}
                aria-label={`${primaryLabel} ${track.title}`}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold ${isAvailable ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300' : isBusy ? 'border-amber-300/20 bg-amber-300/10 text-amber-200' : 'border-[var(--yimzo-accent)]/25 bg-[var(--yimzo-accent)]/10 text-[var(--yimzo-accent)]'} disabled:cursor-not-allowed disabled:opacity-75`}
              >
                {busy || isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isAvailable ? <Play className="h-3.5 w-3.5" /> : state === 'download_failed' ? <RefreshCw className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{busy ? 'Starting…' : primaryLabel}</span>
              </button>
              <button type="button" onClick={() => setOpenMenuId(openMenuId === track.id ? null : track.id)} aria-label={`More options for ${track.title}`} aria-expanded={openMenuId === track.id} title="More options" className="grid h-8 w-8 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-zinc-300 transition hover:bg-white/[0.09] hover:text-white">
                <MoreVertical className="h-4 w-4" />
              </button>
              {openMenuId === track.id && (
                <div className="absolute right-0 top-10 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-white/10 bg-[#1a1d24] p-3 shadow-2xl">
                  <p className="text-xs font-semibold text-white">Manage song</p>
                  <p className="mt-2 text-[11px] text-zinc-400">Source: <span className="text-zinc-200">{track.provider}</span></p>
                  <p className="mt-1 text-[11px] text-zinc-400">Server: <span className="text-zinc-200">{availability({ ...track, state }).label}</span></p>
                  {track.matchConfidence != null && <p className="mt-1 text-[11px] text-zinc-400">Match confidence: <span className="text-zinc-200">{Math.round(track.matchConfidence)}%</span></p>}
                  {track.downloadError && <p className="mt-2 text-[11px] text-rose-300">{track.downloadError}</p>}
                  <div className="mt-3 space-y-1 border-t border-white/[0.07] pt-2">
                    <button type="button" disabled={busy} onClick={() => void runAction(track, 'favorite')} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">
                      <Heart className={`h-3.5 w-3.5 ${favorites[`${track.provider}:${track.externalId}`] ? 'fill-rose-400 text-rose-400' : 'text-zinc-400'}`} />
                      {favorites[`${track.provider}:${track.externalId}`] ? 'Remove from favourites' : 'Add to favourites'}
                    </button>
                    {!saved ? (
                      <button type="button" disabled={busy} onClick={() => void runAction(track, 'save')} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">Add to Yimzo library</button>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => void runAction(track, 'remove')} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-rose-300 hover:bg-white/[0.06] disabled:opacity-50">Remove from my library</button>
                    )}
                    {isAdmin && localSongId && (
                      <>
                        <button type="button" disabled={busy} onClick={() => openMetadataEditor(track)} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">Edit metadata</button>
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.06]">
                          <ImagePlus className="h-3.5 w-3.5 text-zinc-400" /> Upload artwork
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="sr-only"
                            disabled={busy}
                            onChange={(event) => {
                              const file = event.currentTarget.files?.[0];
                              event.currentTarget.value = '';
                              if (file) void uploadArtwork(track, file);
                            }}
                          />
                        </label>
                        {editingTrackId === track.id && (
                          <div className="mt-2 space-y-2 rounded-lg border border-white/[0.08] bg-black/20 p-2">
                            <div className="flex items-center justify-between">
                              <p className="text-[11px] font-semibold text-white">Edit song metadata</p>
                              <button type="button" aria-label="Close metadata editor" onClick={() => setEditingTrackId(null)} className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
                            </div>
                            {([
                              ['title', 'Title'],
                              ['artist', 'Artist'],
                              ['album', 'Album'],
                              ['genre', 'Genre'],
                              ['year', 'Year'],
                              ['isrc', 'ISRC'],
                            ] as const).map(([key, label]) => (
                              <label key={key} className="block space-y-1">
                                <span className="text-[10px] text-zinc-400">{label}</span>
                                <input
                                  value={metadataDraft[key]}
                                  onChange={(event) => setMetadataDraft((value) => ({ ...value, [key]: event.target.value }))}
                                  className="h-8 w-full rounded-md border border-white/10 bg-[#101217] px-2 text-xs text-white outline-none focus:border-[var(--yimzo-accent)]"
                                />
                              </label>
                            ))}
                            <button type="button" disabled={busy || !metadataDraft.title.trim() || !metadataDraft.artist.trim()} onClick={() => void saveMetadata(track)} className="flex w-full items-center justify-center gap-2 rounded-md bg-[var(--yimzo-accent)] px-2 py-2 text-xs font-semibold text-black disabled:opacity-50">
                              {busyIds[track.id] === 'metadata' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save metadata
                            </button>
                          </div>
                        )}
                      </>
                    )}
                    {(localSongIds[track.id] ?? track.localSongId) && (
                      <>
                        {isAdmin && <button type="button" disabled={busy} onClick={() => void runAdminSongAction(track, 'separate')} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">Generate instrumental + vocal</button>}
                        {isAdmin && <button type="button" disabled={busy} onClick={() => { setReplacementTrackId(replacementTrackId === track.id ? null : track.id); setReplacementUrl(''); }} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">Replace original audio…</button>}
                        {isAdmin && <button type="button" disabled={busy} onClick={() => void startReplacement(track, 'replace_instrumental')} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">Replace instrumental audio</button>}
                        {replacementTrackId === track.id && isAdmin && (
                          <div className="mt-2 space-y-2 rounded-lg border border-white/[0.08] bg-black/20 p-2">
                            <div className="flex items-center justify-between">
                              <p className="text-[11px] font-semibold text-white">Replace original audio</p>
                              <button type="button" aria-label="Close audio replacement form" onClick={() => setReplacementTrackId(null)} className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
                            </div>
                            <label className="block space-y-1">
                              <span className="text-[10px] text-zinc-400">YouTube URL</span>
                              <input value={replacementUrl} onChange={(event) => setReplacementUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=…" className="h-9 w-full rounded-md border border-white/10 bg-[#101217] px-2 text-xs text-white outline-none focus:border-[var(--yimzo-accent)]" />
                            </label>
                            <label className="flex items-center gap-2 text-[11px] text-zinc-300">
                              <input type="checkbox" checked={replacementReseparate} onChange={(event) => setReplacementReseparate(event.target.checked)} className="accent-[var(--yimzo-accent)]" />
                              Regenerate instrumental and vocal versions
                            </label>
                            <label className="flex items-center gap-2 text-[11px] text-zinc-300">
                              <input type="checkbox" checked={replacementRefetchLyrics} onChange={(event) => setReplacementRefetchLyrics(event.target.checked)} className="accent-[var(--yimzo-accent)]" />
                              Refetch lyrics
                            </label>
                            <button type="button" disabled={busy || !replacementUrl.trim()} onClick={() => void startReplacement(track, 'replace_audio')} className="flex w-full items-center justify-center gap-2 rounded-md bg-[var(--yimzo-accent)] px-2 py-2 text-xs font-semibold text-black disabled:opacity-50">
                              {busyIds[track.id] === 'replacement' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Queue replacement
                            </button>
                          </div>
                        )}
                        {replacementJobs[track.id] && (
                          <div className="mt-2 space-y-1 rounded-lg border border-white/[0.08] bg-black/20 p-2">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-semibold text-white">{replacementJobs[track.id].type === 'replace_audio' ? 'Original audio' : 'Instrumental'} · {replacementJobs[track.id].status}</p>
                              <span className="text-[10px] tabular-nums text-zinc-400">{replacementJobs[track.id].progress}%</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[var(--yimzo-accent)] transition-all" style={{ width: `${replacementJobs[track.id].progress}%` }} /></div>
                            {replacementJobs[track.id].message && <p className="text-[10px] text-zinc-400">{replacementJobs[track.id].message}</p>}
                            {replacementJobs[track.id].error && <p className="text-[10px] text-rose-300">{replacementJobs[track.id].error}</p>}
                            {!['ready', 'completed', 'failed', 'cancelled'].includes(replacementJobs[track.id].status) && <button type="button" disabled={busy} onClick={() => void cancelReplacement(track)} className="w-full rounded-md px-2 py-1.5 text-left text-[11px] font-medium text-rose-300 hover:bg-white/[0.06] disabled:opacity-50">Cancel replacement</button>}
                          </div>
                        )}
                        {isAdmin && <button type="button" disabled={busy} onClick={() => void runAdminSongAction(track, 'artwork')} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">Refresh artwork</button>}
                        <button type="button" disabled={busy} onClick={() => void fetchLyrics(track)} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50">
                          {track.hasLrc || track.hasElrc ? 'Refresh lyrics' : 'Fetch lyrics'}
                          <span className="ml-2 text-[10px] text-zinc-500">{track.hasLrc ? 'LRC' : ''}{track.hasLrc && track.hasElrc ? ' · ' : ''}{track.hasElrc ? 'eLRC' : ''}</span>
                        </button>
                        <button type="button" onClick={() => setPlaylistChooserId(playlistChooserId === track.id ? null : track.id)} className="w-full rounded-lg px-2 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06]">Add to playlist</button>
                        {playlistChooserId === track.id && (
                          <div className="max-h-40 overflow-y-auto rounded-lg border border-white/[0.07] bg-black/20 p-1">
                            {playlists.length ? playlists.map((playlist) => (
                              <button key={playlist.id} type="button" disabled={busy} onClick={() => void addToPlaylist(track, playlist.id)} className="w-full truncate rounded-md px-2 py-2 text-left text-[11px] text-zinc-300 hover:bg-white/[0.07] disabled:opacity-50">{playlist.name}</button>
                            )) : <p className="px-2 py-2 text-[11px] text-zinc-500">No playlists available.</p>}
                          </div>
                        )}
                      </>
                    )}
                    {track.externalUrl && <a href={track.externalUrl} target="_blank" rel="noreferrer" className="block rounded-lg px-2 py-2 text-xs font-medium text-[var(--yimzo-accent)] hover:bg-white/[0.06]">Open provider page</a>}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CatalogueSkeleton() {
  return (
    <div className="space-y-8" aria-label="Loading external catalogue" aria-live="polite">
      <section className="space-y-3"><div className="h-5 w-40 animate-pulse rounded bg-white/[0.07]" /><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="space-y-3 rounded-2xl border border-white/[0.04] p-3"><div className="aspect-square animate-pulse rounded-xl bg-white/[0.06]" /><div className="h-3 w-4/5 animate-pulse rounded bg-white/[0.06]" /><div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.04]" /><div className="h-5 w-28 animate-pulse rounded-full bg-white/[0.05]" /></div>)}</div></section>
      <section className="space-y-3"><div className="h-5 w-36 animate-pulse rounded bg-white/[0.07]" />{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-[66px] animate-pulse rounded-xl bg-white/[0.05]" />)}</section>
    </div>
  );
}

export default function DiscoveryCatalogue() {
  const [home, setHome] = useState<DiscoveryHome | null>(null);
  const [recommendedArtists, setRecommendedArtists] = useState<DiscoveryItemDto[]>([]);
  const [recommendedAlbums, setRecommendedAlbums] = useState<DiscoveryItemDto[]>([]);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState('');
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('search') || '');
  const autoSearchRef = useRef('');
  const [filter, setFilter] = useState<CatalogueFilter>('all');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [lastSearch, setLastSearch] = useState('');

  const loadHome = useCallback(async (signal?: AbortSignal) => {
    setHomeLoading(true); setHomeError('');
    try {
      const [response, artistsResponse, albumsResponse] = await Promise.all([
        fetch('/api/discovery/home', { credentials: 'include', headers: { Accept: 'application/json' }, signal }),
        fetch('/api/discovery/recommended-artists?limit=36', { credentials: 'include', headers: { Accept: 'application/json' }, signal }).catch(() => null),
        fetch('/api/discovery/recommended-albums?limit=24', { credentials: 'include', headers: { Accept: 'application/json' }, signal }).catch(() => null),
      ]);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Catalogue request failed (HTTP ${response.status})`);
      const artistsPayload = artistsResponse?.ok ? await artistsResponse.json().catch(() => ({})) : {};
      const albumsPayload = albumsResponse?.ok ? await albumsResponse.json().catch(() => ({})) : {};
      if (!signal?.aborted) {
        setRecommendedArtists(Array.isArray(artistsPayload?.artists) ? artistsPayload.artists.filter(isDiscoveryItem) : []);
        setRecommendedAlbums(Array.isArray(albumsPayload?.albums) ? albumsPayload.albums.filter(isDiscoveryItem) : []);
      }
      setHome({
        trendingTracks: Array.isArray(payload?.trendingTracks) ? payload.trendingTracks.filter(isDiscoveryItem) as CatalogueTrack[] : [],
        popularAlbums: Array.isArray(payload?.popularAlbums) ? payload.popularAlbums.filter(isDiscoveryItem) : [],
        featuredArtists: Array.isArray(payload?.featuredArtists) ? payload.featuredArtists.filter(isDiscoveryItem) : [],
        curatedPlaylists: Array.isArray(payload?.curatedPlaylists) ? payload.curatedPlaylists.filter(isDiscoveryItem) : [],
        recentlyAdded: Array.isArray(payload?.recentlyAdded) ? payload.recentlyAdded : [],
        providerWarnings: Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : [],
        cachedAt: payload?.cachedAt,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setHomeError(error instanceof Error ? error.message : 'Unable to load the catalogue.');
    } finally { if (!signal?.aborted) setHomeLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHome(controller.signal);
    return () => controller.abort();
  }, [loadHome]);

  const runSearch = useCallback(async (event?: FormEvent, overrideQuery?: string) => {
    event?.preventDefault();
    const cleanQuery = (overrideQuery ?? query).trim();
    if (cleanQuery.length < 2) { setSearchError('Enter at least two characters to search the catalogue.'); return; }
    setSearching(true); setSearchError(''); setLastSearch(cleanQuery);
    try {
      const params = new URLSearchParams({ q: cleanQuery });
      if (filter !== 'all') params.set('type', filter);
      const response = await fetch(`/api/discovery/search?${params.toString()}`, { credentials: 'include', headers: { Accept: 'application/json' } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Search failed (HTTP ${response.status})`);
      setResults({
        catalogueSongs: Array.isArray(payload?.catalogueSongs) ? payload.catalogueSongs.filter(isDiscoveryItem) as CatalogueTrack[] : [],
        catalogueAlbums: Array.isArray(payload?.catalogueAlbums) ? payload.catalogueAlbums.filter(isDiscoveryItem) : [],
        catalogueArtists: Array.isArray(payload?.catalogueArtists) ? payload.catalogueArtists.filter(isDiscoveryItem) : [],
        cataloguePlaylists: Array.isArray(payload?.cataloguePlaylists) ? payload.cataloguePlaylists.filter(isDiscoveryItem) : [],
        providerWarnings: Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : [],
      });
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Catalogue search failed.'); setResults(null);
    } finally { setSearching(false); }
  }, [query, filter]);

  useEffect(() => {
    const incoming = new URLSearchParams(window.location.search).get('search')?.trim() || '';
    if (incoming.length >= 2 && autoSearchRef.current !== incoming) {
      autoSearchRef.current = incoming;
      setQuery(incoming);
      void runSearch(undefined, incoming);
    }
  }, [runSearch]);

  const searchCount = useMemo(() => results ? results.catalogueSongs.length + results.catalogueAlbums.length + results.catalogueArtists.length + results.cataloguePlaylists.length : 0, [results]);
  const hasSearch = Boolean(lastSearch && results);
  const allWarnings = hasSearch ? results?.providerWarnings ?? [] : home?.providerWarnings ?? [];
  const currentItems = hasSearch && results ? [...results.catalogueSongs, ...results.catalogueAlbums, ...results.catalogueArtists, ...results.cataloguePlaylists] : home ? [...home.trendingTracks, ...home.popularAlbums, ...home.featuredArtists, ...home.curatedPlaylists] : [];
  const availableCount = currentItems.filter((item) => item.state === 'available_locally' || item.state === 'ready_for_playback').length;
  const externalCount = currentItems.filter((item) => item.state === 'catalogue_only').length;

  return (
    <main className="space-y-8 pb-12" data-page="deezer-catalogue">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><Sparkles className="h-3.5 w-3.5" /> Discover</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Discover music</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Explore live catalogue information from Deezer, alongside verified availability on this Yimzo server.</p>
        </div>
        <button type="button" onClick={() => { setResults(null); setLastSearch(''); void loadHome(); }} disabled={homeLoading} className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-semibold text-zinc-300 transition hover:bg-white/[0.07] disabled:opacity-50 lg:self-auto">
          <RefreshCw className={`h-4 w-4 ${homeLoading ? 'animate-spin' : ''}`} /> Refresh recommendations
        </button>
      </header>

      <section className="rounded-2xl border border-white/[0.07] bg-[#121419] p-3 sm:p-4">
        <form onSubmit={runSearch} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search songs, albums, artists and playlists" aria-label="Search external catalogue" className="h-12 w-full rounded-xl border border-white/[0.08] bg-[#0b0d11] pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-[var(--yimzo-accent)]" />
          </div>
          <select value={filter} onChange={(event) => setFilter(event.target.value as CatalogueFilter)} aria-label="Catalogue search type" className="h-12 rounded-xl border border-white/[0.08] bg-[#0b0d11] px-3 text-sm text-zinc-300 outline-none focus:border-[var(--yimzo-accent)]">
            {FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <button type="submit" disabled={searching} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-6 text-sm font-bold text-[#180d14] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Search
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/[0.06] pt-3 text-[10px] text-zinc-500">
          <span className="font-semibold uppercase tracking-[0.12em] text-zinc-400">Server status</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Available on server ({availableCount})</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-zinc-500" /> External only ({externalCount})</span>
          <span>Other states show queued, downloading, processing or failed.</span>
        </div>
      </section>

      {searchError && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200">{searchError}</p>}
      {searching && <div className="flex items-center gap-2 text-xs text-zinc-400" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Searching the external catalogue…</div>}

      {hasSearch ? (
        <section className="space-y-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-xl font-bold text-white">Results for “{lastSearch}”</h2><p className="mt-1 text-xs text-zinc-500">{searchCount} external catalogue results · server status checked separately</p></div>
            <button type="button" onClick={() => { setResults(null); setLastSearch(''); }} className="text-xs font-semibold text-zinc-400 hover:text-white">Back to discovery</button>
          </div>
          {allWarnings.length > 0 && <p className="rounded-xl border border-amber-300/15 bg-amber-300/[0.05] px-4 py-3 text-xs text-amber-100/80">{allWarnings.join(' ')}</p>}
          {searchCount === 0 ? <div className="rounded-2xl border border-dashed border-white/10 px-5 py-14 text-center text-sm text-zinc-500">No matching catalogue items were found.</div> : <>
            {results.catalogueSongs.length > 0 && <section className="space-y-3"><h3 className="flex items-center gap-2 text-base font-bold text-white"><Music2 className="h-4 w-4 text-[var(--yimzo-accent)]" /> Songs</h3><TrackList tracks={results.catalogueSongs} /></section>}
            {results.catalogueAlbums.length > 0 && <section className="space-y-3"><h3 className="flex items-center gap-2 text-base font-bold text-white"><Disc3 className="h-4 w-4 text-[var(--yimzo-accent)]" /> Albums</h3><ItemGrid items={results.catalogueAlbums} kind="album" /></section>}
            {results.catalogueArtists.length > 0 && <section className="space-y-3"><h3 className="flex items-center gap-2 text-base font-bold text-white"><Users className="h-4 w-4 text-[var(--yimzo-accent)]" /> Artists</h3><ItemGrid items={results.catalogueArtists} kind="artist" /></section>}
            {results.cataloguePlaylists.length > 0 && <section className="space-y-3"><h3 className="text-base font-bold text-white">Playlists</h3><ItemGrid items={results.cataloguePlaylists} kind="playlist" /></section>}
          </>}
        </section>
      ) : (
        <>
          {homeError && <div role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] px-5 py-4"><p className="text-sm font-semibold text-rose-200">Catalogue could not load</p><p className="mt-1 text-xs text-rose-200/70">{homeError}</p><button type="button" onClick={() => void loadHome()} className="mt-3 text-xs font-bold text-rose-100 underline underline-offset-4">Try again</button></div>}
          {homeLoading && !home ? <CatalogueSkeleton /> : home ? (
            <div className="space-y-9">
              {allWarnings.length > 0 && <p className="rounded-xl border border-amber-300/15 bg-amber-300/[0.05] px-4 py-3 text-xs text-amber-100/80">{allWarnings.join(' ')}</p>}
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Artists for you</h2><p className="mt-1 text-xs text-zinc-500">Discover artists based on your music library and activity.</p></div><ItemGrid items={recommendedArtists.length ? recommendedArtists : home.featuredArtists} kind="artist" /></section>
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Albums for you</h2><p className="mt-1 text-xs text-zinc-500">Albums from artists you may enjoy.</p></div><ItemGrid items={home.popularAlbums} kind="album" /></section>
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">More from your artists</h2><p className="mt-1 text-xs text-zinc-500">More releases to explore from artists in your collection.</p></div><ItemGrid items={recommendedAlbums} kind="album" /></section>
              <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Playlists for you</h2><p className="mt-1 text-xs text-zinc-500">Curated playlists from the music catalogue.</p></div><ItemGrid items={home.curatedPlaylists} kind="playlist" /></section>
              {home.recentlyAdded.length > 0 && <section className="space-y-4"><div><h2 className="text-xl font-bold text-white">Recently added to Yimzo</h2><p className="mt-1 text-xs text-zinc-500">Your local collection, separate from external discovery</p></div><div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#121419]">{home.recentlyAdded.map((song) => <div key={song.id} className="flex items-center gap-3 px-4 py-3"><SafeArtwork src={song.artworkUrl} alt={song.title} kind="song" className="h-10 w-10 shrink-0 rounded-lg" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-zinc-100">{song.title}</p><p className="truncate text-xs text-zinc-500">{song.artist}</p></div><span className="text-xs text-zinc-600">{formatDuration(song.duration)}</span><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">On server</span></div>)}</div></section>}
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}
