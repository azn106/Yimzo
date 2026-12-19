import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { Search, Play, Download, Mic, RefreshCw, ChevronRight, ChevronLeft, ArrowLeft, AlertCircle, ListMusic, Trash2, Plus, Check, Loader2, X, Eye, EyeOff, BookmarkCheck, BookmarkPlus } from 'lucide-react';
import type { DiscoveryEntityType, DiscoveryItemDto, LibraryEntryDto } from '../types/catalogue';
import { Playlist } from '../types';
import CreatePlaylistModal from '../components/playlist/CreatePlaylistModal';
import EditPlaylistModal from '../components/playlist/EditPlaylistModal';
import LyricsEditorModal from '../components/LyricsEditorModal';
import SharePlaylistModal from '../components/playlist/SharePlaylistModal';
import AddSongsModal from '../components/playlist/AddSongsModal';
import PlaylistsGrid from '../components/playlist/PlaylistsGrid';
import PlaylistDetailView from '../components/playlist/PlaylistDetailView';
import JukeboxSongCard from '../components/jukebox/JukeboxSongCard';
import JukeboxAlbumCard from '../components/jukebox/JukeboxAlbumCard';
import JukeboxPlaylistCard from '../components/jukebox/JukeboxPlaylistCard';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import YimlyDiscoverySection, { type DiscoveryHomeData, type DiscoverySearchData } from '../components/jukebox/YimlyDiscoverySection';
import YimlyEntityDetailView from '../components/jukebox/YimlyEntityDetailView';
import { clearAuthToken } from '../lib/auth';
import { formatDurationSeconds, getCatalogueStateVisual, resolveAlbumArtworkSrc, resolveArtistArtworkSrc } from '../lib/catalogue-state';
import { usePlayback, PlaybackSong } from '../context/PlaybackContext';
import { useReplacementQueue } from '../context/ReplacementContext';

