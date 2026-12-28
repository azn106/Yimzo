import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Clock3, Disc3, Download, Film, Loader2, Music2, Play, RefreshCw, Search as SearchIcon, Users, X } from 'lucide-react';
import {
  CatalogueArtworkCard,
  CatalogueTrackRows,
  type CatalogueTrack,
  type CatalogueDetail,
} from '../components/jukebox/CatalogueUi';
import {
  PageHeader,
  UiButton,
  UiChips,
  UiEmpty,
  UiSkeletonRows,
} from '../components/downtify';
import type { DiscoveryItemDto } from '../types/catalogue';
import { usePlayback, type PlaybackSong } from '../context/PlaybackContext.tsx';

type SearchVideo = { id: string; title: string; artist?: string | null; artists?: string[]; artworkUrl?: string | null; previewUrl?: string | null; externalUrl?: string | null; duration?: number | null; official?: boolean; views?: string | null; matchedSong?: { id: number; title: string; artist: string; duration: number } | null; saved?: boolean };
type Filter = 'all' | 'song' | 'album' | 'artist' | 'video';
type SimilarTrack = { song_id: string; name: string; artists: string[]; album_name?: string; cover_url?: string; duration?: number; url?: string; match?: number };
type SearchPayload = {
  catalogueSongs: CatalogueTrack[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  /** Optional UI contract; video results appear only when supplied by the search response. */
  catalogueVideos?: SearchVideo[];
  canSaveVideo?: boolean;
  providerWarnings?: string[];
};

function formatVideoDuration(seconds?: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}


async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 202) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}

