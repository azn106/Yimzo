import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Disc3, ListPlus, Music2, Search, Shuffle, Users } from 'lucide-react';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';
import {
  CatalogueGrid,
  CatalogueTrackRows,
  type CatalogueDetail,
  type CatalogueTrack,
} from '../components/jukebox/CatalogueUi';
import {
  CollectionHero,
  DetailState,
  PlayButton,
  UiButton,
  UiEmpty,
  UiTabs,
  type UiTabItem,
} from '../components/downtify';
import type { DiscoveryItemDto } from '../types/catalogue';

type SearchResponse = { catalogueArtists?: DiscoveryItemDto[] };
type ArtistTab = 'albums' | 'tracks' | 'related' | 'bio';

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

export default function ArtistDetailPage() {
  const { provider: routeProvider, externalId: routeExternalId, id: legacyId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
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
        if (legacyId && /^\d+$/.test(legacyId)) {
          const payload = await getJson<{
            artist: { id: number; name: string; artworkUrl?: string | null; songCount?: number };
            albums: Array<{ id: number; artistId: number; artistName: string; title: string; year?: number | null; artworkUrl?: string | null; songCount?: number }>;
            songs: Array<{ id: number; title: string; artist: string; album?: string | null; duration?: number; trackNumber?: number | null; discNumber?: number | null; artworkUrl?: string | null; explicit?: boolean }>;
          }>(`/api/artists/${encodeURIComponent(legacyId)}`, controller.signal);

          if (!active) return;
          const art = payload.artist;
          const albums = payload.albums || [];
          const songs = payload.songs || [];
          setDetail({
            entity: {
              id: String(art.id),
              type: 'artist',
              provider: 'local',
              externalId: String(art.id),
              title: art.name,
              subtitle: `${albums.length} albums · ${songs.length} tracks`,
              artist: art.name,
              artworkUrl: art.artworkUrl,
              state: 'available_locally',
              inLibrary: true,
              localArtistId: art.id,
            },
            albums: albums.map((al) => ({
              id: String(al.id),
              type: 'album',
              provider: 'local',
              externalId: String(al.id),
              title: al.title,
              subtitle: art.name,
              artist: art.name,
              album: al.title,
              artworkUrl: al.artworkUrl,
              releaseYear: al.year ?? undefined,
              trackCount: al.songCount,
              state: 'available_locally',
              inLibrary: true,
              localAlbumId: al.id,
              localArtistId: art.id,
            })),
            tracks: songs.map((s) => ({
              id: String(s.id),
              type: 'song',
              provider: 'local',
              externalId: String(s.id),
              title: s.title,
              subtitle: s.artist,
              artist: s.artist,
              album: s.album || undefined,
              artworkUrl: s.artworkUrl || art.artworkUrl,
              duration: s.duration,
              trackNumber: s.trackNumber,
              discNumber: s.discNumber,
              state: 'available_locally',
              inLibrary: true,
              localSongId: s.id,
              localArtistId: art.id,
            })),
            relatedArtists: [],
            bio: null,
          });
          return;
        }

        let provider = routeProvider || searchParams.get('provider') || '';
        let externalId = routeExternalId || searchParams.get('id') || '';
        if (!provider || !externalId) {
          const name = (legacyId || searchParams.get('name') || '').trim();
          if (!name) throw new Error('Artist details are missing from this link.');
          const results = await getJson<SearchResponse>(
            `/api/discovery/search?q=${encodeURIComponent(name)}&type=artist`,
            controller.signal,
          );
          const match = results.catalogueArtists?.[0];
          if (!match) throw new Error(`No catalogue artist found for “${name}”.`);
          provider = match.provider;
          externalId = match.externalId;
          if (active) {
            navigate(`/artist/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`, {
              replace: true,
            });
          }
        }
        const result = await getJson<CatalogueDetail>(
          `/api/discovery/artists/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`,
          controller.signal,
        );
        if (active && result.entity.localArtistId) {
          navigate(`/artist/${result.entity.localArtistId}`, { replace: true });
          return;
        }
        if (active) setDetail(result);
      } catch (cause) {
        if (active && !controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Artist details could not be loaded.');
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
  }, [routeProvider, routeExternalId, legacyId, searchParams, navigate]);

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
  const albums = detail?.albums || [];
  const related = detail?.relatedArtists || [];
  const artistName = entity?.title || 'Artist';

  const requestedTab = searchParams.get('tab') as ArtistTab | null;
  const validTabs: ArtistTab[] = ['tracks', 'albums', 'related', 'bio'];
  const defaultTab: ArtistTab = tracks.length ? 'tracks' : albums.length ? 'albums' : 'tracks';
  const activeTab: ArtistTab = requestedTab && validTabs.includes(requestedTab) ? requestedTab : defaultTab;

  const setTab = (next: ArtistTab) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const tabItems = useMemo<Array<UiTabItem<ArtistTab>>>(() => {
    const list: Array<UiTabItem<ArtistTab>> = [
      { id: 'tracks', label: 'Tracks', count: tracks.length },
      { id: 'albums', label: 'Albums', count: albums.length },
      { id: 'related', label: 'Related', count: related.length },
      { id: 'bio', label: 'Biography' },
    ];
    return list;
  }, [tracks.length, albums.length, related.length]);

  const toPlaybackSong = (track: CatalogueTrack): PlaybackSong | null =>
    track.localSongId
      ? {
          id: track.localSongId,
          title: track.title,
          artist: track.artist || track.subtitle || artistName,
          album: track.album ?? undefined,
          duration: track.duration,
          hasArtwork: Boolean(track.artworkUrl),
        }
      : null;

  const playableSongs = useMemo(
    () => tracks.map(toPlaybackSong).filter((song): song is PlaybackSong => Boolean(song)),
    [tracks, artistName],
  );

  const isThisPlaying = useMemo(
    () => isPlaying && Boolean(currentSong && playableSongs.some((song) => song.id === currentSong.id)),
    [isPlaying, currentSong, playableSongs],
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
          artworkUrl: track.artworkUrl,
          tracks: [
            {
              provider: track.provider,
              externalId: track.externalId,
              title: track.title,
              artist: track.artist || track.subtitle || artistName,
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

  const facts = [
    detail?.fans ? `${detail.fans.toLocaleString()} fans` : entity?.subtitle || '',
    albums.length ? `${albums.length} ${albums.length === 1 ? 'album' : 'albums'}` : '',
    tracks.length ? `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const bioParagraphs = useMemo(
    () =>
      (detail?.bio || '')
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean),
    [detail?.bio],
  );

  return (
    <div data-page="artist" className="flex flex-col gap-6 pb-8">
      <DetailState
        loaded={!loading}
        found={Boolean(detail && entity)}
        missingTitle="Artist unavailable"
        missingBody={error || 'This artist could not be found in the catalogue.'}
        onBack={() => navigate('/discover')}
        backLabel="Back to Discover"
      >
        <CollectionHero
          title={artistName}
          kicker="Artist"
          cover={entity?.artworkUrl}
          name={artistName}
          kind="artist"
          round
          subtitle={facts || 'Artist catalogue'}
          actions={
            <>
              <PlayButton
                label={`Play ${artistName}`}
                playing={isThisPlaying}
                disabled={!playableSongs.length}
                onClick={togglePlayAll}
              />
              <button
                type="button"
                aria-label={`Shuffle ${artistName}`}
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
                onClick={() => navigate(`/search/${encodeURIComponent(artistName)}`)}
              >
                Find more
              </UiButton>
              <UiButton variant="plain" icon={<ArrowLeft size={16} />} onClick={() => navigate(-1)}>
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

        <UiTabs items={tabItems} value={activeTab} onChange={setTab} ariaLabel="Artist sections" />

        {activeTab === 'tracks' && (
          <section className="-mx-2 sm:-mx-3" aria-label="Artist tracks">
            {tracks.length ? (
              <CatalogueTrackRows
                tracks={tracks}
                currentSongId={currentSong?.id}
                isPlaying={isPlaying}
                onPlay={playTrack}
                onDownload={downloadTrack}
                downloadingTrackId={downloadingId}
                onToggleFavorite={toggleFavorite}
                playlists={playlists}
                onAddToPlaylist={addTrackToPlaylist}
              />
            ) : (
              <UiEmpty icon={<Music2 size={24} />} title="No top tracks found" />
            )}
          </section>
        )}

        {activeTab === 'albums' && (
          <section aria-label="Artist albums">
            {albums.length ? (
              <CatalogueGrid
                items={albums}
                kind="album"
                onOpen={(album) =>
                  navigate(`/album/${encodeURIComponent(album.provider)}/${encodeURIComponent(album.externalId)}`)
                }
              />
            ) : (
              <UiEmpty icon={<Disc3 size={24} />} title="No albums available" />
            )}
          </section>
        )}

        {activeTab === 'related' && (
          <section aria-label="Related artists">
            {related.length ? (
              <CatalogueGrid
                items={related}
                kind="artist"
                onOpen={(item) =>
                  navigate(`/artist/${encodeURIComponent(item.provider)}/${encodeURIComponent(item.externalId)}`)
                }
              />
            ) : (
              <UiEmpty icon={<Users size={24} />} title="No related artists listed" />
            )}
          </section>
        )}

        {activeTab === 'bio' && (
          <section aria-label="Artist biography" className="max-w-4xl">
            {bioParagraphs.length ? (
              <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-[var(--c-text-3,#b5b8bf)]">
                {bioParagraphs.map((paragraph, index) => (
                  <p key={index} className="whitespace-pre-line">
                    {paragraph}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[var(--c-muted,#8b8f98)]">
                Artist biography is not available.
              </p>
            )}
          </section>
        )}
      </DetailState>
    </div>
  );
}
