import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChartNoAxesCombined, Music2, RefreshCw } from 'lucide-react';
import { CatalogueEmpty, CatalogueSection, CatalogueTrackRows, type CatalogueTrack } from '../components/jukebox/CatalogueUi';
import { usePlayback } from '../context/PlaybackContext.tsx';

type HomePayload = {
  trendingTracks?: CatalogueTrack[];
  providerWarnings?: string[];
};
type PlaylistOption = { id: number; name: string; canEdit?: boolean };
type AvailabilityFilter = 'all' | 'available' | 'missing';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}

function isAvailable(track: CatalogueTrack): boolean {
  return Boolean(track.localSongId) || ['ready_for_playback', 'available_locally'].includes(track.state);
}

export default function SongsPage() {
  const navigate = useNavigate();
  const { playSong } = usePlayback();
  const [tracks, setTracks] = useState<CatalogueTrack[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistOption[]>([]);
  const [favoriteKeys, setFavoriteKeys] = useState<Set<string>>(() => new Set());
  const [localFavoriteIds, setLocalFavoriteIds] = useState<Set<number>>(() => new Set());
  const [actionMessage, setActionMessage] = useState('');
  const [filter, setFilter] = useState<AvailabilityFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingTrackId, setDownloadingTrackId] = useState<string>();
  const [error, setError] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    const home = await getJson<HomePayload>('/api/discovery/home', signal);
    setTracks(Array.isArray(home.trendingTracks) ? home.trendingTracks : []);
    setWarnings(Array.isArray(home.providerWarnings) ? home.providerWarnings : []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void load(controller.signal)
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Songs could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getJson<{ playlists?: PlaylistOption[] }>('/api/playlists', controller.signal),
      getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>('/api/favorites/external', controller.signal),
      getJson<{ songIds?: number[] }>('/api/favorites', controller.signal),
    ]).then(([playlistData, favoriteData, localFavoriteData]) => {
      if (controller.signal.aborted) return;
      setPlaylists((playlistData.playlists ?? []).filter(item => item.canEdit !== false));
      setFavoriteKeys(new Set((favoriteData.favorites ?? []).map(item => `${item.provider}:${item.externalId}`)));
      setLocalFavoriteIds(new Set(localFavoriteData.songIds ?? []));
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Song actions could not be loaded.');
    });
    return () => controller.abort();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    setError('');
    try { await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Songs could not be refreshed.'); }
    finally { setRefreshing(false); }
  };

  const visibleTracks = useMemo(() => tracks.filter(track => {
    if (filter === 'available') return isAvailable(track);
    if (filter === 'missing') return !isAvailable(track);
    return true;
  }), [tracks, filter]);

  const playTrack = useCallback((track: CatalogueTrack) => {
    if (!track.localSongId) return;
    playSong({
      id: track.localSongId,
      title: track.title,
      artist: track.artist || track.subtitle || 'Unknown Artist',
      album: track.album ?? undefined,
      duration: track.duration,
      hasArtwork: Boolean(track.artworkUrl),
    });
  }, [playSong]);

  const openTrack = useCallback((track: CatalogueTrack) => {
    navigate('/catalogue?type=song&provider=' + encodeURIComponent(track.provider) + '&id=' + encodeURIComponent(track.externalId));
  }, [navigate]);

  const downloadTrack = useCallback(async (track: CatalogueTrack, targetPlaylistId?: number) => {
    const artist = track.artist || track.subtitle || 'Unknown Artist';
    const response = await fetch('/api/library/download-collection', {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collectionType: 'song',
        provider: track.provider,
        externalId: track.externalId,
        title: track.title,
        artist,
        artworkUrl: track.artworkUrl,
        ...(targetPlaylistId ? { targetPlaylistId } : {}),
        tracks: [{
          provider: track.provider,
          externalId: track.externalId,
          title: track.title,
          artist,
          album: track.album,
          artworkUrl: track.artworkUrl,
          duration: track.duration ?? 0,
          trackNumber: track.trackNumber,
          discNumber: track.discNumber,
          releaseYear: track.releaseYear,
          isrc: track.isrc,
          versionTag: track.versionTag,
        }],
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `Download request failed (HTTP ${response.status})`);
    return payload as { queuedCount?: number };
  }, []);

  const queueTrack = async (track: CatalogueTrack, targetPlaylistId?: number) => {
    setDownloadingTrackId(track.id);
    setError('');
    setActionMessage('');
    try {
      const result = await downloadTrack(track, targetPlaylistId);
      const playlistName = playlists.find(item => item.id === targetPlaylistId)?.name;
      setActionMessage(targetPlaylistId
        ? `Queued “${track.title}” for “${playlistName || 'playlist'}”.`
        : result.queuedCount
          ? `Queued “${track.title}” for download.`
          : `Download request accepted for “${track.title}”.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Download could not be queued.'); }
    finally { setDownloadingTrackId(undefined); }
  };

  const toggleFavorite = useCallback(async (track: CatalogueTrack) => {
    if (track.localSongId) {
      const isFavorite = localFavoriteIds.has(track.localSongId);
      const response = await fetch(`/api/favorites/${track.localSongId}`, {
        method: isFavorite ? 'DELETE' : 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Favourite update failed.');
      setLocalFavoriteIds(previous => {
        const next = new Set(previous);
        if (isFavorite) next.delete(track.localSongId!); else next.add(track.localSongId!);
        return next;
      });
      setActionMessage(isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`);
      return;
    }
    const key = `${track.provider}:${track.externalId}`;
    const isFavorite = favoriteKeys.has(key);
    const response = await fetch(isFavorite
      ? `/api/favorites/external/${encodeURIComponent(track.provider)}/${encodeURIComponent(track.externalId)}`
      : '/api/favorites/external', {
      method: isFavorite ? 'DELETE' : 'PUT',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(isFavorite ? {} : { body: JSON.stringify({
        provider: track.provider,
        externalId: track.externalId,
        title: track.title,
        artist: track.artist || track.subtitle || 'Unknown Artist',
        album: track.album,
        artworkUrl: track.artworkUrl,
        duration: track.duration ?? 0,
        externalUrl: track.externalUrl,
      }) }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || 'Favourite update failed.');
    setFavoriteKeys(previous => {
      const next = new Set(previous);
      if (isFavorite) next.delete(key); else next.add(key);
      return next;
    });
    setActionMessage(isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`);
  }, [favoriteKeys, localFavoriteIds]);

  const removeFromLibrary = async (track: CatalogueTrack) => {
    if (track.libraryEntryId == null) return;
    const response = await fetch(`/api/library/entries/${track.libraryEntryId}`, {
      method: 'DELETE', credentials: 'include', headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || 'Could not remove library entry.');
    setTracks(current => current.filter(item => item.id !== track.id));
    setActionMessage(`Removed “${track.title}” from your library.`);
  };

  const counts = useMemo(() => ({
    available: tracks.filter(isAvailable).length,
    missing: tracks.filter(track => !isAvailable(track)).length,
  }), [tracks]);

  return <main data-page="songs" className="mx-auto flex w-full max-w-[1680px] flex-col gap-7 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--yimzo-accent)]"><ChartNoAxesCombined className="h-3.5 w-3.5" /> Deezer global chart</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Songs</h1>
        <p className="mt-2 text-sm text-zinc-400">Trending songs from the external catalogue. Play tracks on your server or download missing ones.</p>
      </div>
      <button type="button" onClick={() => void refresh()} disabled={refreshing || loading} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-semibold text-zinc-300 hover:bg-white/[0.07] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh songs</button>
    </header>

    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter songs by server availability">
      {([
        { id: 'all', label: `All songs · ${tracks.length}` },
        { id: 'available', label: `On server · ${counts.available}` },
        { id: 'missing', label: `Not on server · ${counts.missing}` },
      ] as const).map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`rounded-full px-3 py-2 text-xs font-semibold transition ${filter === item.id ? 'bg-[var(--yimzo-accent)] text-[#180d14]' : 'border border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:text-white'}`}>{item.label}</button>)}
      <span className="ml-auto text-xs text-zinc-500">{visibleTracks.length} songs</span>
    </div>

    {warnings.length > 0 && <p role="status" className="text-xs text-amber-200/80">{warnings.join(' ')}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.05] px-4 py-3 text-xs text-rose-200">{error}</p>}
    {actionMessage && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] px-4 py-3 text-xs text-emerald-200">{actionMessage}</p>}

    {loading && <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading songs">{Array.from({ length: 8 }, (_, index) => <div key={index} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />)}</div>}
    {!loading && !error && tracks.length === 0 && <CatalogueEmpty title="No chart songs available" body="The external chart has not returned any tracks yet. Refresh to try again." />}
    {!loading && tracks.length > 0 && <CatalogueSection title="Trending songs" subtitle="Ranked by the Deezer global chart">
      {visibleTracks.length ? <div className="rounded-2xl border border-white/[0.08] bg-[#141619]/70 p-2">
        <CatalogueTrackRows
          tracks={visibleTracks}
          onOpen={openTrack}
          onPlay={playTrack}
          onDownload={track => { void queueTrack(track); }}
          downloadingTrackId={downloadingTrackId}
          onToggleFavorite={track => { void toggleFavorite(track).catch(cause => setError(cause instanceof Error ? cause.message : 'Favourite update failed.')); }}
          playlists={playlists}
          onAddToPlaylist={(track, playlistId) => {
            if (track.localSongId) {
              void fetch(`/api/playlists/${playlistId}/songs`, {
                method: 'POST', credentials: 'include',
                headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                body: JSON.stringify({ songIds: [track.localSongId] }),
              }).then(async response => {
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(payload?.message || payload?.error || 'Playlist update failed.');
                const name = playlists.find(item => item.id === playlistId)?.name || 'playlist';
                setActionMessage(`Added “${track.title}” to “${name}”.`);
              }).catch(cause => setError(cause instanceof Error ? cause.message : 'Track could not be added to the playlist.'));
            } else {
              void queueTrack(track, playlistId);
            }
          }}
          onRemoveFromLibrary={track => { void removeFromLibrary(track).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not remove library entry.')); }}
        />
      </div> : <CatalogueEmpty title="No songs match this filter" body="Try another availability filter." />}
    </CatalogueSection>}
  </main>;
}
