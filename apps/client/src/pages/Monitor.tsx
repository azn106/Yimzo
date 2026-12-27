import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Disc3,
  Download,
  Filter,
  Info,
  Link2,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import SafeArtwork from '../components/jukebox/SafeArtwork';
import { ApiError, apiJson } from '../lib/api-client';
import {
  DownloadQueueStateDtoSchema,
  PauseDownloadQueueResponseSchema,
  ResumeDownloadQueueResponseSchema,
  type DiscoveryItemDto,
  type DownloadQueueStateDto,
} from '@yimsta/contracts';

// ---------------------------------------------------------------------------
// Types (aligned to official Downtify henriquesebastiao/downtify @ 6bf6cf4f
// monitor APIs + Yimzo shared contracts)
// ---------------------------------------------------------------------------

type MonitorTab = 'playlists' | 'artists' | 'wanted';
type WatchKind = 'playlist' | 'artist';
type StatusFilter = 'all' | 'paused' | 'cant_read' | 'failing';
type ReleaseType = 'album' | 'single' | 'ep';
type SortKey = 'added' | 'name' | 'checked' | 'interval' | 'size' | 'progress' | 'failed' | 'activity' | 'storage';
type TableColumnKey = 'progress' | 'source' | 'checks' | 'checked' | 'size' | 'activity' | 'storage' | 'active';

interface ReadFailure {
  reason?: string;
  count?: number;
  first_at?: string;
  error?: string;
}

interface WatchItem {
  id: number | string;
  name: string;
  url: string;
  kind?: WatchKind;
  source?: string;
  cover_url?: string | null;
  interval_minutes: number;
  enabled: boolean;
  last_checked?: string | null;
  last_track_count?: number | null;
  created_at?: string | null;
  read_failure?: ReadFailure | null;
  release_types?: ReleaseType[] | null;
  new_only?: boolean | null;
}

interface WatchProgressPart {
  id?: number | string;
  done: number;
  to_go: number;
  failed: number;
  total: number;
  unread?: number;
  repeats?: number;
}

interface MonitorProgressResponse {
  watches?: WatchProgressPart[];
  totals?: {
    playlist?: WatchProgressPart | null;
    artist?: WatchProgressPart | null;
  };
}

interface WatchStatRow {
  id: number | string;
  period?: { added?: number };
  rate?: { per_week?: number };
  trend?: { direction?: 'up' | 'down' | 'flat' };
  storage?: { unique_bytes?: number; shared_bytes?: number };
}

interface MonitorStatsResponse {
  watches?: WatchStatRow[];
  totals?: {
    files?: number;
    bytes?: number;
    shared_files?: number;
  } | null;
}

interface ReconcileRow {
  watch_id: number | string;
  track_id: number | string;
  filename: string;
  watch?: string;
  kind?: WatchKind;
  at?: string;
}

interface ReconcileStatus {
  held?: {
    count: number;
    checked: number;
    songs: ReconcileRow[];
  } | null;
  removed?: ReconcileRow[];
}

interface WantedRelease {
  id: string;
  name: string;
  url?: string | null;
  cover_url?: string | null;
  release_type?: ReleaseType | string;
  release_date?: string | null;
  missing_tracks?: number;
  unchecked?: boolean;
  upcoming?: boolean;
}

interface WantedArtistEntry {
  watch: { id: number | string; name: string };
  checking?: boolean;
  unchecked?: boolean;
  missing: { tracks: number; releases?: number };
  releases: WantedRelease[];
}

interface WantedJob {
  kind: 'check' | 'download';
  done: number;
  total: number;
  current_name?: string;
  stopping?: boolean;
  failed?: number;
  skipped?: number;
}

interface WantedResponse {
  artists: WantedArtistEntry[];
  totals?: {
    tracks?: number;
    releases?: number;
    upcoming?: number;
    unchecked?: number;
    uncheckedReleases?: number;
  };
  job?: WantedJob | null;
}

interface DiscoveryArtistsResponse {
  artists?: DiscoveryItemDto[];
  refreshing?: boolean;
}

interface DiscoverySearchResponse {
  catalogueArtists?: DiscoveryItemDto[];
}

interface NoticeToast {
  kind: 'success' | 'error' | 'info';
  message: string;
}

interface ConfirmState {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface TableLayoutState {
  hidden: TableColumnKey[];
}

// ---------------------------------------------------------------------------
// Constants & Helpers (matching Downtify intervals.js, watchProgress.js)
// ---------------------------------------------------------------------------

const WATCH_INTERVALS = [15, 30, 60, 180, 360, 720, 1440, 4320, 10080, 20160, 43200] as const;
const STAT_PERIODS = [7, 30, 90, 365] as const;
const RELEASE_TYPES: ReleaseType[] = ['album', 'single', 'ep'];
const LAYOUT_STORAGE_KEY = 'yimzo-monitor-table-layout-v1';

const TABLE_COLUMNS: Array<{ key: TableColumnKey; label: string }> = [
  { key: 'progress', label: 'Progress' },
  { key: 'source', label: 'Source' },
  { key: 'checks', label: 'Checks' },
  { key: 'checked', label: 'Last checked' },
  { key: 'size', label: 'Size' },
  { key: 'activity', label: 'Activity' },
  { key: 'storage', label: 'Storage' },
  { key: 'active', label: 'Active' },
];

const RELEASE_LABELS: Record<ReleaseType, string> = {
  album: 'Albums',
  single: 'Singles',
  ep: 'EPs',
};

function formatReleaseTypeLabel(raw?: string | null): string {
  const value = (raw || 'album').toLowerCase();
  if (value === 'ep') return 'EP';
  if (value === 'single') return 'Single';
  if (value === 'compilation') return 'Compilation';
  return 'Album';
}

const RING_PARTS: Array<{ key: 'done' | 'to_go' | 'failed'; tone: string; label: string }> = [
  { key: 'done', tone: 'text-[var(--yimzo-accent)]', label: 'Downloaded' },
  { key: 'to_go', tone: 'text-amber-400', label: 'Still to go' },
  { key: 'failed', tone: 'text-rose-400', label: 'Failed' },
];

function isMonitorEndpointUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 405 || error.status === 501);
}

function normalizeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function isUrlLike(value: string): boolean {
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) || /^(open\.spotify\.com|music\.youtube\.com|www\.deezer\.com|deezer\.com|music\.apple\.com)/i.test(trimmed);
}

function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('si');
    const search = parsed.searchParams.toString();
    return `${parsed.host}${parsed.pathname}${search ? `?${search}` : ''}`;
  } catch {
    return url;
  }
}

function watchKind(item: WatchItem): WatchKind {
  if (item.kind === 'artist') return 'artist';
  if (item.kind === 'playlist') return 'playlist';
  return watchKindOfUrl(item.url) || 'playlist';
}

function watchKindOfUrl(url: string): WatchKind | null {
  const lower = url.toLowerCase();
  if (/\/artist\//.test(lower) || /youtube\.com\/(channel\/|@)/.test(lower)) return 'artist';
  if (/\/playlist\//.test(lower) || /[?&]list=/.test(lower)) return 'playlist';
  return null;
}

function intervalLabel(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} min`;
  if (minutes < 1440) {
    const hours = minutes / 60;
    return hours === 1 ? 'Every hour' : `Every ${hours} hours`;
  }
  if (minutes < 10080) {
    const days = minutes / 1440;
    return days === 1 ? 'Daily' : `Every ${days} days`;
  }
  if (minutes < 43200) {
    const weeks = minutes / 10080;
    return weeks === 1 ? 'Weekly' : `Every ${weeks} weeks`;
  }
  const months = Math.round(minutes / 43200);
  return months === 1 ? 'Monthly' : `Every ${months} months`;
}

function getIntervalOptions(current?: number): Array<{ value: number; label: string }> {
  const values: number[] =
    current && !(WATCH_INTERVALS as readonly number[]).includes(current)
      ? [...WATCH_INTERVALS, current].sort((a, b) => a - b)
      : [...WATCH_INTERVALS];
  return values.map((value) => ({ value, label: intervalLabel(value) }));
}

function formatBytes(bytes?: number | null): string {
  const value = Number(bytes) || 0;
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const scaled = value / 1024 ** idx;
  return `${scaled >= 100 || idx === 0 ? Math.round(scaled) : scaled.toFixed(1)} ${units[idx]}`;
}

function timeAgo(iso?: string | null): string {
  if (!iso) return 'Not checked yet';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function percentDone(part?: WatchProgressPart | null): number | null {
  const total = Number(part?.total) || 0;
  if (!total) return null;
  return Math.floor(((Number(part?.done) || 0) / total) * 100);
}

function toggleReleaseType(current: ReleaseType[], target: ReleaseType): ReleaseType[] {
  if (current.includes(target)) {
    if (current.length <= 1) return current;
    return current.filter((item) => item !== target);
  }
  return [...current, target];
}

function loadSavedLayouts(): Partial<Record<WatchKind, TableLayoutState>> {
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { hidden?: unknown }>;
    const result: Partial<Record<WatchKind, TableLayoutState>> = {};
    for (const kind of ['playlist', 'artist'] as WatchKind[]) {
      const hidden = parsed?.[kind]?.hidden;
      if (Array.isArray(hidden)) {
        result[kind] = {
          hidden: hidden.filter((key): key is TableColumnKey =>
            TABLE_COLUMNS.some((col) => col.key === key),
          ),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function buildArtistExternalUrl(item: DiscoveryItemDto): string | null {
  const id = encodeURIComponent(item.externalId);
  if (item.provider === 'deezer') return `https://www.deezer.com/artist/${id}`;
  if (item.provider === 'spotify') return `https://open.spotify.com/artist/${id}`;
  if (item.provider === 'itunes') return `https://music.apple.com/artist/${id}`;
  if (item.provider === 'youtube') return `https://music.youtube.com/channel/${id}`;
  return null;
}

// ---------------------------------------------------------------------------
// Subcomponents (mirroring Downtify ProgressRing, ReleaseFilters, SourceBadge)
// ---------------------------------------------------------------------------

function ProgressRing({
  part,
  size = 28,
  stroke = 4,
  showPercent = false,
  label = '',
}: {
  part?: WatchProgressPart | null;
  size?: number;
  stroke?: number;
  showPercent?: boolean;
  label?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = Number(part?.total) || 0;
  const percent = percentDone(part);

  let offsetCursor = 0;
  const arcs = total
    ? RING_PARTS.flatMap((entry) => {
        const value = Number(part?.[entry.key]) || 0;
        if (!value) return [];
        const length = (value / total) * circumference;
        const arc = { key: entry.key, tone: entry.tone, length, offset: -offsetCursor };
        offsetCursor += length;
        return [arc];
      })
    : [];

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label || 'Download progress'}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className="text-white/[0.08]"
          stroke="currentColor"
          strokeWidth={stroke}
        />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            className={arc.tone}
            stroke="currentColor"
            strokeWidth={stroke}
            strokeDasharray={`${arc.length} ${circumference}`}
            strokeDashoffset={arc.offset}
          />
        ))}
      </svg>
      {showPercent && (
        <span className="tabular-nums absolute inset-0 flex items-center justify-center text-lg font-semibold text-white">
          {percent === null ? '—' : `${percent}%`}
        </span>
      )}
    </span>
  );
}