export default function Library() {
  const { refresh: refreshReplacements } = useReplacementQueue();
  const { user } = useOutletContext<{ user: any }>() || {};
  const location = useLocation();
  const navigate = useNavigate();
  const routeParams = useParams<{ id?: string; provider?: string; externalId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as 'home' | 'artists' | 'albums' | 'songs' | 'playlists' | null;
  const tab = tabParam && ['home', 'artists', 'albums', 'songs', 'playlists'].includes(tabParam) ? tabParam : 'home';
  const isDiscoverRoute = location.pathname === '/' || location.pathname.startsWith('/discover');

  const setTab = (newTab: 'home' | 'artists' | 'albums' | 'songs' | 'playlists') => {
    if (newTab === 'home') {
      navigate('/library');
    } else {
      navigate(`/library?tab=${newTab}`);
    }
  };

  const [search, setSearch] = useState('');
  const [stats, setStats] = useState({ artists: 0, albums: 0, songs: 0, playlists: 0 });
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
  };
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const [discoveryHome, setDiscoveryHome] = useState<DiscoveryHomeData | null>(null);
  const [recommendedArtists, setRecommendedArtists] = useState<DiscoveryItemDto[]>([]);
  const [recommendedArtistsLoading, setRecommendedArtistsLoading] = useState(false);
  const [recommendedAlbums, setRecommendedAlbums] = useState<DiscoveryItemDto[]>([]);
  const [recommendedAlbumsLoading, setRecommendedAlbumsLoading] = useState(false);
  const [recommendedSongs, setRecommendedSongs] = useState<DiscoveryItemDto[]>([]);
  const [recommendedSongsLoading, setRecommendedSongsLoading] = useState(false);
  const [latestAlbums, setLatestAlbums] = useState<DiscoveryItemDto[]>([]);
  const [latestAlbumsWarnings, setLatestAlbumsWarnings] = useState<string[]>([]);
  const [latestAlbumsLoading, setLatestAlbumsLoading] = useState(false);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoverySearch, setDiscoverySearch] = useState<DiscoverySearchData | null>(null);
  const [discoverySearchLoading, setDiscoverySearchLoading] = useState(false);
  const [artistCatalogueQuery, setArtistCatalogueQuery] = useState('');
  const [artistCatalogueResults, setArtistCatalogueResults] = useState<DiscoveryItemDto[]>([]);
  const [artistCatalogueLoading, setArtistCatalogueLoading] = useState(false);
  const [artistCatalogueError, setArtistCatalogueError] = useState<string | null>(null);
  const [busyDiscoveryKeys, setBusyDiscoveryKeys] = useState<Set<string>>(new Set());
  const [libraryEntries, setLibraryEntries] = useState<LibraryEntryDto[]>([]);
  const [externalFavoriteKeys, setExternalFavoriteKeys] = useState<Set<string>>(new Set());
  const [showUnavailableEntries, setShowUnavailableEntries] = useState(true);
  
  const [artists, setArtists] = useState<any[]>([]);
  const [hasMoreArtists, setHasMoreArtists] = useState(false);
  const [loadingMoreArtists, setLoadingMoreArtists] = useState(false);
  const artistsLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const artistsNextCursorRef = useRef<string | null>(null);
  const loadingMoreArtistsRef = useRef(false);
  const ARTISTS_PAGE_SIZE = 40;
  const [albums, setAlbums] = useState<any[]>([]);
  const [hasMoreAlbums, setHasMoreAlbums] = useState(false);
  const [loadingMoreAlbums, setLoadingMoreAlbums] = useState(false);
  const albumsLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const albumsNextCursorRef = useRef<string | null>(null);
  const loadingMoreAlbumsRef = useRef(false);
  const ALBUMS_PAGE_SIZE = 40;
  const [entityCardLayout, setEntityCardLayout] = useState<'grid' | 'list'>('grid');
  const [songs, setSongs] = useState<any[]>([]);
  const [songsSort, setSongsSort] = useState<'artist' | 'title' | 'album' | 'recent' | 'oldest' | 'duration'>(() => {
    const savedSort = window.localStorage.getItem('yimly-songs-sort');
    const validSorts = ['artist', 'title', 'album', 'recent', 'oldest', 'duration'] as const;
    return validSorts.includes(savedSort as (typeof validSorts)[number])
      ? savedSort as (typeof validSorts)[number]
      : 'artist';
  });
  const [hasMoreSongs, setHasMoreSongs] = useState(false);
  const songsSortQuery = songsSort === 'oldest'
    ? 'sort=recent&order=asc'
    : songsSort === 'recent'
      ? 'sort=recent&order=desc'
      : `sort=${songsSort}`;
  const [loadingMoreSongs, setLoadingMoreSongs] = useState(false);
  const songsLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const songsRequestOffsetRef = useRef(0);
  const loadingMoreSongsRef = useRef(false);
  const SONGS_PAGE_SIZE = 50;
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [, setSearchResults] = useState<any[]>([]);

  // Detailed view states
  const [selectedArtist, setSelectedArtist] = useState<any | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<any | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [artistArtworkVersions, setArtistArtworkVersions] = useState<Record<number, number>>({});
  const [refreshingArtistId, setRefreshingArtistId] = useState<number | null>(null);
  const [artistArtworkErrors, setArtistArtworkErrors] = useState<Record<number, boolean>>({});

  // Sidebar Jukebox navigation must exit detail views even if the target URL is unchanged.
  useEffect(() => {
    const clearLibraryDetail = () => {
      setSelectedArtist(null);
      setSelectedAlbum(null);
      setSelectedPlaylist(null);
    };

    window.addEventListener('yimly:navigate-library-section', clearLibraryDetail);
    return () => window.removeEventListener('yimly:navigate-library-section', clearLibraryDetail);
  }, []);

  // Modals state
  const [isCreatePlaylistOpen, setIsCreatePlaylistOpen] = useState(false);
  const [isEditPlaylistOpen, setIsEditPlaylistOpen] = useState(false);
  const [editorState, setEditorState] = useState<{isOpen: boolean, songId: number | null, title: string, format: 'lrc'|'elrc'}>({isOpen: false, songId: null, title: '', format: 'lrc'});
  const [isSharePlaylistOpen, setIsSharePlaylistOpen] = useState(false);
  const [isAddSongsOpen, setIsAddSongsOpen] = useState(false);
  const [activeModalPlaylist, setActiveModalPlaylist] = useState<Playlist | null>(null);

  const [replaceSourceModal, setReplaceSourceModal] = useState<{
    isOpen: boolean;
    songId: number | null;
    songTitle: string;
    songArtist: string;
    youtubeUrl: string;
    loading: boolean;
    error: string | null;
    successMsg: string | null;
  }>({
    isOpen: false,
    songId: null,
    songTitle: '',
    songArtist: '',
    youtubeUrl: '',
    loading: false,
    error: null,
    successMsg: null,
  });

  const [replaceInstrumentalModal, setReplaceInstrumentalModal] = useState<{
    isOpen: boolean;
    songId: number | null;
    songTitle: string;
    songArtist: string;
    loading: boolean;
    error: string | null;
    successMsg: string | null;
  }>({
    isOpen: false,
    songId: null,
    songTitle: '',
    songArtist: '',
    loading: false,
    error: null,
    successMsg: null,
  });

  const [addToPlaylistModal, setAddToPlaylistModal] = useState<{
    isOpen: boolean;
    song: any | null;
    addingToId: number | null;
    successPlaylistId: number | null;
    error: string | null;
  }>({
    isOpen: false,
    song: null,
    addingToId: null,
    successPlaylistId: null,
    error: null,
  });

  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    song: any | null;
    deleting: boolean;
  }>({
    isOpen: false,
    song: null,
    deleting: false,
  });

  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queuedSongId, setQueuedSongId] = useState<number | null>(null);
  const [playingAll, setPlayingAll] = useState(false);
  // Horizontal featured-playlist rail. Cards are sized to roughly twice an album card.
  const playlistRailRef = useRef<HTMLDivElement | null>(null);
  const scrollPlaylistRail = (direction: -1 | 1) => {
    playlistRailRef.current?.scrollBy({
      left: direction * Math.max(320, Math.round((playlistRailRef.current?.clientWidth || 360) * 0.75)),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  // Favourites tracking state
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(new Set());
  const [favoritingSongIds, setFavoritingSongIds] = useState<Set<number>>(new Set());

  const handleToggleFavorite = async (songId: number) => {
    if (favoritingSongIds.has(songId)) return;
    const isCurrentlyFavorited = favoriteIds.has(songId);

    // Optimistic update
    setFavoriteIds(prev => {
      const next = new Set(prev);
      if (isCurrentlyFavorited) {
        next.delete(songId);
      } else {
        next.add(songId);
      }
      return next;
    });

    setFavoritingSongIds(prev => new Set(prev).add(songId));

    try {
      const res = await fetch(`/api/favorites/${songId}`, {
        method: isCurrentlyFavorited ? 'DELETE' : 'POST',
      });
      if (!res.ok) {
        throw new Error('Failed to update favorite status');
      }
    } catch (err) {
      console.error('Error toggling favorite:', err);
      // Rollback on failure
      setFavoriteIds(prev => {
        const next = new Set(prev);
        if (isCurrentlyFavorited) {
          next.add(songId);
        } else {
          next.delete(songId);
        }
        return next;
      });
    } finally {
      setFavoritingSongIds(prev => {
        const next = new Set(prev);
        next.delete(songId);
        return next;
      });
    }
  };

  const { 
    currentSong: jukeboxCurrentSong, 
    isPlaying: jukeboxIsPlaying, 
    playSong: playJukeboxSong, 
    playQueue: playJukeboxQueue, 
    togglePlay: toggleJukeboxPlay, 
    addToQueue: addSongToJukeboxQueue 
  } = usePlayback();

  const handlePlayInJukebox = (song: any, songList?: any[], index?: number) => {
    if (jukeboxCurrentSong?.id === song.id) {
      toggleJukeboxPlay();
      return;
    }
    const formatted: PlaybackSong = {
      id: song.id,
      title: song.title,
      artist: song.artist || 'Unknown Artist',
      artists: song.artists,
      album: song.album,
      albumId: song.albumId,
      duration: song.duration,
      genre: song.genre ?? null,
      hasArtwork: song.hasArtwork ?? Boolean(song.artworkUrl),
      hasInstrumental: song.hasInstrumental,
      hasVocal: song.hasVocal,
      artworkPath: song.artworkPath,
      variant: song.variant,
    };
    const formattedList = (songList || [song]).map(s => ({
      id: s.id,
      title: s.title,
      artist: s.artist || 'Unknown Artist',
      artists: s.artists,
      album: s.album,
      albumId: s.albumId,
      duration: s.duration,
      genre: s.genre ?? null,
      hasArtwork: s.hasArtwork ?? Boolean(s.artworkUrl),
      hasInstrumental: s.hasInstrumental,
      hasVocal: s.hasVocal,
      artworkPath: s.artworkPath,
      variant: s.variant,
    }));
    playJukeboxSong(formatted, formattedList, index);
  };

  const handlePlayLocalSongById = async (songId: number, queueIds?: number[]) => {
    const knownMap = new Map<number, any>(songs.map((s) => [s.id, s]));
    const target = knownMap.get(songId);
    if (target) {
      const queueList = (queueIds ?? [songId])
        .map((id) => knownMap.get(id))
        .filter(Boolean);
      const startIndex = Math.max(0, queueList.findIndex((s) => s.id === songId));
      handlePlayInJukebox(target, queueList.length ? queueList : [target], startIndex);
      return;
    }
    try {
      const res = await fetch(`/api/songs/${songId}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Song is unavailable for playback');
      const data = await res.json();
      const loadedSong = data?.song ?? data;
      if (loadedSong?.id) {
        handlePlayInJukebox(loadedSong, [loadedSong], 0);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start playback', 'error');
    }
  };

  const handleQueueInJukebox = (song: any) => {
    addSongToJukeboxQueue({
      id: song.id,
      title: song.title,
      artist: song.artist || 'Unknown Artist',
      artists: song.artists,
      album: song.album,
      albumId: song.albumId,
      duration: song.duration,
      genre: song.genre ?? null,
      hasArtwork: song.hasArtwork ?? Boolean(song.artworkUrl),
      hasInstrumental: song.hasInstrumental,
      hasVocal: song.hasVocal,
      artworkPath: song.artworkPath,
      variant: song.variant,
    });
  };

  const handleOpenReplaceSource = async (song: any) => {
    let existingUrl = '';
    try {
      const res = await fetch(`/api/songs/${song.id}/verified-source`);
      if (res.ok) {
        const data = await res.json();
        if (data.verifiedSource?.youtubeUrl) {
          existingUrl = data.verifiedSource.youtubeUrl;
        }
      }
    } catch {}

    setReplaceSourceModal({
      isOpen: true,
      songId: song.id,
      songTitle: song.title,
      songArtist: song.artist || 'Unknown Artist',
      youtubeUrl: existingUrl,
      loading: false,
      error: null,
      successMsg: null,
    });
  };

  const handleExecuteReplaceSource = async () => {
    if (!replaceSourceModal.songId || !replaceSourceModal.youtubeUrl.trim()) return;
    setReplaceSourceModal(prev => ({ ...prev, loading: true, error: null, successMsg: null }));

    try {
      refreshReplacements();
      const res = await fetch(`/api/songs/${replaceSourceModal.songId}/replace-audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtubeUrl: replaceSourceModal.youtubeUrl.trim() }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.details || 'Failed to replace recording source');
      }

      // The replacement is queued; close the dialog and let the song-card badge show progress.
      setReplaceSourceModal(prev => ({
        ...prev,
        isOpen: false,
        loading: false,
        error: null,
        successMsg: null,
      }));
      refreshReplacements();
    } catch (err: any) {
      setReplaceSourceModal(prev => ({
        ...prev,
        loading: false,
        error: err.message || 'Failed to replace recording source',
      }));
      refreshReplacements();
    }
  };

  const handleOpenReplaceInstrumental = (song: any) => {
    setReplaceInstrumentalModal({
      isOpen: true,
      songId: song.id,
      songTitle: song.title,
      songArtist: song.artist || 'Unknown Artist',
      loading: false,
      error: null,
      successMsg: null,
    });
  };

  const handleExecuteReplaceInstrumental = async () => {
    if (!replaceInstrumentalModal.songId) return;
    setReplaceInstrumentalModal(prev => ({ ...prev, loading: true, error: null, successMsg: null }));

    try {
      refreshReplacements();
      const res = await fetch(`/api/songs/${replaceInstrumentalModal.songId}/replace-instrumental`, {
        method: 'POST',
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.details || 'Failed to regenerate instrumental');
      }

      setReplaceInstrumentalModal(prev => ({
        ...prev,
        loading: false,
        successMsg: 'Instrumental regenerated and replaced successfully!',
      }));
      refreshReplacements();
    } catch (err: any) {
      setReplaceInstrumentalModal(prev => ({
        ...prev,
        loading: false,
        error: err.message || 'Failed to regenerate instrumental',
      }));
      refreshReplacements();
    }
  };

  const handleOpenAddToPlaylist = (song: any) => {
    setAddToPlaylistModal({
      isOpen: true,
      song,
      addingToId: null,
      successPlaylistId: null,
      error: null,
    });
  };

  const handleAddSongToSpecificPlaylist = async (playlistId: number) => {
    if (!addToPlaylistModal.song || addToPlaylistModal.addingToId) return;
    setAddToPlaylistModal(prev => ({ ...prev, addingToId: playlistId, error: null }));

    try {
      const res = await fetch(`/api/playlists/${playlistId}/songs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songIds: [addToPlaylistModal.song.id] }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Failed to add song' }));
        throw new Error(data.error || 'Failed to add song to playlist');
      }

      setPlaylists(prev => prev.map(p => p.id === playlistId ? { ...p, songCount: (p.songCount || 0) + 1 } : p));
      setAddToPlaylistModal(prev => ({
        ...prev,
        addingToId: null,
        successPlaylistId: playlistId,
      }));

      setTimeout(() => {
        setAddToPlaylistModal({ isOpen: false, song: null, addingToId: null, successPlaylistId: null, error: null });
      }, 1200);
    } catch (e: any) {
      setAddToPlaylistModal(prev => ({
        ...prev,
        addingToId: null,
        error: e.message || 'Failed to add song to playlist',
      }));
    }
  };

  const getSongCardActions = (song: any) => ({
    onAddToQueue: () => handleQueueInJukebox(song),
    isFavorite: favoriteIds.has(song.id),
    onToggleFavorite: () => handleToggleFavorite(song.id),
    onAddToPlaylist: () => handleOpenAddToPlaylist(song),
    onReplaceAudio: () => handleOpenReplaceSource(song),
    onReplaceInstrumental: () => handleOpenReplaceInstrumental(song),
    onDeleteSong: () => handleOpenDeleteConfirm(song),
  });

  const handleOpenDeleteConfirm = (song: any) => {
    setDeleteConfirmModal({
      isOpen: true,
      song,
      deleting: false,
    });
  };

  const handleConfirmDeleteSong = async () => {
    const song = deleteConfirmModal.song;
    if (!song || deleteConfirmModal.deleting) return;

    setDeleteConfirmModal(prev => ({ ...prev, deleting: true }));

    try {
      const res = await fetch(`/api/songs/${song.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error('You do not have permission to delete this song.');
        }
        throw new Error(data.error || 'Failed to delete song');
      }

      setSongs(prev => prev.filter(s => s.id !== song.id));
      setSearchResults(prev => prev.filter(item => !(item.type === 'song' && item.id === song.id)));
      setSelectedArtist(prev => prev?.songs ? { ...prev, songs: prev.songs.filter((s: any) => s.id !== song.id) } : prev);
      setSelectedAlbum(prev => prev?.songs ? { ...prev, songs: prev.songs.filter((s: any) => s.id !== song.id) } : prev);
      setStats(prev => ({ ...prev, songs: Math.max(0, prev.songs - 1) }));
      setQueuedSongId(prev => (prev === song.id ? null : prev));
      setDeleteConfirmModal({ isOpen: false, song: null, deleting: false });
    } catch (error: any) {
      showToast(error.message || 'Failed to delete song', 'error');
      setDeleteConfirmModal(prev => ({ ...prev, deleting: false }));
    }
  };

  const handlePlayPlaylistInJukebox = async (playlist: Playlist) => {
    try {
      let playlistSongs = playlist.songs;
      if (!playlistSongs) {
        const response = await fetch('/api/playlists/' + playlist.id);
        if (!response.ok) throw new Error('Could not load playlist songs.');
        const details = await response.json();
        playlistSongs = Array.isArray(details?.songs) ? details.songs : [];
      }

      if (!playlistSongs?.length) {
        showToast('This playlist has no songs to play yet.', 'info');
        return;
      }

      playJukeboxQueue(playlistSongs.map(song => ({
        id: song.id,
        title: song.title,
        artist: song.artist || 'Unknown Artist',
        artists: song.artists,
        album: song.album,
        albumId: song.albumId,
        duration: song.duration,
        hasArtwork: song.hasArtwork,
        hasInstrumental: song.hasInstrumental,
        hasVocal: song.hasVocal,
        variant: song.variant === 'instrumental' || song.variant === 'vocal' ? song.variant : 'original',
      })), 0);
    } catch (err: any) {
      console.error('Could not play playlist in Jukebox:', err);
      showToast(err?.message || 'Could not play this playlist.', 'error');
    }
  };

  const loadDiscoveryHome = async () => {
    setDiscoveryLoading(true);
    try {
      const res = await fetch('/api/discovery/home', { credentials: 'same-origin' });
      if (res.ok) {
        const payload = await res.json();
        setDiscoveryHome(payload);
      }
    } catch {
      // Discovery home failures remain non-fatal to local library playback.
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const loadRecommendedArtists = async (refreshAttempt = 0) => {
    setRecommendedArtistsLoading(true);
    let shouldRetry = false;
    try {
      const res = await fetch('/api/discovery/recommended-artists?limit=36', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Unable to load recommended artists');
      const payload = await res.json();
      setRecommendedArtists(Array.isArray(payload?.artists) ? payload.artists : []);
      shouldRetry = payload?.refreshing === true;
    } catch (err) {
      console.error('Recommended artist discovery failed:', err);
      setRecommendedArtists([]);
    } finally {
      if (shouldRetry && refreshAttempt < 5) {
        window.setTimeout(() => void loadRecommendedArtists(refreshAttempt + 1), 2000);
      } else {
        setRecommendedArtistsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (tab !== 'artists') return;
    const query = artistCatalogueQuery.trim();
    if (!query) {
      setArtistCatalogueResults([]);
      setArtistCatalogueError(null);
      setArtistCatalogueLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setArtistCatalogueLoading(true);
      setArtistCatalogueError(null);
      try {
        const params = new URLSearchParams({ q: query, type: 'artist' });
        const response = await fetch(`/api/discovery/search?${params.toString()}`, {
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Artist search is temporarily unavailable.');
        const payload = await response.json();
        setArtistCatalogueResults(Array.isArray(payload?.catalogueArtists) ? payload.catalogueArtists : []);
      } catch (err) {
        if (controller.signal.aborted) return;
        setArtistCatalogueResults([]);
        setArtistCatalogueError(err instanceof Error ? err.message : 'Artist search is temporarily unavailable.');
      } finally {
        if (!controller.signal.aborted) setArtistCatalogueLoading(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [artistCatalogueQuery, tab]);


  const loadRecommendedAlbums = async (refreshAttempt = 0) => {
    setRecommendedAlbumsLoading(true);
    let shouldRetry = false;
    try {
      const res = await fetch('/api/discovery/recommended-albums?limit=24', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Unable to load recommended albums');
      const payload = await res.json();
      setRecommendedAlbums(Array.isArray(payload?.albums) ? payload.albums : []);
      shouldRetry = payload?.refreshing === true;
    } catch (err) {
      console.error('Recommended album discovery failed:', err);
      setRecommendedAlbums([]);
    } finally {
      if (shouldRetry && refreshAttempt < 5) {
        window.setTimeout(() => void loadRecommendedAlbums(refreshAttempt + 1), 2000);
      } else {
        setRecommendedAlbumsLoading(false);
      }
    }
  };

  const loadRecommendedSongs = async (refreshAttempt = 0) => {
    setRecommendedSongsLoading(true);
    let shouldRetry = false;
    try {
      const res = await fetch('/api/discovery/recommended-songs?limit=30', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Unable to load recommended songs');
      const payload = await res.json();
      setRecommendedSongs(Array.isArray(payload?.songs) ? payload.songs : []);
      shouldRetry = payload?.refreshing === true;
    } catch (err) {
      console.error('Recommended song discovery failed:', err);
      setRecommendedSongs([]);
    } finally {
      if (shouldRetry && refreshAttempt < 5) {
        window.setTimeout(() => void loadRecommendedSongs(refreshAttempt + 1), 2000);
      } else {
        setRecommendedSongsLoading(false);
      }
    }
  };

  const loadLatestAlbums = async () => {
    setLatestAlbumsLoading(true);
    try {
      const res = await fetch('/api/discovery/latest-albums?limit=48', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Unable to load latest albums');
      const payload = await res.json();
      setLatestAlbums(Array.isArray(payload?.albums) ? payload.albums : []);
      setLatestAlbumsWarnings(Array.isArray(payload?.providerWarnings) ? payload.providerWarnings : []);
    } catch (err) {
      console.error('Latest album discovery failed:', err);
      setLatestAlbums([]);
      setLatestAlbumsWarnings(['External album releases are unavailable right now.']);
    } finally {
      setLatestAlbumsLoading(false);
    }
  };

  const loadLibraryEntries = async () => {
    try {
      const [entriesRes, favoritesRes] = await Promise.all([
        fetch('/api/library/entries', { credentials: 'same-origin' }),
        fetch('/api/favorites/external', { credentials: 'same-origin' }),
      ]);
      if (entriesRes.ok) {
        const payload = await entriesRes.json();
        setLibraryEntries(Array.isArray(payload?.entries) ? payload.entries : []);
      }
      if (favoritesRes.ok) {
        const payload = await favoritesRes.json();
        const keys = Array.isArray(payload?.favorites)
          ? payload.favorites.map((item: any) => `${item.provider}:${item.externalId}`)
          : [];
        setExternalFavoriteKeys(new Set(keys));
      }
    } catch {
      // Non-fatal
    }
  };

  const handleToggleExternalFavorite = async (item: DiscoveryItemDto) => {
    const key = `${item.provider}:${item.externalId}`;
    setBusyDiscoveryKeys(prev => new Set(prev).add(key));
    try {
      const isFavorite = externalFavoriteKeys.has(key);
      const res = await fetch(
        isFavorite
          ? `/api/favorites/external/${encodeURIComponent(item.provider)}/${encodeURIComponent(item.externalId)}`
          : '/api/favorites/external',
        {
          method: isFavorite ? 'DELETE' : 'PUT',
          credentials: 'same-origin',
          headers: isFavorite ? undefined : { 'Content-Type': 'application/json' },
          body: isFavorite ? undefined : JSON.stringify({
            provider: item.provider,
            externalId: item.externalId,
            title: item.title,
            artist: item.artist ?? item.subtitle ?? '',
            album: item.album ?? null,
            artworkUrl: item.artworkUrl ?? null,
            duration: item.duration ?? 0,
            externalUrl: item.externalUrl ?? null,
          }),
        },
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.message || 'Unable to update favourites');
      setExternalFavoriteKeys(prev => {
        const next = new Set(prev);
        if (isFavorite) next.delete(key);
        else next.add(key);
        return next;
      });
      showToast(isFavorite ? `Removed "${item.title}" from favourites.` : `Added "${item.title}" to favourites.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update favourites', 'error');
    } finally {
      setBusyDiscoveryKeys(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleSaveDiscoveryEntry = async (item: DiscoveryItemDto) => {
    const key = `${item.provider}:${item.externalId}`;
    setBusyDiscoveryKeys(prev => new Set(prev).add(key));
    try {
      const res = await fetch('/api/library/entries', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType: item.type,
          provider: item.provider,
          externalId: item.externalId,
          title: item.title,
          artist: item.artist ?? item.subtitle ?? '',
          album: item.album ?? null,
          artworkUrl: item.artworkUrl ?? null,
          duration: item.duration ?? 0,
          isrc: item.isrc ?? null,
          versionTag: item.versionTag ?? null,
          releaseYear: item.releaseYear ?? null,
          externalUrl: item.externalUrl ?? null,
          songId: item.localSongId ?? null,
        }),
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload?.message || 'Unable to save to library');
      }
      showToast(`Saved "${item.title}" to your library.`, 'success');
      await Promise.all([loadDiscoveryHome(), loadLibraryEntries()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save to library', 'error');
    } finally {
      setBusyDiscoveryKeys(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleDownloadDiscoveryItem = async (item: DiscoveryItemDto, targetPlaylistId?: number) => {
    const key = `${item.provider}:${item.externalId}`;
    setBusyDiscoveryKeys(prev => new Set(prev).add(key));
    try {
      const res = await fetch('/api/library/download-collection', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionType: 'song',
          provider: item.provider,
          externalId: item.externalId,
          title: item.title,
          artist: item.artist ?? item.subtitle ?? '',
          artworkUrl: item.artworkUrl ?? null,
          saveCollectionToLibrary: true,
          ...(targetPlaylistId ? { targetPlaylistId } : {}),
          tracks: [{
            provider: item.provider,
            externalId: item.externalId,
            title: item.title,
            artist: item.artist ?? item.subtitle ?? '',
            artists: item.artists,
            album: item.album ?? null,
            artworkUrl: item.artworkUrl ?? null,
            duration: item.duration ?? 0,
            releaseYear: item.releaseYear ?? null,
            isrc: item.isrc ?? null,
            versionTag: item.versionTag ?? null,
          }],
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.message || 'Download request failed');
      const reused = Array.isArray(payload.reusedLocalSongIds) ? payload.reusedLocalSongIds.length : 0;
      const queued = Number(payload.queuedCount ?? 0);
      const alreadyQueued = Array.isArray(payload.tracks) && payload.tracks.some((track: any) => track.action === 'already_queued');
      if (targetPlaylistId && queued === 0 && reused > 0) {
        showToast(`"${item.title}" was added to the selected playlist.`, 'success');
      } else if (targetPlaylistId && alreadyQueued && queued === 0) {
        showToast(`"${item.title}" is already downloading and will be added to the selected playlist when ready.`, 'success');
      } else if (queued === 0 && reused > 0) {
        showToast(`"${item.title}" already exists locally and was linked cleanly.`, 'success');
      } else if (targetPlaylistId && queued > 0) {
        showToast(`Queued "${item.title}". It will be added to the selected playlist when the download is ready.`, 'success');
      } else {
        showToast(`Queued "${item.title}" for download.`, 'success');
      }
      await Promise.all([loadDiscoveryHome(), loadLibraryEntries()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download request failed', 'error');
    } finally {
      setBusyDiscoveryKeys(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleRemoveLibraryEntry = async (entryId: number) => {
    try {
      const res = await fetch(`/api/library/entries/${entryId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!res.ok) throw new Error('Unable to remove saved entry');
      setLibraryEntries(prev => prev.filter(item => item.id !== entryId));
      showToast('Removed entry from library.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove saved entry', 'error');
    }
  };

  const handleOpenEntityRoute = (type: DiscoveryEntityType, provider: string, externalId: string) => {
    setSelectedArtist(null);
    setSelectedAlbum(null);
    setSelectedPlaylist(null);
    if (provider === 'local') {
      navigate(`/${type}/${externalId}`);
    } else {
      navigate(`/${type}/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`);
    }
  };

  useEffect(() => {
    loadAllData();
  }, [tab, songsSort]);

  useEffect(() => {
    const hasActiveEntries = libraryEntries.some(e =>
      ['download_queued', 'downloading', 'processing'].includes(e.state),
    );
    if (!hasActiveEntries) return;
    const interval = window.setInterval(() => {
      void loadLibraryEntries();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [libraryEntries]);

  const loadAllData = async () => {
    setLoading(true);
    setError(null);
    setHasMoreSongs(false);
    setHasMoreArtists(false);
    setHasMoreAlbums(false);
    setLoadingMoreAlbums(false);
    loadingMoreAlbumsRef.current = false;
    albumsNextCursorRef.current = null;
    setLoadingMoreArtists(false);
    loadingMoreArtistsRef.current = false;
    artistsNextCursorRef.current = null;
    setLoadingMoreSongs(false);
    loadingMoreSongsRef.current = false;
    songsRequestOffsetRef.current = 0;

    const fetchWithRetry = async (url: string, retries = 2, delayMs = 500): Promise<Response> => {
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const res = await fetch(url, { credentials: 'same-origin' });
          if (res.ok) return res;
          if (res.status === 401) {
            return res;
          }
          if (attempt < retries) {
            await new Promise(r => setTimeout(r, delayMs));
            continue;
          }
          return res;
        } catch (err) {
          if (attempt < retries) {
            await new Promise(r => setTimeout(r, delayMs));
            continue;
          }
          throw err;
        }
      }
      throw new Error('Failed to connect to server');
    };

    try {
      // Discover is an external catalogue view. Load it immediately without waiting
      // for unrelated local-library, favourites, and saved-entry requests.
      if (tab === 'home' && isDiscoverRoute) {
        void loadDiscoveryHome();
        setLoading(false);
        return;
      }

      if (tab === 'artists') {
        setArtists([]);
        setHasMoreArtists(false);
        await Promise.all([loadDiscoveryHome(), loadRecommendedArtists()]);
        setLoading(false);
        return;
      }

      if (tab === 'albums') {
        setAlbums([]);
        setHasMoreAlbums(false);
        await Promise.all([loadLatestAlbums(), loadRecommendedAlbums()]);
        setLoading(false);
        return;
      }

      if (tab === 'songs') {
        setSongs([]);
        setHasMoreSongs(false);
        await Promise.all([loadDiscoveryHome(), loadRecommendedSongs()]);
        setLoading(false);
        return;
      }

      if (tab === 'playlists') {
        void loadDiscoveryHome();
      }

      if (tab === 'home') {
        const [songsRes, artistsRes, albumsRes, playlistsRes, favsRes, entriesRes] = await Promise.all([
          fetchWithRetry('/api/songs', 1, 300),
          fetchWithRetry('/api/artists', 1, 300),
          fetchWithRetry('/api/albums', 1, 300),
          fetchWithRetry('/api/playlists', 1, 300),
          fetchWithRetry('/api/favorites', 1, 300).catch(() => null),
          fetchWithRetry('/api/library/entries', 1, 300).catch(() => null),
        ]);
        if (songsRes.ok) {
          const payload = await songsRes.json().catch(() => ({}));
          setSongs(Array.isArray(payload?.items) ? payload.items : []);
        }
        if (artistsRes.ok) {
          const payload = await artistsRes.json().catch(() => ({}));
          const rawArtists = Array.isArray(payload?.artists) ? payload.artists : (Array.isArray(payload?.items) ? payload.items : []);
          setArtists(rawArtists.map((artist: any) => ({ ...artist, hasArtwork: Boolean(artist.artistArtworkUrl ?? artist.artworkUrl) })));
        }
        if (albumsRes.ok) {
          const payload = await albumsRes.json().catch(() => ({}));
          const rawAlbums = Array.isArray(payload?.albums) ? payload.albums : (Array.isArray(payload?.items) ? payload.items : []);
          setAlbums(rawAlbums.map((album: any) => ({ ...album, artist: album.artistName, hasArtwork: Boolean(album.artworkPath || album.artworkUrl) })));
        }
        if (playlistsRes.ok) {
          const payload = await playlistsRes.json().catch(() => ({}));
          setPlaylists(Array.isArray(payload?.playlists) ? payload.playlists : []);
        }
        if (favsRes && favsRes.ok) {
          const payload = await favsRes.json().catch(() => ({}));
          if (Array.isArray(payload?.songIds)) setFavoriteIds(new Set(payload.songIds));
        }
        if (entriesRes && entriesRes.ok) {
          const payload = await entriesRes.json().catch(() => ({}));
          if (Array.isArray(payload?.entries)) setLibraryEntries(payload.entries);
        }
        if (isDiscoverRoute) {
          void loadDiscoveryHome();
        }
      } else {
        const dataRes = await fetchWithRetry('/api/playlists', 2, 500);
        if (!dataRes.ok) {
          if (dataRes.status === 401) {
            clearAuthToken();
            setError('Session expired or unauthorized. Please log in again.');
            setLoading(false);
            return;
          }
          let serverError = '';
          if (dataRes.headers.get('content-type')?.includes('application/json')) {
            const errJson = await dataRes.json().catch(() => ({}));
            serverError = errJson.error || errJson.message || '';
          }
          throw new Error(serverError || 'Failed to fetch playlists (' + dataRes.status + ')');
        }

        if (!dataRes.headers.get('content-type')?.includes('application/json')) {
          throw new Error('Invalid response format received for playlists');
        }

        const data = await dataRes.json();
        setPlaylists(Array.isArray(data?.playlists) ? data.playlists : []);
      }

      setLoading(false);
    } catch (err: any) {
      console.error('Library loading error:', err);
      setError(err.message || 'Failed to load library data');
      setLoading(false);
    }
  };

  const loadMoreSongs = async () => {
    if (tab !== 'songs' || !hasMoreSongs || loadingMoreSongsRef.current || loading || search.trim()) return;

    loadingMoreSongsRef.current = true;
    setLoadingMoreSongs(true);
    const offset = songsRequestOffsetRef.current;

    try {
      const response = await fetch(`/api/songs?limit=${SONGS_PAGE_SIZE}&offset=${offset}&${songsSortQuery}`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Failed to load more songs (${response.status})`);
      const payload = await response.json();
      const nextPage = Array.isArray(payload?.items) ? payload.items : [];

      setSongs(previous => {
        const knownIds = new Set(previous.map(song => song.id));
        return [...previous, ...nextPage.filter((song: any) => !knownIds.has(song.id))];
      });
      songsRequestOffsetRef.current = offset + nextPage.length;
      setHasMoreSongs(offset + nextPage.length < Number(payload?.total ?? 0));
    } catch (loadError) {
      console.error('Failed to load more songs:', loadError);
    } finally {
      loadingMoreSongsRef.current = false;
      setLoadingMoreSongs(false);
    }
  };

  useEffect(() => {
    if (tab !== 'songs' || !hasMoreSongs || loading || search.trim()) return;
    const target = songsLoadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMoreSongs();
    }, { rootMargin: '500px 0px' });

    observer.observe(target);
    return () => observer.disconnect();
  }, [tab, hasMoreSongs, loading, loadingMoreSongs, search, songs.length]);


  const loadMoreArtists = async () => {
    const cursor = artistsNextCursorRef.current;
    if (tab !== 'artists' || !hasMoreArtists || !cursor || loadingMoreArtistsRef.current || loading) return;
    loadingMoreArtistsRef.current = true;
    setLoadingMoreArtists(true);
    try {
      const response = await fetch(`/api/artists?limit=${ARTISTS_PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Failed to load more artists (${response.status})`);
      const payload = await response.json();
      const rawNext = Array.isArray(payload)
        ? payload
        : (Array.isArray(payload?.items) ? payload.items : (Array.isArray(payload?.artists) ? payload.artists : []));
      const nextPage = rawNext.map((artist: any) => ({
        ...artist,
        hasArtwork: Boolean(artist.artistArtworkUrl ?? artist.artworkUrl),
      }));
      setArtists(previous => {
        const knownIds = new Set(previous.map(artist => artist.id));
        return [...previous, ...nextPage.filter((artist: any) => !knownIds.has(artist.id))];
      });
      artistsNextCursorRef.current = typeof payload?.nextCursor === 'string' ? payload.nextCursor : null;
      setHasMoreArtists(Boolean(payload?.nextCursor ?? payload?.hasMore));
    } catch (loadError) {
      console.error('Failed to load more artists:', loadError);
    } finally {
      loadingMoreArtistsRef.current = false;
      setLoadingMoreArtists(false);
    }
  };

  useEffect(() => {
    if (tab !== 'artists' || !hasMoreArtists || loading) return;
    const target = artistsLoadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMoreArtists();
    }, { rootMargin: '500px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [tab, hasMoreArtists, loading, loadingMoreArtists, artists.length]);


  const loadMoreAlbums = async () => {
    const cursor = albumsNextCursorRef.current;
    if (tab !== 'albums' || !hasMoreAlbums || !cursor || loadingMoreAlbumsRef.current || loading) return;
    loadingMoreAlbumsRef.current = true;
    setLoadingMoreAlbums(true);
    try {
      const response = await fetch(`/api/albums?limit=${ALBUMS_PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Failed to load more albums (${response.status})`);
      const payload = await response.json();
      const rawNext = Array.isArray(payload)
        ? payload
        : (Array.isArray(payload?.items) ? payload.items : (Array.isArray(payload?.albums) ? payload.albums : []));
      const nextPage = rawNext.map((album: any) => ({
        ...album,
        artist: album.artistName,
        hasArtwork: Boolean(album.artworkPath || album.artworkUrl),
      }));
      setAlbums(previous => {
        const knownIds = new Set(previous.map(album => album.id));
        return [...previous, ...nextPage.filter((album: any) => !knownIds.has(album.id))];
      });
      albumsNextCursorRef.current = typeof payload?.nextCursor === 'string' ? payload.nextCursor : null;
      setHasMoreAlbums(Boolean(payload?.nextCursor ?? payload?.hasMore));
    } catch (loadError) {
      console.error('Failed to load more albums:', loadError);
    } finally {
      loadingMoreAlbumsRef.current = false;
      setLoadingMoreAlbums(false);
    }
  };

  useEffect(() => {
    if (tab !== 'albums' || !hasMoreAlbums || loading) return;
    const target = albumsLoadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMoreAlbums();
    }, { rootMargin: '500px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [tab, hasMoreAlbums, loading, loadingMoreAlbums, albums.length]);

  const handleDeleteSong = async (song: any) => {
    const songTitle = song.title || 'this song';

    const confirmed = window.confirm(
      `Delete "${songTitle}"?\n\n` +
      `This will permanently delete:\n` +
      `• The main song\n` +
      `• The instrumental, if available\n` +
      `• The .lrc lyrics, if available\n` +
      `• The .elrc.lrc lyrics, if available\n` +
      `• Playlist, favorite and queue associations\n\n` +
      `This cannot be undone.`
    );

    if (!confirmed) return;

    try {
      const res = await fetch(`/api/songs/${song.id}`, {
        method: 'DELETE',
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error('You do not have permission to delete this song.');
        }

        throw new Error(data.error || 'Failed to delete song');
      }

      // Remove from main Songs list
      setSongs(prev => prev.filter(s => s.id !== song.id));

      // Remove from search results
      setSearchResults(prev =>
        prev.filter(item => !(item.type === 'song' && item.id === song.id))
      );

      // Remove from selected Artist view
      setSelectedArtist(prev => {
        if (!prev?.songs) return prev;

        return {
          ...prev,
          songs: prev.songs.filter((s: any) => s.id !== song.id),
        };
      });

      // Remove from selected Album view
      setSelectedAlbum(prev => {
        if (!prev?.songs) return prev;

        return {
          ...prev,
          songs: prev.songs.filter((s: any) => s.id !== song.id),
        };
      });

      // Update song count
      setStats(prev => ({
        ...prev,
        songs: Math.max(0, prev.songs - 1),
      }));

      // Clear queued state if this was the deleted song
      setQueuedSongId(prev => (prev === song.id ? null : prev));

    } catch (error: any) {
      console.error('Failed to delete song:', error);
      showToast(error.message || 'Failed to delete song', 'error');
    }
  };

  const handleLyricsUpdated = (updatedSongId?: number, format?: 'lrc' | 'elrc', exists?: boolean) => {
    if (updatedSongId && format !== undefined && exists !== undefined) {
      // 1. Immediately update Main Songs list
      setSongs(prev => prev.map(s => {
        if (s.id === updatedSongId) {
          return {
            ...s,
            hasLrc: format === 'lrc' ? exists : s.hasLrc,
            hasElrc: format === 'elrc' ? exists : s.hasElrc,
          };
        }
        return s;
      }));

      // 2. Immediately update Selected Artist tracks
      setSelectedArtist((prev: any) => {
        if (!prev || !prev.songs) return prev;
        return {
          ...prev,
          songs: prev.songs.map((s: any) => {
            if (s.id === updatedSongId) {
              return {
                ...s,
                hasLrc: format === 'lrc' ? exists : s.hasLrc,
                hasElrc: format === 'elrc' ? exists : s.hasElrc,
              };
            }
            return s;
          })
        };
      });

      // 3. Immediately update Selected Album tracks
      setSelectedAlbum((prev: any) => {
        if (!prev || !prev.songs) return prev;
        return {
          ...prev,
          songs: prev.songs.map((s: any) => {
            if (s.id === updatedSongId) {
              return {
                ...s,
                hasLrc: format === 'lrc' ? exists : s.hasLrc,
                hasElrc: format === 'elrc' ? exists : s.hasElrc,
              };
            }
            return s;
          })
        };
      });

      // 4. Immediately update Selected Playlist tracks
      setSelectedPlaylist((prev: any) => {
        if (!prev || !prev.songs) return prev;
        return {
          ...prev,
          songs: prev.songs.map((s: any) => {
            if (s.id === updatedSongId) {
              return {
                ...s,
                hasLrc: format === 'lrc' ? exists : s.hasLrc,
                hasElrc: format === 'elrc' ? exists : s.hasElrc,
              };
            }
            return s;
          })
        };
      });

      // 5. Immediately update Search Results tracks
      setSearchResults(prev => prev.map((item: any) => {
        if (item.type === 'song' && item.id === updatedSongId) {
          return {
            ...item,
            hasLrc: format === 'lrc' ? exists : item.hasLrc,
            hasElrc: format === 'elrc' ? exists : item.hasElrc,
          };
        }
        return item;
      }));
    }

    // Background sync without disrupting current UI view
    fetch(`/api/songs?limit=${SONGS_PAGE_SIZE}&offset=0&${songsSortQuery}`)
      .then(res => res.json())
      .then(data => {
        const firstPage = Array.isArray(data?.items) ? data.items : [];
        setSongs(firstPage);
        setHasMoreSongs(Number(data?.total) > firstPage.length);
        songsRequestOffsetRef.current = firstPage.length;
      })
      .catch(() => {});
  };

  useEffect(() => {
    const query = search.trim();
    if (!query) {
      setSearchResults([]);
      setDiscoverySearch(null);
      setDiscoverySearchLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setDiscoverySearchLoading(true);
      try {
        const res = await fetch('/api/discovery/search?q=' + encodeURIComponent(query), {
          credentials: 'same-origin',
        });
        if (!cancelled && res.ok) {
          const payload = await res.json();
          setDiscoverySearch(payload);
        } else if (!cancelled) {
          setDiscoverySearch(null);
        }
      } catch (err) {
        if (!cancelled) {
          setDiscoverySearch(null);
          console.error('External catalogue search failed:', err);
        }
      } finally {
        if (!cancelled) setDiscoverySearchLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search]);


  const triggerScan = async () => {
    try {
      setScanning(true);
      const libsRes = await fetch('/api/libraries');
      if (!libsRes.ok || !libsRes.headers.get('content-type')?.includes('application/json')) {
        throw new Error('Failed to fetch libraries');
      }
      const librariesPayload = await libsRes.json();
      const libs = Array.isArray(librariesPayload?.libraries) ? librariesPayload.libraries : [];
      if (libs.length === 0) {
        showToast('No libraries configured. Please add a library in Settings first.', 'error');
        setScanning(false);
        return;
      }
      for (const lib of libs) {
        const scanRes = await fetch(`/api/libraries/${lib.id}/scan`, { method: 'POST' });
        if (!scanRes.ok) {
          throw new Error(`Scan failed for library ${lib.id}`);
        }
      }
      setTimeout(() => {
        loadAllData();
        setScanning(false);
      }, 2000);
    } catch (e: any) {
      console.error(e);
      showToast(e.message || 'Library scan failed', 'error');
      setScanning(false);
    }
  };

  const openArtist = async (artistId: number) => {
    try {
      const [artistResponse, albumsResponse, songsResponse] = await Promise.all([
        fetch(`/api/artists/${artistId}`, { credentials: 'same-origin' }),
        fetch('/api/albums', { credentials: 'same-origin' }),
        fetch(`/api/songs?artistId=${artistId}&limit=500&sort=title`, { credentials: 'same-origin' }),
      ]);
      if (!artistResponse.ok || !albumsResponse.ok || !songsResponse.ok) throw new Error('Failed to load artist catalogue');
      const [artistPayload, albumsPayload, songsPayload] = await Promise.all([
        artistResponse.json(),
        albumsResponse.json(),
        songsResponse.json(),
      ]);
      const artistRecord = artistPayload?.artist ?? artistPayload;
      const artist = artistRecord?.id
        ? { ...artistRecord, hasArtwork: Boolean(artistRecord.artistArtworkUrl ?? artistRecord.artworkUrl) }
        : null;
      if (!artist) throw new Error('Artist not found');
      const artistSongs = Array.isArray(songsPayload?.items) ? songsPayload.items : [];
      const albumList = Array.isArray(albumsPayload?.albums) ? albumsPayload.albums : (Array.isArray(albumsPayload?.items) ? albumsPayload.items : []);
      const mappedAlbums = albumList.map((album: any) => ({
        ...album,
        artist: album.artistName,
        hasArtwork: Boolean(album.artworkPath || album.artworkUrl),
      }));
      setAlbums(mappedAlbums);
      const albumIds = new Set(artistSongs.map((song: any) => song.albumId).filter((id: any) => Number.isInteger(id)));
      const artistAlbums = mappedAlbums.filter((album: any) => albumIds.has(album.id));
      setArtistArtworkErrors(prev => ({ ...prev, [artistId]: false }));
      setSelectedArtist({ ...artist, songs: artistSongs, albums: artistAlbums });
      setSelectedAlbum(null);
      setSelectedPlaylist(null);
    } catch (e: any) {
      console.error(e);
      showToast(e.message || 'Could not load artist details', 'error');
    }
  };

  const openAlbum = async (albumId: number) => {
    try {
      const [albumResponse, songsResponse] = await Promise.all([
        fetch(`/api/albums/${albumId}`, { credentials: 'same-origin' }),
        fetch(`/api/songs?albumId=${albumId}&limit=500&sort=title`, { credentials: 'same-origin' }),
      ]);
      if (!albumResponse.ok || !songsResponse.ok) throw new Error('Failed to load album catalogue');
      const [albumPayload, songsPayload] = await Promise.all([albumResponse.json(), songsResponse.json()]);
      const albumRecord = albumPayload?.album ?? albumPayload;
      const album = albumRecord?.id
        ? { ...albumRecord, artist: albumRecord.artistName, hasArtwork: Boolean(albumRecord.artworkPath || albumRecord.artworkUrl) }
        : null;
      if (!album) throw new Error('Album not found');
      const albumSongs = Array.isArray(songsPayload?.items) ? songsPayload.items : [];
      setSelectedAlbum({
        ...album,
        songs: albumSongs,
        artist: album.artist || albumSongs[0]?.artist || 'Unknown Artist',
        artworkUrl: album.artworkUrl || (album.artworkPath ? `/api/albums/${album.id}/artwork` : (albumSongs.find((song: any) => song.artworkUrl)?.artworkUrl || null)),
      });
      setSelectedArtist(null);
      setSelectedPlaylist(null);
    } catch (e: any) {
      console.error(e);
      showToast(e.message || 'Could not load album details', 'error');
    }
  };

  const openPlaylist = async (playlistId: number) => {
    try {
      const res = await fetch(`/api/playlists/${playlistId}`);
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
        throw new Error('Failed to fetch playlist details');
      }
      const data = await res.json();
      if (!data?.playlist) throw new Error('API returned an invalid playlist response');
      const detailSongs = Array.isArray(data.songs) ? data.songs : [];
      setSelectedPlaylist({ ...data.playlist, songs: detailSongs, songCount: detailSongs.length });
      setPlaylists(prev => prev.map(item => item.id === playlistId ? { ...item, songCount: detailSongs.length } : item));
      setSelectedArtist(null);
      setSelectedAlbum(null);
    } catch (e: any) {
      console.error(e);
      showToast(e.message || 'Could not load playlist details', 'error');
    }
  };

  // Synchronize direct URL deep links (/artist/:id, /album/:id, /playlist/:id)
  useEffect(() => {
    if (routeParams.provider) return;
    const numericId = routeParams.id ? Number.parseInt(routeParams.id, 10) : NaN;
    if (!Number.isInteger(numericId) || numericId <= 0) return;
    if (location.pathname.startsWith('/artist/')) {
      void openArtist(numericId);
    } else if (location.pathname.startsWith('/album/')) {
      void openAlbum(numericId);
    } else if (location.pathname.startsWith('/playlist/')) {
      void openPlaylist(numericId);
    }
  }, [location.pathname, routeParams.id, routeParams.provider]);

  const addToQueue = async (songId: number) => {
    try {
      const activeRoomsRes = await fetch('/api/karaoke/sessions');
      if (!activeRoomsRes.ok || !activeRoomsRes.headers.get('content-type')?.includes('application/json')) {
        showToast('No active karaoke rooms found. Please host or join a room first.', 'info');
        return;
      }
      const roomsPayload = await activeRoomsRes.json();
      const rooms = Array.isArray(roomsPayload?.sessions) ? roomsPayload.sessions : [];
      if (rooms.length === 0) {
        showToast('No active karaoke rooms found. Please host or join a room first.', 'info');
        return;
      }
      const sessionId = rooms[0].id;

      const res = await fetch(`/api/karaoke/sessions/${sessionId}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songId })
      });
      if (res.ok) {
        setQueuedSongId(songId);
        setTimeout(() => setQueuedSongId(null), 2000);
      } else {
        showToast('Failed to add song to room queue', 'error');
      }
    } catch (e) {
      console.error(e);
      showToast('Failed to add song to queue', 'error');
    }
  };

  const handlePlayAll = async (playlist: Playlist) => {
    try {
      setPlayingAll(true);
      const activeRoomsRes = await fetch('/api/karaoke/sessions');
      if (!activeRoomsRes.ok || !activeRoomsRes.headers.get('content-type')?.includes('application/json')) {
        showToast('No active karaoke rooms found. Please host or join a room first.', 'info');
        setPlayingAll(false);
        return;
      }
      const roomsPayload = await activeRoomsRes.json();
      const rooms = Array.isArray(roomsPayload?.sessions) ? roomsPayload.sessions : [];
      if (rooms.length === 0) {
        showToast('No active karaoke rooms found. Please host or join a room first.', 'info');
        setPlayingAll(false);
        return;
      }
      const sessionId = rooms[0].id;

      let targetSongs = playlist.songs;
      if (!targetSongs) {
        const pRes = await fetch(`/api/playlists/${playlist.id}`);
        if (pRes.ok) {
          const pData = await pRes.json();
          targetSongs = Array.isArray(pData?.songs) ? pData.songs : [];
        }
      }

      const playableSongs = (targetSongs || []).filter((s: any) => !s.isUnavailable && s.id > 0);
      if (playableSongs.length === 0) {
        showToast('This playlist has no available songs to play.', 'info');
        setPlayingAll(false);
        return;
      }

      let count = 0;
      for (const s of playableSongs) {
        await fetch(`/api/karaoke/sessions/${sessionId}/queue`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ songId: s.id }),
        });
        count++;
      }

      showToast(`Added ${count} songs from "${playlist.name}" to the active karaoke room queue.`, 'success');
    } catch (e: any) {
      console.error(e);
      showToast('Failed to play all songs in room', 'error');
    } finally {
      setPlayingAll(false);
    }
  };

  const handleDuplicatePlaylist = async (playlist: Playlist) => {
    try {
      const detailResponse = await fetch(`/api/playlists/${playlist.id}`, { credentials: 'same-origin' });
      if (!detailResponse.ok) throw new Error('Could not load playlist songs to duplicate');
      const details = await detailResponse.json();
      const sourceSongs = Array.isArray(details?.songs) ? details.songs : [];
      const createResponse = await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${playlist.name} (copy)`, description: playlist.description || undefined }),
      });
      const createdPayload = await createResponse.json().catch(() => ({}));
      if (!createResponse.ok || !createdPayload?.playlist?.id) {
        throw new Error(createdPayload.error || 'Failed to create playlist copy');
      }
      const cloned = createdPayload.playlist;
      if (sourceSongs.length) {
        const addResponse = await fetch(`/api/playlists/${cloned.id}/songs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ songIds: sourceSongs.map((song: any) => song.id) }),
        });
        if (!addResponse.ok) throw new Error('Playlist was created, but its songs could not be copied');
      }
      const clonedDetailsResponse = await fetch(`/api/playlists/${cloned.id}`, { credentials: 'same-origin' });
      const clonedDetails = clonedDetailsResponse.ok ? await clonedDetailsResponse.json() : null;
      const completeClone = clonedDetails?.playlist
        ? { ...clonedDetails.playlist, songs: Array.isArray(clonedDetails.songs) ? clonedDetails.songs : [] }
        : cloned;
      setPlaylists(prev => [completeClone, ...prev]);
      setStats(prev => ({ ...prev, playlists: prev.playlists + 1 }));
    } catch (e: any) {
      showToast(e.message || 'Failed to duplicate playlist', 'error');
    }
  };

  const handleClearPlaylist = async (playlist: Playlist) => {
    if (!confirm(`Are you sure you want to remove all songs from "${playlist.name}"?`)) return;
    try {
      const detailResponse = await fetch(`/api/playlists/${playlist.id}`, { credentials: 'same-origin' });
      if (!detailResponse.ok) throw new Error('Could not load playlist songs');
      const details = await detailResponse.json();
      const songIds = (Array.isArray(details?.songs) ? details.songs : []).map((song: any) => song.id);
      for (const songId of songIds) {
        const removeResponse = await fetch(`/api/playlists/${playlist.id}/songs/${songId}`, { method: 'DELETE' });
        if (!removeResponse.ok) throw new Error(`Failed to remove song ${songId}; reload the playlist to verify its current contents`);
      }
      if (selectedPlaylist?.id === playlist.id) {
        setSelectedPlaylist(prev => prev ? { ...prev, songs: [], songCount: 0 } : null);
      }
      setPlaylists(prev => prev.map(p => p.id === playlist.id ? { ...p, songCount: 0, songs: [] } : p));
    } catch (e: any) {
      showToast(e.message || 'Failed to clear playlist', 'error');
      if (selectedPlaylist?.id === playlist.id) void openPlaylist(playlist.id);
    }
  };

  const handleDeletePlaylist = async (playlist: Playlist) => {
    if (!confirm(`Are you sure you want to delete playlist "${playlist.name}"? This action cannot be undone.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/playlists/${playlist.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Delete failed' }));
        throw new Error(data.error || 'Failed to delete playlist');
      }
      if (selectedPlaylist?.id === playlist.id) {
        setSelectedPlaylist(null);
      }
      setPlaylists(prev => prev.filter(p => p.id !== playlist.id));
      setStats(prev => ({ ...prev, playlists: Math.max(0, prev.playlists - 1) }));
    } catch (e: any) {
      showToast(e.message || 'Failed to delete playlist', 'error');
    }
  };

  const handleCoverUpload = async (playlistId: number, file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const res = await fetch(`/api/playlists/${playlistId}/cover`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'image/jpeg' },
        body: buffer,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(data.error || 'Failed to upload cover');
      }
      const updated = await res.json();
      const newImageUrl = `/api/playlists/${playlistId}/cover?t=${Date.now()}`;

      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist(prev => prev ? { ...prev, ...updated, coverImageUrl: newImageUrl } : null);
      }
      setPlaylists(prev => prev.map(p => p.id === playlistId ? { ...p, ...updated, coverImageUrl: newImageUrl } : p));
    } catch (e: any) {
      showToast(e.message || 'Failed to upload cover image', 'error');
    }
  };

  const handleCoverRemove = async (playlistId: number) => {
    if (!confirm('Are you sure you want to remove the cover artwork for this playlist?')) {
      return;
    }
    try {
      const res = await fetch(`/api/playlists/${playlistId}/cover`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Failed to remove cover');
      }
      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist(prev => prev ? { ...prev, coverPath: null, coverImageUrl: null } : null);
      }
      setPlaylists(prev => prev.map(p => p.id === playlistId ? { ...p, coverPath: null, coverImageUrl: null } : p));
    } catch (e: any) {
      showToast(e.message || 'Failed to remove cover', 'error');
    }
  };

  const handleRemoveSong = async (playlistSongId: number) => {
    if (!selectedPlaylist) return;
    try {
      const res = await fetch(`/api/playlists/${selectedPlaylist.id}/occurrences/${playlistSongId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Failed to remove song');
      }
      setSelectedPlaylist(prev => {
        if (!prev) return null;
        const newSongs = (prev.songs || []).filter(s => s.playlistSongId !== playlistSongId);
        return { ...prev, songs: newSongs, songCount: newSongs.length };
      });
      setPlaylists(prev => prev.map(p => {
        if (p.id === selectedPlaylist.id) {
          const count = Math.max(0, (p.songCount || 1) - 1);
          return { ...p, songCount: count };
        }
        return p;
      }));
    } catch (e: any) {
      showToast(e.message || 'Failed to remove song', 'error');
    }
  };

  const handleReorderSong = async (playlistSongId: number, direction: 'up' | 'down') => {
    if (!selectedPlaylist || !selectedPlaylist.songs) return;
    const currentSongs = [...selectedPlaylist.songs];
    const currentIndex = currentSongs.findIndex(s => s.playlistSongId === playlistSongId);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= currentSongs.length) return;

    const [moved] = currentSongs.splice(currentIndex, 1);
    currentSongs.splice(targetIndex, 0, moved);

    const reordered = currentSongs.map((s, idx) => ({ ...s, position: idx }));
    setSelectedPlaylist({ ...selectedPlaylist, songs: reordered });

    try {
      const songOrders = reordered.map((s, idx) => ({
        playlistSongId: s.playlistSongId,
        position: idx,
      }));
      const response = await fetch(`/api/playlists/${selectedPlaylist.id}/songs/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songOrders }),
      });
      if (!response.ok) {
        throw new Error(`Playlist reorder failed (HTTP ${response.status})`);
      }
    } catch (e) {
      console.error('Failed to save song reorder:', e);
      setSelectedPlaylist((prev) => prev?.id === selectedPlaylist.id
        ? { ...prev, songs: currentSongs }
        : prev);
      showToast(e instanceof Error ? e.message : 'Failed to save playlist order', 'error');
    }
  };

  const formatDuration = (seconds?: number) => {
    if (!seconds) return '--:--';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const renderArtistLinks = (item: any) => {
    if (item.artists && Array.isArray(item.artists) && item.artists.length > 0) {
      return (
        <span className="inline-flex items-center flex-wrap gap-x-1">
          {item.artists.map((art: any, i: number) => (
            <span key={art.id || i} className="inline-flex items-center">
              {art.id ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openArtist(art.id);
                  }}
                  className="text-zinc-300 hover:text-[var(--accent)] hover:underline transition-colors text-left"
                >
                  {art.name}
                </button>
              ) : (
                <span className="text-zinc-300">{art.name}</span>
              )}
              {i < item.artists.length - 1 && <span className="text-zinc-500 mr-0.5">,</span>}
            </span>
          ))}
        </span>
      );
    }
    return <span className="text-zinc-300">{item.artist || 'Unknown Artist'}</span>;
  };

  const toastBanner = toast ? (
    <div
      role="status"
      aria-live="polite"
      className={`mb-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
        toast.type === 'error'
          ? 'border-red-500/30 bg-red-950/40 text-red-200'
          : toast.type === 'success'
            ? 'border-emerald-500/30 bg-emerald-950/40 text-emerald-200'
            : 'border-white/10 bg-[#141622] text-zinc-200'
      }`}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
        aria-label="Dismiss message"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  ) : null;

  const replaceSourceModalElement = replaceSourceModal.isOpen ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div
        className="w-full max-w-lg bg-[#141622] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-white/5 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight">Replace Audio</h2>
            <p className="text-xs text-zinc-400 mt-0.5 truncate max-w-sm">
              {replaceSourceModal.songTitle} {replaceSourceModal.songArtist ? `• ${replaceSourceModal.songArtist}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplaceSourceModal(prev => ({ ...prev, isOpen: false, error: null, successMsg: null }))}
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs text-zinc-300 leading-relaxed">
            Provide the YouTube URL of the official recording. Yimly will download the replacement, regenerate the instrumental track, and update files safely while preserving all existing song metadata, playlist links, and favourites.
          </p>

          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
              YouTube Recording URL
            </label>
            <input
              type="text"
              placeholder="https://www.youtube.com/watch?v=..."
              value={replaceSourceModal.youtubeUrl}
              onChange={(e) => setReplaceSourceModal(prev => ({ ...prev, youtubeUrl: e.target.value, error: null }))}
              className="w-full px-3.5 py-2.5 bg-[#0D0E15] border border-white/10 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-all"
              disabled={replaceSourceModal.loading}
              autoFocus
            />
          </div>

          {replaceSourceModal.error && (
            <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-2 text-xs text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{replaceSourceModal.error}</span>
            </div>
          )}

          {replaceSourceModal.successMsg && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-2 text-xs text-emerald-400">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{replaceSourceModal.successMsg}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setReplaceSourceModal(prev => ({ ...prev, isOpen: false, error: null, successMsg: null }))}
              disabled={replaceSourceModal.loading}
              className="px-4 py-2 text-xs font-semibold text-zinc-400 hover:text-white rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleExecuteReplaceSource}
              disabled={replaceSourceModal.loading || !replaceSourceModal.youtubeUrl.trim()}
              className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg cursor-pointer"
            >
              {replaceSourceModal.loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Replacing Audio…</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Replace Audio</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  const externalEntityDetail: { type: DiscoveryEntityType; provider: string; externalId: string } | null = (() => {
    if (routeParams.provider && routeParams.externalId) {
      if (location.pathname.startsWith('/artist/')) return { type: 'artist', provider: routeParams.provider, externalId: routeParams.externalId };
      if (location.pathname.startsWith('/album/')) return { type: 'album', provider: routeParams.provider, externalId: routeParams.externalId };
      if (location.pathname.startsWith('/playlist/')) return { type: 'playlist', provider: routeParams.provider, externalId: routeParams.externalId };
      if (location.pathname.startsWith('/song/')) return { type: 'song', provider: routeParams.provider, externalId: routeParams.externalId };
    }
    if (!routeParams.provider && routeParams.id && location.pathname.startsWith('/song/')) {
      return { type: 'song', provider: 'local', externalId: routeParams.id };
    }
    return null;
  })();

  if (externalEntityDetail) {
    return (
      <>
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          {toastBanner}
        </div>
        <YimlyEntityDetailView
          type={externalEntityDetail.type}
          provider={externalEntityDetail.provider}
          externalId={externalEntityDetail.externalId}
          onBack={() => navigate(-1)}
          onOpenEntity={handleOpenEntityRoute}
          onPlayLocalSong={handlePlayLocalSongById}
          onLibraryChanged={() => {
            void loadDiscoveryHome();
            void loadLibraryEntries();
          }}
          onReplaceAudio={(songId, songTitle, songArtist) =>
            setReplaceSourceModal({
              isOpen: true,
              songId,
              songTitle,
              songArtist,
              youtubeUrl: '',
              loading: false,
              error: null,
              successMsg: null,
            })
          }
        />
        {replaceSourceModalElement}
      </>
    );
  }

  // -----------------------------------------------------------------
  // VIEW: Selected Playlist Drill-down
  // -----------------------------------------------------------------
  if (selectedPlaylist) {
    return (
      <>
        <PlaylistDetailView
          playlist={selectedPlaylist}
          currentUser={user}
          onBack={() => setSelectedPlaylist(null)}
          onOpenArtist={openArtist}
          onOpenAlbum={openAlbum}
          onAddToQueue={addToQueue}
          onAddToJukeboxQueue={handleQueueInJukebox}
          favoriteIds={favoriteIds}
          onToggleFavorite={handleToggleFavorite}
          onOpenAddToPlaylist={handleOpenAddToPlaylist}
          onReplaceAudio={handleOpenReplaceSource}
          onReplaceInstrumental={handleOpenReplaceInstrumental}
          onDeleteSong={handleOpenDeleteConfirm}
          onPlayAll={handlePlayAll}
          onOpenAddSongs={() => {
            setActiveModalPlaylist(selectedPlaylist);
            setIsAddSongsOpen(true);
          }}
          onOpenEdit={() => {
            setActiveModalPlaylist(selectedPlaylist);
            setIsEditPlaylistOpen(true);
          }}
          onOpenShare={() => {
            setActiveModalPlaylist(selectedPlaylist);
            setIsSharePlaylistOpen(true);
          }}
          onDuplicate={() => handleDuplicatePlaylist(selectedPlaylist)}
          onClear={() => handleClearPlaylist(selectedPlaylist)}
          onDelete={() => handleDeletePlaylist(selectedPlaylist)}
          onCoverUpload={(file) => handleCoverUpload(selectedPlaylist.id, file)}
          onCoverRemove={() => handleCoverRemove(selectedPlaylist.id)}
          onRemoveSong={handleRemoveSong}
          onReorderSong={handleReorderSong}
          queuedSongId={queuedSongId}
          playingAll={playingAll}
          onOpenLyrics={(songId, title, format) => {
            setEditorState({ isOpen: true, songId, title, format });
          }}
          onSongAdded={() => { void openPlaylist(selectedPlaylist.id); }}
        />

        <AddSongsModal
          isOpen={isAddSongsOpen}
          playlist={activeModalPlaylist || selectedPlaylist}
          onClose={() => {
            setIsAddSongsOpen(false);
            setActiveModalPlaylist(null);
          }}
          onSongAdded={() => { void openPlaylist(selectedPlaylist.id); }}
        />

        <EditPlaylistModal
          isOpen={isEditPlaylistOpen}
          playlist={activeModalPlaylist || selectedPlaylist}
          currentUser={user}
          onClose={() => {
            setIsEditPlaylistOpen(false);
            setActiveModalPlaylist(null);
          }}
          onUpdated={(updated) => {
            setSelectedPlaylist(prev => prev ? { ...prev, ...updated } : null);
            setPlaylists(prev => prev.map(p => p.id === updated.id ? { ...p, ...updated } : p));
          }}
        />
      

        <SharePlaylistModal
          isOpen={isSharePlaylistOpen}
          playlist={activeModalPlaylist || selectedPlaylist}
          currentUser={user}
          onClose={() => {
            setIsSharePlaylistOpen(false);
            setActiveModalPlaylist(null);
          }}
          onUpdated={(updated) => {
            setSelectedPlaylist(prev => prev ? { ...prev, ...updated } : null);
            setPlaylists(prev => prev.map(p => p.id === updated.id ? { ...p, ...updated } : p));
          }}
        />

        <LyricsEditorModal
          isOpen={editorState.isOpen}
          songId={editorState.songId}
          songTitle={editorState.title}
          format={editorState.format}
          onClose={() => setEditorState(prev => ({ ...prev, isOpen: false }))}
          onSave={handleLyricsUpdated}
        />
      </>
    );
  }

  // -----------------------------------------------------------------
  // VIEW: Selected Artist Drill-down
  // -----------------------------------------------------------------
  if (selectedArtist) {
    return (
      <div className="p-6 md:p-10 max-w-6xl mx-auto space-y-8">
        {toastBanner}
        <button 
          onClick={() => {
            if (routeParams.id) navigate(-1);
            else setSelectedArtist(null);
          }}
          className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Library
        </button>

        {/* Artist Hero */}
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 bg-[#141622] p-8 rounded-3xl border border-white/5 shadow-xl">
          <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#1E2033] to-[#12131F] flex items-center justify-center shrink-0 border border-white/10 shadow-lg overflow-hidden relative">
            <SafeArtwork
              src={resolveArtistArtworkSrc(selectedArtist, artistArtworkVersions[selectedArtist.id] || 0)}
              alt={selectedArtist.name}
              kind="artist"
              className="h-full w-full"
              iconClassName="w-12 h-12 text-[var(--accent)]"
              externalError={Boolean(artistArtworkErrors[selectedArtist.id])}
              onError={() => setArtistArtworkErrors(prev => ({ ...prev, [selectedArtist.id]: true }))}
            />
          </div>
          <div className="text-center sm:text-left flex-1">
            <span className="text-xs uppercase tracking-widest text-[var(--accent)] font-bold">Artist</span>
            <h1 className="text-3xl md:text-4xl font-extrabold text-white mt-1 mb-2">{selectedArtist.name}</h1>
            <p className="text-sm text-zinc-400 font-medium mb-2">
              {selectedArtist.albums?.length || 0} Albums • {selectedArtist.songs?.length || 0} Songs
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {selectedArtist.songs?.length > 0 && (
                <button
                  onClick={() => playJukeboxQueue(selectedArtist.songs.map((s: any) => ({
                    id: s.id,
                    title: s.title,
                    artist: selectedArtist.name,
                    album: s.album,
                    duration: s.duration,
                    hasArtwork: s.hasArtwork,
                    hasInstrumental: s.hasInstrumental,
                    hasVocal: s.hasVocal,
                    variant: s.variant,
                  })), 0)}
                  className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg active:scale-95"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play All Songs</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Albums by Artist */}
        {selectedArtist.albums?.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold text-white tracking-tight">Discography & Albums</h2>
              <div className="inline-flex rounded-lg border border-white/10 bg-[#141622] p-1">
                <button type="button" onClick={() => setEntityCardLayout('grid')} aria-pressed={entityCardLayout === 'grid'} className={`rounded-md px-3 py-1.5 text-xs ${entityCardLayout === 'grid' ? 'bg-[var(--accent)] text-white' : 'text-zinc-400 hover:text-white'}`}>Grid</button>
                <button type="button" onClick={() => setEntityCardLayout('list')} aria-pressed={entityCardLayout === 'list'} className={`rounded-md px-3 py-1.5 text-xs ${entityCardLayout === 'list' ? 'bg-[var(--accent)] text-white' : 'text-zinc-400 hover:text-white'}`}>List</button>
              </div>
            </div>
            <div className={entityCardLayout === 'grid' ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4' : 'flex flex-col gap-2'}>
              {selectedArtist.albums.map((album: any) => (
                <JukeboxAlbumCard key={album.id} album={album} onOpen={() => openAlbum(album.id)} layout={entityCardLayout} />
              ))}
            </div>
          </div>
        )}

        {/* Songs by Artist */}
        <div className="space-y-4">
          <h2 className="text-xl font-bold text-white tracking-tight">Songs</h2>
          <div className="min-w-0 w-full overflow-hidden rounded-xl border border-white/[0.06] bg-[#141416]">
          <table className="w-full table-fixed text-left text-sm">
              <thead className="border-b border-white/[0.06] bg-[#17171B] text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                <tr><th colSpan={4} className="px-5 py-3.5 text-left">Songs</th></tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {selectedArtist.songs?.map((song: any, idx: number) => {
                  const isCurrent = jukeboxCurrentSong?.id === song.id;
                  const isThisPlaying = isCurrent && jukeboxIsPlaying;
                  return (
                    <tr key={song.id} className="group">
                      <td colSpan={4} className="px-3">
                        <JukeboxSongCard
                          song={song}
                          {...getSongCardActions(song)}
                          isCurrent={isCurrent}
                          isPlaying={isThisPlaying}
                          onPlay={() => handlePlayInJukebox(song, selectedArtist.songs, idx)}
                          onOpenDetail={() => handleOpenEntityRoute('song', 'local', String(song.id))}
                          onOpenLyrics={(format) => setEditorState({ isOpen: true, songId: song.id, title: song.title, format })}
                      />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <LyricsEditorModal
          isOpen={editorState.isOpen}
          songId={editorState.songId}
          songTitle={editorState.title}
          format={editorState.format}
          onClose={() => setEditorState(prev => ({ ...prev, isOpen: false }))}
          onSave={handleLyricsUpdated}
        />
        {replaceSourceModalElement}
      </div>
    );
  }

  // -----------------------------------------------------------------
  // VIEW: Selected Album Drill-down
  // -----------------------------------------------------------------
  if (selectedAlbum) {
    return (
      <div className="p-6 md:p-10 max-w-6xl mx-auto space-y-8">
        {toastBanner}
        <button 
          onClick={() => {
            if (routeParams.id) navigate(-1);
            else setSelectedAlbum(null);
          }}
          className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Library
        </button>

        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 bg-[#141622] p-8 rounded-3xl border border-white/5 shadow-xl">
          <div className="w-32 h-32 rounded-2xl bg-gradient-to-br from-[#1E2033] to-[#12131F] flex items-center justify-center shrink-0 border border-white/10 shadow-lg overflow-hidden">
            <SafeArtwork
              src={resolveAlbumArtworkSrc(selectedAlbum)}
              alt={selectedAlbum.title}
              kind="album"
              className="w-full h-full"
              iconClassName="w-16 h-16 text-[var(--accent)]"
            />
          </div>
          <div className="text-center sm:text-left flex-1">
            <span className="text-xs uppercase tracking-widest text-[var(--accent)] font-bold">Album</span>
            <h1 className="text-3xl md:text-4xl font-extrabold text-white mt-1 mb-1">{selectedAlbum.title}</h1>
            <p className="text-zinc-300 font-medium text-base mb-1">{selectedAlbum.artist}</p>
            <p className="text-xs text-zinc-400 mb-4">
              {selectedAlbum.year || 'Unknown Year'} • {selectedAlbum.songs?.length || 0} Tracks
            </p>
            {selectedAlbum.songs?.length > 0 && (
              <button
                onClick={() => playJukeboxQueue(selectedAlbum.songs.map((s: any) => ({
                  id: s.id,
                  title: s.title,
                  artist: selectedAlbum.artist,
                  album: selectedAlbum.title,
                  duration: s.duration,
                  hasArtwork: s.hasArtwork,
                  hasInstrumental: s.hasInstrumental,
                  hasVocal: s.hasVocal,
                  variant: s.variant,
                })), 0)}
                className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold rounded-xl transition-all inline-flex items-center gap-2 shadow-lg active:scale-95"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play Album</span>
              </button>
            )}
          </div>
        </div>

        <div className="min-w-0 w-full overflow-hidden rounded-xl border border-white/[0.06] bg-[#141416]">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b border-white/[0.06] bg-[#17171B] text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              <tr><th colSpan={4} className="px-5 py-3.5 text-left">Tracks</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {selectedAlbum.songs?.map((song: any, idx: number) => {
                const isCurrent = jukeboxCurrentSong?.id === song.id;
                const isThisPlaying = isCurrent && jukeboxIsPlaying;
                return (
                  <tr key={song.id} className="group">
                    <td colSpan={4} className="px-3">
                      <JukeboxSongCard
                        song={{ ...song, artist: song.artist || selectedAlbum.artist, album: selectedAlbum.title }}
                        {...getSongCardActions(song)}
                        isCurrent={isCurrent}
                        isPlaying={isThisPlaying}
                        onPlay={() => handlePlayInJukebox(song, selectedAlbum.songs, idx)}
                        onOpenDetail={() => handleOpenEntityRoute('song', 'local', String(song.id))}
                        onOpenLyrics={(format) => setEditorState({ isOpen: true, songId: song.id, title: song.title, format })}
                        
                        leading={<span className="w-6 shrink-0 text-center font-mono text-xs text-zinc-500">{song.trackNumber || idx + 1}</span>}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <LyricsEditorModal
          isOpen={editorState.isOpen}
          songId={editorState.songId}
          songTitle={editorState.title}
          format={editorState.format}
          onClose={() => setEditorState(prev => ({ ...prev, isOpen: false }))}
          onSave={handleLyricsUpdated}
        />
        {replaceSourceModalElement}
      </div>
    );
  }

  // -----------------------------------------------------------------
  // MAIN VIEW: Library Catalogs & Search
  // -----------------------------------------------------------------
  return (
    <div className="w-full max-w-[1600px] mx-auto p-4 sm:p-6 lg:p-8 xl:p-10 pb-24 md:pb-8 space-y-7">
      {toastBanner}

      {/* Search */}
      <div className="flex justify-end">
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="relative flex-1 md:w-96">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input 
              type="text" 
              placeholder="Search external songs, albums, and artists..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-[#141622] border border-white/10 rounded-full text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-all"
            />
          </div>
          {user?.role === 'admin' && (
            <button 
              onClick={triggerScan}
              disabled={scanning}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1C1E2D] hover:bg-[#25283C] text-white rounded-full text-xs font-semibold border border-white/10 transition-colors disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin text-[var(--accent)]' : ''}`} />
              <span>{scanning ? 'Scanning...' : 'Scan Media'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Error state alert banner */}
      {error && (
        <div className="p-4 bg-red-950/40 border border-red-500/30 rounded-2xl flex items-center justify-between gap-4 text-red-300">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <div>
              <p className="font-semibold text-red-200 text-sm">Failed to load library data</p>
              <p className="text-xs text-red-300/80">{error}</p>
            </div>
          </div>
          <button 
            onClick={loadAllData}
            className="px-3.5 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-semibold transition-colors shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading state */}
      {loading && !error && (
        <div className="py-24 text-center">
          <RefreshCw className="w-8 h-8 text-[var(--accent)] animate-spin mx-auto mb-3" />
          <p className="text-zinc-400 text-sm">Loading media catalog...</p>
        </div>
      )}

      {/* External catalogue search results */}
      {search.trim() && !loading && !error && (
        <YimlyDiscoverySection
          home={discoveryHome}
          loading={discoveryLoading}
          searchQuery={search}
          searchData={discoverySearch}
          searchLoading={discoverySearchLoading}
          busyKeys={busyDiscoveryKeys}
          onOpenEntity={handleOpenEntityRoute}
          onPlayLocalSong={handlePlayLocalSongById}
          onSaveToLibrary={handleSaveDiscoveryEntry}
          onDownloadItem={handleDownloadDiscoveryItem}
          availablePlaylists={playlists.filter((playlist) => playlist.canEdit !== false).map((playlist) => ({ id: playlist.id, name: playlist.name }))}
          onAddToPlaylist={(item, playlistId) => handleDownloadDiscoveryItem(item, playlistId)}
          externalFavoriteKeys={externalFavoriteKeys}
          onToggleExternalFavorite={handleToggleExternalFavorite}
        />
      )}

      {!loading && !error && !search.trim() && (

        <>

          {/* Jukebox Overview Dashboard */}
          {tab === 'home' && (() => {
            const isEntryUnavailable = (entry: LibraryEntryDto) => !getCatalogueStateVisual(entry.state).isPlayable;
            const visibleLibraryEntries = showUnavailableEntries
              ? libraryEntries
              : libraryEntries.filter(entry => !isEntryUnavailable(entry));
            const unavailableCount = libraryEntries.filter(isEntryUnavailable).length;

            return (
              <div className="space-y-10">
                {isDiscoverRoute && (
                  <YimlyDiscoverySection
                    home={discoveryHome}
                    loading={discoveryLoading}
                    searchQuery=""
                    searchData={null}
                    searchLoading={false}
                    busyKeys={busyDiscoveryKeys}
                    onOpenEntity={handleOpenEntityRoute}
                    onPlayLocalSong={handlePlayLocalSongById}
                    onSaveToLibrary={handleSaveDiscoveryEntry}
                    onDownloadItem={handleDownloadDiscoveryItem}
          availablePlaylists={playlists.filter((playlist) => playlist.canEdit !== false).map((playlist) => ({ id: playlist.id, name: playlist.name }))}
          onAddToPlaylist={(item, playlistId) => handleDownloadDiscoveryItem(item, playlistId)}
          externalFavoriteKeys={externalFavoriteKeys}
          onToggleExternalFavorite={handleToggleExternalFavorite}
                  />
                )}

                {libraryEntries.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <BookmarkCheck className="h-5 w-5 text-[var(--accent)]" />
                        <div>
                          <h2 className="text-xl font-bold text-white">Saved Catalogue Entries</h2>
                          <p className="mt-0.5 text-xs text-zinc-500">
                            Tracks, albums, artists, and playlists saved from discovery — distinct from downloaded local stems.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowUnavailableEntries(v => !v)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141622] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:text-white"
                      >
                        {showUnavailableEntries ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        <span>
                          {showUnavailableEntries
                            ? `Hide Unavailable${unavailableCount > 0 ? ` (${unavailableCount})` : ''}`
                            : `Show Unavailable${unavailableCount > 0 ? ` (${unavailableCount})` : ''}`}
                        </span>
                      </button>
                    </div>
                    {visibleLibraryEntries.length > 0 ? (
                      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {visibleLibraryEntries.map((entry) => {
                          const vis = getCatalogueStateVisual(entry.state);
                          return (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-[#12131C] p-3 transition hover:border-white/15"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <SafeArtwork
                                  src={entry.artworkUrl}
                                  kind={entry.entryType}
                                  className="h-11 w-11 shrink-0 rounded-lg border border-white/10"
                                  iconClassName="h-4 w-4 text-zinc-500"
                                />
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEntityRoute(entry.entryType, entry.provider, entry.externalId)}
                                    className="block max-w-full truncate text-left text-sm font-semibold text-white hover:underline"
                                  >
                                    {entry.title}
                                  </button>
                                  <p className="truncate text-xs text-zinc-400">
                                    {entry.artist || entry.provider}
                                    {entry.duration ? ` • ${formatDurationSeconds(entry.duration)}` : ''}
                                  </p>
                                  <span className={`mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium ${vis.textClass}`}>
                                    <span className={`h-1.5 w-1.5 rounded-full ${vis.dotClass}`} />
                                    <span>{vis.label}</span>
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {entry.localSong && vis.isPlayable && (
                                  <button
                                    type="button"
                                    onClick={() => void handlePlayLocalSongById(entry.localSong!.id)}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
                                    title="Play local track"
                                  >
                                    <Play className="h-3.5 w-3.5 fill-current" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveLibraryEntry(entry.id)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/5 hover:text-red-400"
                                  title="Remove from saved library"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-zinc-500">
                        All saved entries in this list are currently marked unavailable. Click &ldquo;Show Unavailable&rdquo; to inspect or relink them.
                      </div>
                    )}
                  </section>
                )}

                {/* 1. Featured Playlists: one horizontal row, swipe/scroll to browse. */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-white">Featured Playlists</h2>
                      <p className="mt-1 text-xs text-zinc-500">Swipe or scroll to discover a playlist.</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => scrollPlaylistRail(-1)} disabled={playlists.length < 2} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition hover:bg-white/10 disabled:opacity-30" aria-label="Previous featured playlists">
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => scrollPlaylistRail(1)} disabled={playlists.length < 2} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition hover:bg-white/10 disabled:opacity-30" aria-label="Next featured playlists">
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {playlists.length ? (
                    <div ref={playlistRailRef} className="yk-horizontal-rail flex items-stretch gap-4 overflow-x-auto pb-3 snap-x snap-mandatory">
                      {playlists.map(playlist => (
                        <div key={playlist.id} className="w-48 shrink-0 snap-start">
                          <JukeboxPlaylistCard playlist={playlist} onOpen={() => openPlaylist(playlist.id)} layout="grid" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex h-60 w-full max-w-3xl flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#141416] p-6 text-center">
                      <ListMusic className="mb-3 h-12 w-12 text-zinc-600" />
                      <h3 className="text-lg font-bold text-white">No playlists yet</h3>
                      <p className="mb-4 mt-1 text-xs text-zinc-400">Create your first playlist to feature it here.</p>
                      <button type="button" onClick={(e) => { e.stopPropagation(); setIsCreatePlaylistOpen(true); }} className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[var(--accent-hover)]">Create Playlist</button>
                    </div>
                  )}
                </section>

              </div>
            );
          })()}

          {/* Artist and Album catalogues share their master cards across grid/list modes. */}
          {(tab === 'artists' || tab === 'albums') && (
            <section className="space-y-4">
              <div className="flex justify-end">
                <div className="inline-flex rounded-lg border border-white/10 bg-[#141622] p-1">
                  <button type="button" onClick={() => setEntityCardLayout('grid')} aria-pressed={entityCardLayout === 'grid'} className={`rounded-md px-3 py-1.5 text-xs ${entityCardLayout === 'grid' ? 'bg-[var(--accent)] text-white' : 'text-zinc-400 hover:text-white'}`}>Grid</button>
                  <button type="button" onClick={() => setEntityCardLayout('list')} aria-pressed={entityCardLayout === 'list'} className={`rounded-md px-3 py-1.5 text-xs ${entityCardLayout === 'list' ? 'bg-[var(--accent)] text-white' : 'text-zinc-400 hover:text-white'}`}>List</button>
                </div>
              </div>
              {tab === 'artists' && (
                <div className="space-y-9 pb-6">
                  <section className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-white">Featured Artists</h2>
                      <p className="mt-1 text-xs text-zinc-500">Featured external artists from Discover.</p>
                    </div>
                    <div className={entityCardLayout === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6' : 'flex flex-col gap-2'}>
                      {(discoveryHome?.featuredArtists ?? []).map((artist) => (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => handleOpenEntityRoute('artist', artist.provider, artist.externalId)}
                          className={entityCardLayout === 'grid'
                            ? 'group flex flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]'
                            : 'group flex items-center gap-3 rounded-xl border border-white/5 bg-[#141622] p-2.5 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]'}
                        >
                          <SafeArtwork src={artist.artworkUrl} kind="artist" className={entityCardLayout === 'grid' ? 'mb-2.5 aspect-square w-24 rounded-full border border-white/10' : 'h-12 w-12 shrink-0 rounded-full border border-white/10'} iconClassName="h-6 w-6 text-zinc-500" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">{artist.title}</span>
                            <span className="block truncate text-[11px] text-zinc-400">{artist.subtitle || 'Featured Artist'}</span>
                          </span>
                        </button>
                      ))}
                      {!discoveryLoading && (discoveryHome?.featuredArtists?.length ?? 0) === 0 && (
                        <p className="col-span-full py-8 text-center text-sm text-zinc-500">Featured artists are unavailable right now.</p>
                      )}
                    </div>
                  </section>

                  

                  <section className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-white">All Artists</h2>
                      <p className="mt-1 text-xs text-zinc-500">Search the external artist catalogue. Artists already in your library remain visible and are marked Saved.</p>
                    </div>
                    <label className="relative block max-w-xl">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                      <input
                        type="search"
                        value={artistCatalogueQuery}
                        onChange={(event) => setArtistCatalogueQuery(event.target.value)}
                        placeholder="Search artists…"
                        aria-label="Search external artists"
                        className="w-full rounded-xl border border-white/10 bg-[#141622] py-3 pl-10 pr-4 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-[var(--accent)]"
                      />
                    </label>
                    <div className={entityCardLayout === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6' : 'flex flex-col gap-2'}>
                      {artistCatalogueResults.map((artist) => (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => handleOpenEntityRoute('artist', artist.provider, artist.externalId)}
                          className={entityCardLayout === 'grid'
                            ? 'group flex flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]'
                            : 'group flex items-center gap-3 rounded-xl border border-white/5 bg-[#141622] p-2.5 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]'}
                        >
                          <SafeArtwork src={artist.artworkUrl} kind="artist" className={entityCardLayout === 'grid' ? 'mb-2.5 aspect-square w-24 rounded-full border border-white/10' : 'h-12 w-12 shrink-0 rounded-full border border-white/10'} iconClassName="h-6 w-6 text-zinc-500" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">{artist.title}</span>
                            <span className="block truncate text-[11px] text-zinc-400">{artist.inLibrary ? 'Saved in your library' : artist.subtitle || 'External artist'}</span>
                          </span>
                        </button>
                      ))}
                      {artistCatalogueLoading && <p className="col-span-full py-8 text-center text-sm text-zinc-500">Searching external artists…</p>}
                      {!artistCatalogueLoading && artistCatalogueQuery.trim() && artistCatalogueResults.length === 0 && !artistCatalogueError && <p className="col-span-full py-8 text-center text-sm text-zinc-500">No matching external artists found.</p>}
                      {artistCatalogueError && <p className="col-span-full py-8 text-center text-sm text-rose-300">{artistCatalogueError}</p>}
                      {!artistCatalogueQuery.trim() && <p className="col-span-full py-8 text-center text-sm text-zinc-500">Search for any artist to browse the external catalogue.</p>}
                    </div>
                  </section>
<section className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-white">Recommended Artists</h2>
                      <p className="mt-1 text-xs text-zinc-500">External artists selected from your 50 most recent plays, with recent listening weighted more heavily.</p>
                    </div>
                    <div className={entityCardLayout === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6' : 'flex flex-col gap-2'}>
                      {recommendedArtists.map((artist) => (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => handleOpenEntityRoute('artist', artist.provider, artist.externalId)}
                          className={entityCardLayout === 'grid'
                            ? 'group flex flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]'
                            : 'group flex items-center gap-3 rounded-xl border border-white/5 bg-[#141622] p-2.5 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]'}
                        >
                          <SafeArtwork src={artist.artworkUrl} kind="artist" className={entityCardLayout === 'grid' ? 'mb-2.5 aspect-square w-24 rounded-full border border-white/10' : 'h-12 w-12 shrink-0 rounded-full border border-white/10'} iconClassName="h-6 w-6 text-zinc-500" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">{artist.title}</span>
                            <span className="block truncate text-[11px] text-zinc-400">{artist.subtitle || 'Recommended Artist'}</span>
                          </span>
                        </button>
                      ))}
                      {recommendedArtistsLoading && <p className="col-span-full py-8 text-center text-sm text-zinc-500">Finding artists based on your listening…</p>}
                      {!recommendedArtistsLoading && recommendedArtists.length === 0 && (
                        <p className="col-span-full py-8 text-center text-sm text-zinc-500">Play some music to build your personalised artist recommendations.</p>
                      )}
                    </div>
                  </section>

                </div>
              )}
              {tab === 'albums' && (
                <div className="space-y-4 pb-6">
                  <div>
                    <h2 className="text-xl font-bold text-white">Latest Albums</h2>
                    <p className="mt-1 text-xs text-zinc-500">New releases from the external music catalogue.</p>
                  </div>
                  {latestAlbumsWarnings.length > 0 && <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">{latestAlbumsWarnings.join(' ')}</div>}
                  <div className={entityCardLayout === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6' : 'flex flex-col gap-2'}>
                    {latestAlbums.map((album) => {
                      const key = album.provider + ':' + album.externalId;
                      const busy = busyDiscoveryKeys.has(key);
                      return (
                        <div key={album.id} className="group rounded-xl border border-white/5 bg-[#141622] p-3 transition hover:border-white/20">
                          <button type="button" onClick={() => handleOpenEntityRoute('album', album.provider, album.externalId)} className={entityCardLayout === 'grid' ? 'block w-full text-left' : 'flex w-full items-center gap-3 text-left'}>
                            <SafeArtwork src={album.artworkUrl} kind="album" className={entityCardLayout === 'grid' ? 'mb-2.5 aspect-square w-full rounded-lg border border-white/10' : 'h-16 w-16 shrink-0 rounded-lg border border-white/10'} iconClassName="h-7 w-7 text-zinc-500" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">{album.title}</span>
                              <span className="block truncate text-xs text-zinc-400">{album.artist || album.subtitle}</span>
                              {album.releaseYear ? <span className="block text-[11px] text-zinc-500">{album.releaseYear}</span> : null}
                            </span>
                          </button>
                          <button type="button" disabled={busy || album.inLibrary} onClick={() => void handleSaveDiscoveryEntry(album)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50">
                            {album.inLibrary ? <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                            {album.inLibrary ? 'Saved' : 'Save album'}
                          </button>
                        </div>
                      );
                    })}
                    {latestAlbumsLoading && <p className="col-span-full py-10 text-center text-sm text-zinc-500">Loading latest releases…</p>}
                    {!latestAlbumsLoading && latestAlbums.length === 0 && <p className="col-span-full py-10 text-center text-sm text-zinc-500">No external album releases are available right now.</p>}
                  </div>
                  <section className="mt-10 space-y-4 border-t border-white/10 pt-8">
                    <div>
                      <h2 className="text-xl font-bold text-white">Recommended Albums</h2>
                      <p className="mt-1 text-xs text-zinc-500">Albums selected from artists in your listening history.</p>
                    </div>
                    <div className={entityCardLayout === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6' : 'flex flex-col gap-2'}>
                      {recommendedAlbums.map((album) => {
                        const key = album.provider + ':' + album.externalId;
                        const busy = busyDiscoveryKeys.has(key);
                        return (
                          <div key={album.id} className="group rounded-xl border border-white/5 bg-[#141622] p-3 transition hover:border-white/20">
                            <button type="button" onClick={() => handleOpenEntityRoute('album', album.provider, album.externalId)} className={entityCardLayout === 'grid' ? 'block w-full text-left' : 'flex w-full items-center gap-3 text-left'}>
                              <SafeArtwork src={album.artworkUrl} kind="album" className={entityCardLayout === 'grid' ? 'mb-2.5 aspect-square w-full rounded-lg border border-white/10' : 'h-16 w-16 shrink-0 rounded-lg border border-white/10'} iconClassName="h-7 w-7 text-zinc-500" />
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">{album.title}</span>
                                <span className="block truncate text-xs text-zinc-400">{album.artist || album.subtitle}</span>
                              </span>
                            </button>
                            <button type="button" disabled={busy || album.inLibrary} onClick={() => void handleSaveDiscoveryEntry(album)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50">
                              {album.inLibrary ? <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                              {album.inLibrary ? 'Saved' : 'Save album'}
                            </button>
                          </div>
                        );
                      })}
                      {recommendedAlbumsLoading && <p className="col-span-full py-8 text-center text-sm text-zinc-500">Finding albums based on your listening…</p>}
                      {!recommendedAlbumsLoading && recommendedAlbums.length === 0 && <p className="col-span-full py-8 text-center text-sm text-zinc-500">Play some music to build your personalized album recommendations.</p>}
                    </div>
                  </section>
                </div>
              )}

            </section>
          )}
          {tab === 'artists' && hasMoreArtists && <div ref={artistsLoadMoreRef} className="flex min-h-16 items-center justify-center py-5 text-sm text-zinc-500" aria-live="polite">{loadingMoreArtists ? 'Loading more artists…' : 'Scroll for more artists'}</div>}
          {tab === 'artists' && !hasMoreArtists && artists.length > 0 && <div className="py-5 text-center text-xs text-zinc-600">All artists loaded</div>}
          {tab === 'albums' && hasMoreAlbums && <div ref={albumsLoadMoreRef} className="flex min-h-16 items-center justify-center py-5 text-sm text-zinc-500" aria-live="polite">{loadingMoreAlbums ? 'Loading more albums…' : 'Scroll for more albums'}</div>}
          {tab === 'albums' && !hasMoreAlbums && albums.length > 0 && <div className="py-5 text-center text-xs text-zinc-600">All albums loaded</div>}

          {/* External chart songs */}
          {tab === 'songs' && (
            <>
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-white">Charts & Hits</h2>
                <p className="mt-1 text-xs text-zinc-500">Popular external tracks. Download a track to add it to your playable collection.</p>
              </div>
              <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#12131C]">
                {(discoveryHome?.trendingTracks ?? []).map((item) => {
                  const key = item.provider + ':' + item.externalId;
                  const busy = busyDiscoveryKeys.has(key);
                  const vis = getCatalogueStateVisual(item.state);
                  return (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <SafeArtwork src={item.artworkUrl} kind="song" className="h-12 w-12 shrink-0 rounded-lg border border-white/10" iconClassName="h-5 w-5 text-zinc-500" />
                        <div className="min-w-0 flex-1">
                          <button type="button" onClick={() => handleOpenEntityRoute('song', item.provider, item.externalId)} className="block max-w-full truncate text-left text-sm font-semibold text-white hover:underline">{item.title}</button>
                          <p className="truncate text-xs text-zinc-400">{item.artist || item.subtitle}{item.album ? ' · ' + item.album : ''}</p>
                          <span className={'mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium ' + vis.textClass}>
                            <span className={'h-1.5 w-1.5 rounded-full ' + vis.dotClass} />
                            {vis.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.localSongId && vis.isPlayable ? (
                          <button type="button" onClick={() => handlePlayLocalSongById(item.localSongId!)} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"><Play className="h-3.5 w-3.5 fill-current" />Play</button>
                        ) : (
                          <>
                            <button type="button" disabled={busy || item.inLibrary} onClick={() => void handleSaveDiscoveryEntry(item)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50">
                              {item.inLibrary ? <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                              <span>{item.inLibrary ? 'Saved' : 'Save'}</span>
                            </button>
                            <button type="button" disabled={busy || vis.isActive} onClick={() => void handleDownloadDiscoveryItem(item)} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">
                              {busy || vis.isActive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                              {vis.isActive ? vis.label : 'Download'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                {discoveryLoading && <div className="py-10 text-center text-sm text-zinc-500">Loading external charts…</div>}
                {!discoveryLoading && (discoveryHome?.trendingTracks?.length ?? 0) === 0 && <div className="py-10 text-center text-sm text-zinc-500">No chart tracks are available right now.</div>}
              </div>
            </section>
            <section className="mt-10 space-y-4 border-t border-white/10 pt-8">
              <div>
                <h2 className="text-xl font-bold text-white">Recommended Songs</h2>
                <p className="mt-1 text-xs text-zinc-500">Tracks discovered from artists in your listening history.</p>
              </div>
              <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#12131C]">
                {recommendedSongs.map((item) => {
                  const key = item.provider + ':' + item.externalId;
                  const busy = busyDiscoveryKeys.has(key);
                  const vis = getCatalogueStateVisual(item.state);
                  return (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <SafeArtwork src={item.artworkUrl} kind="song" className="h-11 w-11 shrink-0 rounded-lg border border-white/10" iconClassName="h-5 w-5 text-zinc-500" />
                        <div className="min-w-0 flex-1">
                          <button type="button" onClick={() => handleOpenEntityRoute('song', item.provider, item.externalId)} className="block max-w-full truncate text-left text-sm font-semibold text-white hover:underline">{item.title}</button>
                          <p className="truncate text-xs text-zinc-400">{item.artist || item.subtitle}{item.album ? ' · ' + item.album : ''}</p>
                          <span className={'mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium ' + vis.textClass}>
                            <span className={'h-1.5 w-1.5 rounded-full ' + vis.dotClass} />{vis.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.localSongId && vis.isPlayable ? (
                          <button type="button" onClick={() => handlePlayLocalSongById(item.localSongId!)} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"><Play className="h-3.5 w-3.5 fill-current" />Play</button>
                        ) : (
                          <>
                            <button type="button" disabled={busy || item.inLibrary} onClick={() => void handleSaveDiscoveryEntry(item)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50">
                              {item.inLibrary ? <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                              {item.inLibrary ? 'Saved' : 'Save'}
                            </button>
                            <button type="button" disabled={busy || vis.isActive} onClick={() => void handleDownloadDiscoveryItem(item)} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">
                              {busy || vis.isActive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                              {vis.isActive ? vis.label : 'Download'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                {recommendedSongsLoading && <p className="py-8 text-center text-sm text-zinc-500">Finding songs based on your listening…</p>}
                {!recommendedSongsLoading && recommendedSongs.length === 0 && <p className="py-8 text-center text-sm text-zinc-500">Play some music to build your personalized song recommendations.</p>}
              </div>
            </section>
            </>
          )}

          {/* Playlists Grid */}
          {tab === 'playlists' && (
            <div className="space-y-10">
              <PlaylistsGrid
                playlists={playlists.filter((playlist) => playlist.isPublic && playlist.userId !== user?.id)}
                currentUser={user}
                title="Public Playlists"
                showCreateButton={false}
                emptyMessage="No public community playlists are available yet."
                onOpenPlaylist={openPlaylist}
                onCreateNew={() => setIsCreatePlaylistOpen(true)}
                onEdit={(playlist) => {
                  setActiveModalPlaylist(playlist);
                  setIsEditPlaylistOpen(true);
                }}
                onShare={(playlist) => {
                  setActiveModalPlaylist(playlist);
                  setIsSharePlaylistOpen(true);
                }}
                onDuplicate={handleDuplicatePlaylist}
                onClear={handleClearPlaylist}
                onDelete={handleDeletePlaylist}
                onCoverUpload={handleCoverUpload}
                onCoverRemove={handleCoverRemove}
                onPlayAll={handlePlayAll}
                layout="grid"
              />

              <PlaylistsGrid
                playlists={playlists.filter((playlist) => playlist.userId === user?.id || (!playlist.isPublic && playlist.userId !== user?.id))}
                currentUser={user}
                title="Your Playlists"
                showCreateButton
                onOpenPlaylist={openPlaylist}
                onCreateNew={() => setIsCreatePlaylistOpen(true)}
                onEdit={(playlist) => {
                  setActiveModalPlaylist(playlist);
                  setIsEditPlaylistOpen(true);
                }}
                onShare={(playlist) => {
                  setActiveModalPlaylist(playlist);
                  setIsSharePlaylistOpen(true);
                }}
                onDuplicate={handleDuplicatePlaylist}
                onClear={handleClearPlaylist}
                onDelete={handleDeletePlaylist}
                onCoverUpload={handleCoverUpload}
                onCoverRemove={handleCoverRemove}
                onPlayAll={handlePlayAll}
                layout="grid"
              />

              <section className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold text-white">Discover Playlists</h2>
                  <p className="mt-1 text-xs text-zinc-500">External playlists you can save to your catalogue.</p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {(discoveryHome?.curatedPlaylists ?? []).map((item) => {
                    const key = item.provider + ':' + item.externalId;
                    const busy = busyDiscoveryKeys.has(key);
                    return (
                      <div key={item.id} className="rounded-xl border border-white/5 bg-[#141622] p-3 transition hover:border-white/20">
                        <button type="button" onClick={() => handleOpenEntityRoute('playlist', item.provider, item.externalId)} className="block w-full text-left">
                          <SafeArtwork src={item.artworkUrl} kind="playlist" className="mb-2.5 aspect-square w-full rounded-lg border border-white/10" iconClassName="h-7 w-7 text-zinc-500" />
                          <span className="block truncate text-sm font-semibold text-white">{item.title}</span>
                          <span className="block truncate text-xs text-zinc-400">{item.subtitle || 'Curated Playlist'}</span>
                        </button>
                        <button type="button" disabled={busy || item.inLibrary} onClick={() => void handleSaveDiscoveryEntry(item)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50">
                          {item.inLibrary ? <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                          {item.inLibrary ? 'Saved' : 'Save playlist'}
                        </button>
                      </div>
                    );
                  })}
                  {discoveryLoading && <p className="col-span-full py-8 text-center text-sm text-zinc-500">Loading external playlists…</p>}
                  {!discoveryLoading && (discoveryHome?.curatedPlaylists?.length ?? 0) === 0 && <p className="col-span-full py-8 text-center text-sm text-zinc-500">No external playlists are available right now.</p>}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* Global Modals for Playlists Tab */}
      <CreatePlaylistModal
        isOpen={isCreatePlaylistOpen}
        onClose={() => setIsCreatePlaylistOpen(false)}
        onCreated={(created) => {
          setPlaylists(prev => [created, ...prev]);
          setStats(prev => ({ ...prev, playlists: prev.playlists + 1 }));
          openPlaylist(created.id);
        }}
      />

      <EditPlaylistModal
        isOpen={isEditPlaylistOpen}
        playlist={activeModalPlaylist}
        currentUser={user}
        onClose={() => {
          setIsEditPlaylistOpen(false);
          setActiveModalPlaylist(null);
        }}
        onUpdated={(updated) => {
          setPlaylists(prev => prev.map(p => p.id === updated.id ? { ...p, ...updated } : p));
        }}
      />

      <SharePlaylistModal
        isOpen={isSharePlaylistOpen}
        playlist={activeModalPlaylist}
        currentUser={user}
        onClose={() => {
          setIsSharePlaylistOpen(false);
          setActiveModalPlaylist(null);
        }}
        onUpdated={(updated) => {
          setPlaylists(prev => prev.map(p => p.id === updated.id ? { ...p, ...updated } : p));
        }}
      />
      <LyricsEditorModal
        isOpen={editorState.isOpen}
        songId={editorState.songId}
        songTitle={editorState.title}
        format={editorState.format}
        onClose={() => setEditorState(prev => ({ ...prev, isOpen: false }))}
        onSave={handleLyricsUpdated}
      />

      {/* Replace Audio Modal */}
      {replaceSourceModalElement}

      {/* Replace Instrumental Modal */}
      {replaceInstrumentalModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div 
            className="w-full max-w-lg bg-[#141622] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-white/5 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white tracking-tight">Replace Instrumental</h2>
                <p className="text-xs text-zinc-400 mt-0.5 truncate max-w-sm">
                  {replaceInstrumentalModal.songTitle} {replaceInstrumentalModal.songArtist ? `• ${replaceInstrumentalModal.songArtist}` : ''}
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setReplaceInstrumentalModal(prev => ({ ...prev, isOpen: false, error: null, successMsg: null }))}
                className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-zinc-300 leading-relaxed">
                This will regenerate the instrumental track from the existing original audio file using vocal separation. The original audio, song metadata, lyrics, and playlists will remain completely unchanged.
              </p>

              {replaceInstrumentalModal.error && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-2 text-xs text-red-400">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{replaceInstrumentalModal.error}</span>
                </div>
              )}

              {replaceInstrumentalModal.successMsg && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-2 text-xs text-emerald-400">
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{replaceInstrumentalModal.successMsg}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setReplaceInstrumentalModal(prev => ({ ...prev, isOpen: false, error: null, successMsg: null }))}
                  disabled={replaceInstrumentalModal.loading}
                  className="px-4 py-2 text-xs font-semibold text-zinc-400 hover:text-white rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteReplaceInstrumental}
                  disabled={replaceInstrumentalModal.loading}
                  className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg cursor-pointer"
                >
                  {replaceInstrumentalModal.loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Regenerating…</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      <span>Regenerate Instrumental</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add To Playlist Modal */}
      {addToPlaylistModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div 
            className="w-full max-w-md bg-[#141622] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-white/5 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white tracking-tight">Add to Playlist</h2>
                <p className="text-xs text-zinc-400 mt-0.5 truncate max-w-xs">
                  {addToPlaylistModal.song?.title}
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setAddToPlaylistModal({ isOpen: false, song: null, addingToId: null, successPlaylistId: null, error: null })}
                className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-white/5 space-y-1">
              {addToPlaylistModal.error && (
                <div className="p-3 mb-2 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-2 text-xs text-red-400">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{addToPlaylistModal.error}</span>
                </div>
              )}

              {playlists.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-400">
                  No playlists found. Create a playlist first in the Playlists tab.
                </div>
              ) : (
                playlists.map((pl) => {
                  const isAdding = addToPlaylistModal.addingToId === pl.id;
                  const isDone = addToPlaylistModal.successPlaylistId === pl.id;

                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => handleAddSongToSpecificPlaylist(pl.id)}
                      disabled={isAdding || isDone}
                      className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-colors text-left cursor-pointer group"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="text-xs font-semibold text-white truncate group-hover:text-[var(--accent)] transition-colors">{pl.name}</p>
                        <p className="text-[10px] text-zinc-400">{pl.songCount || 0} songs</p>
                      </div>
                      <div className="shrink-0">
                        {isDone ? (
                          <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                            <Check className="w-3.5 h-3.5" /> Added
                          </span>
                        ) : isAdding ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                        ) : (
                          <Plus className="w-4 h-4 text-zinc-400 group-hover:text-white" />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Song Confirmation Modal */}
      {deleteConfirmModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div 
            className="w-full max-w-sm bg-[#141622] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center mx-auto border border-red-500/20">
                <Trash2 className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-white tracking-tight">Delete Song?</h2>
              <p className="text-xs text-zinc-300">
                Are you sure you want to delete <span className="font-semibold text-white">"{deleteConfirmModal.song?.title}"</span>?
              </p>
              <p className="text-[11px] text-zinc-400">
                This will permanently remove the song audio, instrumental files, lyrics, and any playlist links. This action cannot be undone.
              </p>
            </div>

            <div className="px-6 py-4 bg-white/[0.02] border-t border-white/5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteConfirmModal({ isOpen: false, song: null, deleting: false })}
                disabled={deleteConfirmModal.deleting}
                className="px-4 py-2 text-xs font-semibold text-zinc-400 hover:text-white rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSong}
                disabled={deleteConfirmModal.deleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg shadow-red-600/20 cursor-pointer"
              >
                {deleteConfirmModal.deleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting…</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
