import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';

type SeparationStatus = 'none' | 'pending' | 'queued' | 'processing' | 'ready' | 'failed' | 'skipped';

interface SeparationSong {
  id: number;
  title: string;
  artist: string;
  album?: string | null;
  artworkUrl?: string | null;
  hasOriginal?: boolean;
  hasInstrumental?: boolean;
  hasVocal?: boolean;
  separationStatus?: SeparationStatus;
  separationError?: string | null;
  separationAttempts?: number;
  separationRequestedAt?: string | null;
  separationCompletedAt?: string | null;
}

interface DownloadTrackItem {
  id: string;
  title: string;
  artist: string;
  status: string;
  songId?: number | null;
  error?: string | null;
}

interface DownloadJobEntry {
  id: string;
  query: string;
  status: string;
  progress: number;
  errorMessage?: string | null;
  createdAt: string;
  tracks: DownloadTrackItem[];
}

function formatStatusLabel(status?: string): string {
  switch (status) {
    case 'processing':
      return 'Separating (GPU)';
    case 'queued':
      return 'Queued';
    case 'pending':
      return 'Pending Recovery';
    case 'ready':
      return 'Stems Ready';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'skipped':
      return 'Skipped';
    case 'downloading':
      return 'Downloading';
    case 'cancelling':
      return 'Cancelling';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status || 'None';
  }
}