function readRecent(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem('yimzo_search_recent') || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

/**
 * Official Downtify `views/SearchView.vue` parity page with `PageHeader`, `UiChips`,
 * `UiSkeletonRows`, `TrackRow`, and `MediaTile` (via `CatalogueArtworkCard`).
 */
export default function SearchPage() {
  const { query = '' } = useParams();
  const navigate = useNavigate();
  const { playSong, isPlaying, pause, resume, currentSong } = usePlayback();
  const [filter, setFilter] = useState<Filter>('all');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [results, setResults] = useState<SearchPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [userPlaylists, setUserPlaylists] = useState<Array<{ id: number; name: string; canEdit?: boolean }>>([]);
  const [externalFavoriteKeys, setExternalFavoriteKeys] = useState<Set<string>>(() => new Set());
  const [downloadingTrackId, setDownloadingTrackId] = useState<string>();
  const [downloadingAlbumId, setDownloadingAlbumId] = useState<string>();
  const [previewingVideo, setPreviewingVideo] = useState<SearchVideo | null>(null);
  const [videoPreviewStatus, setVideoPreviewStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [savingVideo, setSavingVideo] = useState(false);
  const [savingVideoId, setSavingVideoId] = useState<string | null>(null);
  const [videoSaveStatus, setVideoSaveStatus] = useState<'idle' | 'queued' | 'saving' | 'saved' | 'failed'>('idle');
  const [retryToken, setRetryToken] = useState(0);
  const [similarTracks, setSimilarTracks] = useState<SimilarTrack[]>([]);
  const [similarSeed, setSimilarSeed] = useState('');
  const [similarLoading, setSimilarLoading] = useState(false);

  useEffect(() => {
    if (query.trim()) {
      const value = query.trim();
      setRecent((current) => {
        const next = [value, ...current.filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, 10);
        try {
          window.localStorage.setItem('yimzo_search_recent', JSON.stringify(next));
        } catch {
          /* Recent searches are optional. */
        }
        return next;
      });
    }
    setFilter('all');
    setPreviewingVideo(null);
  }, [query]);

  useEffect(() => {
    const value = query.trim();
    if (!value) {
      setResults(null);
      setLoading(false);
      setError('');
      return;
    }
    const controller = new AbortController();
    setResults(null);
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ query: value });
      const request = (path: string) => getJson<unknown>(path + '?' + params.toString(), controller.signal);
      void Promise.allSettled([
        request('/api/songs/search'),
        request('/api/albums/search'),
        request('/api/artists/search'),
        request('/api/music-video/search'),
        getJson<{ canSave?: boolean }>('/api/music-video/capabilities', controller.signal),
      ]).then(([songResult, albumResult, artistResult, videoResult, capabilityResult]) => {
        if (controller.signal.aborted) return;
        const asArray = <T,>(result: PromiseSettledResult<unknown>): T[] =>
          result.status === 'fulfilled' && Array.isArray(result.value) ? result.value as T[] : [];
        const songRows = asArray<CatalogueTrack>(songResult);
        const albumRows = asArray<DiscoveryItemDto>(albumResult);
        const artistRows = asArray<DiscoveryItemDto>(artistResult);
        const videoRows = asArray<{
          videoId: string;
          title: string;
          artists?: string[];
          durationSeconds?: number | null;
          thumbnailUrl?: string | null;
          videoType?: string | null;
          matchedSong?: SearchVideo['matchedSong'];
          saved?: boolean;
          views?: string | null;
        }>(videoResult);
        setResults({
          catalogueSongs: songRows,
          catalogueAlbums: albumRows,
          catalogueArtists: artistRows,
          catalogueVideos: videoRows.map((video) => ({
            id: video.videoId,
            title: video.title,
            artists: video.artists ?? [],
            artworkUrl: video.thumbnailUrl ?? null,
            duration: video.durationSeconds ?? null,
            official: video.videoType === 'MUSIC_VIDEO_TYPE_OMV',
            views: video.views ?? null,
            matchedSong: video.matchedSong ?? null,
            saved: Boolean(video.saved),
          })),
          // The category endpoints intentionally return Downtify's bare
          // arrays. Video saving remains guarded until capability is exposed
          // independently of the search response.
          canSaveVideo: capabilityResult.status === 'fulfilled' && capabilityResult.value.canSave === true,
        });
        setLoading(false);
        if (songResult.status === 'rejected') {
          const reason = songResult.reason as { response?: { data?: { detail?: string; message?: string } }; message?: string };
          setError(reason.response?.data?.detail || reason.response?.data?.message || reason.message || 'Search failed.');
        } else {
          setError('');
        }
      });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, retryToken]);

  const resumeAudioAfterPreview = useRef(false);

  useEffect(() => {
    if (previewingVideo && isPlaying) {
      resumeAudioAfterPreview.current = true;
      pause();
    } else if (!previewingVideo && resumeAudioAfterPreview.current) {
      resumeAudioAfterPreview.current = false;
      resume();
    }
  }, [previewingVideo?.id, isPlaying, pause, resume]);

  useEffect(() => {
    const video = previewingVideo;
    if (!video) {
      setVideoPreviewStatus('idle');
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    setVideoPreviewStatus('loading');
    setVideoSaveStatus(video.saved ? 'saved' : 'idle');
    const check = async () => {
      try {
        const response = await fetch(
          `/api/music-video/preview/${encodeURIComponent(video.id)}?duration=${encodeURIComponent(String(video.duration ?? 0))}`,
          { credentials: 'include', headers: { Accept: 'video/mp4, application/json' } },
        );
        if (response.status !== 202 && response.ok) {
          if (!cancelled) {
            setPreviewingVideo((current) => current?.id === video.id
              ? { ...current, previewUrl: `/api/music-video/preview/${encodeURIComponent(video.id)}` }
              : current);
            setVideoPreviewStatus('ready');
          }
          return;
        }
        const status = await getJson<{ status: string }>(
          `/api/music-video/preview/${encodeURIComponent(video.id)}/status`,
        );
        if (cancelled) return;
        if (status.status === 'ready') {
          setPreviewingVideo((current) => current?.id === video.id
            ? { ...current, previewUrl: `/api/music-video/preview/${encodeURIComponent(video.id)}` }
            : current);
          setVideoPreviewStatus('ready');
          return;
        }
        if (status.status === 'failed') {
          setVideoPreviewStatus('failed');
          return;
        }
        timer = window.setTimeout(() => { void check(); }, 1200);
      } catch {
        if (!cancelled) setVideoPreviewStatus('failed');
      }
    };
    void check();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [previewingVideo?.id, previewAttempt]);

  const saveVideo = useCallback(async (video: SearchVideo) => {
    if (!video.matchedSong || !results?.canSaveVideo || savingVideo) return;
    const songId = video.matchedSong.id;
    setSavingVideo(true);
    setSavingVideoId(video.id);
    setVideoSaveStatus('queued');
    setActionError('');
    try {
      await postJson<{ jobId: string }>(
        '/api/music-video/songs/' + songId + '/save',
        { videoId: video.id },
      );
      for (let attempt = 0; attempt < 150; attempt += 1) {
        const status = await getJson<{ status: string; error?: string }>(
          '/api/music-video/songs/' + songId + '/save-status',
        );
        if (status.status === 'completed') {
          setResults((current) => current ? {
            ...current,
            catalogueVideos: (current.catalogueVideos ?? []).map((item) =>
              item.id === video.id ? { ...item, saved: true } : item,
            ),
          } : current);
          setPreviewingVideo((current) => current?.id === video.id ? { ...current, saved: true } : current);
          setVideoSaveStatus('saved');
          return;
        }
        if (status.status === 'failed') throw new Error(status.error || 'Music video download failed.');
        setVideoSaveStatus('saving');
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
      }
      throw new Error('Music video is still processing. Check again shortly.');
    } catch (cause) {
      setVideoSaveStatus('failed');
      setActionError(cause instanceof Error ? cause.message : 'Could not save music video.');
    } finally {
      setSavingVideo(false);
      setSavingVideoId(null);
    }
  }, [results?.canSaveVideo, savingVideo]);

  const openItem = useCallback(
    (item: DiscoveryItemDto) => {
      // Local library entities use the numeric detail routes; provider routes
      // are reserved for external catalogue entities.
      const localId =
        item.type === 'artist'
          ? item.localArtistId
          : item.type === 'album'
            ? item.localAlbumId
            : undefined;
      if (localId != null) {
        navigate(`/${item.type}/${encodeURIComponent(String(localId))}`);
        return;
      }
      navigate(`/${item.type}/${encodeURIComponent(item.provider)}/${encodeURIComponent(item.externalId)}`);
    },
    [navigate],
  );

  const findSimilar = useCallback(async (track: CatalogueTrack) => {
    const artist = track.artist || track.artists?.[0] || track.subtitle || '';
    setSimilarSeed(`${artist} — ${track.title}`);
    setSimilarTracks([]);
    setSimilarLoading(true);
    try {
      const params = new URLSearchParams({ artist, track: track.title, limit: '20' });
      const result = await getJson<{ tracks?: SimilarTrack[] }>(`/api/similar/tracks?${params.toString()}`);
      setSimilarTracks(Array.isArray(result.tracks) ? result.tracks : []);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Similar tracks could not be loaded.');
    } finally {
      setSimilarLoading(false);
    }
  }, []);

  const playTrack = useCallback(
    (track: CatalogueTrack) => {
      const rows = results?.catalogueSongs ?? [];
      const queue = rows.flatMap((row) => {
        if (row.localSongId) {
          return [{
            id: row.localSongId,
            title: row.title,
            artist: row.artist || row.subtitle || 'Unknown Artist',
            album: row.album ?? undefined,
            duration: row.duration,
            hasArtwork: Boolean(row.artworkUrl),
          } satisfies PlaybackSong];
        }
        const videoId = row.externalId;
        if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return [];
        let hash = 0;
        for (const character of videoId) hash = (hash * 31 + character.charCodeAt(0)) | 0;
        return [{
          id: -Math.max(1, Math.abs(hash)),
          externalVideoId: videoId,
          title: row.title,
          artist: row.artist || row.subtitle || 'Unknown Artist',
          album: row.album ?? undefined,
          duration: row.duration,
          hasArtwork: Boolean(row.artworkUrl),
        } satisfies PlaybackSong];
      });
      const selectedVideoId = track.localSongId ? '' : track.externalId;
      let selectedId = track.localSongId;
      if (!selectedId && /^[A-Za-z0-9_-]{11}$/.test(selectedVideoId)) {
        let hash = 0;
        for (const character of selectedVideoId) hash = (hash * 31 + character.charCodeAt(0)) | 0;
        selectedId = -Math.max(1, Math.abs(hash));
      }
      const index = queue.findIndex((song) => song.id === selectedId);
      const selected = index >= 0 ? queue[index] : null;
      if (selected) playSong(selected, queue, index);
    },
    [playSong, results?.catalogueSongs],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      getJson<{ playlists?: Array<{ id: number; name: string; canEdit?: boolean }> }>('/api/playlists', controller.signal),
      getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>('/api/favorites/external', controller.signal),
    ]).then(([playlistResult, favoriteResult]) => {
      if (controller.signal.aborted) return;
      if (playlistResult.status === 'fulfilled') {
        setUserPlaylists((playlistResult.value.playlists ?? []).filter((item) => item.canEdit !== false));
      } else {
        setActionError('Your playlists could not be loaded. Search results are still available.');
      }
      if (favoriteResult.status === 'fulfilled') {
        setExternalFavoriteKeys(new Set((favoriteResult.value.favorites ?? []).map((item) => `${item.provider}:${item.externalId}`)));
      } else {
        setActionError('Favourite status could not be loaded. Search results are still available.');
      }
    });
    return () => controller.abort();
  }, []);

  const toggleFavorite = useCallback(
    async (track: CatalogueTrack) => {
      const key = `${track.provider}:${track.externalId}`;
      const isFavorite = externalFavoriteKeys.has(key);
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
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Favourite update failed (HTTP ${response.status})`);
      setExternalFavoriteKeys((previous) => {
        const next = new Set(previous);
        if (isFavorite) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [externalFavoriteKeys],
  );

  const downloadTrack = useCallback(async (track: CatalogueTrack, targetPlaylistId?: number) => {
    const artist = track.artist || track.subtitle || 'Unknown Artist';
    const response = await fetch('/api/library/download-collection', {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceApp: 'yimzo',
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
  }, []);

  const downloadAlbum = useCallback(async (album: DiscoveryItemDto) => {
    setDownloadingAlbumId(album.id);
    setActionError('');
    try {
      const detail = await getJson<CatalogueDetail>(
        `/api/discovery/albums/${encodeURIComponent(album.provider)}/${encodeURIComponent(album.externalId)}`,
      );
      if (!detail.tracks.length) throw new Error('No downloadable tracks were returned for this album.');
      const albumArtist = album.artist || album.subtitle || 'Unknown Artist';
      const payload = await postJson<{ queuedCount?: number }>(
        '/api/library/download-collection',
        {
          sourceApp: 'yimzo',
          collectionType: 'album',
          provider: album.provider,
          externalId: album.externalId,
          title: album.title,
          artist: albumArtist,
          artworkUrl: album.artworkUrl,
          tracks: detail.tracks.map((track) => ({
            provider: track.provider,
            externalId: track.externalId,
            title: track.title,
            artist: track.artist || track.subtitle || albumArtist,
            album: track.album || album.title,
            artworkUrl: track.artworkUrl || album.artworkUrl,
            duration: track.duration ?? 0,
            trackNumber: track.trackNumber,
            discNumber: track.discNumber,
            isrc: track.isrc,
            versionTag: track.versionTag,
          })),
        },
      );
      setActionError(payload.queuedCount ? `Queued ${payload.queuedCount} tracks from “${album.title}”.` : `Album download accepted for “${album.title}”.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Album download could not be queued.');
    } finally {
      setDownloadingAlbumId(undefined);
    }
  }, []);

  const removeFromLibrary = useCallback(async (track: CatalogueTrack) => {
    if (track.libraryEntryId == null) return;
    const response = await fetch(`/api/library/entries/${track.libraryEntryId}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `Could not remove library entry (HTTP ${response.status})`);
    setResults((current) =>
      current ? { ...current, catalogueSongs: current.catalogueSongs.filter((item) => item.id !== track.id) } : current,
    );
  }, []);

  const addTrackToPlaylist = useCallback(
    async (track: CatalogueTrack, playlistId: number) => {
      setDownloadingTrackId(track.id);
      try {
        await downloadTrack(track, playlistId);
      } catch (cause) {
        setActionError(cause instanceof Error ? cause.message : 'Could not add track to playlist.');
      } finally {
        setDownloadingTrackId(undefined);
      }
    },
    [downloadTrack],
  );

  const songs = results?.catalogueSongs ?? [];
  const albums = results?.catalogueAlbums ?? [];
  const artists = results?.catalogueArtists ?? [];
  const videos = results?.catalogueVideos ?? [];
  const hasResults = songs.length + albums.length + artists.length + videos.length > 0;
  const visibleSongs = filter === 'all' ? songs.slice(0, 8) : songs;
  const visibleAlbums = filter === 'all' ? albums.slice(0, 6) : albums;
  const visibleArtists = filter === 'all' ? artists.slice(0, 6) : artists;
  const visibleVideos = filter === 'all' ? videos.slice(0, 4) : videos;

  const filterChips = useMemo(
    () => [
      { id: 'all' as const, label: 'All' },
      { id: 'song' as const, label: 'Songs', count: songs.length },
      { id: 'album' as const, label: 'Albums', count: albums.length },
      { id: 'artist' as const, label: 'Artists', count: artists.length },
      ...(videos.length ? [{ id: 'video' as const, label: 'Videos', count: videos.length }] : []),
    ],
    [songs.length, albums.length, artists.length, videos.length],
  );

  const tips = [
    {
      title: 'Find songs',
      body: 'Search by track title, artist, album, or release details.',
      icon: Music2,
      tone: 'bg-[var(--yimzo-accent,#F472B6)]/12 text-[var(--yimzo-accent,#F472B6)]',
    },
    {
      title: 'Explore albums',
      body: 'Browse releases, full artwork, and complete track listings.',
      icon: Disc3,
      tone: 'bg-sky-400/12 text-sky-400',
    },
    {
      title: 'Discover artists',
      body: 'Find artists, top tracks, discographies, and similar performers.',
      icon: Users,
      tone: 'bg-emerald-400/12 text-emerald-400',
    },
  ];

  return (
    <div className="flex flex-col gap-8 pb-8" data-page="search">
      {!query.trim() ? (
        <>
          <PageHeader
            title="Search"
            subtitle="Search the discovery catalogue and your Yimzo library"
          />
          <div className="grid gap-4 md:grid-cols-3" aria-label="Search tips">
            {tips.map((tip) => {
              const Icon = tip.icon;
              return (
                <div
                  key={tip.title}
                  className="flex flex-col gap-2 rounded-[18px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-5"
                >
                  <span className={`flex size-10 items-center justify-center rounded-[10px] ${tip.tone}`}>
                    <Icon size={20} />
                  </span>
                  <p className="mt-1 text-[15px] font-semibold text-[var(--c-text,#ecedef)]">{tip.title}</p>
                  <p className="text-[13px] text-pretty text-[var(--c-muted,#8b8f98)]">{tip.body}</p>
                </div>
              );
            })}
          </div>
          {recent.length > 0 && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-display text-lg font-semibold text-[var(--c-text,#ecedef)]">
                  Recent searches
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setRecent([]);
                    try {
                      window.localStorage.removeItem('yimzo_search_recent');
                    } catch {
                      /* optional */
                    }
                  }}
                  className="text-[13px] font-semibold text-[var(--c-muted,#8b8f98)] hover:text-[var(--c-text,#ecedef)]"
                >
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => navigate('/search/' + encodeURIComponent(item))}
                    className="flex h-9 items-center gap-2 rounded-full bg-[var(--c-surface-2,#1a1b1f)] px-3.5 text-sm text-[var(--c-text-3,#b5b8bf)] transition hover:bg-[var(--c-raised,#25262b)]"
                  >
                    <Clock3 size={14} className="text-[var(--c-faint,#5d616a)]" />
                    {item}
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-4">
            <PageHeader
              title={`Results for “${query}”`}
              subtitle={loading ? 'Searching…' : undefined}
            />
            <UiChips items={filterChips} value={filter} onChange={setFilter} ariaLabel="Filter results" />
          </div>

          {results?.providerWarnings?.length ? (
            <p className="text-xs text-amber-200/80">{results.providerWarnings.join(' ')}</p>
          ) : null}
          {error && hasResults && <p role="status" className="text-xs text-amber-200/80">Some search results could not be loaded: {error}</p>}
          {actionError && <p role="status" className="text-xs text-amber-200/80">{actionError}</p>}
          {(similarLoading || similarTracks.length > 0) && (
            <section className="flex flex-col gap-3 rounded-2xl border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-display text-lg font-semibold text-[var(--c-text,#ecedef)]">Similar tracks</h2>
                  <p className="text-xs text-[var(--c-muted,#8b8f98)]">Radio mix for {similarSeed}</p>
                </div>
                <button type="button" onClick={() => setSimilarTracks([])} className="rounded-full p-2 text-[var(--c-muted,#8b8f98)] hover:bg-white/[0.07]" aria-label="Close similar tracks"><X size={16} /></button>
              </div>
              {similarLoading ? <UiSkeletonRows count={4} action label="Finding similar tracks…" /> : (
                <div className="flex flex-col">
                  {similarTracks.map((item) => {
                    const videoId = item.song_id;
                    let hash = 0;
                    for (const character of videoId) hash = (hash * 31 + character.charCodeAt(0)) | 0;
                    const id = -Math.max(1, Math.abs(hash));
                    return (
                      <div key={videoId} className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/[0.04]">
                        {item.cover_url ? <img src={item.cover_url} alt="" className="size-11 shrink-0 rounded-lg object-cover" /> : <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-white/[0.06]"><Music2 size={18} /></div>}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--c-text,#ecedef)]">{item.name}</p>
                          <p className="truncate text-xs text-[var(--c-muted,#8b8f98)]">{item.artists.join(', ')}</p>
                        </div>
                        <button type="button" onClick={() => playSong({ id, externalVideoId: videoId, title: item.name, artist: item.artists[0] || 'Unknown Artist', album: item.album_name, duration: item.duration, hasArtwork: Boolean(item.cover_url) })} className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--yimzo-accent,#F472B6)] text-[#180d14]" aria-label={`Play ${item.name}`}><Play size={15} fill="currentColor" /></button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {loading ? (
            <UiSkeletonRows count={6} action label="Searching…" />
          ) : error && !hasResults ? (
            <UiEmpty title="Search failed" body={error}>
              <UiButton icon={<RefreshCw size={15} />} onClick={() => setRetryToken((v) => v + 1)}>
                Retry
              </UiButton>
            </UiEmpty>
          ) : !hasResults ? (
            <UiEmpty
              icon={<SearchIcon size={24} />}
              title="No results found"
              body="Try another track title, artist, or album."
            />
          ) : (
            <div className="flex flex-col gap-8">
              {(filter === 'all' || filter === 'song') && songs.length > 0 && (
                <section className="flex flex-col gap-3">
                  {filter === 'all' && (
                    <h2 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">
                      Songs
                    </h2>
                  )}
                  <div className="-mx-2 flex flex-col sm:-mx-3">
                    <CatalogueTrackRows
                      tracks={visibleSongs}
                      onPlay={playTrack}
                      currentSongId={currentSong?.id ?? null}
                      currentExternalVideoId={currentSong?.externalVideoId}
                      isPlaying={isPlaying}
                      searchParity
                      onSimilar={findSimilar}
                      onDownload={(track) => {
                        setDownloadingTrackId(track.id);
                        void downloadTrack(track)
                          .catch((cause) => setActionError(cause instanceof Error ? cause.message : 'Download failed.'))
                          .finally(() => setDownloadingTrackId(undefined));
                      }}
                      downloadingTrackId={downloadingTrackId}
                      onToggleFavorite={(track) => {
                        void toggleFavorite(track).catch((cause) =>
                          setActionError(cause instanceof Error ? cause.message : 'Favourite update failed.'),
                        );
                      }}
                      playlists={userPlaylists}
                      onAddToPlaylist={(track, playlistId) => {
                        void addTrackToPlaylist(track, playlistId);
                      }}
                      onRemoveFromLibrary={(track) => {
                        void removeFromLibrary(track).catch((cause) =>
                          setActionError(cause instanceof Error ? cause.message : 'Could not remove library entry.'),
                        );
                      }}
                    />
                  </div>
                  {filter === 'all' && songs.length > visibleSongs.length && (
                    <button
                      type="button"
                      onClick={() => setFilter('song')}
                      className="self-start text-[13px] font-semibold text-[var(--c-muted,#8b8f98)] hover:text-[var(--c-text,#ecedef)]"
                    >
                      Show all {songs.length} songs
                    </button>
                  )}
                </section>
              )}

              {(filter === 'all' || filter === 'album') && albums.length > 0 && (
                <section className="flex flex-col gap-4">
                  {filter === 'all' && (
                    <h2 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">
                      Albums
                    </h2>
                  )}
                  <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                    {visibleAlbums.map((item) => (
                      <CatalogueArtworkCard
                        key={item.id}
                        item={item}
                        kind="album"
                        subtitle={[item.artist || item.subtitle, item.releaseYear].filter(Boolean).join(' · ')}
                        onOpen={() => openItem(item)}
                        onDownload={() => { void downloadAlbum(item); }}
                        downloading={downloadingAlbumId === item.id}
                      />
                    ))}
                  </div>

                </section>
              )}

              {(filter === 'all' || filter === 'artist') && artists.length > 0 && (
                <section className="flex flex-col gap-4">
                  {filter === 'all' && (
                    <h2 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">
                      Artists
                    </h2>
                  )}
                  <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                    {visibleArtists.map((item) => (
                      <CatalogueArtworkCard key={item.id} item={item} kind="artist" subtitle="Artist" onOpen={() => openItem(item)} />
                    ))}
                  </div>

                </section>
              )}

              {(filter === 'all' || filter === 'video') && videos.length > 0 && (
                <section className="flex flex-col gap-4">
                  {filter === 'all' && <h2 className="text-display text-xl font-semibold text-[var(--c-text,#ecedef)]">Videos</h2>}
                  <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                    {visibleVideos.map((video) => (
                      <article key={video.id} className="group flex min-w-0 flex-col gap-2.5">
                        <button type="button" onClick={() => { setPreviewAttempt(0); setPreviewingVideo(video); }} aria-label={`Preview ${video.title}`} className="relative block aspect-video w-full overflow-hidden rounded-[14px] bg-[var(--c-surface,#141518)] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--yimzo-accent,#F472B6)]">
                          {video.artworkUrl ? <img src={video.artworkUrl} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <span className="flex size-full items-center justify-center text-[var(--c-faint,#5d616a)]"><Film size={30} /></span>}
                          {video.official && <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white">Official</span>}
                          {video.duration != null && <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">{formatVideoDuration(video.duration)}</span>}
                          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/20"><span className="flex size-12 items-center justify-center rounded-full bg-black/60 text-white opacity-90 backdrop-blur"><Play size={20} fill="currentColor" /></span></span>
                        </button>
                        <div className="flex min-w-0 items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-[var(--c-text,#ecedef)]">{video.title}</p>
                            <p className="truncate text-[13px] text-[var(--c-muted,#8b8f98)]">{[
                              (video.artists ?? (video.artist ? [video.artist] : [])).join(', '),
                              video.views ? `${video.views} views` : '',
                            ].filter(Boolean).join(' · ')}</p>
                            {video.matchedSong && (
                              <p className={`mt-1 flex items-center gap-1 text-[11px] ${video.saved ? 'text-[var(--yimzo-accent,#F472B6)]' : 'text-[var(--c-faint,#8b8f98)]'}`}>
                                {video.saved ? <Check size={12} /> : <Disc3 size={12} />}
                                <span className="truncate">{video.saved ? 'Saved to library song' : `Matched: ${video.matchedSong.title}`}</span>
                              </p>
                            )}
                          </div>
                          {video.matchedSong && results?.canSaveVideo && (
                            <button
                              type="button"
                              disabled={savingVideo}
                              onClick={() => { void saveVideo(video); }}
                              title={video.saved ? 'Replace saved music video' : 'Save video to matched song'}
                              aria-label={video.saved ? `Replace video for ${video.matchedSong.title}` : `Save video for ${video.matchedSong.title}`}
                              className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[var(--c-muted,#8b8f98)] transition hover:bg-[var(--c-surface-2,#1a1b1f)] hover:text-[var(--c-text,#ecedef)] disabled:opacity-40"
                            >
                              {savingVideoId === video.id ? <Loader2 size={17} className="animate-spin" /> : video.saved ? <Check size={17} /> : <Download size={17} />}
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                  {filter === 'all' && videos.length > visibleVideos.length && (
                    <button type="button" onClick={() => setFilter('video')} className="self-start text-[13px] font-semibold text-[var(--c-muted,#8b8f98)] hover:text-[var(--c-text,#ecedef)]">
                      Show all {videos.length} videos
                    </button>
                  )}
                </section>
              )}


            </div>
          )}
        </>
      )}
      {previewingVideo && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
          <section role="dialog" aria-modal="true" aria-label={previewingVideo.title} className="w-full max-w-3xl overflow-hidden rounded-2xl border border-solid border-white/10 bg-[var(--c-surface,#141518)] shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-[var(--c-text,#ecedef)]">{previewingVideo.title}</p><p className="truncate text-xs text-[var(--c-muted,#8b8f98)]">{(previewingVideo.artists ?? (previewingVideo.artist ? [previewingVideo.artist] : [])).join(', ')}</p></div>
              <button type="button" onClick={() => setPreviewingVideo(null)} aria-label="Close video preview" className="grid size-9 shrink-0 place-items-center rounded-full text-[var(--c-muted,#8b8f98)] hover:bg-white/[0.07] hover:text-white"><X size={18} /></button>
            </div>
            <div className="flex aspect-video w-full items-center justify-center bg-black">
              {previewingVideo.previewUrl ? (
                <video key={`${previewingVideo.id}-${previewAttempt}`} src={previewingVideo.previewUrl} poster={previewingVideo.artworkUrl ?? undefined} controls autoPlay playsInline preload="auto" disablePictureInPicture onError={() => setVideoPreviewStatus('failed')} className="size-full" />
              ) : (
                <div className="flex flex-col items-center gap-3 p-6 text-center text-sm text-white/75">
                  {previewingVideo.artworkUrl && <img src={previewingVideo.artworkUrl} alt="" className="max-h-64 max-w-full object-contain opacity-70" />}
                  {videoPreviewStatus === 'failed' ? 'Video preview is unavailable.' : <><Loader2 size={18} className="animate-spin" /> Preparing video preview…</>}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0 truncate text-xs text-[var(--c-muted,#8b8f98)]">
                {previewingVideo.matchedSong ? `Matched to ${previewingVideo.matchedSong.title} — ${previewingVideo.matchedSong.artist}` : 'No exact library song match found'}
              </span>
              {videoPreviewStatus === 'failed' && (
                <button type="button" onClick={() => setPreviewAttempt((value) => value + 1)} className="shrink-0 rounded-full border border-solid border-white/15 px-3 py-2 text-xs font-semibold text-[var(--c-text,#ecedef)] hover:bg-white/[0.07]">
                  Retry preview
                </button>
              )}
              {previewingVideo.matchedSong && results?.canSaveVideo && (
                <button
                  type="button"
                  disabled={savingVideo}
                  onClick={() => { void saveVideo(previewingVideo); }}
                  className="shrink-0 rounded-full bg-[var(--yimzo-accent,#F472B6)] px-4 py-2 text-xs font-semibold text-black disabled:opacity-50"
                >
                  {savingVideo ? 'Saving…' : videoSaveStatus === 'failed' ? 'Retry save' : previewingVideo.saved || videoSaveStatus === 'saved' ? 'Replace video' : 'Save to song'}
                </button>
              )}
            </div>
            {previewingVideo.externalUrl && <div className="flex justify-end px-4 pb-3"><a href={previewingVideo.externalUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[var(--yimzo-accent,#F472B6)] hover:underline">Open video source</a></div>}
          </section>
        </div>
      )}
    </div>
  );
}
