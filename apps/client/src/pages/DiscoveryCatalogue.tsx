import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, Clock3, ExternalLink, Eye, Loader2, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import {
  CatalogueArtworkCard,
  CatalogueEmpty,
  CatalogueGrid,
  CatalogueSection,
  CatalogueTrackRows,
  type CatalogueDetail,
  type CatalogueTrack,
} from '../components/jukebox/CatalogueUi';
import {
  CollectionHero,
  PageHeader,
  UiButton,
  UiChips,
  UiSkeleton,
  UiSkeletonRows,
} from '../components/downtify';
import type { DiscoveryItemDto } from '../types/catalogue';
import { usePlayback } from '../context/PlaybackContext.tsx';

type HomePayload = {
  trendingTracks: CatalogueTrack[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  providerWarnings?: string[];
};
type SearchPayload = {
  catalogueSongs: CatalogueTrack[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  cataloguePlaylists: DiscoveryItemDto[];
  providerWarnings?: string[];
};
type Filter = 'all' | 'song' | 'album' | 'artist' | 'playlist';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}

function isItem(value: unknown): value is DiscoveryItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<DiscoveryItemDto>;
  return typeof item.id === 'string' && typeof item.title === 'string' && typeof item.type === 'string' && typeof item.provider === 'string';
}

