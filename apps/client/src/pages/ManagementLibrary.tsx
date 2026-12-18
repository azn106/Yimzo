import { useEffect, useMemo, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Album, Disc3, ListMusic, Music2, Search, Edit3, RefreshCw, Replace, Plus, X, Loader2, Trash2 } from 'lucide-react';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import { resolveAlbumArtworkSrc, resolveArtistArtworkSrc } from '../lib/catalogue-state';

type Song = {
  id: number;
  title: string;
  artist: string;
  album?: string | null;
  duration?: number | null;
  artworkUrl?: string | null;
  hasElrc?: boolean;
  hasOriginal?: boolean;
  hasInstrumental?: boolean;
  hasVocal?: boolean;
  separationStatus?: string;
  separationError?: string | null;
};
type Artist = { id: number; name: string; artistArtworkUrl?: string | null; artworkUrl?: string | null; songCount?: number };
type AlbumItem = { id: number; title: string; artistName?: string | null; artist?: string | null; artworkPath?: string | null; artworkUrl?: string | null; songCount?: number };
type Playlist = { id: number; name: string; description?: string | null; songCount?: number };

type Tab = 'songs' | 'artists' | 'albums' | 'playlists';

export default function ManagementLibrary() {
  const [tab, setTab] = useState<Tab>('songs');
  const [songs, setSongs] = useState<Song[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedSong, setSelectedSong] = useState<Song | null>(null);
  const [modal, setModal] = useState<'lyrics' | 'replace' | 'playlist' | null>(null);
  const [lyricsFormat, setLyricsFormat] = useState<'lrc' | 'elrc'>('lrc');
  const [lrc, setLrc] = useState('');
  const [elrc, setElrc] = useState('');
  const [replaceUrl, setReplaceUrl] = useState('');
  const [playlistId, setPlaylistId] = useState('');
  const [artworkVersion, setArtworkVersion] = useState(0);

  const withArtworkVersion = (src?: string | null) => {
    if (!src) return null;
    return `${src}${src.includes('?') ? '&' : '?'}v=${artworkVersion}`;
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [songRes, artistRes, albumRes, playlistRes] = await Promise.all([
        fetch('/api/songs?limit=100', { credentials: 'include' }),
        fetch('/api/artists', { credentials: 'include' }),
        fetch('/api/albums', { credentials: 'include' }),
        fetch('/api/playlists', { credentials: 'include' }),
      ]);
      const responses = [songRes, artistRes, albumRes, playlistRes];
      const failed = responses.find((response) => !response.ok);
      if (failed) throw new Error(`Library request failed (HTTP ${failed.status})`);
      const [songData, artistData, albumData, playlistData] = await Promise.all(responses.map((response) => response.json()));
      setSongs(Array.isArray(songData.items) ? songData.items : []);
      setArtists(Array.isArray(artistData.artists) ? artistData.artists : (Array.isArray(artistData.items) ? artistData.items : []));
      setAlbums(Array.isArray(albumData.albums) ? albumData.albums : (Array.isArray(albumData.items) ? albumData.items : []));
      setPlaylists(Array.isArray(playlistData.playlists) ? playlistData.playlists : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load library');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    const socket: Socket = io(`${window.location.origin}/karaoke`, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
    });
    socket.on(
      'song:separation-updated',
      (payload: {
        songId: number;
        status: string;
        hasInstrumental: boolean;
        hasVocal: boolean;
        error?: string | null;
      }) => {
        setSongs((prev) =>
          prev.map((song) =>
            song.id === payload.songId
              ? {
                  ...song,
                  separationStatus: payload.status,
                  hasInstrumental: payload.hasInstrumental,
                  hasVocal: payload.hasVocal,
                  separationError: payload.error ?? null,
                }
              : song,
          ),
        );
      },
    );
    return () => {
      socket.disconnect();
    };
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return tab === 'songs' ? songs : tab === 'artists' ? artists : tab === 'albums' ? albums : playlists;
    const items = tab === 'songs' ? songs : tab === 'artists' ? artists : tab === 'albums' ? albums : playlists;
    return items.filter((item: any) => [item.title, item.name, item.artist, item.album].some((value) => String(value || '').toLowerCase().includes(needle)));
  }, [tab, query, songs, artists, albums, playlists]);

  const openLyrics = async (song: Song) => {
    setSelectedSong(song);
    setModal('lyrics');
    setBusy(true);
    try {
      const response = await fetch(`/api/songs/${song.id}/lyrics`, { credentials: 'include' });
      if (!response.ok) throw new Error('Unable to load lyrics');
      const payload = await response.json();
      setLrc(payload.lrc || '');
      setElrc(payload.elrc || '');
      setLyricsFormat('lrc');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lyrics');
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const saveLyrics = async () => {
    if (!selectedSong) return;
    setBusy(true);
    try {
      const content = lyricsFormat === 'lrc' ? lrc : elrc;
      const response = await fetch(`/api/songs/${selectedSong.id}/lyrics`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: lyricsFormat, content }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to save lyrics');
      }
      setNotice(`${lyricsFormat.toUpperCase()} lyrics saved for ${selectedSong.title}`);
      setModal(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save lyrics');
    } finally {
      setBusy(false);
    }
  };

  const replaceAudio = async () => {
    if (!selectedSong || !replaceUrl.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/songs/${selectedSong.id}/replace-audio`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtubeUrl: replaceUrl.trim(), reSeparateInstrumental: true, refetchLyrics: false }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to queue audio replacement');
      }
      setNotice(`Audio replacement queued for ${selectedSong.title}`);
      setModal(null);
      setReplaceUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue audio replacement');
    } finally {
      setBusy(false);
    }
  };

  const regenerateInstrumental = async (song: Song) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/songs/${song.id}/separate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forceRegenerate: Boolean(song.hasInstrumental && song.hasVocal),
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to queue dual-stem separation');
      }
      const data = await response.json();
      if (data.song) {
        setSongs((prev) =>
          prev.map((item) => (item.id === song.id ? { ...item, ...data.song } : item)),
        );
      }
      setNotice(`Demucs stem separation queued for ${song.title}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue dual-stem separation');
    } finally {
      setBusy(false);
    }
  };

  const addToPlaylist = async () => {
    if (!selectedSong || !playlistId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/playlists/${playlistId}/songs`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songIds: [selectedSong.id] }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to add song to playlist');
      }
      setNotice(`${selectedSong.title} added to playlist`);
      setModal(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add song to playlist');
    } finally {
      setBusy(false);
    }
  };


  const refetchArtwork = async (kind: 'song' | 'album' | 'artist', id: number, title: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/${kind}s/${id}/artwork/refetch`, {
        method: 'POST',
        credentials: 'include',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Artwork refetch failed');
      if (payload.status === 'saved') {
        const embedded = Number(payload.embedded ?? 0);
        const skipped = Number(payload.skipped ?? 0);
        const failed = Number(payload.failed ?? 0);
        setNotice(`Deezer artwork refreshed for ${title}. Embedded in ${embedded} audio file(s)${skipped ? `; ${skipped} file(s) skipped or left unchanged` : ''}${failed ? `; ${failed} file(s) could not be updated` : ''}.`);
        setArtworkVersion(Date.now());
        await load();
      } else if (payload.status === 'no-match') {
        setNotice(`No exact Deezer artwork match found for ${title}; existing artwork and audio were left unchanged.`);
      } else {
        setNotice(`Deezer artwork is currently unavailable for ${title}; existing artwork and audio were left unchanged.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Artwork refetch failed');
    } finally {
      setBusy(false);
    }
  };


  const embedArtwork = async (kind: 'song' | 'album' | 'artist', id: number, title: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/${kind}s/${id}/artwork/embed`, {
        method: 'POST',
        credentials: 'include',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Artwork embedding failed');
      if (payload.status === 'no-artwork') {
        setNotice(`There is no cached artwork to embed for ${title}.`);
      } else {
        setNotice(`Cached artwork embedded for ${title}: ${Number(payload.embedded ?? 0)} audio file(s)${payload.skipped ? `; ${payload.skipped} file(s) skipped or left unchanged` : ''}${payload.failed ? `; ${payload.failed} file(s) could not be updated` : ''}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Artwork embedding failed');
    } finally {
      setBusy(false);
    }
  };

  const tabs: { id: Tab; label: string; icon: any; count: number }[] = [
    { id: 'songs', label: 'Songs', icon: Music2, count: songs.length },
    { id: 'artists', label: 'Artists', icon: Disc3, count: artists.length },
    { id: 'albums', label: 'Albums', icon: Album, count: albums.length },
    { id: 'playlists', label: 'Playlists', icon: ListMusic, count: playlists.length },
  ];

  const formatDuration = (seconds?: number | null) => {
    if (!seconds || !Number.isFinite(seconds)) return '—';
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-full bg-[#0A0B10] px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-7">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent)]">Yimzo Management</p>
            <h1 className="mt-2 text-3xl font-black text-white">Library</h1>
            <p className="mt-2 text-sm text-zinc-400">Manage catalogue metadata, lyrics and audio processing. Playback controls are intentionally not shown here.</p>
          </div>
          <button onClick={() => void load()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#141622] px-4 py-2.5 text-sm font-semibold text-white hover:border-white/25">
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </header>

        {error && <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{notice}</div>}

        <div className="flex flex-col gap-4 border-b border-white/10 pb-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-2">
            {tabs.map(({ id, label, icon: Icon, count }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                  tab === id
                    ? 'border border-white/20 bg-white/10 text-[var(--accent)]'
                    : 'border border-white/10 bg-[#141622] text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" /> {label} <span className="text-xs opacity-70">{count}</span>
              </button>
            ))}
          </div>
          <div className="relative w-full md:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${tab}...`} className="w-full rounded-xl border border-white/10 bg-[#141622] py-3 pl-10 pr-4 text-sm text-white outline-none focus:border-[var(--accent)]" />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-3 py-20 text-sm text-zinc-400"><Loader2 className="h-5 w-5 animate-spin" /> Loading library…</div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 py-16 text-center text-sm text-zinc-500">No {tab} found.</div>
        ) : tab === 'songs' ? (
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#141622]">
            <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_90px_280px] gap-4 border-b border-white/10 px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-zinc-500 md:grid">
              <span>Song</span><span>Album</span><span>Duration</span><span>Management actions</span>
            </div>
            {(filtered as Song[]).map((song) => (
              <div key={song.id} className="grid gap-4 border-b border-white/5 px-4 py-4 last:border-0 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_90px_280px] md:items-center md:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <img src={withArtworkVersion(song.artworkUrl || `/api/songs/${song.id}/artwork`) || undefined} alt="" className="h-12 w-12 rounded-lg bg-zinc-800 object-cover" onError={(event) => { (event.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{song.title}</p>
                    <p className="truncate text-xs text-zinc-400">{song.artist}</p>
                    <p className="mt-1 text-[10px] text-zinc-500">
                      {song.hasElrc ? 'LRC + eLRC' : 'LRC'} ·{' '}
                      <span className={song.hasOriginal !== false ? 'text-emerald-400' : 'text-zinc-500'}>Original</span> ·{' '}
                      <span className={song.hasInstrumental ? 'text-emerald-400' : 'text-zinc-500'}>Instrumental</span> ·{' '}
                      <span className={song.hasVocal ? 'text-emerald-400' : 'text-zinc-500'}>Vocals</span>
                      {song.separationStatus === 'queued' || song.separationStatus === 'processing'
                        ? ` (${song.separationStatus})`
                        : song.separationStatus === 'failed'
                          ? ' (Demucs failed)'
                          : ''}
                    </p>
                    {song.separationStatus === 'failed' && song.separationError && (
                      <p className="mt-0.5 truncate text-[10px] text-red-400" title={song.separationError}>
                        {song.separationError}
                      </p>
                    )}
                  </div>
                </div>
                <span className="truncate text-xs text-zinc-400">{song.album || '—'}</span>
                <span className="text-xs tabular-nums text-zinc-400">{formatDuration(song.duration)}</span>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void refetchArtwork('song', song.id, song.title)} disabled={busy} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40"><RefreshCw className="mr-1 inline h-3.5 w-3.5" />Refetch & embed</button>
                  <button onClick={() => void embedArtwork('song', song.id, song.title)} disabled={busy} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40">Embed image</button>
                  <button onClick={() => void openLyrics(song)} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-semibold text-zinc-300 hover:border-white/30 hover:text-white"><Edit3 className="mr-1 inline h-3.5 w-3.5" />Lyrics</button>
                  <button onClick={() => { setSelectedSong(song); setModal('replace'); }} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-semibold text-zinc-300 hover:border-white/30 hover:text-white"><Replace className="mr-1 inline h-3.5 w-3.5" />Replace audio</button>
                  <button
                    onClick={() => void regenerateInstrumental(song)}
                    disabled={busy || song.separationStatus === 'queued' || song.separationStatus === 'processing'}
                    className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40"
                  >
                    <RefreshCw className={`mr-1 inline h-3.5 w-3.5 ${song.separationStatus === 'processing' ? 'animate-spin' : ''}`} />
                    {song.separationStatus === 'failed' ? 'Retry Stems' : 'Stems'}
                  </button>
                  <button onClick={() => { setSelectedSong(song); setPlaylistId(''); setModal('playlist'); }} disabled={playlists.length === 0} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40"><Plus className="mr-1 inline h-3.5 w-3.5" />Playlist</button>
                  <button disabled title="Safe song and media-file deletion is not yet implemented in Core" className="rounded-lg border border-white/5 px-2.5 py-2 text-[11px] font-semibold text-zinc-600"><Trash2 className="mr-1 inline h-3.5 w-3.5" />Delete</button>
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'artists' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(filtered as Artist[]).map((artist) => (
              <div key={artist.id} className="rounded-2xl border border-white/10 bg-[#141622] p-4">
                <div className="flex items-center gap-3">
                  <SafeArtwork
                    src={withArtworkVersion(resolveArtistArtworkSrc(artist))}
                    kind="artist"
                    className="h-14 w-14 shrink-0 rounded-xl border border-white/10"
                    iconClassName="h-6 w-6 text-zinc-500"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{artist.name}</p>
                    <p className="text-xs text-zinc-500">{artist.songCount ?? 0} songs</p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button onClick={() => void refetchArtwork('artist', artist.id, artist.name)} disabled={busy} className="rounded-lg border border-white/10 px-2 py-2 text-xs font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40"><RefreshCw className="mr-1 inline h-3.5 w-3.5" />Refetch & embed</button>
                  <button onClick={() => void embedArtwork('artist', artist.id, artist.name)} disabled={busy} className="rounded-lg border border-white/10 px-2 py-2 text-xs font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40">Embed image</button>
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'albums' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(filtered as AlbumItem[]).map((album) => (
              <div key={album.id} className="rounded-2xl border border-white/10 bg-[#141622] p-4">
                <SafeArtwork
                  src={withArtworkVersion(resolveAlbumArtworkSrc(album))}
                  kind="album"
                  className="aspect-square w-full rounded-xl border border-white/10"
                  iconClassName="h-10 w-10 text-zinc-500"
                />
                <p className="mt-3 truncate text-sm font-bold text-white">{album.title}</p>
                <p className="truncate text-xs text-zinc-500">{album.artist || album.artistName || 'Unknown artist'}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={() => void refetchArtwork('album', album.id, album.title)} disabled={busy} className="rounded-lg border border-white/10 px-2 py-2 text-xs font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40"><RefreshCw className="mr-1 inline h-3.5 w-3.5" />Refetch & embed</button>
                  <button onClick={() => void embedArtwork('album', album.id, album.title)} disabled={busy} className="rounded-lg border border-white/10 px-2 py-2 text-xs font-semibold text-zinc-300 hover:border-white/30 hover:text-white disabled:opacity-40">Embed image</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(filtered as Playlist[]).map((playlist) => (
              <div key={playlist.id} className="rounded-2xl border border-white/10 bg-[#141622] p-5">
                <div className="flex items-center gap-3"><ListMusic className="h-8 w-8 text-[var(--accent)]" /><div className="min-w-0"><p className="truncate text-sm font-bold text-white">{playlist.name}</p><p className="text-xs text-zinc-500">{playlist.songCount ?? 0} songs</p></div></div>
                {playlist.description && <p className="mt-3 text-xs text-zinc-400">{playlist.description}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {modal && selectedSong && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#141622] p-5 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <div><h2 className="text-lg font-bold text-white">{modal === 'lyrics' ? 'Edit lyrics' : modal === 'replace' ? 'Replace song audio' : 'Add to playlist'}</h2><p className="text-xs text-zinc-400">{selectedSong.title} · {selectedSong.artist}</p></div>
              <button onClick={() => setModal(null)} className="rounded-lg p-2 text-zinc-400 hover:bg-white/5 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            {modal === 'lyrics' ? (
              <div className="space-y-4">
                <div className="flex gap-2">
                  <button onClick={() => setLyricsFormat('lrc')} className={`rounded-lg px-4 py-2 text-xs font-bold ${lyricsFormat === 'lrc' ? 'bg-white/15 text-[var(--accent)]' : 'bg-white/5 text-zinc-400'}`}>LRC</button>
                  <button onClick={() => setLyricsFormat('elrc')} className={`rounded-lg px-4 py-2 text-xs font-bold ${lyricsFormat === 'elrc' ? 'bg-white/15 text-[var(--accent)]' : 'bg-white/5 text-zinc-400'}`}>eLRC</button>
                </div>
                <textarea rows={14} value={lyricsFormat === 'lrc' ? lrc : elrc} onChange={(event) => lyricsFormat === 'lrc' ? setLrc(event.target.value) : setElrc(event.target.value)} className="w-full resize-y rounded-xl border border-white/10 bg-[#08090E] p-4 font-mono text-xs text-zinc-200 outline-none focus:border-[var(--accent)]" placeholder={lyricsFormat === 'lrc' ? '[00:12.00]Lyrics line' : '[00:12.00]<00:12.00>Word'} />
                <div className="flex justify-end"><button onClick={() => void saveLyrics()} disabled={busy} className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">{busy ? 'Saving…' : 'Save lyrics'}</button></div>
              </div>
            ) : modal === 'replace' ? (
              <div className="space-y-4">
                <label className="block text-xs font-semibold text-zinc-300">YouTube video URL</label>
                <input value={replaceUrl} onChange={(event) => setReplaceUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=…" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-4 py-3 text-sm text-white outline-none focus:border-[var(--accent)]" />
                <p className="text-xs text-zinc-500">This replaces the source audio, then queues instrumental separation. Existing lyrics are retained unless refreshed by a later action.</p>
                <div className="flex justify-end"><button onClick={() => void replaceAudio()} disabled={busy || !replaceUrl.trim()} className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">{busy ? 'Queuing…' : 'Queue replacement'}</button></div>
              </div>
            ) : (
              <div className="space-y-4">
                <label className="block text-xs font-semibold text-zinc-300">Choose playlist</label>
                <select value={playlistId} onChange={(event) => setPlaylistId(event.target.value)} className="w-full rounded-xl border border-white/10 bg-[#08090E] px-4 py-3 text-sm text-white">
                  <option value="">Select a playlist</option>
                  {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
                </select>
                <div className="flex justify-end"><button onClick={() => void addToPlaylist()} disabled={busy || !playlistId} className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">{busy ? 'Adding…' : 'Add song'}</button></div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
