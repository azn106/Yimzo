import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import {
  CatalogueEmpty,
  CatalogueSection,
  CatalogueTrackRows,
  type CatalogueTrack,
} from '../components/jukebox/CatalogueUi';
import { PageHeader, UiButton, UiChips, UiSkeletonRows, type UiChipItem } from '../components/downtify';
import { usePlayback } from '../context/PlaybackContext.tsx';

type HomePayload = {
  trendingTracks?: CatalogueTrack[];
  providerWarnings?: string[];
};
type PlaylistOption = { id: number; name: string; canEdit?: boolean };
type AvailabilityFilter = 'all' | 'available' | 'missing';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  }
  return payload as T;
}

function isAvailable(track: CatalogueTrack): boolean {
  return Boolean(track.localSongId) || ['ready_for_playback', 'available_locally'].includes(track.state);
}

export default function SongsPage() {
  const navigate = useNavigate();
  const { playSong, pause, currentSong, isPlaying } = usePlayback();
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
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Songs could not be loaded.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getJson<{ playlists?: PlaylistOption[] }>('/api/playlists', controller.signal),
      getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>(
        '/api/favorites/external',
        controller.signal,
      ),
      getJson<{ songIds?: number[] }>('/api/favorites', controller.signal),
    ])
      .then(([playlistData, favoriteData, localFavoriteData]) => {
        if (controller.signal.aborted) return;
        setPlaylists((playlistData.playlists ?? []).filter((item) => item.canEdit !== false));
        setFavoriteKeys(new Set((favoriteData.favorites ?? []).map((item) => `${item.provider}:${item.externalId}`)));
        setLocalFavoriteIds(new Set(localFavoriteData.songIds ?? []));
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Song actions could not be loaded.');
        }
      });
    return () => controller.abort();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    setError('');
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Songs could not be refreshed.');
    } finally {
      setRefreshing(false);
    }
  };

  const visibleTracks = useMemo(
    () =>
      tracks.filter((track) => {
        if (filter === 'available') return isAvailable(track);
        if (filter === 'missing') return !isAvailable(track);
        return true;
      }),
    [tracks, filter],
  );

  const playTrack = useCallback(
    (track: CatalogueTrack) => {
      if (!track.localSongId) return;
      if (currentSong?.id === track.localSongId && isPlaying) {
        pause();
        return;
      }
      playSong({
        id: track.localSongId,
        title: track.title,
        artist: track.artist || track.subtitle || 'Unknown Artist',
        album: track.album ?? undefined,
        duration: track.duration,
        hasArtwork: Boolean(track.artworkUrl),
      });
    },
    [playSong, pause, currentSong?.id, isPlaying],
  );

  const openTrack = useCallback(
    (track: CatalogueTrack) => {
      navigate(
        `/catalogue?type=song&provider=${encodeURIComponent(track.provider)}&id=${encodeURIComponent(track.externalId)}`,
      );
    },
    [navigate],
  );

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
        tracks: [
          {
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
          },
        ],
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.message || payload?.error || `Download request failed (HTTP ${response.status})`);
    }
    return payload as { queuedCount?: number };
  }, []);

  const queueTrack = async (track: CatalogueTrack, targetPlaylistId?: number) => {
    setDownloadingTrackId(track.id);
    setError('');
    setActionMessage('');
    try {
      const result = await downloadTrack(track, targetPlaylistId);
      const playlistName = playlists.find((item) => item.id === targetPlaylistId)?.name;
      setActionMessage(
        targetPlaylistId
          ? `Queued “${track.title}” for “${playlistName || 'playlist'}”.`
          : result.queuedCount
            ? `Queued “${track.title}” for download.`
            : `Download request accepted for “${track.title}”.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Download could not be queued.');
    } finally {
      setDownloadingTrackId(undefined);
    }
  };

  const toggleFavorite = useCallback(
    async (track: CatalogueTrack) => {
      if (track.localSongId) {
        const isFavorite = localFavoriteIds.has(track.localSongId);
        const response = await fetch(`/api/favorites/${track.localSongId}`, {
          method: isFavorite ? 'DELETE' : 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload?.message || payload?.error || 'Favourite update failed.');
        setLocalFavoriteIds((previous) => {
          const next = new Set(previous);
          if (isFavorite) next.delete(track.localSongId!);
          else next.add(track.localSongId!);
          return next;
        });
        setActionMessage(
          isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`,
        );
        return;
      }
      const key = `${track.provider}:${track.externalId}`;
      const isFavorite = favoriteKeys.has(key);
      const response = await fetch(
        isFavorite
          ? `/api/favorites/external/${encodeURIComponent(track.provider)}/${encodeURIComponent(track.externalId)}`
          : '/api/favorites/external',
        {
          method: isFavorite ? 'DELETE' : 'PUT',
          credentials: 'include',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          ...(isFavorite
            ? {}
            : {
                body: JSON.stringify({
                  provider: track.provider,
                  externalId: track.externalId,
                  title: track.title,
                  artist: track.artist || track.subtitle || 'Unknown Artist',
                  album: track.album,
                  artworkUrl: track.artworkUrl,
                  duration: track.duration ?? 0,
                  externalUrl: track.externalUrl,
                }),
              }),
        },
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Favourite update failed.');
      setFavoriteKeys((previous) => {
        const next = new Set(previous);
        if (isFavorite) next.delete(key);
        else next.add(key);
        return next;
      });
      setActionMessage(
        isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`,
      );
    },
    [favoriteKeys, localFavoriteIds],
  );

  const removeFromLibrary = async (track: CatalogueTrack) => {
    if (track.libraryEntryId == null) return;
    const response = await fetch(`/api/library/entries/${track.libraryEntryId}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || 'Could not remove library entry.');
    setTracks((current) => current.filter((item) => item.id !== track.id));
    setActionMessage(`Removed “${track.title}” from your library.`);
  };

  const counts = useMemo(
    () => ({
      available: tracks.filter(isAvailable).length,
      missing: tracks.filter((track) => !isAvailable(track)).length,
    }),
    [tracks],
  );

  const filterChips: Array<UiChipItem<AvailabilityFilter>> = [
    { id: 'all', label: 'All songs', count: tracks.length },
    { id: 'available', label: 'On server', count: counts.available },
    { id: 'missing', label: 'Not on server', count: counts.missing },
  ];

  return (
    <div data-page="songs" className="flex flex-col gap-6 pb-8">
      <PageHeader
        title="Songs"
        subtitle="Trending songs from the catalogue. Play tracks on your server or download missing ones."
      >
        <UiButton
          variant="ghost"
          icon={<RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />}
          disabled={refreshing || loading}
          onClick={() => void refresh()}
        >
          Refresh songs
        </UiButton>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3">
        <UiChips
          items={filterChips}
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter songs by server availability"
        />
        <span className="ml-auto text-xs tabular-nums text-[var(--c-faint,#5d616a)]">
          {visibleTracks.length} songs
        </span>
      </div>

      {warnings.length > 0 && (
        <p role="status" className="text-xs text-amber-200/80">
          {warnings.join(' ')}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-[12px] border border-solid border-rose-400/20 bg-rose-400/[0.05] px-4 py-3 text-xs text-rose-200">
          {error}
        </p>
      )}
      {actionMessage && (
        <p role="status" className="rounded-[12px] border border-solid border-emerald-400/20 bg-emerald-400/[0.05] px-4 py-3 text-xs text-emerald-200">
          {actionMessage}
        </p>
      )}

      {loading && <UiSkeletonRows count={8} label="Loading songs" />}

      {!loading && !error && tracks.length === 0 && (
        <CatalogueEmpty
          title="No chart songs available"
          body="The external chart has not returned any tracks yet. Refresh to try again."
        />
      )}

      {!loading && tracks.length > 0 && (
        <CatalogueSection title="Trending songs" subtitle="Ranked by the global chart">
          {visibleTracks.length ? (
            <div className="-mx-2 sm:-mx-3">
              <CatalogueTrackRows
                tracks={visibleTracks}
                currentSongId={currentSong?.id}
                isPlaying={isPlaying}
                onOpen={openTrack}
                onPlay={playTrack}
                onDownload={(track) => {
                  void queueTrack(track);
                }}
                downloadingTrackId={downloadingTrackId}
                onToggleFavorite={(track) => {
                  void toggleFavorite(track).catch((cause) =>
                    setError(cause instanceof Error ? cause.message : 'Favourite update failed.'),
                  );
                }}
                playlists={playlists}
                onAddToPlaylist={(track, playlistId) => {
                  if (track.localSongId) {
                    void fetch(`/api/playlists/${playlistId}/songs`, {
                      method: 'POST',
                      credentials: 'include',
                      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                      body: JSON.stringify({ songIds: [track.localSongId] }),
                    })
                      .then(async (response) => {
                        const payload = await response.json().catch(() => ({}));
                        if (!response.ok) throw new Error(payload?.message || payload?.error || 'Playlist update failed.');
                        const name = playlists.find((item) => item.id === playlistId)?.name || 'playlist';
                        setActionMessage(`Added “${track.title}” to “${name}”.`);
                      })
                      .catch((cause) =>
                        setError(cause instanceof Error ? cause.message : 'Track could not be added to the playlist.'),
                      );
                  } else {
                    void queueTrack(track, playlistId);
                  }
                }}
                onRemoveFromLibrary={(track) => {
                  void removeFromLibrary(track).catch((cause) =>
                    setError(cause instanceof Error ? cause.message : 'Could not remove library entry.'),
                  );
                }}
              />
            </div>
          ) : (
            <CatalogueEmpty title="No songs match this filter" body="Try another availability filter." />
          )}
        </CatalogueSection>
      )}
    </div>
  );
}
