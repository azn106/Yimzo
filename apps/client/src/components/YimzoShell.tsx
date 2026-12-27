import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  ChartNoAxesCombined,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  Download,
  Gauge,
  Keyboard,
  LayoutDashboard,
  Library,
  Link2,
  ListMusic,
  LogOut,
  Menu,
  Mic2,
  MoreHorizontal,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  WandSparkles,
  X,
} from 'lucide-react';
import { CoverArt } from './downtify';
import YimzoMiniPlayer from './YimzoMiniPlayer';
import { classifySearchInput } from '../lib/search-input';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type Props = {
  user: { username?: string; role?: string } | null;
  onLogout: () => void;
  installPromptEvent: InstallPromptEvent | null;
  onInstall: () => void;
};

type QueueJob = {
  id: string;
  status?: string;
  tracks?: Array<{ title?: string; artist?: string; status?: string; progress?: number }>;
  job?: { title?: string; totalTracks?: number; completedTracks?: number };
  errorMessage?: string;
};

type SidebarPlaylist = {
  id: number;
  name: string;
  songCount?: number;
  songs?: unknown[];
  coverImageUrl?: string | null;
  coverPath?: string | null;
};

const primaryNavigation = [
  { label: 'Home', to: '/', icon: LayoutDashboard, end: true },
  { label: 'Search', to: '/search', icon: Search, end: false },
  { label: 'Library', to: '/library', icon: Library, end: false },
  { label: 'Downloads', to: '/queue', icon: Download, end: false },
  { label: 'Maintenance', to: '/maintenance', icon: Gauge, end: false, admin: true },
  { label: 'Discover', to: '/catalogue', icon: Sparkles, end: false },
  { label: 'Songs', to: '/songs', icon: Music2, end: false },
  { label: 'Playlists', to: '/playlists', icon: ListMusic, end: false },
  { label: 'Statistics', to: '/stats', icon: ChartNoAxesColumn, end: false },
  { label: 'Monitor', to: '/monitor', icon: Activity, end: false },
  { label: 'Podcasts', to: '/podcasts', icon: Mic2, end: false },
  { label: 'Charts', to: '/charts', icon: ChartNoAxesCombined, end: false },
  { label: 'Similar', to: '/similar', icon: WandSparkles, end: false },
  { label: 'Audio Studio', to: '/pipelines', icon: AudioLines, end: false },
];