function readRecent(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem('yimzo_discover_recent') || '[]');
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export default function DiscoveryCatalogue() {
  const { playSong } = usePlayback();
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') || params.get('search') || '').trim();
  const selectedType = params.get('type') || '';
  const selectedProvider = params.get('provider') || '';
  const selectedId = params.get('id') || '';
  const selectedAlbumId = params.get('album') || '';

  const [input, setInput] = useState(query);
  const [filter, setFilter] = useState<Filter>('all');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [home, setHome] = useState<HomePayload | null>(null);
  const [artistsForYou, setArtistsForYou] = useState<DiscoveryItemDto[]>([]);
  const [showAllArtists, setShowAllArtists] = useState(false);
  const [albumsForYou, setAlbumsForYou] = useState<DiscoveryItemDto[]>([]);
  const [moreFromArtists, setMoreFromArtists] = useState<DiscoveryItemDto[]>([]);
  const [searchResults, setSearchResults] = useState<SearchPayload | null>(null);
  const [detail, setDetail] = useState<CatalogueDetail | null>(null);
  const [selectedAlbumDetail, setSelectedAlbumDetail] = useState<CatalogueDetail | null>(null);
  const [selectedAlbumLoading, setSelectedAlbumLoading] = useState(false);
  const [loadingHome, setLoadingHome] = useState(true);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [blockedArtists, setBlockedArtists] = useState<string[]>([]);
  const [blockedInput, setBlockedInput] = useState('');
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [blockedError, setBlockedError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [downloadingTrackId, setDownloadingTrackId] = useState('');
  const [playlists, setPlaylists] = useState<Array<{ id: number; name: string; canEdit?: boolean }>>([]);

  const openItem = useCallback((item: DiscoveryItemDto) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('q');
      next.delete('search');
      next.delete('album');
      next.set('type', item.type);
      next.set('provider', item.provider);
      next.set('id', item.externalId);
      return next;
    });
  }, [setParams]);

  const clearDetail = useCallback(() => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('type');
      next.delete('provider');
      next.delete('id');
      next.delete('album');
      return next;
    });
  }, [setParams]);

  const loadHome = useCallback(async (force = false) => {
    setRefreshing(force);
    setError('');
    try {
      const [base, artists, latest, more] = await Promise.all([
        getJson<HomePayload>('/api/discovery/home'),
        getJson<{ artists?: unknown[] }>('/api/discovery/recommended-artists?limit=36').catch(() => ({ artists: [] })),
        getJson<{ albums?: unknown[] }>('/api/discovery/latest-albums?limit=36').catch(() => ({ albums: [] })),
        getJson<{ albums?: unknown[] }>('/api/discovery/recommended-albums?limit=36').catch(() => ({ albums: [] })),
      ]);
      setHome(base);
      const recommendedArtists = Array.isArray(artists.artists) ? artists.artists.filter(isItem) : [];
      const latestAlbums = Array.isArray(latest.albums) ? latest.albums.filter(isItem) : [];
      setArtistsForYou(recommendedArtists.length ? recommendedArtists : (base.featuredArtists || []).filter(isItem));
      setAlbumsForYou(latestAlbums.length ? latestAlbums : (base.popularAlbums || []).filter(isItem));
      setMoreFromArtists(Array.isArray(more.albums) ? more.albums.filter(isItem) : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Discover could not be loaded.');
    } finally {
      setLoadingHome(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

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

  useEffect(() => {
    let active = true;
    void getJson<{ playlists?: Array<{ id: number; name: string; canEdit?: boolean }> }>('/api/playlists')
      .then((payload) => { if (active) setPlaylists(payload.playlists || []); })
      .catch(() => { if (active) setPlaylists([]); });
    return () => { active = false; };
  }, []);

  const addTrackToPlaylist = useCallback(async (track: CatalogueTrack, playlistId: number) => {
    setActionError('');
    setActionMessage('');
    try {
      const artist = track.artist || track.subtitle || 'Unknown Artist';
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
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Playlist update failed (HTTP ${response.status})`);
      const name = playlists.find((playlist) => playlist.id === playlistId)?.name || 'playlist';
      setActionMessage(track.localSongId ? `Added “${track.title}” to “${name}”.` : `Queued “${track.title}” for “${name}”.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Track could not be added to the playlist.');
    }
  }, [playlists]);

  const toggleFavorite = useCallback(async (track: CatalogueTrack) => {
    setActionError('');
    setActionMessage('');
    const artist = track.artist || track.subtitle || 'Unknown Artist';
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
        if (!response.ok) throw new Error(payload?.message || payload?.error || `Favourite update failed (HTTP ${response.status})`);
        setActionMessage(isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`);
      } else {
        const current = await getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>('/api/favorites/external');
        const isFavorite = (current.favorites || []).some((item) => item.provider === track.provider && item.externalId === track.externalId);
        const response = await fetch(`/api/favorites/external${isFavorite ? `/${encodeURIComponent(track.provider)}/${encodeURIComponent(track.externalId)}` : ''}`, {
          method: isFavorite ? 'DELETE' : 'PUT',
          credentials: 'include',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          ...(!isFavorite ? {
            body: JSON.stringify({
              provider: track.provider,
              externalId: track.externalId,
              title: track.title,
              artist,
              album: track.album,
              artworkUrl: track.artworkUrl,
              duration: track.duration,
              externalUrl: track.externalUrl,
            }),
          } : {}),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload?.message || payload?.error || `Favourite update failed (HTTP ${response.status})`);
        setActionMessage(isFavorite ? `Removed “${track.title}” from favourites.` : `Added “${track.title}” to favourites.`);
      }
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Favourite could not be updated.');
    }
  }, []);

  const downloadTrack = useCallback(async (track: CatalogueTrack) => {
    setDownloadingTrackId(track.id);
    setActionError('');
    setActionMessage('');
    const artist = track.artist || track.subtitle || 'Unknown Artist';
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
          artist,
          artworkUrl: track.artworkUrl,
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
      const queued = Number(payload?.queuedCount ?? 0);
      const reused = Array.isArray(payload?.reusedLocalSongIds) ? payload.reusedLocalSongIds.length : 0;
      const alreadyQueued = Array.isArray(payload?.tracks)
        ? payload.tracks.filter((item: { action?: string }) => item.action === 'already_queued').length
        : 0;
      if (queued > 0) setActionMessage(`Queued “${track.title}” for download.`);
      else if (reused > 0) setActionMessage(`“${track.title}” is already available in your Yimzo library.`);
      else if (alreadyQueued > 0) setActionMessage(`“${track.title}” is already in the download queue.`);
      else setActionMessage(`The request for “${track.title}” was accepted.`);

      if (selectedType && selectedProvider && selectedId) {
        try {
          const refreshed = await getJson<CatalogueDetail>(
            `/api/discovery/${encodeURIComponent(selectedType)}s/${encodeURIComponent(selectedProvider)}/${encodeURIComponent(selectedId)}`,
          );
          setDetail(refreshed);
        } catch {
          // Detail refresh failure must not hide accepted queue result.
        }
      }
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Track could not be queued for download.');
    } finally {
      setDownloadingTrackId('');
    }
  }, [selectedType, selectedProvider, selectedId]);

  const loadBlockedArtists = useCallback(async () => {
    setBlockedLoading(true);
    setBlockedError('');
    try {
      const data = await getJson<{ artists?: Array<{ artist?: string }> }>('/api/discovery/blocked');
      setBlockedArtists((data.artists || []).map((item) => item.artist || '').filter(Boolean));
    } catch (cause) {
      setBlockedError(cause instanceof Error ? cause.message : 'Hidden artists could not be loaded.');
    } finally {
      setBlockedLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBlockedArtists();
  }, [loadBlockedArtists]);

  const blockArtist = async (artist: string) => {
    const name = artist.trim();
    if (!name) return;
    setBlockedError('');
    try {
      const response = await fetch('/api/discovery/blocked', {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ artist: name }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
      setBlockedArtists((payload.artists || []).map((item: { artist?: string }) => item.artist || '').filter(Boolean));
      setBlockedInput('');
      void loadHome(true);
    } catch (cause) {
      setBlockedError(cause instanceof Error ? cause.message : 'Artist could not be hidden.');
    }
  };

  const unblockArtist = async (artist: string) => {
    setBlockedError('');
    try {
      const response = await fetch('/api/discovery/blocked?artist=' + encodeURIComponent(artist), {
        method: 'DELETE',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
      setBlockedArtists((payload.artists || []).map((item: { artist?: string }) => item.artist || '').filter(Boolean));
      void loadHome(true);
    } catch (cause) {
      setBlockedError(cause instanceof Error ? cause.message : 'Artist could not be unhidden.');
    }
  };

  useEffect(() => {
    setInput(query);
    if (!query) {
      setSearchResults(null);
      setLoadingSearch(false);
      return;
    }
    const controller = new AbortController();
    setLoadingSearch(true);
    setError('');
    const timer = window.setTimeout(() => {
      const searchParams = new URLSearchParams({ q: query });
      if (filter !== 'all') searchParams.set('type', filter);
      void getJson<SearchPayload>('/api/discovery/search?' + searchParams.toString(), controller.signal)
        .then((data) => setSearchResults(data))
        .catch((cause) => {
          if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Search failed.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSearch(false);
        });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, filter]);

  useEffect(() => {
    if (!selectedType || !selectedProvider || !selectedId) {
      setDetail(null);
      setDetailError('');
      return;
    }
    const controller = new AbortController();
    setLoadingDetail(true);
    setDetailError('');
    setDetail(null);
    void getJson<CatalogueDetail>(
      `/api/discovery/${encodeURIComponent(selectedType)}s/${encodeURIComponent(selectedProvider)}/${encodeURIComponent(selectedId)}`,
      controller.signal,
    )
      .then((data) => setDetail(data))
      .catch((cause) => {
        if (!controller.signal.aborted) setDetailError(cause instanceof Error ? cause.message : 'Catalogue details could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDetail(false);
      });
    return () => controller.abort();
  }, [selectedType, selectedProvider, selectedId]);

  useEffect(() => {
    if (selectedType !== 'artist' || !selectedProvider || !selectedAlbumId) {
      setSelectedAlbumDetail(null);
      setSelectedAlbumLoading(false);
      return;
    }
    const controller = new AbortController();
    setSelectedAlbumLoading(true);
    void getJson<CatalogueDetail>(
      `/api/discovery/albums/${encodeURIComponent(selectedProvider)}/${encodeURIComponent(selectedAlbumId)}`,
      controller.signal,
    )
      .then(setSelectedAlbumDetail)
      .catch(() => {
        if (!controller.signal.aborted) setSelectedAlbumDetail(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSelectedAlbumLoading(false);
      });
    return () => controller.abort();
  }, [selectedType, selectedProvider, selectedAlbumId]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const value = input.trim();
    if (!value) {
      setParams({});
      return;
    }
    const next = [value, ...recent.filter((term) => term.toLowerCase() !== value.toLowerCase())].slice(0, 8);
    setRecent(next);
    try {
      window.localStorage.setItem('yimzo_discover_recent', JSON.stringify(next));
    } catch {
      /* storage optional */
    }
    setFilter('all');
    setParams({ q: value });
  };

  const clearSearch = () => {
    setInput('');
    setParams({});
  };

  const finderChips = useMemo(() => {
    const songsCount = searchResults?.catalogueSongs?.length ?? 0;
    const albumsCount = searchResults?.catalogueAlbums?.length ?? 0;
    const artistsCount = searchResults?.catalogueArtists?.length ?? 0;
    const playlistsCount = searchResults?.cataloguePlaylists?.length ?? 0;
    return [
      { id: 'all' as const, label: 'All' },
      { id: 'song' as const, label: 'Songs', count: songsCount },
      { id: 'album' as const, label: 'Albums', count: albumsCount },
      { id: 'artist' as const, label: 'Artists', count: artistsCount },
      { id: 'playlist' as const, label: 'Playlists', count: playlistsCount },
    ];
  }, [searchResults]);

  const allSearchItems = useMemo(() => {
    if (!searchResults) return [];
    const groups: Array<{ type: Filter; items: DiscoveryItemDto[] }> = [
      { type: 'song', items: searchResults.catalogueSongs || [] },
      { type: 'album', items: searchResults.catalogueAlbums || [] },
      { type: 'artist', items: searchResults.catalogueArtists || [] },
      { type: 'playlist', items: searchResults.cataloguePlaylists || [] },
    ];
    return groups.filter((group) => filter === 'all' || filter === group.type);
  }, [searchResults, filter]);

  const isBrowsing = Boolean(selectedType && selectedProvider && selectedId);
  const currentEntity = detail?.entity;

  return (
    <div className="flex flex-col gap-8 pb-8" data-page="discover">
      {/* Downtify DiscoverHubView top Finder search + recent searches */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,42rem)_minmax(0,1fr)] lg:items-start lg:gap-10">
        <form onSubmit={submitSearch} role="search" className="flex min-w-0 items-center gap-2">
          <span className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-[12px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] pl-3.5 pr-1.5 transition-colors focus-within:border-[var(--yimzo-accent,#F472B6)]">
            <Search size={18} className="shrink-0 text-[var(--c-faint,#5d616a)]" />
            <label htmlFor="finder-search" className="sr-only">
              Search artists, albums and songs
            </label>
            <input
              id="finder-search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              placeholder="Search artists, albums and songs…"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[var(--c-text,#ecedef)] outline-none placeholder:text-[var(--c-faint,#5d616a)] [&::-webkit-search-cancel-button]:hidden"
            />
            {input && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear search"
                className="flex size-8 items-center justify-center rounded-lg text-[var(--c-faint,#5d616a)] hover:text-[var(--c-text,#ecedef)]"
              >
                <X size={16} />
              </button>
            )}
          </span>
          <UiButton
            type="submit"
            variant="primary"
            icon={<Search size={16} />}
            disabled={!input.trim()}
            className="!h-11"
          >
            Search
          </UiButton>
        </form>

        {recent.length > 0 && (
          <section className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="eyebrow">Recent searches</h2>
              <button
                type="button"
                onClick={() => {
                  setRecent([]);
                  try {
                    window.localStorage.removeItem('yimzo_discover_recent');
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
              {recent.slice(0, 6).map((term) => (
                <button
                  key={term}
                  type="button"
                  aria-current={term === query ? 'true' : undefined}
                  onClick={() => {
                    setInput(term);
                    setParams({ q: term });
                  }}
                  className={`flex h-8 max-w-full items-center gap-2 rounded-full bg-[var(--c-surface-2,#1a1b1f)] px-3 text-[13px] text-[var(--c-text-3,#b5b8bf)] transition hover:bg-[var(--c-raised,#25262b)] ${
                    term === query ? 'ring-1 ring-[var(--yimzo-accent,#F472B6)]' : ''
                  }`}
                >
                  <Clock3 size={13} className="shrink-0 text-[var(--c-faint,#5d616a)]" />
                  <span className="truncate">{term}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {(actionMessage || actionError) && (
        <p
          role={actionError ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-xs ${
            actionError ? 'bg-rose-400/10 text-rose-200' : 'bg-emerald-400/10 text-emerald-200'
          }`}
        >
          {actionError || actionMessage}
        </p>
      )}

      {isBrowsing ? (
        <section className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <UiButton variant="ghost" size="sm" icon={<ArrowLeft size={15} />} onClick={clearDetail}>
              Back to Discover
            </UiButton>
            {currentEntity?.externalUrl && (
              <a
                href={currentEntity.externalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--c-muted,#8b8f98)] hover:text-white"
              >
                <span>Open source</span>
                <ExternalLink size={13} />
              </a>
            )}
          </div>

          {loadingDetail && <UiSkeletonRows count={6} />}
          {detailError && <CatalogueEmpty title="Could not load this catalogue item" body={detailError} />}
          {detail && (
            <div className="space-y-8">
              <CollectionHero
                kicker={`${detail.entity.type} · ${detail.entity.provider}`}
                title={detail.entity.title}
                cover={detail.entity.artworkUrl}
                kind={detail.entity.type === 'song' ? 'album' : detail.entity.type}
                round={detail.entity.type === 'artist'}
                subtitle={[
                  detail.entity.subtitle || detail.entity.artist || '',
                  detail.entity.releaseYear ? String(detail.entity.releaseYear) : '',
                  detail.entity.trackCount ? `${detail.entity.trackCount} tracks` : '',
                  detail.fans ? `${detail.fans.toLocaleString()} fans` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />

              {detail.bio && (
                <p className="max-w-3xl text-sm leading-6 text-[var(--c-muted,#8b8f98)]">{detail.bio}</p>
              )}

              {detail.providerWarnings?.length ? (
                <p className="text-xs text-amber-200/80">{detail.providerWarnings.join(' ')}</p>
              ) : null}

              {detail.entity.type === 'artist' ? (
                <>
                  <div className="grid gap-6 xl:grid-cols-[minmax(250px,0.85fr)_minmax(280px,1fr)_minmax(320px,1.25fr)]">
                    <CatalogueSection title="Popular tracks" subtitle="The artist's most popular songs">
                      <CatalogueTrackRows
                        tracks={detail.tracks.slice(0, 12)}
                        onOpen={(track) => openItem(track)}
                        onPlay={playTrack}
                        onDownload={downloadTrack}
                        downloadingTrackId={downloadingTrackId}
                        onToggleFavorite={toggleFavorite}
                        playlists={playlists}
                        onAddToPlaylist={addTrackToPlaylist}
                      />
                    </CatalogueSection>
                    <CatalogueSection title="Discography" subtitle="Select an album to view its tracklist">
                      {(detail.albums || []).length ? (
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-2">
                          {(detail.albums || []).map((album) => (
                            <CatalogueArtworkCard
                              key={album.id}
                              item={album}
                              kind="album"
                              onOpen={() =>
                                setParams((current) => {
                                  const next = new URLSearchParams(current);
                                  next.set('album', album.externalId);
                                  return next;
                                })
                              }
                            />
                          ))}
                        </div>
                      ) : (
                        <CatalogueEmpty title="No albums listed" />
                      )}
                    </CatalogueSection>
                    <CatalogueSection
                      title={selectedAlbumDetail?.entity.title || 'Album tracklist'}
                      subtitle={
                        selectedAlbumDetail
                          ? selectedAlbumDetail.entity.subtitle || 'Selected album'
                          : 'Choose an album from the discography'
                      }
                    >
                      {selectedAlbumLoading ? (
                        <UiSkeletonRows count={5} />
                      ) : selectedAlbumDetail ? (
                        <CatalogueTrackRows
                          tracks={selectedAlbumDetail.tracks}
                          onOpen={(track) => openItem(track)}
                          onPlay={playTrack}
                          onDownload={downloadTrack}
                          downloadingTrackId={downloadingTrackId}
                          onToggleFavorite={toggleFavorite}
                          playlists={playlists}
                          onAddToPlaylist={addTrackToPlaylist}
                        />
                      ) : (
                        <CatalogueEmpty title="Select an album" body="Its songs will appear here." />
                      )}
                    </CatalogueSection>
                  </div>
                  {(detail.relatedArtists || []).length > 0 && (
                    <CatalogueSection title="Related artists" subtitle="Artists with a similar sound">
                      <CatalogueGrid items={detail.relatedArtists || []} kind="artist" onOpen={openItem} />
                    </CatalogueSection>
                  )}
                </>
              ) : (
                <CatalogueSection
                  title={detail.entity.type === 'song' ? 'Track information' : 'Tracklist'}
                  subtitle={
                    detail.entity.type === 'playlist'
                      ? 'Tracks in this playlist'
                      : detail.entity.type === 'album'
                        ? 'Album songs in catalogue order'
                        : undefined
                  }
                >
                  <CatalogueTrackRows
                    tracks={detail.tracks}
                    onOpen={(track) => openItem(track)}
                    onPlay={playTrack}
                    onDownload={downloadTrack}
                    downloadingTrackId={downloadingTrackId}
                    onToggleFavorite={toggleFavorite}
                    playlists={playlists}
                    onAddToPlaylist={addTrackToPlaylist}
                  />
                </CatalogueSection>
              )}
            </div>
          )}
        </section>
      ) : query ? (
        <section className="flex flex-col gap-6">
          <div className="flex flex-col gap-4">
            <PageHeader
              title={`Results for “${query}”`}
              subtitle={loadingSearch ? 'Searching catalogue…' : 'Browse matching songs, albums, artists, and playlists.'}
            />
            <UiChips items={finderChips} value={filter} onChange={setFilter} ariaLabel="Filter Finder results" />
          </div>

          {error && <CatalogueEmpty title="Search unavailable" body={error} />}
          {loadingSearch && !searchResults && <UiSkeletonRows count={6} />}
          {searchResults && allSearchItems.every((group) => group.items.length === 0) && (
            <CatalogueEmpty title="No results found" body="Try another artist, album or song title." />
          )}
          {searchResults &&
            allSearchItems.map((group) =>
              group.items.length > 0 ? (
                <CatalogueSection
                  key={group.type}
                  title={
                    group.type === 'song'
                      ? 'Songs'
                      : group.type === 'album'
                        ? 'Albums'
                        : group.type === 'artist'
                          ? 'Artists'
                          : 'Playlists'
                  }
                >
                  {group.type === 'song' ? (
                    <div className="-mx-2 sm:-mx-3">
                      <CatalogueTrackRows
                        tracks={group.items as CatalogueTrack[]}
                        onOpen={(track) => openItem(track)}
                        onPlay={playTrack}
                        onDownload={downloadTrack}
                        downloadingTrackId={downloadingTrackId}
                        onToggleFavorite={toggleFavorite}
                        playlists={playlists}
                        onAddToPlaylist={addTrackToPlaylist}
                      />
                    </div>
                  ) : (
                    <CatalogueGrid
                      items={group.items}
                      kind={group.type as 'album' | 'artist' | 'playlist'}
                      onOpen={openItem}
                    />
                  )}
                </CatalogueSection>
              ) : null,
            )}
        </section>
      ) : (
        <section className="flex flex-col gap-8">
          <PageHeader
            title="Discover"
            subtitle="Explore artists, albums, songs, and playlists curated for your library."
          >
            <UiButton
              variant="ghost"
              icon={<Eye size={16} />}
              onClick={() => setHiddenOpen(true)}
            >
              Hidden artists{blockedArtists.length > 0 ? ` (${blockedArtists.length})` : ''}
            </UiButton>
            <UiButton
              icon={<RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />}
              loading={refreshing}
              onClick={() => void loadHome(true)}
            >
              Refresh
            </UiButton>
          </PageHeader>

          {error && <CatalogueEmpty title="Discover data unavailable" body={error} />}

          {loadingHome && !home && (
            <div
              className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6"
              aria-busy="true"
              aria-label="Loading recommendations"
            >
              {Array.from({ length: 12 }, (_, index) => (
                <div key={index} className="flex flex-col gap-2.5">
                  <UiSkeleton className="aspect-square w-full !rounded-full" />
                  <UiSkeleton className="mx-auto h-4 w-2/3" />
                </div>
              ))}
            </div>
          )}

          {home && (
            <>
              {!artistsForYou.length &&
                !albumsForYou.length &&
                !moreFromArtists.length &&
                !(home.curatedPlaylists || []).length && (
                  <CatalogueEmpty
                    title="Your Discover shelves are empty"
                    body="There are no recommendations to show right now. Refresh or search for an artist, album, or song to get started."
                  />
                )}

              {artistsForYou.length > 0 && (
                <CatalogueSection
                  title="Artists for you"
                  subtitle="Artists selected from your listening activity"
                  action={
                    artistsForYou.length > 12 ? (
                      <UiButton
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowAllArtists((value) => !value)}
                      >
                        {showAllArtists ? 'Show less' : `Show all (${artistsForYou.length})`}
                      </UiButton>
                    ) : undefined
                  }
                >
                  <CatalogueGrid
                    items={showAllArtists ? artistsForYou : artistsForYou.slice(0, 12)}
                    kind="artist"
                    onOpen={openItem}
                  />
                </CatalogueSection>
              )}

              {albumsForYou.length > 0 && (
                <CatalogueSection
                  title="Albums for you"
                  subtitle="New and popular releases from the music catalogue"
                >
                  <CatalogueGrid items={albumsForYou} kind="album" onOpen={openItem} />
                </CatalogueSection>
              )}

              {moreFromArtists.length > 0 && (
                <CatalogueSection
                  title="More from your artists"
                  subtitle="More albums by artists in your listening history"
                >
                  <CatalogueGrid items={moreFromArtists} kind="album" onOpen={openItem} />
                </CatalogueSection>
              )}

              {(home.curatedPlaylists || []).length > 0 && (
                <CatalogueSection
                  title="Playlists for you"
                  subtitle="Curated playlists to explore"
                >
                  <CatalogueGrid
                    items={home.curatedPlaylists || []}
                    kind="playlist"
                    onOpen={openItem}
                  />
                </CatalogueSection>
              )}

              {home.providerWarnings?.length ? (
                <p className="text-xs text-amber-200/80">{home.providerWarnings.join(' ')}</p>
              ) : null}
            </>
          )}
        </section>
      )}

      {hiddenOpen && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hidden-artists-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHiddenOpen(false);
          }}
        >
          <section className="relative z-10 flex max-h-[min(80vh,640px)] w-full max-w-lg flex-col overflow-hidden rounded-[18px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface,#141518)] shadow-2xl">
            <header className="flex items-start justify-between border-b border-solid border-[var(--c-line,#1c1d21)] px-5 py-4">
              <div>
                <h2 id="hidden-artists-title" className="text-base font-bold text-[var(--c-text,#ecedef)]">
                  Hidden artists
                </h2>
                <p className="mt-1 text-xs text-[var(--c-muted,#8b8f98)]">
                  Artists hidden here will be excluded from your Discover recommendations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHiddenOpen(false)}
                aria-label="Close"
                className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void blockArtist(blockedInput);
              }}
              className="flex gap-2 border-b border-solid border-[var(--c-line,#1c1d21)] p-4"
            >
              <input
                value={blockedInput}
                onChange={(event) => setBlockedInput(event.target.value)}
                placeholder="Enter an artist name…"
                aria-label="Artist name to hide"
                className="h-10 min-w-0 flex-1 rounded-[10px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-bg,#0b0c0e)] px-3 text-sm text-[var(--c-text,#ecedef)] outline-none placeholder:text-[var(--c-faint,#5d616a)] focus:border-[var(--yimzo-accent,#F472B6)]"
              />
              <UiButton type="submit" variant="primary" disabled={!blockedInput.trim()}>
                Hide
              </UiButton>
            </form>
            {blockedError && (
              <p role="alert" className="mx-4 mt-3 rounded-lg bg-rose-400/10 px-3 py-2 text-xs text-rose-200">
                {blockedError}
              </p>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {blockedLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500">
                  <Loader2 size={14} className="animate-spin" />
                  Loading hidden artists…
                </div>
              ) : blockedArtists.length ? (
                <ul className="space-y-1">
                  {blockedArtists.map((artist) => (
                    <li
                      key={artist}
                      className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.04]"
                    >
                      <Sparkles size={14} className="shrink-0 text-[var(--c-faint,#5d616a)]" />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--c-text,#ecedef)]">
                        {artist}
                      </span>
                      <UiButton size="sm" variant="ghost" onClick={() => void unblockArtist(artist)}>
                        Unhide
                      </UiButton>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-10 text-center text-xs text-[var(--c-muted,#8b8f98)]">No hidden artists.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