export default function Pipelines() {
  const [separations, setSeparations] = useState<SeparationSong[]>([]);
  const [downloadJobs, setDownloadJobs] = useState<DownloadJobEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [viewFilter, setViewFilter] = useState<'all' | 'active' | 'failed'>('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [sepRes, dlRes] = await Promise.all([
        fetch('/api/pipelines/separations', { credentials: 'include' }),
        fetch('/api/downloader/jobs', { credentials: 'include' }),
      ]);
      if (!sepRes.ok) throw new Error(`Failed to load Demucs separations (HTTP ${sepRes.status})`);
      if (!dlRes.ok) throw new Error(`Failed to load download jobs (HTTP ${dlRes.status})`);
      const [sepData, dlData] = await Promise.all([sepRes.json(), dlRes.json()]);
      setSeparations(Array.isArray(sepData.songs) ? sepData.songs : []);
      setDownloadJobs(Array.isArray(dlData.jobs) ? dlData.jobs : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load pipeline telemetry');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
        status: SeparationStatus;
        hasInstrumental: boolean;
        hasVocal: boolean;
        error?: string | null;
      }) => {
        setSeparations((prev) => {
          const exists = prev.some((s) => s.id === payload.songId);
          if (!exists) {
            void loadData(true);
            return prev;
          }
          return prev.map((song) =>
            song.id === payload.songId
              ? {
                  ...song,
                  separationStatus: payload.status,
                  hasInstrumental: payload.hasInstrumental,
                  hasVocal: payload.hasVocal,
                  separationError: payload.error ?? null,
                }
              : song,
          );
        });
      },
    );

    socket.on('pipeline:job-updated', () => {
      void loadData(true);
    });

    return () => {
      socket.disconnect();
    };
  }, [loadData]);

  const triggerSeparation = async (song: SeparationSong) => {
    const actionKey = `sep-${song.id}`;
    setBusyId(actionKey);
    setError('');
    setNotice('');
    try {
      const forceRegenerate = song.separationStatus === 'ready';
      const res = await fetch(`/api/songs/${song.id}/separate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRegenerate }),
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || `Failed to queue separation (HTTP ${res.status})`);
      }
      const data = await res.json();
      if (data.song) {
        setSeparations((prev) =>
          prev.map((item) => (item.id === song.id ? { ...item, ...data.song } : item)),
        );
      }
      setNotice(
        `${forceRegenerate ? 'Regeneration' : 'Demucs stem separation'} queued for "${song.title}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue Demucs separation');
    } finally {
      setBusyId(null);
    }
  };

  const cancelDownloadJob = async (jobId: string) => {
    const actionKey = `dl-${jobId}`;
    setBusyId(actionKey);
    setError('');
    try {
      const res = await fetch(`/api/downloader/jobs/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to cancel download job');
      }
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel download job');
    } finally {
      setBusyId(null);
    }
  };

  const clearCompletedDownloads = async () => {
    setClearingHistory(true);
    setError('');
    try {
      const res = await fetch('/api/downloader/jobs/history', {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to clear finished download history');
      }
      await loadData(true);
      setNotice('Cleared finished download history.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear download history');
    } finally {
      setClearingHistory(false);
    }
  };

  const stats = useMemo(() => {
    const activeDownloads = downloadJobs.filter((j) =>
      ['queued', 'downloading', 'processing', 'cancelling'].includes(j.status),
    ).length;
    const queuedOrRunningDemucs = separations.filter((s) =>
      ['pending', 'queued', 'processing'].includes(s.separationStatus ?? ''),
    ).length;
    const dualStemReady = separations.filter(
      (s) => Boolean(s.hasInstrumental) && Boolean(s.hasVocal),
    ).length;
    const failedSeparations = separations.filter((s) => s.separationStatus === 'failed').length;
    return { activeDownloads, queuedOrRunningDemucs, dualStemReady, failedSeparations };
  }, [downloadJobs, separations]);

  const filteredSeparations = useMemo(() => {
    if (viewFilter === 'active') {
      return separations.filter((s) =>
        ['pending', 'queued', 'processing'].includes(s.separationStatus ?? ''),
      );
    }
    if (viewFilter === 'failed') {
      return separations.filter((s) => s.separationStatus === 'failed');
    }
    return separations;
  }, [separations, viewFilter]);

  const filteredDownloads = useMemo(() => {
    if (viewFilter === 'active') {
      return downloadJobs.filter((j) =>
        ['queued', 'downloading', 'processing', 'cancelling'].includes(j.status),
      );
    }
    if (viewFilter === 'failed') {
      return downloadJobs.filter((j) => j.status === 'failed');
    }
    return downloadJobs;
  }, [downloadJobs, viewFilter]);

  return (
    <div className="min-h-full bg-[#0A0B10] px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-7">
        <header className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#F472B6]">
              Yimzo Processing Console
            </p>
            <h1 className="mt-2 text-3xl font-black text-white">Download &amp; Demucs Pipelines</h1>
            <p className="mt-2 max-w-2xl text-sm text-zinc-400">
              Downloads publish playable originals immediately, while background Demucs jobs
              generate instrumental and vocal stems sequentially under single-GPU lock isolation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#141622] px-4 py-2.5 text-sm font-semibold text-white hover:border-[#F472B6]/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              onClick={() => void clearCompletedDownloads()}
              disabled={clearingHistory}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#141622] px-4 py-2.5 text-sm font-semibold text-zinc-300 hover:border-white/25 hover:text-white disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" /> Clear Finished
            </button>
            <Link
              to="/download"
              className="inline-flex items-center gap-2 rounded-xl bg-[#F472B6] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#DB2777]"
            >
              <Download className="h-4 w-4" /> Download Music <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
            {notice}
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#141622] p-5">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Active Downloads</span>
              <Download className="h-4 w-4 text-zinc-400" />
            </div>
            <p className="mt-3 text-3xl font-black tabular-nums text-white">{stats.activeDownloads}</p>
            <p className="mt-1 text-xs text-zinc-500">Original audio ingest queue</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#141622] p-5">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Demucs Queue</span>
              <Cpu className="h-4 w-4 text-[#F472B6]" />
            </div>
            <p className="mt-3 text-3xl font-black tabular-nums text-white">
              {stats.queuedOrRunningDemucs}
            </p>
            <p className="mt-1 text-xs text-zinc-500">GPU concurrency strictly 1</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#141622] p-5">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Dual-Stem Ready</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-3 text-3xl font-black tabular-nums text-white">{stats.dualStemReady}</p>
            <p className="mt-1 text-xs text-zinc-500">Original + Instrumental + Vocals</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#141622] p-5">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Failed Separations</span>
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-3 text-3xl font-black tabular-nums text-white">
              {stats.failedSeparations}
            </p>
            <p className="mt-1 text-xs text-zinc-500">Originals remain playable on failure</p>
          </div>
        </section>

        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex gap-2">
            {(['all', 'active', 'failed'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setViewFilter(mode)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold capitalize transition ${
                  viewFilter === mode
                    ? 'border border-[#F472B6]/35 bg-[#F472B6]/15 text-[#F472B6]'
                    : 'border border-white/10 bg-[#141622] text-zinc-400 hover:text-white'
                }`}
              >
                {mode === 'all' ? 'All Jobs' : mode === 'active' ? 'Active / Queued' : 'Failed'}
              </button>
            ))}
          </div>
          <span className="hidden items-center gap-1.5 text-xs text-zinc-500 sm:inline-flex">
            <Activity className="h-3.5 w-3.5 text-emerald-400" /> Live pipeline updates active
          </span>
        </div>

        {/* Demucs Stem Separation Queue */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold text-white">Demucs Background Stem Separation</h2>
            <span className="text-xs tabular-nums text-zinc-500">
              {filteredSeparations.length} {filteredSeparations.length === 1 ? 'track' : 'tracks'}
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#141622]">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading stem queue…
              </div>
            ) : filteredSeparations.length === 0 ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                No tracks match this separation filter.
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_180px_140px] gap-4 px-5 py-3 text-[11px] font-bold uppercase tracking-wider text-zinc-500 md:grid">
                  <span>Track</span>
                  <span>Audio Variants</span>
                  <span>Pipeline State</span>
                  <span className="text-right">Action</span>
                </div>
                {filteredSeparations.map((song) => {
                  const status = song.separationStatus ?? 'none';
                  const isBusy = busyId === `sep-${song.id}`;
                  const isQueuedOrRunning =
                    status === 'pending' || status === 'queued' || status === 'processing';
                  return (
                    <div
                      key={song.id}
                      className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_180px_140px] md:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">{song.title}</p>
                        <p className="truncate text-xs text-zinc-400">
                          {song.artist}
                          {song.album ? ` · ${song.album}` : ''}
                        </p>
                        {song.separationError && status === 'failed' && (
                          <p className="mt-1 truncate text-xs text-red-400" title={song.separationError}>
                            {song.separationError}
                          </p>
                        )}
                      </div>

                      <div className="text-xs text-zinc-300">
                        <span className={song.hasOriginal !== false ? 'text-emerald-400' : 'text-zinc-500'}>
                          Original {song.hasOriginal !== false ? 'Ready' : 'Missing'}
                        </span>
                        <span className="mx-1.5 text-zinc-600">·</span>
                        <span className={song.hasInstrumental ? 'text-emerald-400' : 'text-zinc-500'}>
                          Instrumental {song.hasInstrumental ? 'Ready' : 'Pending'}
                        </span>
                        <span className="mx-1.5 text-zinc-600">·</span>
                        <span className={song.hasVocal ? 'text-emerald-400' : 'text-zinc-500'}>
                          Vocals {song.hasVocal ? 'Ready' : 'Pending'}
                        </span>
                      </div>

                      <div className="text-xs font-semibold">
                        <span
                          className={
                            status === 'ready'
                              ? 'text-emerald-400'
                              : status === 'failed'
                                ? 'text-red-400'
                                : status === 'processing'
                                  ? 'text-[#F472B6]'
                                  : isQueuedOrRunning
                                    ? 'text-amber-300'
                                    : 'text-zinc-400'
                          }
                        >
                          {status === 'processing' && (
                            <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />
                          )}
                          {formatStatusLabel(status)}
                        </span>
                        {typeof song.separationAttempts === 'number' && song.separationAttempts > 0 && (
                          <span className="ml-2 text-[11px] tabular-nums text-zinc-500">
                            ×{song.separationAttempts}
                          </span>
                        )}
                      </div>

                      <div className="flex justify-start md:justify-end">
                        <button
                          onClick={() => void triggerSeparation(song)}
                          disabled={isBusy || isQueuedOrRunning || song.hasOriginal === false}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#F472B6]/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                          {status === 'failed'
                            ? 'Retry'
                            : status === 'ready'
                              ? 'Regenerate'
                              : isQueuedOrRunning
                                ? 'In Queue'
                                : 'Separate'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Download Ingest Jobs */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold text-white">Download Ingest Jobs</h2>
            <span className="text-xs tabular-nums text-zinc-500">
              {filteredDownloads.length} {filteredDownloads.length === 1 ? 'job' : 'jobs'}
            </span>
          </div>

          <div className="space-y-3">
            {filteredDownloads.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#141622]/50 py-10 text-center text-sm text-zinc-500">
                No download jobs match this filter.
              </div>
            ) : (
              filteredDownloads.map((job) => {
                const canCancel = ['queued', 'downloading', 'processing'].includes(job.status);
                return (
                  <div
                    key={job.id}
                    className="rounded-2xl border border-white/10 bg-[#141622] p-5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`text-xs font-bold uppercase tracking-wider ${
                              job.status === 'completed' || job.status === 'ready'
                                ? 'text-emerald-400'
                                : job.status === 'failed'
                                  ? 'text-red-400'
                                  : job.status === 'cancelled'
                                    ? 'text-zinc-500'
                                    : 'text-[#F472B6]'
                            }`}
                          >
                            {formatStatusLabel(job.status)}
                          </span>
                          <span className="text-xs tabular-nums text-zinc-500">
                            {job.progress}%
                          </span>
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-white">
                          {job.query}
                        </p>
                        {job.errorMessage && (
                          <p className="mt-1 text-xs text-red-400">{job.errorMessage}</p>
                        )}
                      </div>

                      {canCancel && (
                        <button
                          onClick={() => void cancelDownloadJob(job.id)}
                          disabled={busyId === `dl-${job.id}`}
                          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Cancel
                        </button>
                      )}
                    </div>

                    {job.tracks.length > 0 && (
                      <div className="mt-4 divide-y divide-white/5 rounded-xl border border-white/5 bg-[#0A0B10]/60">
                        {job.tracks.map((track) => (
                          <div
                            key={track.id}
                            className="flex flex-col justify-between gap-1 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-zinc-200">{track.title}</span>
                              <span className="text-zinc-500"> — {track.artist}</span>
                              {track.error && (
                                <p className="mt-0.5 text-[11px] text-red-400">{track.error}</p>
                              )}
                            </div>
                            <span
                              className={`shrink-0 font-semibold ${
                                track.status === 'ready'
                                  ? 'text-emerald-400'
                                  : track.status === 'failed'
                                    ? 'text-red-400'
                                    : track.status === 'cancelled'
                                      ? 'text-zinc-500'
                                      : 'text-zinc-300'
                              }`}
                            >
                              {track.status === 'ready'
                                ? 'Original Playable'
                                : formatStatusLabel(track.status)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
