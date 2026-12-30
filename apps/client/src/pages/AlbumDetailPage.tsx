import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ListPlus, Search, Shuffle } from 'lucide-react';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';
import {
  CatalogueTrackRows,
  type CatalogueDetail,
  type CatalogueTrack,
} from '../components/jukebox/CatalogueUi';
import {
  CollectionHero,
  DetailState,
  PlayButton,
  UiButton,
} from '../components/downtify';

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

function formatTotalLength(totalSeconds: number) {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const totalMinutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours} hr ${minutes} min`;
  return `${Math.max(1, totalMinutes)} min`;
}

export default function AlbumDetailPage() {
  const { id: routeId, provider, externalId } = useParams();
  const navigate = useNavigate();
  const { playQueue, addToQueue, pause, isPlaying, currentSong } = usePlayback();
  const [detail, setDetail] = useState<CatalogueDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState('');
  const [playlists, setPlaylists] = useState<Array<{ id: number; name: string; canEdit?: boolean }>>([]);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    setDetail(null);

    const load = async () => {
      try {
        if (routeId && /^\d+$/.test(routeId)) {
          const payload = await getJson<{
            album: { id: number; artistId: number; artistName: string; title: string; year?: number | null; artworkUrl?: string | null; songCount?: number };
            artist: { id: number; name: string; artworkUrl?: string | null } | null;
            songs: Array<{ id: number; title: string; artist: string; album?: string | null; duration?: number; trackNumber?: number | null; discNumber?: number | null; artworkUrl?: string | null; explicit?: boolean }>;
          }>(`/api/albums/${encodeURIComponent(routeId)}`, controller.signal);

          if (!active) return;
          const album = payload.album;
          const artist = payload.artist;
          const songs = payload.songs || [];
          setDetail({
            entity: {
              id: String(album.id),
              type: 'album',
              provider: 'local',
              externalId: String(album.id),
              title: album.title,
              subtitle: artist?.name || album.artistName || 'Local Album',
              artist: artist?.name || album.artistName || 'Local Album',
              album: album.title,
              artworkUrl: album.artworkUrl,
              releaseYear: album.year ?? undefined,
              trackCount: songs.length,
              state: 'available_locally',
              inLibrary: true,
              localAlbumId: album.id,
              localArtistId: artist?.id || album.artistId,
            },
            tracks: songs.map((s) => ({
              id: String(s.id),
              type: 'song',
              provider: 'local',
              externalId: String(s.id),
              title: s.title,
              subtitle: s.artist,
              artist: s.artist,
              album: s.album || album.title,
              artworkUrl: s.artworkUrl || album.artworkUrl,
              duration: s.duration,
              trackNumber: s.trackNumber,
              discNumber: s.discNumber,
              state: 'available_locally',
              inLibrary: true,
              localSongId: s.id,
              localAlbumId: album.id,
              localArtistId: artist?.id || album.artistId,
            })),
          });
          return;
        }

        if (!provider || !externalId) {
          setError('Album details are missing from this link.');
          setLoading(false);
          return;
        }

        const result = await getJson<CatalogueDetail>(
          `/api/discovery/albums/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`,
          controller.signal,
        );
        if (active && result.entity.localAlbumId) {
          navigate(`/album/${result.entity.localAlbumId}`, { replace: true });
          return;
        }
        if (active) setDetail(result);
      } catch (cause) {
        if (active && !controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Album details could not be loaded.');
        }
      } finally {
        if (active && !controller.signal.aborted) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [routeId, provider, externalId, navigate]);

  useEffect(() => {
    let active = true;
    void getJson<{ playlists?: Array<{ id: number; name: string; canEdit?: boolean }> }>('/api/playlists')
      .then((payload) => {
        if (active) setPlaylists(payload.playlists || []);
      })
      .catch((cause) => {
        if (active) {
          setActionError(cause instanceof Error ? cause.message : 'Playlists could not be loaded.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const entity = detail?.entity;
  const tracks = detail?.tracks || [];
  const albumTitle = entity?.title || 'Album';
  const artistName = entity?.artist || entity?.subtitle || 'Unknown artist';

  const toPlaybackSong = (track: CatalogueTrack): PlaybackSong | null =>
    track.localSongId
      ? {
          id: track.localSongId,
          title: track.title,
          artist: track.artist || track.subtitle || artistName,
          album: track.album ?? albumTitle,
          duration: track.duration,
          hasArtwork: Boolean(track.artworkUrl || entity?.artworkUrl),
        }
      : null;

  const playableSongs = useMemo(
    () => tracks.map(toPlaybackSong).filter((song): song is PlaybackSong => Boolean(song)),
    [tracks, albumTitle, artistName, entity?.artworkUrl],
  );

  const isThisPlaying = useMemo(
    () => isPlaying && Boolean(currentSong && playableSongs.some((song) => song.id === currentSong.id)),
    [isPlaying, currentSong, playableSongs],
  );

  const totalDuration = useMemo(
    () => tracks.reduce((sum, track) => sum + (Number(track.duration) || 0), 0),
    [tracks],
  );

  const playTrack = (track: CatalogueTrack) => {
    if (!track.localSongId) return;
    if (currentSong?.id === track.localSongId && isPlaying) {
      pause();
      return;
    }
    const index = playableSongs.findIndex((song) => song.id === track.localSongId);
    if (index >= 0) playQueue(playableSongs, index);
  };

  const togglePlayAll = () => {
    if (!playableSongs.length) return;
    if (isThisPlaying) pause();
    else playQueue(playableSongs, 0);
  };

  const shufflePlay = () => {
    if (!playableSongs.length) return;
    const shuffled = [...playableSongs];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playQueue(shuffled, 0);
  };

  const downloadTrack = async (track: CatalogueTrack) => {
    setDownloadingId(track.id);
    setActionError('');
    setActionMessage('');
    try {
      const response = await fetch('/api/library/download-collection', {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionType: 'song',
          provider: track.provider,
          externalId: track.externalId,
          title: track.title,
          artist: track.artist || track.subtitle || artistName,
          artworkUrl: track.artworkUrl || entity?.artworkUrl,
          tracks: [
            {
              provider: track.provider,
              externalId: track.externalId,
              title: track.title,
              artist: track.artist || track.subtitle || artistName,
              album: track.album || albumTitle,
              artworkUrl: track.artworkUrl || entity?.artworkUrl,
              duration: track.duration ?? 0,
              trackNumber: track.trackNumber,
              discNumber: track.discNumber,
              isrc: track.isrc,
              versionTag: track.versionTag,
            },
          ],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.error || 'Download could not be queued.');
      }
      setActionMessage(
        payload?.queuedCount > 0
          ? `Queued “${track.title}” for download.`
          : `Download request accepted for “${track.title}”.`,
      );
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Download could not be queued.');
    } finally {
      setDownloadingId('');
    }
  };

  const toggleFavorite = async (track: CatalogueTrack) => {
    setActionError('');
    setActionMessage('');
    try {
      if (track.localSongId) {
        const current = await getJson<{ songIds?: number[] }>('/api/favorites');
        const isFavorite = (current.songIds || []).includes(track.localSongId);
        const response = await fetch(`/api/favorites/${track.localSongId}`, {
          method: isFavorite ? 'DELETE' : 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.message || payload?.error || `Favourite update failed (HTTP ${response.status})`);
        }
        setActionMessage(
          isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`,
        );
      } else {
        const current = await getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>(
          '/api/favorites/external',
        );
        const isFavorite = (current.favorites || []).some(
          (item) => item.provider === track.provider && item.externalId === track.externalId,
        );
        const response = await fetch(
          '/api/favorites/external' +
            (isFavorite
              ? '/' + encodeURIComponent(track.provider) + '/' + encodeURIComponent(track.externalId)
              : ''),
          {
            method: isFavorite ? 'DELETE' : 'PUT',
            credentials: 'include',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            ...(!isFavorite
              ? {
                  body: JSON.stringify({
                    provider: track.provider,
                    externalId: track.externalId,
                    title: track.title,
                    artist: track.artist || track.subtitle || artistName,
                    album: track.album,
                    artworkUrl: track.artworkUrl,
                    duration: track.duration,
                    externalUrl: track.externalUrl,
                  }),
                }
              : {}),
          },
        );
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.message || payload?.error || `Favourite update failed (HTTP ${response.status})`);
        }
        setActionMessage(
          isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`,
        );
      }
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Favourite could not be updated.');
    }
  };

  const addTrackToPlaylist = async (track: CatalogueTrack, playlistId: number) => {
    setActionError('');
    setActionMessage('');
    try {
      const artist = track.artist || track.subtitle || artistName;
      const response = track.localSongId
        ? await fetch(`/api/playlists/${playlistId}/songs`, {
            method: 'POST',
            credentials: 'include',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ songIds: [track.localSongId] }),
          })
        : await fetch('/api/library/download-collection', {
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
              targetPlaylistId: playlistId,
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
                  isrc: track.isrc,
                  versionTag: track.versionTag,
                },
              ],
            }),
          });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.error || `Playlist update failed (HTTP ${response.status})`);
      }
      const name = playlists.find((playlist) => playlist.id === playlistId)?.name || 'playlist';
      setActionMessage(
        track.localSongId ? `Added “${track.title}” to “${name}”.` : `Queued “${track.title}” for “${name}”.`,
      );
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Track could not be added to the playlist.');
    }
  };

  const trackCount = entity?.trackCount || tracks.length;
  const lengthLabel = formatTotalLength(totalDuration);

  return (
    <div data-page="album" className="flex flex-col gap-6 pb-8">
      <DetailState
        loaded={!loading}
        found={Boolean(detail && entity)}
        missingTitle="Album unavailable"
        missingBody={error || 'This album may have been removed or could not be loaded.'}
        onBack={() => navigate('/discover')}
        backLabel="Back to Discover"
      >
        <CollectionHero
          title={albumTitle}
          kicker={entity?.releaseYear ? `Album · ${entity.releaseYear}` : 'Album'}
          cover={entity?.artworkUrl}
          name={albumTitle}
          kind="album"
          subtitle={
            <>
              {entity?.artist ? (
                <Link
                  to={
                    entity.localArtistId
                      ? `/artist/${entity.localArtistId}`
                      : `/artist/${encodeURIComponent(entity.artist)}`
                  }
                  className="font-semibold text-[var(--c-text,#ecedef)] hover:underline"
                >
                  {artistName}
                </Link>
              ) : (
                <span className="font-semibold text-[var(--c-text,#ecedef)]">{artistName}</span>
              )}
              {trackCount > 0 && <span> · {trackCount} {trackCount === 1 ? 'track' : 'tracks'}</span>}
              {lengthLabel && <span> · {lengthLabel}</span>}
              {entity?.provider && entity.provider !== 'local' && (
                <span className="capitalize"> · {entity.provider}</span>
              )}
            </>
          }
          actions={
            <>
              <PlayButton
                label={`Play ${albumTitle}`}
                playing={isThisPlaying}
                disabled={!playableSongs.length}
                onClick={togglePlayAll}
              />
              <button
                type="button"
                aria-label={`Shuffle ${albumTitle}`}
                disabled={!playableSongs.length}
                onClick={shufflePlay}
                className="flex size-12 items-center justify-center rounded-full border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text,#ecedef)] transition-colors hover:bg-[var(--c-raised,#25262b)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Shuffle size={18} />
              </button>
              <UiButton
                variant="ghost"
                icon={<ListPlus size={16} />}
                disabled={!playableSongs.length}
                onClick={() => {
                  addToQueue(playableSongs);
                  setActionMessage(`Added ${playableSongs.length} tracks to queue.`);
                }}
              >
                Add to queue
              </UiButton>
              <UiButton
                variant="ghost"
                icon={<Search size={16} />}
                onClick={() => navigate(`/search/${encodeURIComponent(`${artistName} ${albumTitle}`)}`)}
              >
                Search for more
              </UiButton>
              <UiButton
                variant="plain"
                icon={<ArrowLeft size={16} />}
                onClick={() => navigate(-1)}
              >
                Back
              </UiButton>
            </>
          }
        />

        {error && (
          <p role="alert" className="rounded-[12px] border border-solid border-rose-400/20 bg-rose-400/5 px-4 py-2.5 text-sm text-rose-200">
            {error}
          </p>
        )}
        {actionError && (
          <p role="alert" className="rounded-[12px] border border-solid border-rose-400/20 bg-rose-400/5 px-4 py-2.5 text-sm text-rose-200">
            {actionError}
          </p>
        )}
        {actionMessage && (
          <p role="status" className="rounded-[12px] border border-solid border-emerald-400/20 bg-emerald-400/5 px-4 py-2.5 text-sm text-emerald-200">
            {actionMessage}
          </p>
        )}

        <section className="-mx-2 sm:-mx-3" aria-label="Album tracks">
          <CatalogueTrackRows
            tracks={tracks}
            showCover={false}
            showAlbum={false}
            currentSongId={currentSong?.id}
            isPlaying={isPlaying}
            onPlay={playTrack}
            onDownload={downloadTrack}
            downloadingTrackId={downloadingId}
            onToggleFavorite={toggleFavorite}
            playlists={playlists}
            onAddToPlaylist={addTrackToPlaylist}
          />
        </section>
      </DetailState>
    </div>
  );
}