function WatchSourceBadge({ source }: { source?: string }) {
  const normalized = (source || 'spotify').toLowerCase();
  if (normalized === 'youtube_music' || normalized === 'youtube') {
    return (
      <span className="inline-flex items-center rounded-full border border-solid border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
        YouTube Music
      </span>
    );
  }
  if (normalized === 'deezer') {
    return (
      <span className="inline-flex items-center rounded-full border border-solid border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
        Deezer
      </span>
    );
  }
  if (normalized === 'musicbrainz') {
    return (
      <span className="inline-flex items-center rounded-full border border-solid border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
        MusicBrainz
      </span>
    );
  }
  if (normalized === 'listenbrainz') {
    return (
      <span className="inline-flex items-center rounded-full border border-solid border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
        ListenBrainz
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-solid border-[var(--yimzo-accent)]/30 bg-[var(--yimzo-accent)]/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--yimzo-accent)]">
      Spotify
    </span>
  );
}

function ReleaseFilters({
  types,
  newOnly,
  existing = false,
  wasNewOnly = false,
  onChangeTypes,
  onChangeNewOnly,
}: {
  types: ReleaseType[];
  newOnly: boolean;
  existing?: boolean;
  wasNewOnly?: boolean;
  onChangeTypes: (next: ReleaseType[]) => void;
  onChangeNewOnly: (next: boolean) => void;
}) {
  const hint = !existing
    ? 'Skip everything the artist has already released; only what comes out after you start watching downloads.'
    : newOnly && !wasNewOnly
      ? 'Once saved, everything already out is skipped; only later releases download.'
      : !newOnly && wasNewOnly
        ? 'Once saved, the releases it skipped download on the next check.'
        : 'Skip everything the artist has already released; only what comes out after you start watching downloads.';

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-solid border-white/[0.08] bg-[#121416] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Release filters</span>
        {RELEASE_TYPES.map((type) => {
          const active = types.includes(type);
          const locked = active && types.length === 1;
          return (
            <button
              key={type}
              type="button"
              aria-pressed={active}
              disabled={locked}
              title={locked ? 'Keep at least one kind of release' : undefined}
              onClick={() => onChangeTypes(toggleReleaseType(types, type))}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors disabled:cursor-not-allowed ${
                active
                  ? 'bg-[var(--yimzo-accent)] text-[#180d14]'
                  : 'border border-solid border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]'
              }`}
            >
              {active && <Check className="size-3.5" />}
              {RELEASE_LABELS[type]}
            </button>
          );
        })}
      </div>
      <div className="flex items-start justify-between gap-4 border-t border-solid border-white/[0.06] pt-3">
        <label htmlFor="monitor-new-only" className="min-w-0 cursor-pointer">
          <span className="block text-sm font-medium text-white">New releases only</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-zinc-500">{hint}</span>
        </label>
        <button
          id="monitor-new-only"
          type="button"
          role="switch"
          aria-checked={newOnly}
          aria-label="New releases only"
          onClick={() => onChangeNewOnly(!newOnly)}
          className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
            newOnly ? 'bg-[var(--yimzo-accent)]' : 'bg-white/15'
          }`}
        >
          <span
            className={`inline-block size-4 rounded-full bg-white shadow transition-transform ${
              newOnly ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Monitor Page
// ---------------------------------------------------------------------------

export default function Monitor() {
  const outlet = useOutletContext<{ user?: { role?: string } }>() || {};
  const isAdmin = outlet.user?.role === 'admin';
  const params = useParams();
  const navigate = useNavigate();

  const requestedTab = params.tab;
  const activeTab: MonitorTab =
    requestedTab === 'artists' ? 'artists' : requestedTab === 'wanted' ? 'wanted' : 'playlists';
  const watchTabKind: WatchKind = activeTab === 'artists' ? 'artist' : 'playlist';
  const isWanted = activeTab === 'wanted';

  // Real Yimzo Queue Control state (GET /api/queue/state, POST pause/resume)
  const [queueState, setQueueState] = useState<DownloadQueueStateDto | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);
  const [queueError, setQueueError] = useState('');

  // Watch data state (Downtify /api/monitor/* contracts)
  const [watches, setWatches] = useState<WatchItem[]>([]);
  const [watchesLoading, setWatchesLoading] = useState(true);
  const [monitorUnavailable, setMonitorUnavailable] = useState(false);
  const [watchesError, setWatchesError] = useState('');

  const [progressMap, setProgressMap] = useState<Map<string, WatchProgressPart>>(() => new Map());
  const [progressTotals, setProgressTotals] = useState<{
    playlist?: WatchProgressPart | null;
    artist?: WatchProgressPart | null;
  } | null>(null);
  const [progressError, setProgressError] = useState(false);

  const [days, setDays] = useState<(typeof STAT_PERIODS)[number]>(30);
  const [statsMap, setStatsMap] = useState<Map<string, WatchStatRow>>(() => new Map());
  const [statsTotals, setStatsTotals] = useState<MonitorStatsResponse['totals']>(null);
  const [statsError, setStatsError] = useState(false);

  const [reconcile, setReconcile] = useState<ReconcileStatus | null>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);

  // Wanted releases tab state
  const [wantedData, setWantedData] = useState<WantedResponse | null>(null);
  const [wantedLoading, setWantedLoading] = useState(false);
  const [wantedError, setWantedError] = useState('');
  const [wantedQuery, setWantedQuery] = useState('');
  const [wantedTypeFilter, setWantedTypeFilter] = useState<'all' | ReleaseType>('all');
  const [wantedBusy, setWantedBusy] = useState<'check' | 'download' | 'stop' | null>(null);
  const [wantedArtistBusy, setWantedArtistBusy] = useState<Set<string>>(() => new Set());

  // Add watch form
  const [newUrlByKind, setNewUrlByKind] = useState<Record<WatchKind, string>>({
    playlist: '',
    artist: '',
  });
  const [newInterval, setNewInterval] = useState<number>(360);
  const [newReleaseTypes, setNewReleaseTypes] = useState<ReleaseType[]>(['album', 'single', 'ep']);
  const [newOnly, setNewOnly] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<Record<WatchKind, string>>({ playlist: '', artist: '' });
  const [wrongKind, setWrongKind] = useState<WatchKind | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  // Real Yimzo Artist Name Search (GET /api/discovery/search?q=...&type=artist)
  const [nameCandidates, setNameCandidates] = useState<DiscoveryItemDto[]>([]);
  const [nameSearching, setNameSearching] = useState(false);
  const [nameSearchOpen, setNameSearchOpen] = useState(false);

  // Real Yimzo Artist Suggestions (GET /api/discovery/recommended-artists)
  const [suggestions, setSuggestions] = useState<DiscoveryItemDto[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState('');
  const [suggestionsRefreshing, setSuggestionsRefreshing] = useState(false);

  // Filters, sorting, columns, selection
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('added');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [savedLayouts, setSavedLayouts] = useState<Partial<Record<WatchKind, TableLayoutState>>>(() =>
    loadSavedLayouts(),
  );
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastPickedRef = useRef<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Row menus, checking state, dialogs, toast
  const [checkingIds, setCheckingIds] = useState<Set<string>>(() => new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editing, setEditing] = useState<WatchItem | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    url: string;
    interval_minutes: number;
    enabled: boolean;
    release_types: ReleaseType[];
    new_only: boolean;
  } | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [toast, setToast] = useState<NoticeToast | null>(null);

  const columnsMenuRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((kind: NoticeToast['kind'], message: string) => {
    setToast({ kind, message });
  }, []);

  // Close menus on outside click / Escape
  useEffect(() => {
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(event.target as Node)) {
        setColumnsOpen(false);
      }
      if (!(event.target as HTMLElement | null)?.closest?.('[data-row-menu]')) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setColumnsOpen(false);
        setOpenMenuId(null);
        setNameSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Sync edit draft when opening WatchEditDialog
  useEffect(() => {
    if (!editing) {
      setEditDraft(null);
      return;
    }
    setEditDraft({
      name: editing.name,
      url: editing.url,
      interval_minutes: editing.interval_minutes,
      enabled: editing.enabled,
      release_types:
        Array.isArray(editing.release_types) && editing.release_types.length
          ? editing.release_types
          : ['album', 'single', 'ep'],
      new_only: Boolean(editing.new_only),
    });
  }, [editing]);

  // -------------------------------------------------------------------------
  // Real Yimzo Queue Control polling (GET /api/queue/state)
  // -------------------------------------------------------------------------
  const loadQueueState = useCallback(async () => {
    try {
      const state = await apiJson<DownloadQueueStateDto>('/api/queue/state', undefined, DownloadQueueStateDtoSchema);
      setQueueState(state);
      setQueueError('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
      setQueueError(error instanceof Error ? error.message : 'Unable to read queue status');
    }
  }, []);

  useEffect(() => {
    void loadQueueState();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadQueueState();
    }, 15_000);
    const onFocus = () => void loadQueueState();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadQueueState]);

  const toggleQueuePause = async () => {
    if (!queueState || queueBusy) return;
    if (!isAdmin) {
      showToast('info', 'Only administrators can pause or resume the global download queue.');
      return;
    }
    setQueueBusy(true);
    try {
      if (queueState.paused) {
        await apiJson('/api/queue/resume', { method: 'POST' }, ResumeDownloadQueueResponseSchema);
        setQueueState((prev) => (prev ? { ...prev, paused: false } : prev));
        showToast('success', 'Download queue resumed.');
      } else {
        await apiJson('/api/queue/pause', { method: 'POST' }, PauseDownloadQueueResponseSchema);
        setQueueState((prev) => (prev ? { ...prev, paused: true } : prev));
        showToast('info', 'Download queue paused.');
      }
      setQueueError('');
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Failed to update download queue.');
    } finally {
      setQueueBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Monitor API loaders (Downtify /api/monitor/*)
  // -------------------------------------------------------------------------
  const loadStats = useCallback(async (periodDays: number) => {
    setStatsError(false);
    try {
      const res = await apiJson<MonitorStatsResponse>(`/api/monitor/stats?days=${periodDays}`);
      const next = new Map<string, WatchStatRow>();
      for (const row of res?.watches || []) next.set(String(row.id), row);
      setStatsMap(next);
      setStatsTotals(res?.totals ?? null);
    } catch (error) {
      if (!isMonitorEndpointUnavailable(error)) {
        setStatsError(true);
      }
    }
  }, []);

  const loadProgress = useCallback(async () => {
    setProgressError(false);
    try {
      const res = await apiJson<MonitorProgressResponse>('/api/monitor/progress');
      const next = new Map<string, WatchProgressPart>();
      for (const row of res?.watches || []) {
        if (row.id !== undefined) next.set(String(row.id), row);
      }
      setProgressMap(next);
      setProgressTotals(res?.totals ?? null);
    } catch (error) {
      if (!isMonitorEndpointUnavailable(error)) {
        setProgressError(true);
      }
    }
  }, []);

  const loadReconcile = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await apiJson<ReconcileStatus>('/api/monitor/reconcile');
      setReconcile(res);
    } catch {
      setReconcile(null);
    }
  }, [isAdmin]);

  const loadWatches = useCallback(async () => {
    setWatchesLoading(true);
    setWatchesError('');
    try {
      const res = await apiJson<WatchItem[] | { items?: WatchItem[] }>('/api/monitor/playlists');
      const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
      setWatches(list);
      setMonitorUnavailable(false);
      void loadStats(days);
      void loadProgress();
      void loadReconcile();
    } catch (error) {
      if (isMonitorEndpointUnavailable(error)) {
        setMonitorUnavailable(true);
        setWatches([]);
      } else {
        setMonitorUnavailable(false);
        setWatchesError(error instanceof Error ? error.message : 'Unable to load monitored items.');
      }
    } finally {
      setWatchesLoading(false);
    }
  }, [days, loadProgress, loadReconcile, loadStats]);

  useEffect(() => {
    void loadWatches();
  }, [loadWatches]);

  useEffect(() => {
    if (!monitorUnavailable && !watchesLoading) {
      void loadStats(days);
    }
  }, [days, loadStats, monitorUnavailable, watchesLoading]);

  useEffect(() => {
    if (monitorUnavailable) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadProgress();
    }, 120_000);
    return () => window.clearInterval(timer);
  }, [loadProgress, monitorUnavailable]);

  // -------------------------------------------------------------------------
  // Wanted Releases loader (/api/monitor/wanted)
  // -------------------------------------------------------------------------
  const loadWanted = useCallback(async () => {
    if (monitorUnavailable) return;
    setWantedLoading(true);
    setWantedError('');
    try {
      const res = await apiJson<WantedResponse>('/api/monitor/wanted');
      setWantedData(res);
    } catch (error) {
      if (isMonitorEndpointUnavailable(error)) {
        setMonitorUnavailable(true);
      } else {
        setWantedError(error instanceof Error ? error.message : 'Unable to load wanted releases.');
      }
    } finally {
      setWantedLoading(false);
    }
  }, [monitorUnavailable]);

  useEffect(() => {
    if (isWanted) void loadWanted();
  }, [isWanted, loadWanted]);

  // -------------------------------------------------------------------------
  // Real Yimzo Artist Suggestions (GET /api/discovery/recommended-artists)
  // -------------------------------------------------------------------------
  const loadSuggestions = useCallback(async () => {
    setSuggestionsLoading(true);
    setSuggestionsError('');
    try {
      const res = await apiJson<DiscoveryArtistsResponse>('/api/discovery/recommended-artists?limit=24');
      setSuggestions(Array.isArray(res?.artists) ? res.artists : []);
      setSuggestionsRefreshing(Boolean(res?.refreshing));
    } catch (error) {
      setSuggestionsError(error instanceof Error ? error.message : 'Suggestions could not be loaded.');
    } finally {
      setSuggestionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'artists' && suggestions.length === 0 && !suggestionsLoading && !suggestionsError) {
      void loadSuggestions();
    }
  }, [activeTab, loadSuggestions, suggestions.length, suggestionsError, suggestionsLoading]);

  // -------------------------------------------------------------------------
  // Real Yimzo Artist Name Search (GET /api/discovery/search?q=...&type=artist)
  // -------------------------------------------------------------------------
  const artistInputValue = newUrlByKind.artist;
  useEffect(() => {
    if (activeTab !== 'artists') {
      setNameCandidates([]);
      setNameSearchOpen(false);
      return;
    }
    const trimmed = artistInputValue.trim();
    if (trimmed.length < 2 || isUrlLike(trimmed)) {
      setNameCandidates([]);
      setNameSearchOpen(false);
      setNameSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setNameSearching(true);
      try {
        const res = await apiJson<DiscoverySearchResponse>(
          `/api/discovery/search?q=${encodeURIComponent(trimmed)}&type=artist`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setNameCandidates(Array.isArray(res?.catalogueArtists) ? res.catalogueArtists.slice(0, 6) : []);
          setNameSearchOpen(true);
        }
      } catch {
        if (!controller.signal.aborted) {
          setNameCandidates([]);
        }
      } finally {
        if (!controller.signal.aborted) setNameSearching(false);
      }
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, artistInputValue]);

  // -------------------------------------------------------------------------
  // Derived counts, filtering, sorting, table columns
  // -------------------------------------------------------------------------
  const counts = useMemo(() => {
    let playlist = 0;
    let artist = 0;
    for (const item of watches) {
      if (watchKind(item) === 'artist') artist += 1;
      else playlist += 1;
    }
    return { playlist, artist };
  }, [watches]);

  const inTab = useMemo(
    () => watches.filter((item) => watchKind(item) === watchTabKind),
    [watches, watchTabKind],
  );

  const enabledInTab = useMemo(() => inTab.filter((item) => item.enabled), [inTab]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = inTab.filter((item) => {
      if (statusFilter === 'paused' && item.enabled) return false;
      if (statusFilter === 'cant_read' && !item.read_failure) return false;
      if (statusFilter === 'failing' && !(progressMap.get(String(item.id))?.failed)) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.url.toLowerCase().includes(q)) return false;
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const idA = String(a.id);
      const idB = String(b.id);
      const statA = statsMap.get(idA);
      const statB = statsMap.get(idB);
      const progA = progressMap.get(idA);
      const progB = progressMap.get(idB);
      switch (sortKey) {
        case 'name':
          return dir * a.name.localeCompare(b.name);
        case 'checked':
          return dir * ((Date.parse(a.last_checked || '') || 0) - (Date.parse(b.last_checked || '') || 0));
        case 'interval':
          return dir * ((a.interval_minutes || 0) - (b.interval_minutes || 0));
        case 'size':
          return dir * ((a.last_track_count || 0) - (b.last_track_count || 0));
        case 'progress':
          return dir * ((percentDone(progA) ?? -1) - (percentDone(progB) ?? -1));
        case 'failed':
          return dir * ((progA?.failed || 0) - (progB?.failed || 0));
        case 'activity':
          return dir * ((statA?.period?.added || 0) - (statB?.period?.added || 0));
        case 'storage':
          return dir * ((statA?.storage?.unique_bytes || 0) - (statB?.storage?.unique_bytes || 0));
        case 'added':
        default:
          return dir * ((Date.parse(a.created_at || '') || Number(a.id) || 0) - (Date.parse(b.created_at || '') || Number(b.id) || 0));
      }
    });
  }, [inTab, progressMap, query, sortDir, sortKey, statsMap, statusFilter]);

  const visibleIds = useMemo(() => visible.map((item) => String(item.id)), [visible]);
  const selectedItems = useMemo(
    () => inTab.filter((item) => selectedIds.has(String(item.id))),
    [inTab, selectedIds],
  );
  const selectedEnabled = useMemo(() => selectedItems.filter((item) => item.enabled), [selectedItems]);
  const allShownSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const tabProgress = isWanted ? null : progressTotals?.[watchTabKind] ?? null;
  const tabCompleteCount = useMemo(
    () =>
      inTab.filter((item) => {
        const part = progressMap.get(String(item.id));
        return Boolean(part && part.total > 0 && part.done >= part.total);
      }).length,
    [inTab, progressMap],
  );

  const hiddenCols = useMemo(
    () => new Set<TableColumnKey>(savedLayouts[watchTabKind]?.hidden ?? []),
    [savedLayouts, watchTabKind],
  );

  const updateHiddenCols = (nextHidden: TableColumnKey[]) => {
    const next = { ...savedLayouts, [watchTabKind]: { hidden: nextHidden } };
    setSavedLayouts(next);
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const toggleColumn = (key: TableColumnKey) => {
    const next = hiddenCols.has(key)
      ? [...hiddenCols].filter((item) => item !== key)
      : [...hiddenCols, key];
    updateHiddenCols(next);
  };

  const filteredWantedArtists = useMemo(() => {
    const q = wantedQuery.trim().toLowerCase();
    return (wantedData?.artists || []).flatMap((entry) => {
      const releases = entry.releases.filter((release) => {
        if (wantedTypeFilter !== 'all' && (release.release_type || 'album').toLowerCase() !== wantedTypeFilter) {
          return false;
        }
        if (q) {
          return (
            entry.watch.name.toLowerCase().includes(q) ||
            release.name.toLowerCase().includes(q)
          );
        }
        return true;
      });
      if (!releases.length) return [];
      return [{ ...entry, releases }];
    });
  }, [wantedData?.artists, wantedQuery, wantedTypeFilter]);

  // -------------------------------------------------------------------------
  // Tab navigation & Watch actions
  // -------------------------------------------------------------------------
  const switchTab = (next: MonitorTab) => {
    setQuery('');
    setStatusFilter('all');
    setSelecting(false);
    setSelectedIds(new Set());
    setWrongKind(null);
    setOpenMenuId(null);
    navigate(next === 'playlists' ? '/monitor' : `/monitor/${next}`, { replace: true });
  };

  const addWatch = async (urlOverride?: string) => {
    const kind = watchTabKind;
    const rawUrl = (urlOverride ?? newUrlByKind[kind]).trim();
    if (!rawUrl) return;
    setAddError((prev) => ({ ...prev, [kind]: '' }));
    setWrongKind(null);

    if (kind === 'artist' && !isUrlLike(rawUrl)) {
      if (nameCandidates.length > 0) {
        const candidateUrl = buildArtistExternalUrl(nameCandidates[0]);
        if (candidateUrl) {
          setNameSearchOpen(false);
          await addWatch(candidateUrl);
          return;
        }
      }
      setAddError((prev) => ({
        ...prev,
        artist: 'Select an artist from the search suggestions or paste a full artist URL.',
      }));
      return;
    }

    const safeUrl = normalizeHttpUrl(rawUrl);
    if (!safeUrl) {
      setAddError((prev) => ({ ...prev, [kind]: 'Enter a valid http:// or https:// link.' }));
      return;
    }

    const detected = watchKindOfUrl(safeUrl);
    if (detected && detected !== kind) {
      setAddError((prev) => ({
        ...prev,
        [kind]:
          detected === 'artist'
            ? 'This looks like an artist link. Switch to the Artists tab to watch it.'
            : 'This looks like a playlist link. Switch to the Playlists tab to watch it.',
      }));
      setWrongKind(detected);
      return;
    }

    setAdding(true);
    try {
      const created = await apiJson<WatchItem>('/api/monitor/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: safeUrl,
          interval_minutes: newInterval,
          ...(kind === 'artist' ? { release_types: newReleaseTypes, new_only: newOnly } : {}),
        }),
      });
      setWatches((prev) => [created, ...prev]);
      setNewUrlByKind((prev) => ({ ...prev, [kind]: '' }));
      setNameSearchOpen(false);
      setMonitorUnavailable(false);
      showToast('success', `Watching ${created.name || 'link'}.`);
    } catch (error) {
      if (isMonitorEndpointUnavailable(error)) {
        setMonitorUnavailable(true);
        setAddError((prev) => ({
          ...prev,
          [kind]: 'Watch monitoring endpoints (/api/monitor/*) are not enabled on this server yet.',
        }));
      } else {
        setAddError((prev) => ({
          ...prev,
          [kind]: error instanceof Error ? error.message : "Couldn't watch that link. Check it and try again.",
        }));
      }
    } finally {
      setAdding(false);
    }
  };

  const handleAddSubmit = (event: FormEvent) => {
    event.preventDefault();
    void addWatch();
  };

  const moveToOtherTab = () => {
    if (!wrongKind) return;
    const from = watchTabKind;
    setNewUrlByKind((prev) => ({ ...prev, [wrongKind]: prev[from], [from]: '' }));
    setAddError((prev) => ({ ...prev, [from]: '' }));
    setWrongKind(null);
    switchTab(wrongKind === 'artist' ? 'artists' : 'playlists');
  };

  const updateWatch = async (item: WatchItem, updates: Partial<WatchItem>) => {
    const id = String(item.id);
    const snapshot = item;
    setWatches((prev) => prev.map((row) => (String(row.id) === id ? { ...row, ...updates } : row)));
    try {
      const updated = await apiJson<WatchItem>(`/api/monitor/playlists/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      setWatches((prev) => prev.map((row) => (String(row.id) === id ? { ...row, ...updated } : row)));
    } catch (error) {
      setWatches((prev) => prev.map((row) => (String(row.id) === id ? snapshot : row)));
      showToast('error', error instanceof Error ? error.message : 'Failed to update watch.');
    }
  };

  const checkWatch = async (item: WatchItem) => {
    const id = String(item.id);
    setCheckingIds((prev) => new Set(prev).add(id));
    try {
      await apiJson(`/api/monitor/playlists/${encodeURIComponent(id)}/check`, { method: 'POST' });
      showToast('info', `Checking ${item.name}…`);
      window.setTimeout(() => void loadWatches(), 4000);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : `Could not check ${item.name}.`);
    } finally {
      window.setTimeout(() => {
        setCheckingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 2500);
    }
  };

  const checkAllWatches = async () => {
    if (!enabledInTab.length || checkingAll) return;
    setCheckingAll(true);
    try {
      await Promise.allSettled(
        enabledInTab.map((item) =>
          apiJson(`/api/monitor/playlists/${encodeURIComponent(String(item.id))}/check`, { method: 'POST' }),
        ),
      );
      showToast(
        'info',
        watchTabKind === 'artist' ? 'Checking all monitored artists…' : 'Checking all monitored playlists…',
      );
      window.setTimeout(() => void loadWatches(), 4000);
    } finally {
      setCheckingAll(false);
    }
  };

  const removeWatch = (item: WatchItem) => {
    setConfirmState({
      title: `Stop watching ${item.name}?`,
      body: 'Existing songs already in your library will remain untouched.',
      confirmLabel: 'Stop watching',
      danger: true,
      onConfirm: async () => {
        try {
          await apiJson(`/api/monitor/playlists/${encodeURIComponent(String(item.id))}`, { method: 'DELETE' });
          setWatches((prev) => prev.filter((row) => String(row.id) !== String(item.id)));
          showToast('success', `Stopped watching ${item.name}.`);
        } catch (error) {
          showToast('error', error instanceof Error ? error.message : 'Failed to stop watching.');
        }
      },
    });
  };

  const copyWatchLink = async (item: WatchItem) => {
    try {
      await navigator.clipboard.writeText(item.url);
      showToast('success', 'Link copied to clipboard.');
    } catch {
      showToast('error', 'Could not copy link.');
    }
  };

  const saveEditDialog = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !editDraft) return;
    setEditSaving(true);
    try {
      const updates: Partial<WatchItem> = {
        name: editDraft.name.trim() || editing.name,
        url: editDraft.url.trim() || editing.url,
        interval_minutes: editDraft.interval_minutes,
        enabled: editDraft.enabled,
        ...(watchKind(editing) === 'artist'
          ? { release_types: editDraft.release_types, new_only: editDraft.new_only }
          : {}),
      };
      await updateWatch(editing, updates);
      setEditing(null);
      showToast('success', 'Watch settings saved.');
    } finally {
      setEditSaving(false);
    }
  };

  // Selection + Shift-click range select
  const togglePick = (id: string, event: MouseEvent<HTMLInputElement>) => {
    event.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (event.shiftKey && lastPickedRef.current) {
        const start = visibleIds.indexOf(lastPickedRef.current);
        const end = visibleIds.indexOf(id);
        if (start >= 0 && end >= 0) {
          const [lo, hi] = start < end ? [start, end] : [end, start];
          for (let i = lo; i <= hi; i += 1) next.add(visibleIds[i]);
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    lastPickedRef.current = id;
  };

  const toggleAllShown = () => {
    if (!visibleIds.length) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allShownSelected) {
        for (const id of visibleIds) next.delete(id);
      } else {
        for (const id of visibleIds) next.add(id);
      }
      return next;
    });
  };

  const bulkUpdate = async (updates: Partial<Pick<WatchItem, 'interval_minutes' | 'enabled'>>) => {
    if (!selectedItems.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      await apiJson('/api/monitor/playlists', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedItems.map((item) => item.id), ...updates }),
      });
      const idSet = new Set(selectedItems.map((item) => String(item.id)));
      setWatches((prev) => prev.map((row) => (idSet.has(String(row.id)) ? { ...row, ...updates } : row)));
      showToast('success', `Updated ${selectedItems.length} ${selectedItems.length === 1 ? 'watch' : 'watches'}.`);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Bulk update failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkCheck = async () => {
    if (!selectedEnabled.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      await Promise.allSettled(
        selectedEnabled.map((item) =>
          apiJson(`/api/monitor/playlists/${encodeURIComponent(String(item.id))}/check`, { method: 'POST' }),
        ),
      );
      showToast('info', `Checking ${selectedEnabled.length} ${selectedEnabled.length === 1 ? 'watch' : 'watches'}…`);
      window.setTimeout(() => void loadWatches(), 4000);
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkStop = () => {
    if (!selectedItems.length || bulkBusy) return;
    setConfirmState({
      title: `Stop watching ${selectedItems.length} ${selectedItems.length === 1 ? 'item' : 'items'}?`,
      body: 'Existing songs already in your library will remain untouched.',
      confirmLabel: 'Stop watching',
      danger: true,
      onConfirm: async () => {
        setBulkBusy(true);
        const stopped = new Set<string>();
        try {
          for (const item of selectedItems) {
            try {
              await apiJson(`/api/monitor/playlists/${encodeURIComponent(String(item.id))}`, { method: 'DELETE' });
              stopped.add(String(item.id));
            } catch {
              // Keep failed rows selected to retry
            }
          }
          setWatches((prev) => prev.filter((row) => !stopped.has(String(row.id))));
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of stopped) next.delete(id);
            return next;
          });
          if (stopped.size === selectedItems.length) {
            showToast('success', `Stopped watching ${stopped.size}.`);
          } else {
            showToast('error', `Stopped ${stopped.size} of ${selectedItems.length}. Some watches could not be removed.`);
          }
        } finally {
          setBulkBusy(false);
        }
      },
    });
  };

  const runWantedAction = async (action: 'check' | 'download' | 'stop') => {
    setWantedBusy(action);
    try {
      const endpoint =
        action === 'check'
          ? '/api/monitor/wanted/check-all'
          : action === 'download'
            ? '/api/monitor/wanted/download-all'
            : '/api/monitor/wanted/stop';
      await apiJson(endpoint, { method: 'POST' });
      await loadWanted();
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to start wanted job.');
    } finally {
      setWantedBusy(null);
    }
  };

  const downloadArtistMissing = async (entry: WantedArtistEntry) => {
    const id = String(entry.watch.id);
    setWantedArtistBusy((prev) => new Set(prev).add(id));
    try {
      await apiJson(`/api/monitor/playlists/${encodeURIComponent(id)}/releases/download-missing`, { method: 'POST' });
      showToast('info', `Checking missing songs for ${entry.watch.name}…`);
      await loadWanted();
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to queue missing tracks.');
    } finally {
      setWantedArtistBusy((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const forgetMissingReconcile = () => {
    if (!reconcile?.held) return;
    setConfirmState({
      title: `Forget ${reconcile.held.count} missing songs?`,
      body: 'Their watches download them again at their next check. Only do this if the files really are gone.',
      confirmLabel: 'Forget them',
      danger: true,
      onConfirm: async () => {
        setReconcileBusy(true);
        try {
          const data = await apiJson<ReconcileStatus>('/api/monitor/reconcile/forget', { method: 'POST' });
          setReconcile(data);
          showToast('success', 'Missing songs cleared for re-download.');
        } catch {
          showToast('error', 'Could not forget missing songs.');
        } finally {
          setReconcileBusy(false);
        }
      },
    });
  };

  const clearReconcile = async () => {
    setReconcileBusy(true);
    try {
      const data = await apiJson<ReconcileStatus>('/api/monitor/reconcile/clear', { method: 'POST' });
      setReconcile(data);
    } catch {
      showToast('error', 'Could not clear reconcile history.');
    } finally {
      setReconcileBusy(false);
    }
  };

  const activeJobCount =
    (queueState?.counts.downloading ?? 0) +
    (queueState?.counts.processing ?? 0) +
    (queueState?.counts.queued ?? 0);

  const visibleDataCols = TABLE_COLUMNS.filter((col) => !hiddenCols.has(col.key));
  const placeholderText =
    watchTabKind === 'artist' ? 'Artist name or Spotify artist link' : 'Paste a playlist URL';
  const currentInput = newUrlByKind[watchTabKind];

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <main
      className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10"
      data-page="monitor"
    >
      {/* Header matching Downtify PageHeader + GlobalQueueControl */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-white">Monitor</h1>
          <p className="mt-1 text-sm text-zinc-400">
            New tracks from watched playlists and artists download automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isWanted && enabledInTab.length > 0 && (
            <button
              type="button"
              disabled={checkingAll}
              onClick={() => void checkAllWatches()}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/[0.03] px-3.5 text-sm font-medium text-zinc-200 transition hover:border-[var(--yimzo-accent)]/50 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`size-4 ${checkingAll ? 'animate-spin' : ''}`} />
              Check all now
            </button>
          )}
          <button
            type="button"
            disabled={queueBusy || !queueState}
            onClick={() => void toggleQueuePause()}
            title={
              queueError ||
              (queueState?.paused
                ? 'Resume the global download queue'
                : 'Pause the global download queue')
            }
            className={`inline-flex h-10 items-center gap-2 rounded-xl border border-solid px-3.5 text-sm font-medium transition disabled:opacity-50 ${
              queueState?.paused
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15'
                : 'border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.06]'
            }`}
          >
            {queueBusy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : queueState?.paused ? (
              <Play className="size-4" />
            ) : (
              <Pause className="size-4" />
            )}
            <span>{queueState?.paused ? 'Resume queue' : 'Pause queue'}</span>
            {activeJobCount > 0 && (
              <span className="tabular-nums rounded-full bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-200">
                {activeJobCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Toast notice */}
      {toast && (
        <div
          role="status"
          className={`flex items-start gap-3 rounded-xl border border-solid px-4 py-3 text-sm ${
            toast.kind === 'error'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
              : toast.kind === 'success'
                ? 'border-[var(--yimzo-accent)]/35 bg-[var(--yimzo-accent)]/10 text-white'
                : 'border-white/10 bg-[#141619] text-zinc-200'
          }`}
        >
          <Info className="mt-0.5 size-4 shrink-0 text-[var(--yimzo-accent)]" />
          <span className="min-w-0 flex-1">{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setToast(null)}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Backend dependency banner — honest state, no fake watches */}
      {monitorUnavailable && (
        <div
          role="note"
          className="flex flex-wrap items-start gap-3 rounded-xl border border-solid border-amber-500/30 bg-amber-500/[0.07] px-4 py-3 text-sm text-amber-100"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Monitor backend routes are not yet available on this server</p>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-100/75">
              Queue pause/resume, artist search, and artist suggestions are live. Scheduled playlist and artist
              watching requires the <code className="rounded bg-black/30 px-1">/api/monitor/*</code> API endpoints.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadWatches()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-solid border-amber-400/30 bg-black/20 px-2.5 text-xs font-medium text-amber-100 hover:bg-black/35"
          >
            <RefreshCw className="size-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Tabs */}
      <div
        className="flex items-center gap-1 overflow-x-auto border-b border-solid border-white/[0.08]"
        role="tablist"
        aria-label="Monitor categories"
      >
        {(
          [
            { id: 'playlists' as MonitorTab, label: 'Playlists', count: monitorUnavailable ? '—' : String(counts.playlist) },
            { id: 'artists' as MonitorTab, label: 'Artists', count: monitorUnavailable ? '—' : String(counts.artist) },
            {
              id: 'wanted' as MonitorTab,
              label: 'Wanted',
              count: wantedData ? String(wantedData.totals?.releases ?? wantedData.artists.length) : '—',
            },
          ] as const
        ).map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(item.id)}
              className={`relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 border-solid px-4 py-3 text-sm font-medium transition ${
                active ? 'border-[var(--yimzo-accent)] text-white' : 'border-transparent text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {item.label}
              <span
                className={`tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  active ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]' : 'bg-white/[0.05] text-zinc-500'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Admin ReconcileSummary */}
      {isAdmin && reconcile && (reconcile.held || (reconcile.removed?.length ?? 0) > 0) && (
        <section className="flex flex-col gap-3">
          {reconcile.held && (
            <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-solid border-amber-500/40 bg-amber-500/[0.08] p-4">
              <div className="flex flex-wrap items-start gap-3">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">
                    {reconcile.held.count} downloaded songs are missing from the library folders
                  </p>
                  <p className="mt-1 text-xs text-zinc-300">
                    Out of {reconcile.held.checked} checked songs. A folder may be unmounted or offline. Nothing
                    downloads again until you decide.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reconcileBusy}
                  onClick={forgetMissingReconcile}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-solid border-white/10 bg-white/[0.06] px-3 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                  Forget them
                </button>
              </div>
              {reconcile.held.songs.length > 0 && (
                <details className="text-xs text-zinc-300">
                  <summary className="cursor-pointer text-zinc-400">Show the first {reconcile.held.songs.length}</summary>
                  <ul className="mt-2 flex flex-col gap-1">
                    {reconcile.held.songs.map((row) => (
                      <li key={`${row.watch_id}:${row.track_id}`} className="truncate">
                        {row.filename} {row.watch ? <span className="text-zinc-500">· {row.watch}</span> : null}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          {(reconcile.removed?.length ?? 0) > 0 && (
            <details className="rounded-2xl border border-solid border-white/[0.08] bg-[#121416] p-4">
              <summary className="cursor-pointer text-sm font-semibold text-white">
                Songs forgotten because their file is gone ({reconcile.removed!.length})
              </summary>
              <p className="mt-2 text-xs text-zinc-400">
                Once an hour Yimzo checks songs downloaded by watches. Missing files are forgotten so their watch can
                download them again.
              </p>
              <ul className="mt-3 flex flex-col gap-1.5 text-xs text-zinc-300">
                {reconcile.removed!.map((row) => (
                  <li key={`${row.watch_id}:${row.track_id}:${row.at || ''}`} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="min-w-0 truncate">{row.filename}</span>
                    {row.watch_id && row.watch && (
                      <Link to={`/monitor/watch/${encodeURIComponent(String(row.watch_id))}`} className="text-zinc-400 hover:text-white hover:underline">
                        from {row.watch}
                      </Link>
                    )}
                    {row.at && <span className="text-zinc-500">{timeAgo(row.at)}</span>}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={reconcileBusy}
                onClick={() => void clearReconcile()}
                className="mt-3 inline-flex h-8 items-center rounded-lg border border-solid border-white/10 px-3 text-xs font-medium text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50"
              >
                Clear list
              </button>
            </details>
          )}
        </section>
      )}

      {/* Add Watch Form (Playlists & Artists tabs) */}
      {!isWanted && (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <form
              onSubmit={handleAddSubmit}
              className="flex flex-col gap-2 rounded-2xl border border-solid border-white/[0.08] bg-[#121416] p-2 sm:flex-row sm:items-center"
            >
              <label className="flex h-11 min-w-0 flex-1 items-center gap-3 px-3">
                <Link2 className="size-[18px] shrink-0 text-zinc-500" />
                <span className="sr-only">{placeholderText}</span>
                <input
                  ref={addInputRef}
                  type={watchTabKind === 'artist' ? 'text' : 'url'}
                  value={currentInput}
                  onChange={(event) => {
                    const value = event.target.value;
                    setNewUrlByKind((prev) => ({ ...prev, [watchTabKind]: value }));
                    setAddError((prev) => ({ ...prev, [watchTabKind]: '' }));
                    setWrongKind(null);
                  }}
                  onFocus={() => {
                    if (watchTabKind === 'artist' && nameCandidates.length > 0) setNameSearchOpen(true);
                  }}
                  placeholder={placeholderText}
                  className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"
                />
                {watchTabKind === 'artist' && nameSearching && (
                  <Loader2 className="size-4 shrink-0 animate-spin text-zinc-400" />
                )}
              </label>
              <div className="flex items-center gap-2 px-1 pb-1 sm:p-0">
                <label className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-solid border-white/10 bg-[#0d0f12] px-2.5 text-xs text-zinc-300 sm:gap-2 sm:px-3">
                  <Clock3 className="size-3.5 shrink-0 text-zinc-500 sm:size-4" />
                  <span className="sr-only">Check interval</span>
                  <select
                    aria-label="Check interval"
                    value={newInterval}
                    onChange={(event) => setNewInterval(Number(event.target.value))}
                    className="max-w-[116px] bg-transparent text-zinc-200 outline-none sm:max-w-[148px]"
                  >
                    {WATCH_INTERVALS.map((minutes) => (
                      <option key={minutes} value={minutes} className="bg-[#141619]">
                        {intervalLabel(minutes)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  disabled={!currentInput.trim() || adding}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--yimzo-accent)] px-3 text-[13px] font-bold text-[#180d14] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-initial sm:gap-2 sm:px-4 sm:text-sm"
                >
                  {adding ? <Loader2 className="size-4 shrink-0 animate-spin" /> : <Plus className="size-4 shrink-0" />}
                  {watchTabKind === 'artist' ? 'Watch artist' : 'Watch playlist'}
                </button>
              </div>
            </form>

            {/* Real Yimzo Artist Name Search Dropdown */}
            {watchTabKind === 'artist' && nameSearchOpen && nameCandidates.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-2xl border border-solid border-white/10 bg-[#17191d] shadow-2xl">
                <div className="flex items-center justify-between border-b border-solid border-white/[0.06] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  <span>Matching artists</span>
                  <button
                    type="button"
                    onClick={() => setNameSearchOpen(false)}
                    className="text-zinc-400 hover:text-white"
                  >
                    Close
                  </button>
                </div>
                <ul className="divide-y divide-white/[0.05]">
                  {nameCandidates.map((candidate) => {
                    const extUrl = buildArtistExternalUrl(candidate);
                    return (
                      <li
                        key={`${candidate.provider}:${candidate.externalId}`}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.04]"
                      >
                        <SafeArtwork
                          src={candidate.artworkUrl}
                          alt={candidate.title}
                          kind="artist"
                          className="size-10 shrink-0 rounded-full"
                          iconClassName="size-4 text-zinc-500"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">{candidate.title}</p>
                          <p className="truncate text-xs capitalize text-zinc-500">{candidate.provider}</p>
                        </div>
                        <Link
                          to={`/artist/${encodeURIComponent(candidate.provider)}/${encodeURIComponent(candidate.externalId)}`}
                          className="hidden rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white sm:inline-flex"
                        >
                          View
                        </Link>
                        {extUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setNewUrlByKind((prev) => ({ ...prev, artist: extUrl }));
                              setNameSearchOpen(false);
                              void addWatch(extUrl);
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#180d14] hover:brightness-110"
                          >
                            <Plus className="size-3.5" />
                            Watch
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {addError[watchTabKind] && (
            <div className="flex flex-wrap items-center gap-3 px-1 text-xs text-rose-300" role="alert">
              <span>{addError[watchTabKind]}</span>
              {wrongKind && (
                <button
                  type="button"
                  onClick={moveToOtherTab}
                  className="font-semibold text-[var(--yimzo-accent)] hover:underline"
                >
                  Move to {wrongKind === 'artist' ? 'Artists' : 'Playlists'} tab
                </button>
              )}
            </div>
          )}

          {watchTabKind === 'artist' && (
            <ReleaseFilters
              types={newReleaseTypes}
              newOnly={newOnly}
              onChangeTypes={setNewReleaseTypes}
              onChangeNewOnly={setNewOnly}
            />
          )}

          <p className="flex items-start gap-2 px-1 text-[13px] text-zinc-500">
            <Info className="mt-0.5 size-4 shrink-0" />
            {watchTabKind === 'artist'
              ? 'Follow artists to watch for new releases and keep their music up to date.'
              : 'Follow playlists to check for new tracks and keep your library in sync.'}
          </p>
        </div>
      )}

      {/* Wanted Releases Tab */}
      {isWanted ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Wanted releases</h2>
              <p className="mt-1 text-sm text-zinc-500">
                New releases from monitored artists that are not yet in your library.
              </p>
            </div>
            {wantedData && (
              <div className="flex flex-wrap items-center gap-2">
                {(wantedData.totals?.unchecked ?? 0) > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(wantedBusy) || Boolean(wantedData.job)}
                    onClick={() => void runWantedAction('check')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-solid border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 hover:bg-white/[0.08] disabled:opacity-50"
                  >
                    {wantedBusy === 'check' ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                    Check all artists
                  </button>
                )}
                <button
                  type="button"
                  disabled={Boolean(wantedBusy) || Boolean(wantedData.job) || (wantedData.totals?.tracks ?? 0) === 0}
                  onClick={() => void runWantedAction('download')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#180d14] hover:brightness-110 disabled:opacity-40"
                >
                  {wantedBusy === 'download' ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                  Download all missing
                </button>
                {wantedData.job && (
                  <button
                    type="button"
                    disabled={Boolean(wantedBusy) || Boolean(wantedData.job.stopping)}
                    onClick={() => void runWantedAction('stop')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-solid border-white/10 px-3 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06] disabled:opacity-50"
                  >
                    <X className="size-3.5" />
                    Stop
                  </button>
                )}
              </div>
            )}
          </div>

          {wantedData?.job && (
            <div className="rounded-xl border border-solid border-white/[0.08] bg-[#121416] p-3">
              <p className="text-xs text-zinc-300" aria-live="polite">
                {wantedData.job.kind === 'check' ? 'Checking' : 'Downloading'} {wantedData.job.done} of{' '}
                {wantedData.job.total}
                {wantedData.job.current_name ? `: ${wantedData.job.current_name}` : ''}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[var(--yimzo-accent)] transition-all"
                  style={{
                    width: `${wantedData.job.total ? Math.min(100, (wantedData.job.done / wantedData.job.total) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-solid border-white/[0.09] bg-[#121416] px-3 focus-within:border-[var(--yimzo-accent)]">
              <Search className="size-4 shrink-0 text-zinc-500" />
              <span className="sr-only">Filter wanted releases</span>
              <input
                type="search"
                value={wantedQuery}
                onChange={(event) => setWantedQuery(event.target.value)}
                placeholder="Search artists or releases"
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"
              />
            </label>
            <select
              aria-label="Filter release type"
              value={wantedTypeFilter}
              onChange={(event) => setWantedTypeFilter(event.target.value as 'all' | ReleaseType)}
              className="h-10 rounded-xl border border-solid border-white/[0.09] bg-[#121416] px-3 text-xs font-medium text-zinc-200 outline-none sm:w-44"
            >
              <option value="all">All types</option>
              <option value="album">Albums</option>
              <option value="single">Singles</option>
              <option value="ep">EPs</option>
            </select>
          </div>

          {wantedLoading && !wantedData ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 4 }, (_, idx) => (
                <div key={idx} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : wantedError ? (
            <div role="alert" className="rounded-2xl border border-solid border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
              {wantedError}
            </div>
          ) : filteredWantedArtists.length === 0 ? (
            <section className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-solid border-white/[0.08] bg-[#121416] px-6 py-12 text-center">
              {wantedQuery ? <Search className="size-9 text-zinc-600" /> : <Disc3 className="size-9 text-zinc-600" />}
              <h3 className="mt-4 text-base font-semibold text-white">
                {wantedQuery || wantedTypeFilter !== 'all' ? 'No matching wanted releases' : 'No wanted releases'}
              </h3>
              <p className="mt-1 max-w-md text-sm text-zinc-500">
                {wantedQuery || wantedTypeFilter !== 'all'
                  ? 'Try another artist or release title.'
                  : monitorUnavailable
                    ? 'Missing releases will appear here once /api/monitor/wanted is enabled on the backend.'
                    : 'Nothing missing: every artist you watch is complete.'}
              </p>
              {(wantedQuery || wantedTypeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setWantedQuery('');
                    setWantedTypeFilter('all');
                  }}
                  className="mt-4 rounded-xl border border-solid border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.04]"
                >
                  Clear search
                </button>
              )}
            </section>
          ) : (
            <div className="flex flex-col gap-5">
              {filteredWantedArtists.map((entry) => {
                const entryBusy = wantedArtistBusy.has(String(entry.watch.id));
                return (
                  <section
                    key={String(entry.watch.id)}
                    className="rounded-2xl border border-solid border-white/[0.08] bg-[#121416] p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center gap-3">
                      <Link
                        to={`/monitor/watch/${encodeURIComponent(String(entry.watch.id))}`}
                        className="min-w-0 flex-1 truncate text-sm font-semibold text-white hover:underline"
                      >
                        {entry.watch.name}
                      </Link>
                      <button
                        type="button"
                        disabled={entryBusy || Boolean(entry.checking) || Boolean(wantedData?.job)}
                        onClick={() => void downloadArtistMissing(entry)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-solid border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 hover:bg-white/[0.08] disabled:opacity-40"
                      >
                        {entryBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                        Download missing
                      </button>
                    </div>
                    <ul className="divide-y divide-white/[0.06]">
                      {entry.releases.map((release) => {
                        const safeHref = release.url ? normalizeHttpUrl(release.url) : null;
                        return (
                          <li key={release.id} className="flex items-center gap-3 py-2.5">
                            <SafeArtwork
                              src={release.cover_url}
                              alt={release.name}
                              kind="album"
                              className="size-12 shrink-0 rounded-lg"
                              iconClassName="size-5 text-zinc-500"
                            />
                            <div className="min-w-0 flex-1">
                              {safeHref ? (
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block truncate text-sm font-medium text-white hover:underline"
                                >
                                  {release.name}
                                </a>
                              ) : (
                                <p className="truncate text-sm font-medium text-white">{release.name}</p>
                              )}
                              <p className="mt-0.5 text-xs text-zinc-500">
                                {[formatReleaseTypeLabel(release.release_type), release.release_date].filter(Boolean).join(' · ')}
                              </p>
                            </div>
                            <span className="tabular-nums shrink-0 rounded-full border border-solid border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
                              {release.unchecked
                                ? 'Not checked'
                                : release.upcoming
                                  ? 'Announced'
                                  : `${release.missing_tracks ?? 0} missing`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Progress Summary Ring (Downtify watchProgress) */}
          <section
            aria-label="Monitoring progress summary"
            className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-2xl border border-solid border-white/[0.08] bg-[#121416] p-4"
          >
            <ProgressRing
              part={tabProgress}
              size={92}
              stroke={8}
              showPercent
              label={watchTabKind === 'artist' ? 'Artist monitoring progress' : 'Playlist monitoring progress'}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                {watchTabKind === 'artist' ? 'Artist watches: download progress' : 'Playlist watches: download progress'}
              </p>
              <ul className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2">
                {RING_PARTS.map((part) => {
                  const val = tabProgress ? tabProgress[part.key] : null;
                  return (
                    <li key={part.key} className="flex items-center gap-2 text-[13px]">
                      <span className={`size-2.5 shrink-0 rounded-full bg-current ${part.tone}`} aria-hidden="true" />
                      <span className="text-zinc-400">{part.label}</span>
                      {part.key === 'failed' && val ? (
                        <Link to="/queue/missing" className="tabular-nums font-semibold text-white hover:underline">
                          {val.toLocaleString()}
                        </Link>
                      ) : (
                        <span className="tabular-nums font-semibold text-zinc-200">
                          {val === null ? '—' : val.toLocaleString()}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2.5 text-[13px] text-zinc-500">
                {progressError
                  ? "Couldn't load download progress."
                  : tabProgress
                    ? `${tabProgress.done.toLocaleString()} of ${tabProgress.total.toLocaleString()} songs downloaded · ${tabCompleteCount} of ${inTab.length} watches complete`
                    : monitorUnavailable
                      ? 'Progress totals appear once monitor backend routes are connected.'
                      : 'No progress recorded yet.'}
              </p>
            </div>
          </section>

          {/* Statistics Strip */}
          <section className="flex flex-wrap items-center gap-x-7 gap-y-4 rounded-2xl border border-solid border-white/[0.08] bg-[#121416] px-4 py-3">
            {[
              {
                label: `New in ${days} days`,
                value: statsTotals
                  ? inTab.reduce((sum, item) => sum + (statsMap.get(String(item.id))?.period?.added || 0), 0).toLocaleString()
                  : '—',
              },
              { label: 'Songs from watches', value: statsTotals?.files != null ? statsTotals.files.toLocaleString() : '—' },
              { label: 'On disk', value: statsTotals?.bytes != null ? formatBytes(statsTotals.bytes) : '—' },
              {
                label: 'In more than one watch',
                value: statsTotals?.shared_files != null ? statsTotals.shared_files.toLocaleString() : '—',
              },
            ].map((stat) => (
              <div key={stat.label} className="min-w-[110px]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">{stat.label}</p>
                <p className="tabular-nums mt-1 text-lg font-semibold text-zinc-200">{stat.value}</p>
              </div>
            ))}
            {statsError && <p className="text-xs text-rose-300">Couldn&apos;t load statistics.</p>}
            <div
              className="ml-auto flex flex-wrap items-center gap-1 rounded-xl border border-solid border-white/[0.08] p-1"
              role="group"
              aria-label="Monitoring statistics period"
            >
              {STAT_PERIODS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={days === value}
                  onClick={() => setDays(value)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    days === value
                      ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {value === 365 ? 'All time' : `${value} days`}
                </button>
              ))}
            </div>
          </section>

          {/* Filter, Columns, Sort, Select Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 w-full items-center gap-2.5 rounded-xl border border-solid border-white/[0.09] bg-[#121416] px-3 focus-within:border-[var(--yimzo-accent)] sm:w-72">
              <Filter className="size-4 shrink-0 text-zinc-500" />
              <span className="sr-only">Filter monitored items</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter monitored items"
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"
              />
            </label>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Monitor status filters">
              {(
                [
                  { id: 'all' as StatusFilter, label: 'All' },
                  { id: 'paused' as StatusFilter, label: 'Paused' },
                  { id: 'cant_read' as StatusFilter, label: "Can't read" },
                  { id: 'failing' as StatusFilter, label: 'Songs failing' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={statusFilter === chip.id}
                  onClick={() => setStatusFilter(chip.id)}
                  className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                    statusFilter === chip.id
                      ? 'bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]'
                      : 'text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div ref={columnsMenuRef} className="relative hidden lg:block">
                <button
                  type="button"
                  aria-expanded={columnsOpen}
                  onClick={() => setColumnsOpen((open) => !open)}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-solid border-white/[0.08] px-2.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.04]"
                >
                  <SlidersHorizontal className="size-3.5" />
                  Columns
                  <ChevronDown className="size-3" />
                </button>
                {columnsOpen && (
                  <div className="absolute right-0 top-10 z-30 w-52 rounded-xl border border-solid border-white/10 bg-[#191b1f] p-3 shadow-2xl">
                    <p className="mb-2 text-xs font-semibold text-white">Visible columns</p>
                    {TABLE_COLUMNS.map((col) => (
                      <label
                        key={col.key}
                        className="flex cursor-pointer items-center gap-2 py-1.5 text-xs text-zinc-300 hover:text-white"
                      >
                        <input
                          type="checkbox"
                          checked={!hiddenCols.has(col.key)}
                          onChange={() => toggleColumn(col.key)}
                          className="accent-[var(--yimzo-accent)]"
                        />
                        {col.label}
                      </label>
                    ))}
                    <button
                      type="button"
                      onClick={() => updateHiddenCols([])}
                      className="mt-2 w-full rounded-lg border border-solid border-white/10 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.05]"
                    >
                      Reset columns
                    </button>
                  </div>
                )}
              </div>

              <div className="flex h-9 items-center gap-1.5 rounded-lg border border-solid border-white/[0.08] px-2.5 text-xs text-zinc-300">
                <select
                  aria-label="Sort monitored items"
                  value={sortKey}
                  onChange={(event) => setSortKey(event.target.value as SortKey)}
                  className="bg-transparent outline-none"
                >
                  <option value="added" className="bg-[#141619]">Date added</option>
                  <option value="name" className="bg-[#141619]">Name</option>
                  <option value="checked" className="bg-[#141619]">Last checked</option>
                  <option value="interval" className="bg-[#141619]">Check frequency</option>
                  <option value="size" className="bg-[#141619]">Size</option>
                  <option value="progress" className="bg-[#141619]">Progress</option>
                  <option value="failed" className="bg-[#141619]">Failed songs</option>
                  <option value="activity" className="bg-[#141619]">Recent activity</option>
                  <option value="storage" className="bg-[#141619]">Storage</option>
                </select>
                <button
                  type="button"
                  aria-label={sortDir === 'asc' ? 'Sort ascending' : 'Sort descending'}
                  onClick={() => setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                  className="rounded p-0.5 text-zinc-400 hover:text-white"
                >
                  {sortDir === 'asc' ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}
                </button>
              </div>

              <button
                type="button"
                aria-pressed={selecting}
                onClick={() => {
                  setSelecting((prev) => !prev);
                  setSelectedIds(new Set());
                  lastPickedRef.current = null;
                }}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid px-3 text-xs font-medium transition ${
                  selecting
                    ? 'border-[var(--yimzo-accent)]/50 bg-[var(--yimzo-accent)]/12 text-[var(--yimzo-accent)]'
                    : 'border-white/[0.08] text-zinc-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                {selecting ? <X className="size-3.5" /> : <Check className="size-3.5" />}
                {selecting ? 'Done' : 'Select'}
              </button>
            </div>
          </div>

          {/* Sticky Bulk Actions Toolbar */}
          {selecting && (
            <div
              role="toolbar"
              aria-label="Monitor bulk actions"
              className="sticky top-[76px] z-20 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-solid border-[var(--yimzo-accent)]/40 bg-[#171719]/95 px-4 py-3 shadow-xl backdrop-blur-xl md:top-[84px]"
            >
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-200">
                <input
                  type="checkbox"
                  checked={allShownSelected}
                  disabled={visibleIds.length === 0}
                  onChange={toggleAllShown}
                  className="size-4 accent-[var(--yimzo-accent)] disabled:opacity-40"
                />
                Select all shown
              </label>
              <span className="tabular-nums text-sm font-semibold text-zinc-200">{selectedItems.length} selected</span>
              <span className="hidden text-xs text-zinc-500 xl:inline">Shift-click to select a range</span>
              <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
                <label className="flex h-9 items-center gap-2 rounded-lg border border-solid border-white/10 px-2.5 text-xs text-zinc-300">
                  <Clock3 className="size-3.5 text-zinc-500" />
                  <select
                    aria-label="Change checks to"
                    value=""
                    disabled={!selectedItems.length || bulkBusy}
                    onChange={(event) => {
                      const val = Number(event.target.value);
                      if (val > 0) void bulkUpdate({ interval_minutes: val });
                    }}
                    className="bg-transparent outline-none disabled:opacity-40"
                  >
                    <option value="" disabled className="bg-[#141619]">
                      Change checks to…
                    </option>
                    {WATCH_INTERVALS.map((minutes) => (
                      <option key={minutes} value={minutes} className="bg-[#141619]">
                        {intervalLabel(minutes)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!selectedEnabled.length || bulkBusy}
                  onClick={() => void bulkUpdate({ enabled: false })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-white/[0.08] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.05] disabled:opacity-35"
                >
                  <Pause className="size-3.5" />
                  Pause
                </button>
                <button
                  type="button"
                  disabled={selectedEnabled.length === selectedItems.length || bulkBusy}
                  onClick={() => void bulkUpdate({ enabled: true })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-white/[0.08] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.05] disabled:opacity-35"
                >
                  <Play className="size-3.5" />
                  Resume
                </button>
                <button
                  type="button"
                  disabled={!selectedEnabled.length || bulkBusy}
                  onClick={() => void bulkCheck()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-white/[0.08] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.05] disabled:opacity-35"
                >
                  <RefreshCw className="size-3.5" />
                  Check now
                </button>
                <button
                  type="button"
                  disabled={!selectedItems.length || bulkBusy}
                  onClick={bulkStop}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-rose-500/30 px-3 text-xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-35"
                >
                  <Trash2 className="size-3.5" />
                  Stop watching
                </button>
              </div>
            </div>
          )}

          {/* Watches Table */}
          <section className="overflow-hidden rounded-2xl border border-solid border-white/[0.08] bg-[#121416]">
            {watchesLoading ? (
              <div className="flex flex-col gap-2 p-4">
                {Array.from({ length: 4 }, (_, idx) => (
                  <div key={idx} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
                ))}
              </div>
            ) : watchesError ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
                <AlertTriangle className="size-8 text-rose-400" />
                <p className="text-sm font-semibold text-white">Couldn&apos;t load monitored items</p>
                <p className="max-w-md text-xs text-zinc-400">{watchesError}</p>
                <button
                  type="button"
                  onClick={() => void loadWatches()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-[#180d14]"
                >
                  <RefreshCw className="size-3.5" />
                  Retry
                </button>
              </div>
            ) : visible.length === 0 ? (
              <div className="flex min-h-[220px] flex-col items-center justify-center px-6 py-10 text-center">
                {query.trim() || statusFilter !== 'all' ? (
                  <Search className="size-8 text-zinc-600" />
                ) : (
                  <Radar className="size-8 text-zinc-600" />
                )}
                <h2 className="mt-3 text-sm font-semibold text-zinc-200">
                  {query.trim() || statusFilter !== 'all'
                    ? 'No matching monitored items'
                    : `No monitored ${watchTabKind === 'artist' ? 'artists' : 'playlists'} yet`}
                </h2>
                <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">
                  {query.trim() || statusFilter !== 'all'
                    ? 'Try adjusting your search or status filter.'
                    : monitorUnavailable
                      ? 'Add/list persistence activates once /api/monitor/* routes are deployed on the server.'
                      : `Add a ${watchTabKind === 'artist' ? 'name or artist link' : 'playlist URL'} above to start monitoring.`}
                </p>
                {(query.trim() || statusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setStatusFilter('all');
                    }}
                    className="mt-4 rounded-xl border border-solid border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.04]"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="hidden border-b border-solid border-white/[0.08] text-[10px] font-semibold uppercase tracking-[0.07em] text-zinc-500 lg:table-header-group">
                    <tr>
                      <th className="px-3 py-3 font-semibold">{watchTabKind === 'artist' ? 'Artist' : 'Playlist'}</th>
                      {visibleDataCols.map((col) => (
                        <th key={col.key} className="whitespace-nowrap px-2 py-3 font-semibold">
                          {col.label}
                        </th>
                      ))}
                      <th className="px-3 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {visible.map((item) => {
                      const id = String(item.id);
                      const isPicked = selectedIds.has(id);
                      const prog = progressMap.get(id);
                      const stat = statsMap.get(id);
                      const pct = percentDone(prog);
                      const safeUrl = normalizeHttpUrl(item.url);
                      const isChecking = checkingIds.has(id);

                      return (
                        <tr
                          key={id}
                          className={`group transition-colors hover:bg-white/[0.03] ${
                            isPicked ? 'bg-[var(--yimzo-accent)]/[0.07]' : ''
                          }`}
                        >
                          <td className="max-w-[230px] px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              {selecting && (
                                <input
                                  type="checkbox"
                                  checked={isPicked}
                                  aria-label={`Select ${item.name}`}
                                  onClick={(event) => togglePick(id, event)}
                                  onChange={() => {}}
                                  className="size-4 shrink-0 cursor-pointer accent-[var(--yimzo-accent)]"
                                />
                              )}
                              <div className={`flex min-w-0 flex-1 items-center gap-2.5 ${item.enabled ? '' : 'opacity-50'}`}>
                                <SafeArtwork
                                  src={item.cover_url}
                                  alt={item.name}
                                  kind={watchKind(item) === 'artist' ? 'artist' : 'playlist'}
                                  className={`size-10 shrink-0 ${watchKind(item) === 'artist' ? 'rounded-full' : 'rounded-lg'}`}
                                  iconClassName="size-4 text-zinc-500"
                                />
                                <div className="min-w-0">
                                  <Link
                                    to={`/monitor/watch/${encodeURIComponent(id)}`}
                                    className="block truncate text-sm font-semibold text-white hover:underline"
                                  >
                                    {item.name}
                                  </Link>
                                  {safeUrl ? (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block truncate font-mono text-[11px] text-zinc-500 hover:text-zinc-200 hover:underline"
                                    >
                                      {displayUrl(item.url)}
                                    </a>
                                  ) : (
                                    <span className="block truncate font-mono text-[11px] text-zinc-500">{item.url}</span>
                                  )}
                                  <div className="mt-1 flex flex-wrap gap-1.5">
                                    {item.read_failure && (
                                      <span
                                        title={item.read_failure.error || item.read_failure.reason || 'Read failed'}
                                        className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300"
                                      >
                                        <AlertTriangle className="size-3" />
                                        Can&apos;t read
                                      </span>
                                    )}
                                    {item.new_only && (
                                      <span className="inline-flex items-center rounded-full bg-[var(--yimzo-accent)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--yimzo-accent)]">
                                        New only
                                      </span>
                                    )}
                                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 lg:hidden">
                                      <WatchSourceBadge source={item.source} />
                                      <span>· {intervalLabel(item.interval_minutes)}</span>
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>

                          {!hiddenCols.has('progress') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 lg:table-cell">
                              {prog ? (
                                <Link
                                  to={`/monitor/watch/${encodeURIComponent(id)}`}
                                  className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white"
                                >
                                  <ProgressRing part={prog} size={22} stroke={3.5} />
                                  <span className="tabular-nums font-semibold">{pct === null ? '—' : `${pct}%`}</span>
                                  {prog.failed > 0 && (
                                    <span className="tabular-nums text-[11px] text-rose-400">{prog.failed}×</span>
                                  )}
                                </Link>
                              ) : (
                                <span className="text-xs text-zinc-600">—</span>
                              )}
                            </td>
                          )}

                          {!hiddenCols.has('source') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 lg:table-cell">
                              <WatchSourceBadge source={item.source} />
                            </td>
                          )}

                          {!hiddenCols.has('checks') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 lg:table-cell">
                              <select
                                aria-label={`Check interval for ${item.name}`}
                                value={item.interval_minutes}
                                onChange={(event) => void updateWatch(item, { interval_minutes: Number(event.target.value) })}
                                className="h-8 max-w-[118px] rounded-lg border border-solid border-white/10 bg-[#0d0f12] px-1.5 text-xs text-zinc-200 outline-none"
                              >
                                {getIntervalOptions(item.interval_minutes).map((opt) => (
                                  <option key={opt.value} value={opt.value} className="bg-[#141619]">
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}

                          {!hiddenCols.has('checked') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 text-xs text-zinc-400 lg:table-cell">
                              {timeAgo(item.last_checked)}
                            </td>
                          )}

                          {!hiddenCols.has('size') && (
                            <td
                              className="hidden whitespace-nowrap px-2 py-3 text-xs tabular-nums text-zinc-400 lg:table-cell"
                              title={
                                item.last_track_count != null
                                  ? `${item.last_track_count} ${
                                      watchTabKind === 'artist'
                                        ? item.last_track_count === 1
                                          ? 'release'
                                          : 'releases'
                                        : item.last_track_count === 1
                                          ? 'track'
                                          : 'tracks'
                                    }`
                                  : undefined
                              }
                            >
                              {item.last_track_count != null
                                ? `${item.last_track_count} ${watchTabKind === 'artist' ? 'rel.' : 'tr.'}`
                                : '—'}
                            </td>
                          )}

                          {!hiddenCols.has('activity') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 text-xs tabular-nums text-zinc-400 lg:table-cell">
                              {stat?.period?.added != null ? `+${stat.period.added}` : '—'}
                            </td>
                          )}

                          {!hiddenCols.has('storage') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 text-xs tabular-nums text-zinc-400 lg:table-cell">
                              {stat?.storage?.unique_bytes != null ? formatBytes(stat.storage.unique_bytes) : '—'}
                            </td>
                          )}

                          {!hiddenCols.has('active') && (
                            <td className="hidden whitespace-nowrap px-2 py-3 lg:table-cell">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={item.enabled}
                                aria-label={`Toggle monitoring for ${item.name}`}
                                onClick={() => void updateWatch(item, { enabled: !item.enabled })}
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                                  item.enabled ? 'bg-[var(--yimzo-accent)]' : 'bg-white/15'
                                }`}
                              >
                                <span
                                  className={`inline-block size-3.5 rounded-full bg-white shadow transition-transform ${
                                    item.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                                  }`}
                                />
                              </button>
                            </td>
                          )}

                          <td className="whitespace-nowrap px-3 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1" data-row-menu>
                              <button
                                type="button"
                                aria-label={`Check ${item.name} now`}
                                disabled={isChecking}
                                onClick={() => void checkWatch(item)}
                                className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                              >
                                <RefreshCw className={`size-4 ${isChecking ? 'animate-spin' : ''}`} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Edit ${item.name}`}
                                onClick={() => setEditing(item)}
                                className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                              >
                                <Pencil className="size-4" />
                              </button>
                              <div className="relative">
                                <button
                                  type="button"
                                  aria-label={`More options for ${item.name}`}
                                  aria-expanded={openMenuId === id}
                                  onClick={() => setOpenMenuId((prev) => (prev === id ? null : id))}
                                  className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                                >
                                  <MoreHorizontal className="size-4" />
                                </button>
                                {openMenuId === id && (
                                  <div className="absolute right-0 top-9 z-30 w-48 overflow-hidden rounded-xl border border-solid border-white/10 bg-[#191b1f] p-1 text-left shadow-2xl">
                                    <Link
                                      to={`/monitor/watch/${encodeURIComponent(id)}`}
                                      onClick={() => setOpenMenuId(null)}
                                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/[0.06]"
                                    >
                                      <Activity className="size-3.5 text-zinc-400" />
                                      Activity and songs
                                    </Link>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        void updateWatch(item, { enabled: !item.enabled });
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/[0.06]"
                                    >
                                      {item.enabled ? (
                                        <>
                                          <Pause className="size-3.5 text-zinc-400" /> Pause
                                        </>
                                      ) : (
                                        <>
                                          <Play className="size-3.5 text-zinc-400" /> Resume
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        void copyWatchLink(item);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/[0.06]"
                                    >
                                      <Copy className="size-3.5 text-zinc-400" />
                                      Copy link
                                    </button>
                                    {safeUrl && (
                                      <a
                                        href={safeUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => setOpenMenuId(null)}
                                        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/[0.06]"
                                      >
                                        <ArrowUpRight className="size-3.5 text-zinc-400" />
                                        Open source
                                      </a>
                                    )}
                                    <div className="my-1 border-t border-solid border-white/[0.08]" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        removeWatch(item);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/10"
                                    >
                                      <Trash2 className="size-3.5" />
                                      Stop watching
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Real Yimzo Artist Suggestions (Artists tab) */}
      {activeTab === 'artists' && (
        <section className="rounded-2xl border border-solid border-white/[0.08] bg-[#121416] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Artists to follow</h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Recommended from your Yimzo catalogue and listening history.
              </p>
            </div>
            <button
              type="button"
              disabled={suggestionsLoading}
              onClick={() => void loadSuggestions()}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-solid border-white/10 bg-white/[0.03] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50"
            >
              {suggestionsLoading || suggestionsRefreshing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5 text-[var(--yimzo-accent)]" />
              )}
              Refresh suggestions
            </button>
          </div>

          {suggestionsError ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-solid border-rose-500/25 bg-rose-500/[0.08] px-4 py-3 text-xs text-rose-200">
              <span>{suggestionsError}</span>
              <button
                type="button"
                onClick={() => void loadSuggestions()}
                className="font-semibold text-white underline"
              >
                Retry
              </button>
            </div>
          ) : suggestionsLoading && suggestions.length === 0 ? (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, idx) => (
                <div key={idx} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : suggestions.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-white/[0.1] px-4 py-6 text-center text-xs text-zinc-500">
              No artist suggestions available yet. Explore Discover or play a few songs to personalize this list.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {suggestions.slice(0, 12).map((artist) => {
                const extUrl = buildArtistExternalUrl(artist);
                return (
                  <div
                    key={`${artist.provider}:${artist.externalId}`}
                    className="flex items-center gap-3 rounded-xl border border-solid border-white/[0.06] bg-white/[0.02] p-2.5 transition hover:border-white/15 hover:bg-white/[0.04]"
                  >
                    <SafeArtwork
                      src={artist.artworkUrl}
                      alt={artist.title}
                      kind="artist"
                      className="size-11 shrink-0 rounded-full"
                      iconClassName="size-5 text-zinc-500"
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/artist/${encodeURIComponent(artist.provider)}/${encodeURIComponent(artist.externalId)}`}
                        className="block truncate text-sm font-medium text-white hover:underline"
                      >
                        {artist.title}
                      </Link>
                      <p className="truncate text-[11px] capitalize text-zinc-500">{artist.provider}</p>
                    </div>
                    <button
                      type="button"
                      disabled={adding || !extUrl}
                      onClick={() => {
                        if (extUrl) {
                          setNewUrlByKind((prev) => ({ ...prev, artist: extUrl }));
                          void addWatch(extUrl);
                        }
                      }}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--yimzo-accent)] px-2.5 text-xs font-bold text-[#180d14] transition hover:brightness-110 disabled:opacity-40"
                    >
                      <Plus className="size-3.5" />
                      Follow
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Watch Edit Dialog */}
      {editing && editDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="watch-edit-title"
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Close edit dialog"
            onClick={() => setEditing(null)}
            className="absolute inset-0"
          />
          <form
            onSubmit={saveEditDialog}
            className="relative z-10 flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-solid border-white/10 bg-[#17191d] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="watch-edit-title" className="text-base font-bold text-white">
                Edit watch
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Name</span>
              <input
                value={editDraft.name}
                onChange={(event) => setEditDraft((prev) => (prev ? { ...prev, name: event.target.value } : prev))}
                className="h-10 w-full rounded-xl border border-solid border-white/10 bg-black/25 px-3 text-sm text-white outline-none focus:border-[var(--yimzo-accent)]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Source URL</span>
              <input
                type="url"
                value={editDraft.url}
                onChange={(event) => setEditDraft((prev) => (prev ? { ...prev, url: event.target.value } : prev))}
                className="h-10 w-full rounded-xl border border-solid border-white/10 bg-black/25 px-3 text-sm text-white outline-none focus:border-[var(--yimzo-accent)]"
              />
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex-1 space-y-1.5">
                <span className="text-xs font-semibold text-zinc-300">Check frequency</span>
                <select
                  value={editDraft.interval_minutes}
                  onChange={(event) =>
                    setEditDraft((prev) => (prev ? { ...prev, interval_minutes: Number(event.target.value) } : prev))
                  }
                  className="h-10 w-full rounded-xl border border-solid border-white/10 bg-[#0d0f12] px-3 text-sm text-zinc-200 outline-none"
                >
                  {getIntervalOptions(editDraft.interval_minutes).map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-[#141619]">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm text-zinc-200">
                <input
                  type="checkbox"
                  checked={editDraft.enabled}
                  onChange={(event) =>
                    setEditDraft((prev) => (prev ? { ...prev, enabled: event.target.checked } : prev))
                  }
                  className="size-4 accent-[var(--yimzo-accent)]"
                />
                Enabled
              </label>
            </div>
            {watchKind(editing) === 'artist' && (
              <ReleaseFilters
                types={editDraft.release_types}
                newOnly={editDraft.new_only}
                existing
                wasNewOnly={Boolean(editing.new_only)}
                onChangeTypes={(next) =>
                  setEditDraft((prev) => (prev ? { ...prev, release_types: next } : prev))
                }
                onChangeNewOnly={(next) =>
                  setEditDraft((prev) => (prev ? { ...prev, new_only: next } : prev))
                }
              />
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-10 rounded-xl px-4 text-xs font-semibold text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--yimzo-accent)] px-4 text-xs font-bold text-[#180d14] hover:brightness-110 disabled:opacity-50"
              >
                {editSaving && <Loader2 className="size-3.5 animate-spin" />}
                Save changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="monitor-confirm-title"
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Cancel confirmation"
            onClick={() => setConfirmState(null)}
            className="absolute inset-0"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-solid border-white/10 bg-[#17191d] p-5 shadow-2xl">
            <h2 id="monitor-confirm-title" className="text-base font-bold text-white">
              {confirmState.title}
            </h2>
            <p className="mt-2 text-sm text-zinc-400">{confirmState.body}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="h-9 rounded-xl px-3.5 text-xs font-semibold text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmState.onConfirm;
                  setConfirmState(null);
                  void action();
                }}
                className={`h-9 rounded-xl px-4 text-xs font-bold transition ${
                  confirmState.danger
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-[var(--yimzo-accent)] text-[#180d14] hover:brightness-110'
                }`}
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
