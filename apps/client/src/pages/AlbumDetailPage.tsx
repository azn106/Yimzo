import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Disc3, Music2, Play } from 'lucide-react';
import { usePlayback } from '../context/PlaybackContext.tsx';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import { CatalogueTrackRows, type CatalogueDetail, type CatalogueTrack } from '../components/jukebox/CatalogueUi';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}

export default function AlbumDetailPage() {
  const { provider, externalId } = useParams();
  const navigate = useNavigate();
  const { playSong } = usePlayback();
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
    if (!provider || !externalId) {
      setError('Album details are missing from this link.');
      setLoading(false);
      return () => controller.abort();
    }
    void getJson<CatalogueDetail>(
      `/api/discovery/albums/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`,
      controller.signal,
    ).then(result => {
      if (active) setDetail(result);
    }).catch(cause => {
      if (active && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Album details could not be loaded.');
    }).finally(() => {
      if (active && !controller.signal.aborted) setLoading(false);
    });
    return () => { active = false; controller.abort(); };
  }, [provider, externalId]);

  useEffect(() => {
    let active = true;
    void getJson<{ playlists?: Array<{ id: number; name: string; canEdit?: boolean }> }>('/api/playlists')
      .then(payload => { if (active) setPlaylists(payload.playlists || []); })
      .catch(cause => { if (active) setActionError(cause instanceof Error ? cause.message : 'Playlists could not be loaded.'); });
    return () => { active = false; };
  }, []);

  const entity = detail?.entity;
  const tracks = detail?.tracks || [];
  const albumTitle = entity?.title || 'Album';
  const artistName = entity?.artist || entity?.subtitle || 'Unknown artist';

  const playTrack = (track: CatalogueTrack) => {
    if (!track.localSongId) return;
    playSong({
      id: track.localSongId,
      title: track.title,
      artist: track.artist || track.subtitle || artistName,
      album: track.album ?? albumTitle,
      duration: track.duration,
      hasArtwork: Boolean(track.artworkUrl || entity?.artworkUrl),
    });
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
          tracks: [{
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
          }],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Download could not be queued.');
      setActionMessage(payload?.queuedCount > 0 ? 'Queued “' + track.title + '” for download.' : 'Download request accepted for “' + track.title + '”.');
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
        const response = await fetch('/api/favorites/' + track.localSongId, {
          method: isFavorite ? 'DELETE' : 'POST', credentials: 'include', headers: { Accept: 'application/json' },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload?.message || payload?.error || 'Favourite update failed (HTTP ' + response.status + ')');
        setActionMessage(isFavorite ? 'Removed “' + track.title + '” from favourites.' : 'Added “' + track.title + '” to favourites.');
      } else {
        const current = await getJson<{ favorites?: Array<{ provider: string; externalId: string }> }>('/api/favorites/external');
        const isFavorite = (current.favorites || []).some(item => item.provider === track.provider && item.externalId === track.externalId);
        const response = await fetch('/api/favorites/external' + (isFavorite ? '/' + encodeURIComponent(track.provider) + '/' + encodeURIComponent(track.externalId) : ''), {
          method: isFavorite ? 'DELETE' : 'PUT', credentials: 'include',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          ...(!isFavorite ? { body: JSON.stringify({
            provider: track.provider, externalId: track.externalId, title: track.title,
            artist: track.artist || track.subtitle || artistName, album: track.album, artworkUrl: track.artworkUrl,
            duration: track.duration, externalUrl: track.externalUrl,
          }) } : {}),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload?.message || payload?.error || 'Favourite update failed (HTTP ' + response.status + ')');
        setActionMessage(isFavorite ? 'Removed “' + track.title + '” from favourites.' : 'Added “' + track.title + '” to favourites.');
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
        ? await fetch('/api/playlists/' + playlistId + '/songs', {
            method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ songIds: [track.localSongId] }),
          })
        : await fetch('/api/library/download-collection', {
            method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              collectionType: 'song', provider: track.provider, externalId: track.externalId,
              title: track.title, artist, artworkUrl: track.artworkUrl, targetPlaylistId: playlistId,
              tracks: [{ provider: track.provider, externalId: track.externalId, title: track.title, artist,
                album: track.album, artworkUrl: track.artworkUrl, duration: track.duration ?? 0,
                trackNumber: track.trackNumber, discNumber: track.discNumber, isrc: track.isrc, versionTag: track.versionTag }],
            }),
          });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Playlist update failed (HTTP ' + response.status + ')');
      const name = playlists.find(playlist => playlist.id === playlistId)?.name || 'playlist';
      setActionMessage(track.localSongId ? 'Added “' + track.title + '” to “' + name + '”.' : 'Queued “' + track.title + '” for “' + name + '”.');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Track could not be added to the playlist.');
    }
  };

  if (loading) return <main data-page="album" aria-busy="true" className="mx-auto flex max-w-[1500px] flex-col gap-6 px-4 py-8 sm:px-6 lg:px-10">
    <div className="flex flex-col gap-6 sm:flex-row sm:items-end"><div className="h-48 w-48 animate-pulse rounded-2xl bg-white/[0.04]" /><div className="flex-1"><div className="h-4 w-20 animate-pulse rounded bg-white/[0.04]" /><div className="mt-4 h-12 w-2/3 animate-pulse rounded bg-white/[0.04]" /><div className="mt-3 h-4 w-40 animate-pulse rounded bg-white/[0.04]" /></div></div>
    {Array.from({ length: 8 }, (_, index) => <div key={index} className="h-14 animate-pulse rounded-lg bg-white/[0.035]" />)}
  </main>;

  if (error && !detail) return <main data-page="album" className="mx-auto flex max-w-3xl flex-col items-center gap-3 px-4 py-24 text-center">
    <Disc3 className="h-9 w-9 text-zinc-500" />
    <h1 className="text-xl font-semibold text-white">Album unavailable</h1>
    <p role="alert" className="text-sm text-zinc-400">{error}</p>
    <Link to="/discover" className="mt-3 rounded-full bg-[var(--yimzo-accent)] px-4 py-2 text-sm font-semibold text-black">Back to Discover</Link>
  </main>;

  return <main data-page="album" className="mx-auto flex max-w-[1500px] flex-col gap-7 pb-28">
    <header className="relative isolate overflow-hidden px-4 py-7 sm:px-6 lg:px-10">
      <div className="absolute inset-0 -z-20 bg-gradient-to-br from-pink-500/25 via-[#17191d] to-[#101114]" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#101114] via-[#101114]/45 to-transparent" />
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-end">
        <div className="h-48 w-48 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] shadow-2xl sm:h-56 sm:w-56">
          <SafeArtwork src={entity?.artworkUrl} alt={albumTitle} kind="album" className="h-full w-full object-cover" />
        </div>
        <div className="min-w-0 text-center sm:text-left">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-pink-200">Album</p>
          <h1 className="mt-2 break-words text-4xl font-bold tracking-tight text-white sm:text-6xl">{albumTitle}</h1>
          <p className="mt-3 text-sm text-zinc-300">{entity?.artist ? <Link to={entity.localArtistId ? `/artist/${entity.localArtistId}` : `/artist/${encodeURIComponent(entity.artist)}`} className="font-semibold hover:text-white hover:underline">{artistName}</Link> : artistName}{entity?.releaseYear ? ` · ${entity.releaseYear}` : ''}{entity?.trackCount ? ` · ${entity.trackCount} tracks` : ''}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
            <button type="button" disabled={!tracks.some(track => track.localSongId)} onClick={() => { const first = tracks.find(track => track.localSongId); if (first) playTrack(first); }} className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--yimzo-accent)] px-5 text-sm font-bold text-black disabled:opacity-40"><Play className="h-4 w-4 fill-current" /> Play available</button>
            <span className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 px-4 text-xs text-zinc-300"><Music2 className="h-4 w-4" /> {tracks.length} tracks</span>
          </div>
        </div>
      </div>
    </header>
    {error && <p role="alert" className="mx-4 rounded-lg border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-sm text-rose-200 sm:mx-6 lg:mx-10">{error}</p>}
    {actionError && <p role="alert" className="mx-4 rounded-lg border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-sm text-rose-200 sm:mx-6 lg:mx-10">{actionError}</p>}
    {actionMessage && <p role="status" className="mx-4 rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-sm text-emerald-200 sm:mx-6 lg:mx-10">{actionMessage}</p>}
    <section className="px-4 sm:px-6 lg:px-10">
      <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="text-xl font-semibold tracking-tight text-white">Tracks</h2><p className="mt-1 text-[13px] text-zinc-500">Play tracks already on your server or download missing tracks.</p></div><span className="text-xs text-zinc-500">{tracks.length} tracks</span></div>
      <CatalogueTrackRows tracks={tracks} onPlay={playTrack} onDownload={downloadTrack} downloadingTrackId={downloadingId} onToggleFavorite={toggleFavorite} playlists={playlists} onAddToPlaylist={addTrackToPlaylist} />
    </section>
    <div className="px-4 sm:px-6 lg:px-10"><button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-xs text-zinc-500 hover:text-white"><ArrowLeft className="h-4 w-4" /> Back</button></div>
  </main>;
}
