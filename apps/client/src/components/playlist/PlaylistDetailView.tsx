import React, { useState, useRef, useEffect } from 'react';
import { 
  ArrowLeft, 
  Play, 
  Plus, 
  Edit3, 
  Share2, 
  Trash2, 
  Globe, 
  Lock, 
  Users, 
  Music, 
  Disc, 
  Upload, 
  Image as ImageIcon, 
  Copy, 
  Eraser, 
  Check, 
  MoreVertical, 
  ArrowUp, 
  ArrowDown,
  Loader2,
  Shield,
  Pause,
  Radio,
  Search,
  Download
} from 'lucide-react';
import { Playlist, PlaylistSongItem } from '../../types';
import JukeboxSongCard from '../jukebox/JukeboxSongCard';
import { usePlayback, PlaybackSong } from '../../context/PlaybackContext';

interface PlaylistDetailViewProps {
  playlist: Playlist;
  currentUser: any;
  onBack: () => void;
  onOpenArtist: (artistId: number) => void;
  onOpenAlbum: (albumId: number) => void;
  onAddToQueue: (songId: number) => void;
  onPlayAll: (playlist: Playlist) => void;
  onOpenAddSongs: () => void;
  onOpenEdit: () => void;
  onOpenShare: () => void;
  onDuplicate: () => void;
  onClear: () => void;
  onDelete: () => void;
  onCoverUpload: (file: File) => void;
  onCoverRemove: () => void;
  onRemoveSong: (playlistSongId: number) => void;
  onReorderSong: (playlistSongId: number, direction: 'up' | 'down') => void;
  queuedSongId: number | null;
  playingAll?: boolean;
  onOpenLyrics?: (songId: number, title: string, format: 'lrc' | 'elrc') => void;
  onAddToJukeboxQueue?: (song: PlaylistSongItem) => void;
  favoriteIds?: Set<number>;
  onToggleFavorite?: (songId: number) => void;
  onOpenAddToPlaylist?: (song: PlaylistSongItem) => void;
  onReplaceAudio?: (song: PlaylistSongItem) => void;
  onReplaceInstrumental?: (song: PlaylistSongItem) => void;
  onDeleteSong?: (song: PlaylistSongItem) => void;
  onSongAdded?: (song: PlaylistSongItem) => void;
}

