import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiJson } from '../lib/api-client.js';
import {
  ClearDownloadHistoryResponseSchema,
  ClearQueueResponseSchema,
  DownloadQueueItemDtoSchema,
  DownloadQueueStateDtoSchema,
  MissingDownloadTracksResponseSchema,
  PauseDownloadQueueResponseSchema,
  QueueActionResponseSchema,
  ResumeDownloadQueueResponseSchema,
  RetryDownloadJobResponseSchema,
  type DownloadQueueItemDto,
  type DownloadQueueStateDto,
  type MissingDownloadTrackDto,
} from '@yimsta/contracts';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertCircle, CheckCircle2, Clock3, Download, ListMusic, Pause,
  Play, RefreshCw, Search, Trash2, XCircle,
} from 'lucide-react';

type QueueTab = 'active' | 'queued' | 'done' | 'failed' | 'missing' | 'all';
type QueueStatus = DownloadQueueItemDto['status'];
type QueueItem = DownloadQueueItemDto;
type MissingItem = MissingDownloadTrackDto;
type QueueState = DownloadQueueStateDto;

const tabs: Array<{ id: QueueTab; label: string }> = [
  { id: 'active', label: 'In progress' },
  { id: 'queued', label: 'Queued' },
  { id: 'done', label: 'Completed' },
  { id: 'failed', label: 'Failed' },
  { id: 'missing', label: 'Still missing' },
  { id: 'all', label: 'All' },
];

async function requestJson<T>(
  url: string,
  init?: RequestInit,
  schema?: { parse(value: unknown): T },
): Promise<T> {
  return apiJson<T>(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  }, schema);
}

function durationLabel(value?: number) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function statusLabel(status: QueueStatus) {
  return status === 'done' ? 'Completed' : status === 'error' ? 'Failed' : status === 'downloading' ? 'Downloading' : 'Queued';
}

function statusTone(status: QueueStatus) {
  return status === 'done'
    ? 'text-emerald-300 bg-emerald-400/10'
    : status === 'error'
      ? 'text-rose-300 bg-rose-400/10'
      : status === 'downloading'
        ? 'text-[var(--yimzo-accent)] bg-[var(--yimzo-accent)]/10'
        : 'text-zinc-300 bg-white/[0.06]';
}

