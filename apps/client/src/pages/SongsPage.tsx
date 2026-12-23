import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw, TrendingUp } from 'lucide-react';
import { CatalogueTrackRows, type CatalogueTrack } from '../components/jukebox/CatalogueUi';
import { usePlayback } from '../context/PlaybackContext.tsx';

type SongsPayload = {
  trendingTracks?: CatalogueTrack[];
  providerWarnings?: string[];
};

async function loadSongs(signal: AbortSignal): Promise<SongsPayload> {
  const response = await fetch('/api/discovery/home', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `Could not load songs (HTTP ${response.status})`);
  }
  return payload as SongsPayload;
}

export default function SongsPage() {
  const { playSong } = usePlayback();
  const [tracks, setTracks] = useState<CatalogueTrack[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string>();

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    setError('');
    try {
      const payload = await loadSongs(signal ?? new AbortController().signal);
      if (signal?.aborted) return;
      setTracks(payload.trendingTracks ?? []);
      setWarnings(payload.providerWarnings ?? []);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the song chart.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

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

  const downloadTrack = useCallback(async (track: CatalogueTrack) => {
    setDownloadingId(track.id);
    setError('');
    try {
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
      setTracks(current => current.map(item => item.id === track.id ? { ...item, state: 'download_queued' } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not queue this song.');
    } finally {
      setDownloadingId(undefined);
    }
  }, []);

  const openTrack = useCallback((track: CatalogueTrack) => {
    if (track.localSongId) playTrack(track);
    else void downloadTrack(track);
  }, [downloadTrack, playTrack]);

  return <main data-page="songs" className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-12 pt-6 sm:px-6 md:pt-8 lg:px-10">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--yimzo-accent)]"><TrendingUp className="h-4 w-4" /> Global discovery</div>
        <h1 className="text-3xl font-bold tracking-tight text-white">Top Songs</h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-500">Trending tracks from the external music catalogue. Download a song to add it to your Yimzo server.</p>
      </div>
      <button type="button" onClick={() => void refresh()} disabled={refreshing} className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-white/[0.06] disabled:opacity-50">
        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
      </button>
    </header>

    {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}
    {warnings.length > 0 && <p role="status" className="text-xs text-amber-200/80">{warnings.join(' ')}</p>}

    {loading ? <div aria-busy="true" className="divide-y divide-white/[0.055]">{Array.from({ length: 8 }, (_, index) => <div key={index} className="flex items-center gap-3 px-2 py-3"><div className="h-11 w-11 animate-pulse rounded-md bg-white/[0.06]" /><div className="flex-1"><div className="h-3 w-1/3 animate-pulse rounded bg-white/[0.06]" /><div className="mt-2 h-2.5 w-1/5 animate-pulse rounded bg-white/[0.04]" /></div></div>)}</div>
      : tracks.length ? <section aria-label="Trending songs"><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold text-white">Trending worldwide</h2><span className="text-xs tabular-nums text-zinc-500">{tracks.length} tracks</span></div><CatalogueTrackRows tracks={tracks} onOpen={openTrack} onPlay={playTrack} onDownload={downloadTrack} downloadingTrackId={downloadingId} /></section>
      : !error && <div className="flex min-h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 text-center"><TrendingUp className="h-7 w-7 text-zinc-600" /><p className="mt-3 text-sm font-semibold text-zinc-300">No trending songs available</p><p className="mt-1 text-xs text-zinc-500">The external catalogue has not returned any tracks yet.</p><button type="button" onClick={() => void refresh()} className="mt-4 rounded-full bg-[var(--yimzo-accent)] px-4 py-2 text-xs font-bold text-black">Try again</button></div>}
  </main>;
}