export default function PlaylistDetailView({
  playlist,
  currentUser,
  onBack,
  onOpenArtist,
  onOpenAlbum,
  onAddToQueue,
  onPlayAll,
  onOpenAddSongs,
  onOpenEdit,
  onOpenShare,
  onDuplicate,
  onClear,
  onDelete,
  onCoverUpload,
  onCoverRemove,
  onRemoveSong,
  onOpenLyrics,
  onAddToJukeboxQueue,
  favoriteIds,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onReplaceAudio,
  onReplaceInstrumental,
  onDeleteSong,
  onReorderSong,
  queuedSongId,
  playingAll = false,
  onSongAdded,
}: PlaylistDetailViewProps) {
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isOwner = playlist.userId === currentUser?.id;
  const isAdmin = currentUser?.role === 'admin';
  const canEdit = playlist.canEdit || isOwner || isAdmin;
  const songs = playlist.songs || [];

  const { 
    currentSong: jukeboxCurrentSong, 
    isPlaying: jukeboxIsPlaying, 
    playSong: playJukeboxSong, 
    playQueue: playJukeboxQueue, 
    togglePlay: toggleJukeboxPlay,
    addToQueue: addSongToJukeboxQueue
  } = usePlayback();

  const [recSearch, setRecSearch] = useState('');
  const [allLibrarySongs, setAllLibrarySongs] = useState<any[]>([]);
  const [externalSongs, setExternalSongs] = useState<any[]>([]);
  const [externalSearchLoading, setExternalSearchLoading] = useState(false);
  const [recommendationError, setRecommendationError] = useState('');
  const [addingSongId, setAddingSongId] = useState<number | null>(null);
  const [downloadingExternalId, setDownloadingExternalId] = useState<string | null>(null);
  const [externalDownloadStatus, setExternalDownloadStatus] = useState('');

  useEffect(() => {
    if (!canEdit) return;
    const controller = new AbortController();
    fetch('/api/songs', { credentials: 'include', signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error('Could not load library songs');
        return res.json();
      })
      .then(data => {
        if (Array.isArray(data?.items)) setAllLibrarySongs(data.items);
      })
      .catch(err => {
        if (err.name !== 'AbortError') console.error('Failed to load library songs for recommendations:', err);
      });
    return () => controller.abort();
  }, [canEdit]);

  useEffect(() => {
    const query = recSearch.trim();
    if (query.length < 2) {
      setExternalSongs([]);
      setExternalSearchLoading(false);
      setRecommendationError('');
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setExternalSearchLoading(true);
      setRecommendationError('');
      try {
        const res = await fetch('/api/downloader/resolve', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, limit: 20, offset: 0 }),
          signal: controller.signal,
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || payload.message || 'External search failed');
        setExternalSongs(Array.isArray(payload.tracks) ? payload.tracks : []);
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          setExternalSongs([]);
          setRecommendationError(err.message || 'External search failed');
        }
      } finally {
        if (!controller.signal.aborted) setExternalSearchLoading(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [recSearch]);

  const playlistSongIds = new Set(songs.map(s => s.id));
  const availableSongs = allLibrarySongs.filter(s => !playlistSongIds.has(s.id));
  const filteredRecommendations = recSearch.trim()
    ? availableSongs.filter(s =>
        s.title?.toLowerCase().includes(recSearch.trim().toLowerCase()) ||
        s.artist?.toLowerCase().includes(recSearch.trim().toLowerCase()) ||
        s.album?.toLowerCase().includes(recSearch.trim().toLowerCase())
      )
    : availableSongs.slice(0, 8);
  const filteredExternalSongs = externalSongs.filter(track =>
    !allLibrarySongs.some(song =>
      song.title?.trim().toLowerCase() === track.title?.trim().toLowerCase() &&
      song.artist?.trim().toLowerCase() === track.artist?.trim().toLowerCase()
    )
  );

  const addDownloadedSongToPlaylist = async (song: any) => {
    const songId = Number(song.id);
    if (!Number.isSafeInteger(songId) || songId <= 0) {
      throw new Error('The download completed but did not return a valid library song ID.');
    }
    if (playlistSongIds.has(songId)) return;
    const res = await fetch(`/api/playlists/${playlist.id}/songs`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songIds: [songId] }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || payload.message || 'Failed to add song to playlist');
    onSongAdded?.({
      playlistSongId: songId,
      position: songs.length,
      addedAt: new Date().toISOString(),
      id: songId,
      title: song.title,
      artist: song.artist,
      artists: song.artists,
      album: song.album,
      albumId: song.albumId,
      duration: song.duration,
      variant: song.variant === 'instrumental' || song.variant === 'vocal' ? song.variant : 'original',
      hasArtwork: song.hasArtwork,
      hasInstrumental: song.hasInstrumental,
      hasVocal: song.hasVocal,
      hasLrc: song.hasLrc,
      hasElrc: song.hasElrc,
    } as PlaylistSongItem);
  };

  const handleAddRecommended = async (song: any) => {
    if (addingSongId !== null || downloadingExternalId !== null) return;
    setAddingSongId(Number(song.id));
    try {
      await addDownloadedSongToPlaylist(song);
    } catch (e: any) {
      alert(e.message || 'Failed to add song');
    } finally {
      setAddingSongId(null);
    }
  };

  const handleDownloadAndAddExternal = async (track: any) => {
    if (downloadingExternalId !== null || addingSongId !== null) return;
    setDownloadingExternalId(String(track.id));
    setExternalDownloadStatus(`Starting download: ${track.title}`);
    try {
      const librariesRes = await fetch('/api/libraries', { credentials: 'include' });
      const librariesPayload = await librariesRes.json().catch(() => ({}));
      if (!librariesRes.ok) throw new Error(librariesPayload.error || 'Could not find a download library');
      const libraries = Array.isArray(librariesPayload.libraries) ? librariesPayload.libraries : [];
      const libraryId = Number(libraries[0]?.id);
      if (!Number.isSafeInteger(libraryId) || libraryId <= 0) {
        throw new Error('No download library is available. Configure a library before downloading.');
      }

      const createRes = await fetch('/api/downloader/jobs', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urlOrQuery: track.spotifyUrl || track.youtubeUrl || track.title,
          libraryId,
          tracks: [{
            title: track.title,
            artist: track.artist || 'Unknown Artist',
            album: track.album || undefined,
            duration: Number.isFinite(Number(track.duration)) ? Math.max(0, Math.round(Number(track.duration))) : undefined,
            spotifyUrl: track.spotifyUrl || undefined,
            youtubeUrl: track.youtubeUrl || undefined,
            artworkUrl: track.artworkUrl || undefined,
          }],
        }),
      });
      const createPayload = await createRes.json().catch(() => ({}));
      if (!createRes.ok) throw new Error(createPayload.error || createPayload.message || 'Could not start download');
      const jobId = createPayload.job?.id || createPayload.jobId;
      if (!jobId) throw new Error('The downloader did not return a job ID');

      const startedAt = Date.now();
      let downloadedTrack: any = null;
      while (Date.now() - startedAt < 3 * 60 * 60 * 1000) {
        const statusRes = await fetch(`/api/downloader/jobs/${encodeURIComponent(String(jobId))}`, { credentials: 'include' });
        const statusPayload = await statusRes.json().catch(() => ({}));
        if (!statusRes.ok) throw new Error(statusPayload.error || statusPayload.message || 'Could not check download status');
        const jobStatus = statusPayload.status === 'ready' ? 'completed' : statusPayload.status;
        const tracks = Array.isArray(statusPayload.tracks) ? statusPayload.tracks : [];
        downloadedTrack = tracks.find((item: any) => Number(item.position) === 0) || tracks[0] || null;
        const trackStatus = downloadedTrack?.status === 'ready' ? 'completed' : downloadedTrack?.status;
        setExternalDownloadStatus(
          trackStatus === 'completed'
            ? 'Download complete. Adding to playlist…'
            : `Downloading ${track.title}… ${Math.max(0, Math.min(100, Number(downloadedTrack?.progress) || 0))}%`
        );
        if (trackStatus === 'failed' || trackStatus === 'cancelled' || jobStatus === 'failed' || jobStatus === 'cancelled') {
          throw new Error(downloadedTrack?.error || statusPayload.errorMessage || 'The download did not complete.');
        }
        if (trackStatus === 'completed' || jobStatus === 'completed') break;
        await new Promise(resolve => window.setTimeout(resolve, 1500));
      }
      if (!downloadedTrack || !['ready', 'completed'].includes(downloadedTrack.status) || !Number(downloadedTrack.songId)) {
        throw new Error('The download did not produce a completed library song. It has not been added to the playlist.');
      }

      const songId = Number(downloadedTrack.songId);
      await addDownloadedSongToPlaylist({
        id: songId,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
        hasArtwork: Boolean(track.artworkUrl),
      });
      setExternalSongs(previous => previous.filter(item => String(item.id) !== String(track.id)));
      setExternalDownloadStatus(`Added ${track.title} to this playlist.`);
      const refreshed = await fetch('/api/songs', { credentials: 'include' });
      if (refreshed.ok) {
        const data = await refreshed.json().catch(() => ({}));
        if (Array.isArray(data?.items)) setAllLibrarySongs(data.items);
      }
    } catch (e: any) {
      setExternalDownloadStatus(e.message || 'Download failed');
    } finally {
      setDownloadingExternalId(null);
    }
  };

  const handlePlayAllInJukebox = () => {
    const playableSongs = songs.filter(s => !s.isUnavailable && s.id > 0);
    if (playableSongs.length === 0) return;
    const formatted: PlaybackSong[] = playableSongs.map(s => ({
      id: s.id,
      title: s.title,
      artist: s.artist || 'Unknown Artist',
      artists: s.artists,
      album: s.album,
      albumId: s.albumId,
      duration: s.duration,
      hasArtwork: s.hasArtwork,
      hasInstrumental: s.hasInstrumental,
      hasVocal: s.hasVocal,
      variant: s.variant === 'instrumental' || s.variant === 'vocal' ? s.variant : 'original',
    }));
    playJukeboxQueue(formatted, 0);
  };

  const handlePlaySongInJukebox = (song: PlaylistSongItem, _idx: number) => {
    if (song.isUnavailable) return;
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
      hasArtwork: song.hasArtwork,
      hasInstrumental: song.hasInstrumental,
      hasVocal: song.hasVocal,
      variant: song.variant === 'instrumental' || song.variant === 'vocal' ? song.variant : 'original',
    };
    const playableSongs = songs.filter(s => !s.isUnavailable && s.id > 0);
    const playableIndex = playableSongs.findIndex(s => s.playlistSongId === song.playlistSongId);
    const formattedList: PlaybackSong[] = playableSongs.map(s => ({
      id: s.id,
      title: s.title,
      artist: s.artist || 'Unknown Artist',
      artists: s.artists,
      album: s.album,
      albumId: s.albumId,
      duration: s.duration,
      hasArtwork: s.hasArtwork,
      hasInstrumental: s.hasInstrumental,
      hasVocal: s.hasVocal,
      variant: s.variant === 'instrumental' || s.variant === 'vocal' ? s.variant : 'original',
    }));
    playJukeboxSong(formatted, formattedList, playableIndex >= 0 ? playableIndex : 0);
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onCoverUpload(file);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const formatDuration = (seconds?: number) => {
    if (!seconds) return '--:--';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const totalDuration = songs.reduce((acc, s) => acc + (s.duration || 0), 0);
  const formattedTotalTime = totalDuration > 0 ? `${Math.floor(totalDuration / 60)} min` : null;

  return (
    <div className="p-6 md:p-10 max-w-6xl mx-auto space-y-8 animate-in fade-in duration-200">
      {/* Hidden cover input */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleFilePicked}
      />

      {/* Back button */}
      <button 
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Library
      </button>

      {/* Hero Header */}
      <div className="flex flex-col md:flex-row items-center md:items-start gap-8 bg-[#141622] p-8 rounded-3xl border border-white/5 shadow-2xl relative overflow-visible">
        {/* Cover with hover change overlay if canEdit */}
        <div className="relative group shrink-0">
          <div className="w-44 h-44 rounded-2xl bg-gradient-to-br from-[#1E2033] to-[#12131F] flex items-center justify-center border border-white/10 shadow-xl shadow-[#F472B6]/10 overflow-hidden">
            {playlist.coverPath || playlist.coverImageUrl ? (
              <img
                src={playlist.coverImageUrl || `/api/playlists/${playlist.id}/cover`}
                alt={playlist.name}
                className="w-full h-full object-cover yk-artwork-image yk-artwork-image"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <Music className="w-16 h-16 text-[#F472B6]" />
            )}
          </div>

          {canEdit && (
            <div 
              onClick={() => fileInputRef.current?.click()}
              className="absolute inset-0 bg-black/60 backdrop-blur-xs opacity-0 group-hover:opacity-100 rounded-2xl flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-opacity text-white text-xs font-semibold"
            >
              <Upload className="w-6 h-6 text-[#F472B6]" />
              <span>Change Cover</span>
            </div>
          )}
        </div>

        {/* Details & Actions */}
        <div className="flex-1 text-center md:text-left min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
            <span className="text-xs uppercase tracking-widest text-[#F472B6] font-bold">
              Playlist
            </span>

            {/* Visibility Badge */}
            {playlist.isPublic ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                <Globe className="w-3 h-3" /> Public
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-400 border border-white/10">
                <Lock className="w-3 h-3" /> Private
              </span>
            )}

            {/* Permission Badge */}
            {isAdmin ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/25">
                <Shield className="w-3 h-3" /> Administrator
              </span>
            ) : isOwner ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-white/10">
                Owner
              </span>
            ) : playlist.permission === 'edit' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F472B6]/15 text-[#F472B6] border border-[#F472B6]/25">
                Editor
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-400 border border-white/10">
                Viewer
              </span>
            )}
          </div>

          <div>
            <h1 className="text-3xl md:text-4xl font-extrabold text-white tracking-tight break-words">
              {playlist.name}
            </h1>
            {playlist.description && (
              <p className="text-sm text-zinc-300 mt-1 max-w-2xl leading-relaxed">
                {playlist.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1 text-xs text-zinc-400">
            <span className="font-medium text-zinc-200">
              Created by {isOwner ? 'You' : (playlist.ownerName || 'User')}
            </span>
            <span>•</span>
            <span>{songs.length} Song{songs.length === 1 ? '' : 's'}</span>
            {formattedTotalTime && (
              <>
                <span>•</span>
                <span>{formattedTotalTime}</span>
              </>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
            <button
              type="button"
              onClick={handlePlayAllInJukebox}
              disabled={songs.length === 0}
              className="px-5 py-2.5 bg-[#F472B6] hover:bg-[#DB2777] text-white rounded-xl text-xs font-bold shadow-lg shadow-[#F472B6]/25 disabled:opacity-50 disabled:cursor-not-allowed transition-all inline-flex items-center gap-2 active:scale-95"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>Play in Jukebox</span>
            </button>

            <button
              type="button"
              onClick={() => onPlayAll(playlist)}
              disabled={songs.length === 0 || playingAll}
              className="px-4 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold border border-white/10 disabled:opacity-50 disabled:cursor-not-allowed transition-all inline-flex items-center gap-2"
            >
              {playingAll ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Radio className="w-4 h-4 text-[#F472B6]" />
              )}
              <span>{playingAll ? 'Adding to Room...' : 'Play in Room'}</span>
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={onOpenAddSongs}
                className="px-4 py-2.5 bg-[#1C1E2D] hover:bg-[#25283C] text-white rounded-xl text-xs font-semibold border border-white/10 hover:border-[#F472B6]/40 transition-colors inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#F472B6]" />
                <span>Add Songs</span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={onOpenEdit}
                className="px-4 py-2.5 bg-[#1C1E2D] hover:bg-[#25283C] text-zinc-200 hover:text-white rounded-xl text-xs font-semibold border border-white/10 transition-colors inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}

            {(isOwner || isAdmin) && (
              <button
                type="button"
                onClick={onOpenShare}
                className="px-4 py-2.5 bg-[#1C1E2D] hover:bg-[#25283C] text-zinc-200 hover:text-white rounded-xl text-xs font-semibold border border-white/10 transition-colors inline-flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5 text-[#F472B6]" />
                <span>Share</span>
              </button>
            )}

            {/* More Options Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen(!moreMenuOpen)}
                className="p-2.5 bg-[#1C1E2D] hover:bg-[#25283C] text-zinc-400 hover:text-white rounded-xl border border-white/10 transition-colors"
                title="More actions"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {moreMenuOpen && (
                <div 
                  className="absolute right-0 top-11 w-52 max-w-[calc(100vw-3rem)] bg-[#181A28] border border-white/15 rounded-xl shadow-2xl z-50 py-1.5 text-xs text-zinc-300 divide-y divide-white/5"
                  onClick={() => setMoreMenuOpen(false)}
                >
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={onDuplicate}
                      className="w-full px-3.5 py-2 text-left hover:bg-white/5 hover:text-white flex items-center gap-2"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate Playlist</span>
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full px-3.5 py-2 text-left hover:bg-white/5 hover:text-white flex items-center gap-2"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Change Cover</span>
                      </button>
                    )}
                    {canEdit && playlist.coverPath && (
                      <button
                        type="button"
                        onClick={onCoverRemove}
                        className="w-full px-3.5 py-2 text-left hover:bg-white/5 hover:text-zinc-200 flex items-center gap-2"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Remove Cover</span>
                      </button>
                    )}
                  </div>

                  {canEdit && songs.length > 0 && (
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={onClear}
                        className="w-full px-3.5 py-2 text-left hover:bg-amber-950/40 text-amber-300 flex items-center gap-2"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        <span>Clear All Songs</span>
                      </button>
                    </div>
                  )}

                  {(isOwner || isAdmin) && (
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={onDelete}
                        className="w-full px-3.5 py-2 text-left hover:bg-red-950/60 text-red-400 hover:text-red-300 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Playlist</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tracklist */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-white tracking-tight">Tracks</h2>
          <span className="text-xs text-zinc-400">{songs.length} song{songs.length === 1 ? '' : 's'}</span>
        </div>

        <div className="min-w-0 w-full overflow-hidden bg-[#141622] border border-white/5 rounded-2xl shadow-xl">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="hidden bg-[#0E0F17] text-zinc-400 border-b border-white/5 text-xs font-semibold uppercase tracking-wider sm:table-header-group">
              <tr>
                <th colSpan={6} className="px-4 py-3.5 text-left">Track</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {songs.map((song, idx) => {
                const isQueued = queuedSongId === song.id;

                return (
                  <tr key={song.playlistSongId || song.id} className="group">
                    <td colSpan={6} className="px-3">
                      <JukeboxSongCard
                        song={song}
                        onAddToQueue={song.isUnavailable ? undefined : () => onAddToJukeboxQueue?.(song)}
                        isFavorite={favoriteIds?.has(song.id)}
                        onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(song.id) : undefined}
                        onAddToPlaylist={onOpenAddToPlaylist ? () => onOpenAddToPlaylist(song) : undefined}
                        onReplaceAudio={onReplaceAudio ? () => onReplaceAudio(song) : undefined}
                        onReplaceInstrumental={onReplaceInstrumental ? () => onReplaceInstrumental(song) : undefined}
                        onDeleteSong={onDeleteSong ? () => onDeleteSong(song) : undefined}
                        isCurrent={jukeboxCurrentSong?.id === song.id}
                        isPlaying={jukeboxCurrentSong?.id === song.id && jukeboxIsPlaying}
                        onPlay={song.isUnavailable ? undefined : () => handlePlaySongInJukebox(song, idx)}
                        onOpenLyrics={song.isUnavailable ? undefined : (format) => onOpenLyrics?.(song.id, song.title, format)}
                        unavailable={!!song.isUnavailable}
                        showAlbum
                        albumContent={song.albumId ? (
                          <button type="button" onClick={() => onOpenAlbum(song.albumId!)} className="truncate text-left hover:text-white hover:underline">{song.album}</button>
                        ) : song.album}
                        artistContent={song.artists && Array.isArray(song.artists) && song.artists.length > 0 ? (
                          song.artists.map((artist, artistIndex) => (
                            <React.Fragment key={artist.id || artistIndex}>
                              {artist.id ? <button type="button" onClick={() => onOpenArtist(artist.id!)} className="hover:text-[#F472B6] hover:underline">{artist.name}</button> : artist.name}
                              {artistIndex < song.artists.length - 1 ? ', ' : ''}
                            </React.Fragment>
                          ))
                        ) : song.artist}
                        leading={<span className="w-5 shrink-0 text-center font-mono text-xs text-zinc-500">{idx + 1}</span>}
                        artworkTrailing={canEdit ? (
                          <div className="flex shrink-0 flex-col items-center justify-center -ml-1">
                            <button type="button" disabled={idx === 0} onClick={() => onReorderSong(song.playlistSongId, 'up')} className="p-0.5 text-zinc-500 hover:text-white disabled:opacity-20" title="Move up" aria-label={`Move ${song.title} up`}><ArrowUp className="h-3 w-3" /></button>
                            <button type="button" disabled={idx === songs.length - 1} onClick={() => onReorderSong(song.playlistSongId, 'down')} className="p-0.5 text-zinc-500 hover:text-white disabled:opacity-20" title="Move down" aria-label={`Move ${song.title} down`}><ArrowDown className="h-3 w-3" /></button>
                          </div>
                        ) : undefined}
                      >
                        <button type="button" disabled={song.isUnavailable} onClick={() => onAddToQueue(song.id)} className={`rounded-lg p-1.5 transition-colors ${song.isUnavailable ? 'cursor-not-allowed text-zinc-700' : isQueued ? 'bg-[#F472B6] text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`} title={song.isUnavailable ? 'Track unavailable' : 'Add song to active karaoke room queue'}>
                          {isQueued ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                        </button>
                        {canEdit && (
                          <button type="button" onClick={() => onRemoveSong(song.playlistSongId)} className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-400" title="Remove song from playlist">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </JukeboxSongCard>
                    </td>
                  </tr>
                );
              })}

              {songs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-zinc-500">
                    <Music className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
                    <p className="text-sm font-medium text-zinc-400">This playlist is currently empty</p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={onOpenAddSongs}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-[#F472B6]/15 hover:bg-[#F472B6] text-[#F472B6] hover:text-white rounded-lg text-xs font-semibold border border-[#F472B6]/30 transition-all"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add First Song</span>
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recommended Songs Section */}
      {canEdit && (
        <div className="mt-10 space-y-4 pt-6 border-t border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-white tracking-tight">Recommended Songs</h2>
              <p className="text-xs text-zinc-400 mt-0.5">Search your library or find external songs to download and add</p>
            </div>
          </div>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              type="text"
              placeholder="Search library and external songs..."
              value={recSearch}
              onChange={(e) => setRecSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-[#141622] border border-white/10 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#F472B6] focus:ring-1 focus:ring-[#F472B6] transition-all"
            />
          </div>

          <div className="min-w-0 w-full overflow-hidden bg-[#141622] border border-white/5 rounded-2xl shadow-xl">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="hidden bg-[#0E0F17] text-zinc-400 border-b border-white/5 text-xs font-semibold uppercase tracking-wider sm:table-header-group">
                <tr>
                  <th className="px-5 py-3.5">Title</th>
                  <th className="px-5 py-3.5 hidden sm:table-cell">Artist</th>
                  <th className="px-5 py-3.5 hidden md:table-cell">Album</th>
                  <th className="px-5 py-3.5">Duration</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredRecommendations.map((song) => (
                  <tr key={song.id} className="hover:bg-[#1A1C2C]/60 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-white flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center shrink-0 overflow-hidden border border-white/5">
                        {song.hasArtwork ? (
                          <img
                            src={`/api/songs/${song.id}/artwork`}
                            alt={song.title}
                            className="w-full h-full object-cover yk-artwork-image yk-artwork-image"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <Music className="w-4 h-4 text-zinc-400" />
                        )}
                      </div>
                      <span className="truncate">{song.title}</span>
                    </td>
                    <td className="px-5 py-3.5 text-zinc-300 text-xs truncate max-w-xs hidden sm:table-cell">
                      {song.artist || 'Unknown Artist'}
                    </td>
                    <td className="px-5 py-3.5 text-zinc-400 text-xs truncate max-w-xs hidden md:table-cell">
                      {song.album || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-zinc-400 text-xs font-mono">
                      {formatDuration(song.duration)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={addingSongId === song.id}
                        onClick={() => handleAddRecommended(song)}
                        className="px-3.5 py-1.5 bg-[#F472B6]/15 hover:bg-[#F472B6] text-[#F472B6] hover:text-white rounded-lg text-xs font-semibold border border-[#F472B6]/30 transition-all inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {addingSongId === song.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>Add</span>
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredExternalSongs.map((track) => (
                  <tr key={`external-${track.id}`} className="hover:bg-[#1A1C2C]/60 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-white flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center shrink-0 overflow-hidden border border-white/5">
                        {track.artworkUrl ? <img src={track.artworkUrl} alt={track.title} className="w-full h-full object-cover" /> : <Music className="w-4 h-4 text-zinc-400" />}
                      </div>
                      <span className="truncate">{track.title}</span>
                      <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-400">External</span>
                    </td>
                    <td className="px-5 py-3.5 text-zinc-300 text-xs truncate max-w-xs hidden sm:table-cell">{track.artist || 'Unknown Artist'}</td>
                    <td className="px-5 py-3.5 text-zinc-400 text-xs truncate max-w-xs hidden md:table-cell">{track.album || '—'}</td>
                    <td className="px-5 py-3.5 text-zinc-400 text-xs font-mono">{formatDuration(track.duration)}</td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={downloadingExternalId !== null || addingSongId !== null}
                        onClick={() => handleDownloadAndAddExternal(track)}
                        className="px-3.5 py-1.5 bg-[#F472B6]/15 hover:bg-[#F472B6] text-[#F472B6] hover:text-white rounded-lg text-xs font-semibold border border-[#F472B6]/30 transition-all inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {downloadingExternalId === String(track.id) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        <span>{downloadingExternalId === String(track.id) ? 'Downloading…' : 'Download & Add'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
                {externalSearchLoading && (
                  <tr><td colSpan={5} className="py-4 text-center text-zinc-400 text-xs"><Loader2 className="inline h-4 w-4 animate-spin mr-2" />Searching external sources…</td></tr>
                )}
                {recommendationError && (
                  <tr><td colSpan={5} className="py-3 px-5 text-center text-red-400 text-xs">{recommendationError}</td></tr>
                )}
                {externalDownloadStatus && (
                  <tr><td colSpan={5} className="py-3 px-5 text-center text-[#F472B6] text-xs">{externalDownloadStatus}</td></tr>
                )}
                {filteredRecommendations.length === 0 && filteredExternalSongs.length === 0 && !externalSearchLoading && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-zinc-500 text-xs">
                      {recSearch.trim().length < 2 ? 'Search at least two characters to find library and external songs.' : 'No matching songs found.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