export default function YimzoShell({ user, onLogout, installPromptEvent, onInstall }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem('yimzo_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [downloadOverlayOpen, setDownloadOverlayOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [downloadJobs, setDownloadJobs] = useState<QueueJob[]>([]);
  const [downloadError, setDownloadError] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const [globalSearchError, setGlobalSearchError] = useState('');
  const [sidebarPlaylists, setSidebarPlaylists] = useState<SidebarPlaylist[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const closeMobile = () => setMobileOpen(false);
  const closeMore = () => setMobileMoreOpen(false);
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const searchInput = useMemo(() => classifySearchInput(globalSearch), [globalSearch]);
  const isLinkInput = searchInput.type === 'link';

  useEffect(() => {
    setMobileOpen(false);
    setMobileMoreOpen(false);
  }, [location.pathname, location.search]);

  // Mirror current /search/:query or /link?url=... into the top search bar (Downtify GlobalSearch.vue).
  useEffect(() => {
    if (location.pathname.startsWith('/search/')) {
      const q = decodeURIComponent(location.pathname.slice('/search/'.length));
      if (q) setGlobalSearch(q);
    } else if (location.pathname === '/link' || location.pathname === '/link/top-songs') {
      const url = new URLSearchParams(location.search).get('url');
      if (url) setGlobalSearch(url);
    }
  }, [location.pathname, location.search]);

  // Load quick playlists for sidebar (Downtify SideNav.vue).
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    fetch('/api/playlists', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (controller.signal.aborted || !payload) return;
        const list = Array.isArray(payload.playlists) ? payload.playlists : [];
        setSidebarPlaylists(list.slice(0, 6));
      })
      .catch(() => {
        // Non-critical sidebar enhancement; ignore transient failures.
      });
    return () => controller.abort();
  }, [user, location.pathname]);

  // Global keyboard shortcuts (? shortcuts help & Ctrl/Cmd+K search focus).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (event.key !== '?' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName || '')
      ) {
        return;
      }
      setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('yimzo_sidebar_collapsed', String(sidebarCollapsed));
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!downloadOverlayOpen) return;
    let active = true;
    const load = async () => {
      try {
        const response = await fetch('/api/downloader/jobs', {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error('Download queue is currently unavailable.');
        const payload = await response.json();
        if (active) {
          setDownloadJobs(Array.isArray(payload?.jobs) ? payload.jobs.slice(0, 6) : []);
          setDownloadError('');
        }
      } catch (error) {
        if (active) {
          setDownloadError(
            error instanceof Error ? error.message : 'Unable to load download jobs.',
          );
        }
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [downloadOverlayOpen]);

  const submitGlobalSearch = (event: FormEvent) => {
    event.preventDefault();
    const classified = classifySearchInput(globalSearch);
    if (classified.type === 'empty') {
      setGlobalSearchError('');
      navigate('/search');
    } else if (classified.type === 'link') {
      setGlobalSearchError('');
      navigate(`/link?url=${encodeURIComponent(classified.url)}`);
    } else if (classified.type === 'unsupported') {
      setGlobalSearchError('This link type is not supported. Paste a Spotify, YouTube Music, YouTube, Deezer or SoundCloud link.');
      searchInputRef.current?.focus();
      return;
    } else {
      setGlobalSearchError('');
      navigate(`/search/${encodeURIComponent(classified.query)}`);
    }
    searchInputRef.current?.blur();
  };

  const visibleNavigation = useMemo(
    () => primaryNavigation.filter((item) => !item.admin || user?.role === 'admin'),
    [user?.role],
  );

  const isNavItemActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  const activeJobsCount = downloadJobs.filter((job) =>
    ['queued', 'processing', 'downloading'].includes(String(job.status)),
  ).length;

  const sidebar = (mobile = false) => {
    const expanded = mobile || !sidebarCollapsed;
    return (
      <div className="flex h-full min-h-0 flex-col bg-[var(--c-side,#0f1012)] text-[var(--c-text,#ecedef)]">
        <div
          className={`flex h-[73px] shrink-0 items-center gap-3 px-4 ${
            expanded ? '' : 'justify-center px-2'
          }`}
        >
          <NavLink
            to="/"
            onClick={closeMobile}
            title="Yimzo home"
            className="flex min-w-0 items-center gap-3"
          >
            <img
              src="/yimzo-icon-192.png"
              alt="Yimzo"
              className="h-8 w-8 shrink-0 rounded-xl object-cover"
            />
            {expanded && (
              <span className="truncate text-[18px] font-bold tracking-tight text-white">
                Yimzo
              </span>
            )}
          </NavLink>
          {mobile && (
            <button
              type="button"
              onClick={closeMobile}
              className="ml-auto rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
          <nav aria-label="Main navigation" className="flex flex-col gap-0.5">
            {visibleNavigation.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(item.to, item.end);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={closeMobile}
                  title={!expanded ? item.label : undefined}
                  className={`group relative flex h-10 items-center gap-3.5 rounded-xl px-3 text-sm transition-colors ${
                    !expanded ? 'justify-center px-2' : ''
                  } ${
                    active
                      ? 'bg-[var(--c-surface-2,#1a1b1f)] font-semibold text-white'
                      : 'font-medium text-[var(--c-muted,#8b8f98)] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 ${
                      active ? 'text-[var(--yimzo-accent)]' : 'text-zinc-400 group-hover:text-zinc-200'
                    }`}
                  />
                  {expanded && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                </NavLink>
              );
            })}

            {user?.role === 'admin' && (
              <NavLink
                to="/users"
                onClick={closeMobile}
                title={!expanded ? 'Users' : undefined}
                className={({ isActive }) =>
                  `flex h-10 items-center gap-3.5 rounded-xl px-3 text-sm transition-colors ${
                    !expanded ? 'justify-center px-2' : ''
                  } ${
                    isActive
                      ? 'bg-[var(--c-surface-2,#1a1b1f)] font-semibold text-white'
                      : 'font-medium text-[var(--c-muted,#8b8f98)] hover:bg-white/[0.04] hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Users
                      className={`h-[18px] w-[18px] shrink-0 ${
                        isActive ? 'text-[var(--yimzo-accent)]' : 'text-zinc-400'
                      }`}
                    />
                    {expanded && <span className="min-w-0 flex-1 truncate">Users</span>}
                  </>
                )}
              </NavLink>
            )}
          </nav>

            {installPromptEvent && (
              <button
                type="button"
                onClick={onInstall}
                title="Install Yimzo"
                className={`flex h-10 w-full items-center gap-3.5 rounded-xl px-3 text-sm font-medium text-[var(--c-muted,#8b8f98)] transition hover:bg-white/[0.04] hover:text-white ${
                  !expanded ? 'justify-center px-2' : ''
                }`}
              >
                <Smartphone className="h-[18px] w-[18px] shrink-0 text-zinc-400" />
                {expanded && 'Install app'}
              </button>
            )}
          {expanded && sidebarPlaylists.length > 0 && (
            <div className="mt-5 flex flex-col gap-1">
              <div className="flex items-center justify-between px-3 pb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Playlists</span>
                <NavLink
                  to="/library/playlists"
                  onClick={closeMobile}
                  className="text-xs font-semibold text-zinc-400 hover:text-white"
                >
                  See all
                </NavLink>
              </div>
              {sidebarPlaylists.map((playlist) => {
                const cover =
                  playlist.coverImageUrl && /^(https?:|data:)/i.test(playlist.coverImageUrl)
                    ? playlist.coverImageUrl
                    : playlist.coverPath || playlist.coverImageUrl
                      ? `/api/playlists/${playlist.id}/cover`
                      : undefined;
                const count = playlist.songCount ?? playlist.songs?.length ?? 0;
                return (
                  <NavLink
                    key={playlist.id}
                    to={`/playlist/${playlist.id}`}
                    onClick={closeMobile}
                    className={({ isActive }) =>
                      `flex h-11 items-center gap-3 rounded-xl px-2.5 transition-colors ${
                        isActive
                          ? 'bg-[var(--c-surface-2,#1a1b1f)] text-white'
                          : 'hover:bg-white/[0.04] text-zinc-300'
                      }`
                    }
                  >
                    <CoverArt
                      src={cover}
                      name={playlist.name}
                      kind="playlist"
                      roundedClass="rounded-lg"
                      letterSize={12}
                      iconSize={14}
                      className="size-8 shrink-0"
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[13px] font-medium text-zinc-200">
                        {playlist.name}
                      </span>
                      <span className="tabular-nums text-[11px] text-zinc-500">
                        {count} {count === 1 ? 'track' : 'tracks'}
                      </span>
                    </span>
                  </NavLink>
                );
              })}
            </div>
          )}

        </div>

          <div className="shrink-0 px-3 pb-3 pt-3">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  navigate('/settings');
                  closeMobile();
                }}
                title="Settings"
                className={`flex h-10 w-full items-center gap-3.5 rounded-xl px-3 text-sm transition-colors ${
                  !expanded ? 'justify-center px-2' : ''
                } ${
                  location.pathname.startsWith('/settings')
                    ? 'bg-[var(--c-surface-2,#1a1b1f)] font-semibold text-white'
                    : 'font-medium text-[var(--c-muted,#8b8f98)] hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Settings
                  className={`h-[18px] w-[18px] shrink-0 ${
                    location.pathname.startsWith('/settings') ? 'text-[var(--yimzo-accent)]' : 'text-zinc-400'
                  }`}
                />
                {expanded && 'Settings'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  closeMobile();
                }}
                title="Sign out"
                className={`flex h-10 w-full items-center gap-3.5 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-rose-400/[0.07] hover:text-rose-300 ${
                  !expanded ? 'justify-center px-2' : ''
                }`}
              >
                <LogOut className="h-[18px] w-[18px] shrink-0 text-zinc-500" />
                {expanded && (
                  <>
                    <span>Sign out</span>
                    <span className="ml-auto max-w-[110px] truncate text-xs text-zinc-500">
                      {user?.username || ''}
                    </span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed((value) => !value)}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="hidden h-10 w-full items-center gap-3.5 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-white/[0.04] hover:text-white xl:flex"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-[18px] w-[18px] shrink-0 text-zinc-500" />
                ) : (
                  <PanelLeftClose className="h-[18px] w-[18px] shrink-0 text-zinc-500" />
                )}
                {!sidebarCollapsed && 'Collapse sidebar'}
              </button>
            </div>
            {expanded && (
              <div className="mt-3 px-3 text-[11px] font-semibold tracking-wide text-zinc-500">
                Yimzo
              </div>
            )}
          </div>
      </div>
    );
  };

  const mobileMoreLinks = useMemo(
    () =>
      visibleNavigation.filter((item) =>
        [
          '/catalogue',
          '/playlists',
          '/songs',
          '/stats',
          '/monitor',
          '/podcasts',
          '/charts',
          '/similar',
          '/pipelines',
          '/maintenance',
        ].includes(item.to),
      ),
    [visibleNavigation],
  );

  return (
    <div
      data-yimzo-shell
      className="flex h-[100dvh] min-h-0 overflow-hidden bg-[var(--c-bg,#0b0c0e)] text-[var(--c-text,#ecedef)]"
      style={
        {
          '--yimzo-accent': '#F472B6',
          '--yimzo-accent-soft': 'rgba(244,114,182,.11)',
          '--yimzo-accent-border': 'rgba(244,114,182,.60)',
        } as CSSProperties
      }
    >
      <aside
        className={`hidden shrink-0 border-r border-solid border-[var(--c-line,#1c1d21)] bg-[var(--c-side,#0f1012)] transition-[width] duration-200 md:block ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[72px] xl:w-[248px]'
        }`}
      >
        {sidebar()}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-[100] md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={closeMobile}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <aside className="relative h-full w-[min(84vw,300px)] border-r border-solid border-white/10 bg-[var(--c-side,#0f1012)] shadow-2xl">
            {sidebar(true)}
          </aside>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* TopBar (matches Downtify components/shell/TopBar.vue + GlobalSearch.vue) */}
        <header className="sticky top-0 z-30 border-b border-solid border-[var(--c-line,#1c1d21)] bg-[var(--c-bg,#0b0c0e)] backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1680px] items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-10">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white md:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <NavLink to="/" className="shrink-0 md:hidden" aria-label="Yimzo home">
              <img src="/yimzo-icon-192.png" alt="" className="h-[30px] w-[30px] rounded-lg object-cover" />
            </NavLink>

            <div className="hidden items-center gap-1 md:flex">
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label="Go back"
                className="inline-flex size-8 items-center justify-center rounded-full text-zinc-500 transition hover:bg-white/[0.06] hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate(1)}
                aria-label="Go forward"
                className="inline-flex size-8 items-center justify-center rounded-full text-zinc-500 transition hover:bg-white/[0.06] hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <form
              role="search"
              onSubmit={submitGlobalSearch}
              className={`group relative flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-[12px] border border-solid bg-[var(--c-surface,#141518)] pl-3.5 pr-1.5 transition-colors focus-within:border-[var(--yimzo-accent)] md:max-w-xl ${
                isLinkInput
                  ? 'border-[var(--yimzo-accent-border)]'
                  : 'border-[var(--c-line-2,#1f2025)]'
              }`}
            >
              {isLinkInput ? (
                <Link2 className="size-[18px] shrink-0 text-[var(--yimzo-accent)]" />
              ) : (
                <Search className="size-[18px] shrink-0 text-[var(--c-faint,#5d616a)]" />
              )}
              <input
                ref={searchInputRef}
                value={globalSearch}
                onChange={(event) => { setGlobalSearch(event.target.value); setGlobalSearchError(''); }}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                aria-label="Search music or paste link"
                placeholder="Search songs, artists, albums, or paste link…"
                className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-[var(--c-text,#ecedef)] shadow-none outline-none ring-0 focus:border-0 focus:bg-transparent focus:shadow-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 placeholder:text-[var(--c-faint,#5d616a)] [&::-webkit-search-cancel-button]:hidden"
              />
              {globalSearch ? (
                <button
                  type="button"
                  onClick={() => {
                    setGlobalSearch('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="flex size-8 items-center justify-center rounded-[8px] text-[var(--c-faint,#5d616a)] hover:text-white"
                >
                  <X size={16} />
                </button>
              ) : (
                <kbd className="hidden rounded-md border border-solid border-[var(--c-line-3,#26272c)] px-1.5 py-0.5 font-sans text-[11px] text-[var(--c-faint,#5d616a)] lg:inline">
                  {isMac ? '⌘K' : 'Ctrl K'}
                </kbd>
              )}
              {isLinkInput && (
                <button
                  type="submit"
                  className="flex h-8 shrink-0 items-center gap-1 rounded-[8px] bg-[var(--yimzo-accent)] px-3 text-[13px] font-semibold text-[#180d14] hover:brightness-110"
                >
                  <ArrowUpRight size={14} strokeWidth={2.2} />
                  Open
                </button>
              )}
            </form>
            {globalSearchError && (
              <p role="alert" className="absolute left-4 right-4 top-[calc(100%-2px)] z-40 mx-auto mt-1 max-w-xl rounded-lg border border-rose-400/20 bg-[#171216] px-3 py-2 text-xs text-rose-200 shadow-xl md:left-[calc(50%-14rem)]">
                {globalSearchError}
              </p>
            )}

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                className="hidden size-10 items-center justify-center rounded-full text-zinc-500 transition hover:bg-white/[0.06] hover:text-white lg:inline-flex"
              >
                <Keyboard className="h-[18px] w-[18px]" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDownloadOverlayOpen((open) => !open)}
                  aria-expanded={downloadOverlayOpen}
                  aria-label="Open download panel"
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] px-3 text-xs font-semibold text-zinc-200 transition hover:border-[var(--yimzo-accent-border)] hover:bg-[var(--yimzo-accent-soft)]"
                >
                  <Download className="h-4 w-4 text-[var(--yimzo-accent)]" />
                  <span className="hidden sm:inline">Downloads</span>
                  {activeJobsCount > 0 && (
                    <span className="tabular-nums flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--yimzo-accent)] px-1 text-[10px] font-bold text-[#180d14]">
                      {activeJobsCount}
                    </span>
                  )}
                </button>

                {downloadOverlayOpen && (
                  <div className="absolute right-0 top-[calc(100%+12px)] z-50 w-[min(90vw,360px)] rounded-[16px] border border-solid border-white/10 bg-[#15171c] p-4 shadow-2xl shadow-black/40">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-bold text-white">Download queue</p>
                        <p className="mt-0.5 text-[11px] text-zinc-500">
                          Live server activity · refreshes every 5s
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDownloadOverlayOpen(false)}
                        aria-label="Close download panel"
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    {downloadError && (
                      <p role="alert" className="mt-3 rounded-lg bg-rose-400/10 px-3 py-2 text-[11px] text-rose-200">
                        {downloadError}
                      </p>
                    )}
                    {!downloadError && downloadJobs.length === 0 && (
                      <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-5 text-center">
                        <Download className="mx-auto h-5 w-5 text-[var(--yimzo-accent)]" />
                        <p className="mt-2 text-xs font-semibold text-zinc-200">
                          No download jobs found
                        </p>
                        <p className="mt-1 text-[11px] leading-5 text-zinc-500">
                          Jobs will appear here when the server receives a download.
                        </p>
                      </div>
                    )}
                    {downloadJobs.length > 0 && (
                      <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                        {downloadJobs.map((job) => {
                          const jobTitle =
                            job.job?.title || job.tracks?.[0]?.title || 'Music download';
                          const completed = Number(job.job?.completedTracks || 0);
                          const total = Number(job.job?.totalTracks || job.tracks?.length || 0);
                          const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
                          return (
                            <div
                              key={job.id}
                              className="rounded-xl border border-solid border-white/[0.07] bg-white/[0.025] px-3 py-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="truncate text-xs font-semibold text-zinc-200">
                                  {jobTitle}
                                </p>
                                <span className="shrink-0 text-[10px] capitalize text-zinc-500">
                                  {job.status || 'unknown'}
                                </span>
                              </div>
                              <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
                                <div
                                  className="h-full rounded-full bg-[var(--yimzo-accent)]"
                                  style={{ width: `${progress}%` }}
                                />
                              </div>
                              <p className="mt-1.5 text-[10px] text-zinc-500">
                                {completed}/{total} tracks completed
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDownloadOverlayOpen(false);
                        navigate('/download');
                      }}
                      className="mt-3 flex h-10 w-full items-center justify-center rounded-[10px] bg-[var(--yimzo-accent)] text-xs font-bold text-[#180d14] transition hover:brightness-110"
                    >
                      Open download manager
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {shortcutsOpen && (
          <div
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setShortcutsOpen(false);
            }}
          >
            <section className="w-full max-w-lg rounded-[18px] border border-solid border-white/10 bg-[#17191e] p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">Keyboard shortcuts</h2>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(false)}
                  aria-label="Close"
                  className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
                {(
                  [
                    [['Space'], 'Play / pause'],
                    [['→', '←'], 'Seek'],
                    [['↑', '↓'], 'Volume'],
                    [['M'], 'Mute'],
                    [['S'], 'Shuffle'],
                    [['R'], 'Repeat'],
                    [['L'], 'Lyrics'],
                    [['Q'], 'Queue'],
                    [[isMac ? '⌘' : 'Ctrl', 'K'], 'Search'],
                    [['Esc'], 'Close overlay'],
                    [['?'], 'Show shortcuts'],
                  ] as Array<[string[], string]>
                ).map(([keys, label]) => (
                  <li key={label} className="flex items-center justify-between gap-4 text-sm">
                    <span className="text-zinc-300">{label}</span>
                    <span className="flex gap-1">
                      {keys.map((key, idx) => (
                        <kbd
                          key={`${key}-${idx}`}
                          className="min-w-6 rounded-md border border-solid border-white/[0.12] bg-[#202126] px-1.5 py-0.5 text-center font-sans text-xs text-zinc-300"
                        >
                          {key}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}

        <main className="min-h-0 flex-1 overflow-y-auto pb-2">
          <div className="mx-auto min-h-full w-full max-w-[1680px] px-4 py-6 pb-5 sm:px-6 sm:py-8 lg:px-10">
            <Suspense
              fallback={
                <div
                  className="flex min-h-64 items-center justify-center text-sm text-zinc-400"
                  role="status"
                  aria-live="polite"
                >
                  Loading page...
                </div>
              }
            >
              <Outlet context={{ user }} />
            </Suspense>
          </div>
        </main>

        {/* MiniPlayer floating bar (Downtify AppShell.vue slot above mobile BottomNav) */}
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 shrink-0 md:bottom-0">
          <YimzoMiniPlayer />
        </div>

        {/* Mobile BottomNav (matches Downtify components/shell/BottomNav.vue) */}
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-solid border-[var(--c-line,#1c1d21)] bg-[var(--c-side,#0f1012)]/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur-xl md:hidden"
        >
          {[
            { label: 'Home', to: '/', icon: LayoutDashboard, end: true },
            { label: 'Search', to: '/search', icon: Search, end: false },
            { label: 'Library', to: '/library', icon: Library, end: false },
            { label: 'Downloads', to: '/queue', icon: Download, end: false },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `relative flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] transition ${
                    isActive
                      ? 'font-semibold text-white'
                      : 'font-medium text-[var(--c-faint,#5d616a)] hover:text-zinc-200'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`h-[21px] w-[21px] ${isActive ? 'text-[var(--yimzo-accent)]' : ''}`}
                    />
                    <span>{item.label}</span>
                    {item.to === '/queue' && activeJobsCount > 0 && (
                      <span className="tabular-nums absolute left-[calc(50%+6px)] top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--yimzo-accent)] px-1 text-[10px] font-bold text-[#180d14]">
                        {activeJobsCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMoreOpen(true)}
            aria-expanded={mobileMoreOpen}
            className="flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium text-[var(--c-faint,#5d616a)] hover:text-zinc-200"
          >
            <MoreHorizontal className="h-[21px] w-[21px]" />
            <span>More</span>
          </button>
        </nav>

        {/* Mobile More Sheet (matches Downtify BottomNav.vue sheet) */}
        {mobileMoreOpen && (
          <div className="fixed inset-0 z-[90] md:hidden">
            <button
              type="button"
              aria-label="Close more menu"
              onClick={closeMore}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <section
              role="dialog"
              aria-modal="true"
              aria-label="More navigation"
              className="absolute inset-x-0 bottom-0 rounded-t-[22px] border-t border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface,#141518)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-2xl"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--c-line-3,#26272c)]" />
              <div className="mb-2 flex items-center justify-between px-1">
                <p className="text-sm font-bold text-white">More</p>
                <button
                  type="button"
                  onClick={closeMore}
                  aria-label="Close more menu"
                  className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[60vh] overflow-y-auto">
                {mobileMoreLinks.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={closeMore}
                      className="flex h-14 items-center gap-4 rounded-[10px] px-2 text-[15px] font-medium text-[var(--c-text,#ecedef)] hover:bg-white/[0.05]"
                    >
                      <span className="flex size-9 items-center justify-center rounded-[10px] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text-3,#b5b8bf)]">
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <span className="flex-1 truncate">{item.label}</span>
                      <ChevronRight className="ml-auto h-[18px] w-[18px] text-[var(--c-faint,#5d616a)]" />
                    </NavLink>
                  );
                })}
                {user?.role === 'admin' && (
                  <NavLink
                    to="/users"
                    onClick={closeMore}
                    className="flex h-14 items-center gap-4 rounded-[10px] px-2 text-[15px] font-medium text-[var(--c-text,#ecedef)] hover:bg-white/[0.05]"
                  >
                    <span className="flex size-9 items-center justify-center rounded-[10px] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text-3,#b5b8bf)]">
                      <Users className="h-[18px] w-[18px]" />
                    </span>
                    <span className="flex-1 truncate">Users</span>
                    <ChevronRight className="ml-auto h-[18px] w-[18px] text-[var(--c-faint,#5d616a)]" />
                  </NavLink>
                )}
                <button
                  type="button"
                  onClick={() => {
                    closeMore();
                    navigate('/settings');
                  }}
                  className="flex h-14 w-full items-center gap-4 rounded-[10px] px-2 text-left text-[15px] font-medium text-[var(--c-text,#ecedef)] hover:bg-white/[0.05]"
                >
                  <span className="flex size-9 items-center justify-center rounded-[10px] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text-3,#b5b8bf)]">
                    <Settings className="h-[18px] w-[18px]" />
                  </span>
                  <span className="flex-1 truncate">Settings</span>
                  <ChevronRight className="ml-auto h-[18px] w-[18px] text-[var(--c-faint,#5d616a)]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMore();
                    onLogout();
                  }}
                  className="flex h-14 w-full items-center gap-4 rounded-[10px] px-2 text-left text-[15px] font-medium text-[var(--c-text,#ecedef)] hover:bg-rose-400/[0.07]"
                >
                  <span className="flex size-9 items-center justify-center rounded-[10px] bg-[var(--c-surface-2,#1a1b1f)] text-rose-400">
                    <LogOut className="h-[18px] w-[18px]" />
                  </span>
                  <span>Sign out</span>
                  <span className="ml-auto truncate text-[13px] text-[var(--c-faint,#5d616a)]">
                    {user?.username || ''}
                  </span>
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