export default function QueuePage() {
  const { user } = useOutletContext<{ user?: { role?: string } }>() || {};
  const params = useParams();
  const navigate = useNavigate();
  const requested = tabs.find(item => item.id === params.tab)?.id || 'active';
  const [tab, setTab] = useState<QueueTab>(requested);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueState, setQueueState] = useState<QueueState>({
    paused: false,
    counts: { queued: 0, downloading: 0, processing: 0, failed: 0, cancelled: 0, ready: 0 },
    bullmq: null,
  });
  const [missing, setMissing] = useState<MissingItem[]>([]);
  const [missingLoaded, setMissingLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const isAdmin = user?.role === 'admin';

  useEffect(() => setTab(requested), [requested]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const [queueResult, stateResult] = await Promise.allSettled([
      requestJson<QueueItem[]>('/api/queue', { signal }, DownloadQueueItemDtoSchema.array()),
      requestJson<QueueState>('/api/queue/state', { signal }, DownloadQueueStateDtoSchema),
    ]);
    if (signal?.aborted) return;
    if (queueResult.status === 'fulfilled') setQueue(queueResult.value);
    if (stateResult.status === 'fulfilled') setQueueState(stateResult.value);
    const failures = [queueResult, stateResult].filter(result => result.status === 'rejected');
    if (failures.length === 2) throw (failures[0] as PromiseRejectedResult).reason;
    setError(failures.length ? 'Some download status information could not be loaded.' : '');
  }, []);

  const loadMissing = useCallback(async () => {
    try {
      const payload = await requestJson('/api/downloader/queue/missing', undefined, MissingDownloadTracksResponseSchema);
      setMissing(payload.items);
      setMissingLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Missing downloads could not be loaded.');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal)
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Download queue could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    const timer = window.setInterval(() => { void load().catch(() => {}); }, 5000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [load]);

  useEffect(() => {
    if (tab === 'missing' && !missingLoaded) void loadMissing();
  }, [tab, missingLoaded, loadMissing]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
      if (tab === 'missing') await loadMissing();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Downloads could not be refreshed.');
    } finally {
      setRefreshing(false);
    }
  };

  const changeTab = (next: QueueTab) => {
    setTab(next);
    navigate(next === 'active' ? '/queue' : `/queue/${next}`, { replace: true });
  };

  const counts = useMemo(() => ({
    active: queue.filter(item => item.status === 'downloading').length,
    queued: queue.filter(item => item.status === 'queued').length,
    done: queue.filter(item => item.status === 'done').length,
    failed: queue.filter(item => item.status === 'error').length,
    missing: missing.length,
    all: queue.length,
  }), [queue, missing]);

  const visibleItems = useMemo(() => {
    if (tab === 'missing' || tab === 'all') return tab === 'all' ? queue : [];
    const filtered = queue.filter(item => tab === 'active'
      ? item.status === 'downloading'
      : tab === 'queued'
        ? item.status === 'queued'
        : tab === 'done'
          ? item.status === 'done'
          : item.status === 'error');
    return tab === 'done' ? filtered.slice().reverse() : filtered;
  }, [queue, tab]);

  const perform = async (key: string, action: () => Promise<unknown>) => {
    if (busyAction) return;
    setBusyAction(key);
    setError('');
    try {
      await action();
      await load();
      if (tab === 'missing') await loadMissing();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The download action failed.');
    } finally {
      setBusyAction('');
    }
  };

  const toggleQueue = () => perform('queue-toggle', () =>
    queueState.paused
      ? requestJson('/api/queue/resume', { method: 'POST', body: '{}' }, ResumeDownloadQueueResponseSchema)
      : requestJson('/api/queue/pause', { method: 'POST', body: '{}' }, PauseDownloadQueueResponseSchema),
  );

  const retryFailed = () => {
    const jobIds = [...new Set(queue.filter(item => item.status === 'error' && item.download_job_id).map(item => item.download_job_id as string))];
    return perform('retry-all', async () => {
      for (const jobId of jobIds) {
        await requestJson(`/api/downloader/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST', body: '{}' }, RetryDownloadJobResponseSchema);
      }
    });
  };

  const clearCompleted = () => {
    if (!window.confirm('Clear finished download history (completed, failed and cancelled)?')) return;
    void perform('clear-completed', () => requestJson('/api/queue/completed', { method: 'DELETE' }, ClearDownloadHistoryResponseSchema));
  };

  const cancelActive = () => {
    if (!window.confirm('Cancel all active and queued downloads?')) return;
    void perform('cancel-all', () => requestJson('/api/queue', { method: 'DELETE' }, ClearQueueResponseSchema));
  };

  const removeItem = (item: QueueItem) => {
    const id = String(item.song.song_id);
    void perform(`remove-${id}`, () => requestJson(`/api/queue/item?song_id=${encodeURIComponent(id)}`, { method: 'DELETE' }, QueueActionResponseSchema));
  };

  const retryItem = (item: QueueItem) => {
    if (!item.track_job_id) return;
    void perform(`retry-${item.track_job_id}`, () =>
      requestJson(`/api/downloader/tracks/${encodeURIComponent(item.track_job_id as string)}/retry`, { method: 'POST', body: '{}' }, RetryDownloadJobResponseSchema),
    );
  };

  const retryMissing = (item: MissingItem) => perform(`retry-${item.trackId}`, () =>
    requestJson(`/api/downloader/tracks/${encodeURIComponent(item.trackId)}/retry`, { method: 'POST', body: '{}' }, RetryDownloadJobResponseSchema),
  );

  const title = tab === 'active' ? 'In progress' : tabs.find(item => item.id === tab)?.label || 'Downloads';

  return <main data-page="downloads" className="mx-auto flex max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[var(--yimzo-accent)]">Yimzo · Download manager</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Downloads</h1>
        <p className="mt-1 text-sm text-zinc-400">{counts.active} in progress · {counts.queued} queued · {counts.failed} failed</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {isAdmin && <button type="button" onClick={() => void toggleQueue()} disabled={Boolean(busyAction)} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04] disabled:opacity-50">{queueState.paused ? <Play size={14}/> : <Pause size={14}/>}{queueState.paused ? 'Resume queue' : 'Pause queue'}</button>}
        {counts.failed > 0 && <button type="button" onClick={() => void retryFailed()} disabled={Boolean(busyAction)} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04] disabled:opacity-50"><RefreshCw size={14}/>Retry failed ({counts.failed})</button>}
        {(counts.done + counts.failed) > 0 && <button type="button" onClick={clearCompleted} disabled={Boolean(busyAction)} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04] disabled:opacity-50"><CheckCircle2 size={14}/>Clear finished history</button>}
        {(counts.active + counts.queued) > 0 && <button type="button" onClick={cancelActive} disabled={Boolean(busyAction)} aria-label="Cancel all active downloads" className="inline-flex size-9 items-center justify-center rounded-xl border border-rose-400/20 text-rose-300 hover:bg-rose-400/10 disabled:opacity-50"><Trash2 size={15}/></button>}
        <button type="button" onClick={() => void refresh()} disabled={refreshing || loading} aria-label="Refresh downloads" className="inline-flex size-9 items-center justify-center rounded-xl border border-white/[0.09] text-zinc-400 hover:bg-white/[0.04] disabled:opacity-50"><RefreshCw size={15} className={refreshing ? 'animate-spin' : ''}/></button>
      </div>
    </header>

    {queueState.paused && <div role="status" className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-[#141619] p-4"><Pause size={19} className="mt-0.5 text-zinc-400"/><div><p className="text-sm font-semibold text-white">Download queue paused</p><p className="mt-1 text-xs text-zinc-500">Queued downloads are being held until the queue is resumed.</p></div></div>}
    {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.05] px-4 py-3 text-xs text-rose-200">{error}</p>}

    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {[{label:'In progress',value:counts.active,icon:Download},{label:'Queued',value:counts.queued,icon:Clock3},{label:'Completed',value:counts.done,icon:CheckCircle2},{label:'Failed',value:counts.failed,icon:AlertCircle}].map(item => { const Icon = item.icon; return <div key={item.label} className="rounded-xl border border-white/[0.08] bg-[#141619] p-3.5"><div className="flex items-center justify-between gap-2"><span className="text-xs text-zinc-500">{item.label}</span><Icon size={15} className="text-zinc-600"/></div><p className="mt-2 text-2xl font-bold tabular-nums text-white">{item.value}</p></div>; })}
    </div>

    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section className="min-w-0">
        <nav className="mb-3 flex flex-wrap gap-1.5 rounded-2xl border border-white/[0.07] bg-[#111315] p-2" aria-label="Download filters">
          {tabs.map(item => <button key={item.id} type="button" onClick={() => changeTab(item.id)} aria-pressed={tab === item.id} className={'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ' + (tab === item.id ? 'bg-[var(--yimzo-accent)] text-black' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200')}>{item.label}<span className={tab === item.id ? 'text-black/60' : 'text-zinc-600'}>{counts[item.id]}</span></button>)}
        </nav>
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold text-white">{title} downloads</h2><p className="mt-1 text-xs text-zinc-500">Live server status · updates automatically</p></div><span className="rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[11px] tabular-nums text-zinc-500">{tab === 'missing' ? counts.missing : visibleItems.length} items</span></div>
          {loading ? <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading downloads">{Array.from({length:5},(_,index)=><div key={index} className="h-[68px] animate-pulse rounded-xl bg-white/[0.04]"/>)}</div> : tab === 'missing' ? !missingLoaded ? <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading missing downloads"><div className="h-[68px] animate-pulse rounded-xl bg-white/[0.04]"/><div className="h-[68px] animate-pulse rounded-xl bg-white/[0.04]"/></div> : missing.length ? <div className="divide-y divide-white/[0.05]">{missing.map(item => <div key={item.trackId} className="flex items-center gap-3 px-4 py-3"><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-zinc-500"><Search size={17}/></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-zinc-200">{item.title}</p><p className="truncate text-[11px] text-zinc-500">{item.artist} · {item.error || 'No usable source found'}</p></div><button type="button" onClick={() => retryMissing(item)} disabled={Boolean(busyAction)} className="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50">Retry</button></div>)}</div> : <div className="flex min-h-64 flex-col items-center justify-center px-5 py-10 text-center"><Search size={23} className="text-zinc-600"/><h3 className="mt-4 text-sm font-semibold text-white">No missing tracks</h3><p className="mt-1 text-xs text-zinc-500">Tracks that could not be found will appear here.</p></div> : visibleItems.length ? <div className="divide-y divide-white/[0.05]">{visibleItems.map((item,index) => { const key = item.track_job_id || String(item.song.song_id || index); const progress = Math.max(0,Math.min(100,Number(item.progress)||0)); return <article key={key} className="flex min-w-0 items-center gap-3 px-4 py-3 sm:px-5"><div className="size-11 shrink-0 overflow-hidden rounded-lg bg-white/[0.05]">{item.song.artwork ? <img src={item.song.artwork} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-zinc-600"><ListMusic size={17}/></div>}</div><div className="min-w-0 flex-1"><div className="flex min-w-0 flex-wrap items-center gap-2"><p className="min-w-0 truncate text-xs font-semibold text-zinc-200">{item.song.title || 'Untitled track'}</p><span className={'rounded-full px-2 py-0.5 text-[9px] font-semibold ' + statusTone(item.status)}>{statusLabel(item.status)}</span></div><p className="mt-1 truncate text-[11px] text-zinc-500">{item.song.artist || 'Unknown artist'}{item.song.album ? ' · '+item.song.album : ''}{item.song.duration ? ' · '+durationLabel(item.song.duration) : ''}</p>{item.status === 'downloading' && <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full rounded-full bg-[var(--yimzo-accent)] transition-[width]" style={{width:progress+'%'}}/></div>}{item.status === 'error' && item.message && <p className="mt-1 truncate text-[10px] text-rose-300/80">{item.message}</p>}</div><span className="hidden shrink-0 text-[10px] text-zinc-600 sm:block">{item.provider || 'Yimzo'}</span>{item.status === 'error' && <button type="button" onClick={() => retryItem(item)} disabled={Boolean(busyAction)||!item.track_job_id} className="rounded-lg border border-white/10 px-2.5 py-2 text-[10px] font-semibold text-zinc-300 hover:bg-white/[0.05] disabled:opacity-40">Retry</button>}{item.status !== 'done' && <button type="button" onClick={() => removeItem(item)} disabled={Boolean(busyAction)} aria-label={'Remove '+(item.song.title||'download')} className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-600 hover:bg-white/[0.05] hover:text-rose-300 disabled:opacity-40"><XCircle size={15}/></button>}</article>; })}</div> : <div className="flex min-h-64 flex-col items-center justify-center px-5 py-10 text-center"><span className="grid size-14 place-items-center rounded-2xl bg-white/[0.04] text-[var(--yimzo-accent)]">{tab === 'failed' ? <AlertCircle size={23}/> : tab === 'done' ? <CheckCircle2 size={23}/> : <Download size={23}/>}</span><h3 className="mt-4 text-sm font-semibold text-white">{tab === 'failed' ? 'No failed downloads' : tab === 'done' ? 'No completed downloads' : tab === 'queued' ? 'Nothing waiting in the queue' : tab === 'all' ? 'Your download history is empty' : 'No active downloads'}</h3><p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">Downloads will appear here as the server processes them.</p><button type="button" onClick={() => navigate('/search')} className="mt-4 inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-black"><Search size={14}/>Find music</button></div>}
        </section>
      </section>
      <aside className="flex flex-col gap-4 xl:sticky xl:top-24">
        <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4"><h2 className="text-sm font-semibold text-white">Queue health</h2><p className="mt-1 text-xs leading-5 text-zinc-500">Current worker queue state reported by the Yimzo API.</p><div className="mt-4 flex items-center justify-between border-b border-white/[0.05] py-2 text-xs"><span className="text-zinc-500">Queue status</span><span className={queueState.paused ? 'text-amber-300' : 'text-emerald-300'}>{queueState.paused ? 'Paused' : 'Running'}</span></div><div className="flex items-center justify-between py-2 text-xs"><span className="text-zinc-500">Worker jobs waiting</span><span className="tabular-nums text-zinc-300">{queueState.bullmq?.waiting ?? '—'}</span></div><div className="flex items-center justify-between py-2 text-xs"><span className="text-zinc-500">Worker jobs active</span><span className="tabular-nums text-zinc-300">{queueState.bullmq?.active ?? '—'}</span></div></section>
        <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4"><h2 className="text-sm font-semibold text-white">Download sources</h2><p className="mt-1 text-xs leading-5 text-zinc-500">Source details are shown when the worker reports a provider for a track.</p><p className="mt-4 text-xs text-zinc-500">{queue.filter(item => item.status === 'done' && item.provider).length ? 'Completed downloads include provider information.' : 'No provider details reported yet.'}</p></section>
        <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4"><h2 className="text-sm font-semibold text-white">Batch downloads</h2><div className="mt-3 flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-white/[0.04] text-zinc-500"><ListMusic size={16}/></span><p className="text-xs leading-5 text-zinc-500">Playlist imports use the same server queue as individual track downloads.</p></div></section>
        {isAdmin && <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4"><h2 className="text-sm font-semibold text-white">Queue controls</h2><p className="mt-1 text-xs leading-5 text-zinc-500">Pausing holds queued work. Active jobs are allowed to finish.</p><button type="button" onClick={() => void toggleQueue()} disabled={Boolean(busyAction)} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-white/10 text-xs font-semibold text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50">{queueState.paused ? <Play size={14}/> : <Pause size={14}/>}{queueState.paused ? 'Resume downloads' : 'Pause downloads'}</button></section>}
      </aside>
    </div>
  </main>;
}
