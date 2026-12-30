import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ChartColumn,
  Download,
  Gauge,
  Home,
  Library,
  Mic2,
  Radar,
  Search,
  Settings,
  Sparkles,
  TrendingUp,
  WandSparkles,
  X,
} from 'lucide-react';

type NativeShellProps = {
  isAdmin?: boolean;
  appName?: string;
  onSignOut?: () => void;
};

const NAV_ITEMS = [
  { label: 'Home', path: '/', icon: Home, match: (path: string) => path === '/' },
  {
    label: 'Search',
    path: '/search',
    icon: Search,
    match: (path: string) => path.startsWith('/search') || path.startsWith('/link'),
  },
  {
    label: 'Library',
    path: '/library',
    icon: Library,
    match: (path: string) => path.startsWith('/library'),
  },
  {
    label: 'Queue',
    path: '/queue',
    icon: Download,
    match: (path: string) => path.startsWith('/queue') || path === '/download',
  },
  {
    label: 'Maintenance',
    path: '/maintenance',
    icon: Gauge,
    admin: true,
    match: (path: string) => path.startsWith('/maintenance'),
  },
  {
    label: 'Discover',
    path: '/discover',
    icon: Sparkles,
    match: (path: string) => path.startsWith('/discover'),
  },
  {
    label: 'Stats',
    path: '/stats',
    icon: ChartColumn,
    match: (path: string) => path.startsWith('/stats'),
  },
  {
    label: 'Monitor',
    path: '/monitor',
    icon: Radar,
    admin: true,
    match: (path: string) => path.startsWith('/monitor'),
  },
  {
    label: 'Podcasts',
    path: '/podcasts',
    icon: Mic2,
    match: (path: string) => path.startsWith('/podcasts'),
  },
  {
    label: 'Charts',
    path: '/charts',
    icon: TrendingUp,
    match: (path: string) => path.startsWith('/charts'),
  },
  {
    label: 'Similar',
    path: '/similar',
    icon: WandSparkles,
    match: (path: string) => path.startsWith('/similar'),
  },
] as const;

const MOBILE_ITEMS = NAV_ITEMS.filter((item) =>
  ['Home', 'Search', 'Library', 'Queue', 'Discover'].includes(item.label),
);

function searchDestination(value: string): string | null {
  const term = value.trim();
  if (!term) return null;
  if (/^https?:\/\//i.test(term)) return `/link?url=${encodeURIComponent(term)}`;
  return `/search/${encodeURIComponent(term)}`;
}

/**
 * Native React shell for the Downtify route set. It deliberately owns only
 * navigation and global search; page data, auth, playback and job state are
 * supplied by their domain modules rather than simulated in the shell.
 */
export function DowntifyNativeShell({
  isAdmin = false,
  appName = 'Yimzo',
  onSignOut,
}: NativeShellProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchText, setSearchText] = useState('');

  const visibleItems = useMemo(
    () => NAV_ITEMS.filter((item) => !('admin' in item && item.admin) || isAdmin),
    [isAdmin],
  );

  useEffect(() => {
    if (location.pathname.startsWith('/search/')) {
      setSearchText(decodeURIComponent(location.pathname.slice('/search/'.length)));
    } else if (location.pathname === '/link') {
      setSearchText(new URLSearchParams(location.search).get('url') ?? '');
    } else if (!location.pathname.startsWith('/link/top-songs')) {
      setSearchText('');
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const destination = searchDestination(searchText);
    if (destination) navigate(destination);
    searchRef.current?.blur();
  };

  const active = (item: (typeof NAV_ITEMS)[number]) => item.match(location.pathname);

  return (
    <div className="flex min-h-dvh bg-[#0b0c0e] text-[#ecedef]">
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-[#1c1d21] bg-[#0f1012] px-4 pb-5 md:flex">
        <div className="flex h-[73px] shrink-0 items-center border-b border-[#1c1d21] px-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 text-left"
            aria-label={`${appName} home`}
          >
            <span className="flex size-7 items-center justify-center rounded-lg bg-[#F472B6] text-sm font-black text-[#180d14]">
              Y
            </span>
            <span className="text-[19px] font-bold tracking-tight">{appName}</span>
          </button>
        </div>

        <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto py-5">
          <div className="flex flex-col gap-1">
            {visibleItems.map((item) => {
              const Icon = item.icon;
              const selected = active(item);
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-current={selected ? 'page' : undefined}
                  className={`flex h-10 items-center gap-3 rounded-[10px] px-3 text-left text-sm transition-colors ${
                    selected
                      ? 'bg-[#1a1b1f] font-semibold text-[#ecedef]'
                      : 'font-medium text-[#8b8f98] hover:bg-[#1a1b1f]/70 hover:text-[#ecedef]'
                  }`}
                >
                  <Icon size={18} className={selected ? 'text-[#F472B6]' : ''} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="flex shrink-0 flex-col gap-1 border-t border-[#1c1d21] pt-4">
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-current={location.pathname.startsWith('/settings') ? 'page' : undefined}
            className={`flex h-10 items-center gap-3 rounded-[10px] px-3 text-left text-sm transition-colors ${
              location.pathname.startsWith('/settings')
                ? 'bg-[#1a1b1f] font-semibold text-[#ecedef]'
                : 'font-medium text-[#8b8f98] hover:bg-[#1a1b1f]/70 hover:text-[#ecedef]'
            }`}
          >
            <Settings size={18} />
            <span>Settings</span>
          </button>
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="flex h-10 items-center gap-3 rounded-[10px] px-3 text-left text-sm font-medium text-[#8b8f98] hover:bg-[#1a1b1f]/70 hover:text-[#ecedef]"
            >
              <span aria-hidden="true">↪</span>
              <span>Sign out</span>
            </button>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[#1c1d21] bg-[#0b0c0e]/90 px-4 backdrop-blur-xl sm:px-6 md:h-[72px] lg:px-10">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="hidden size-9 items-center justify-center rounded-lg text-[#8b8f98] hover:bg-[#1a1b1f] hover:text-[#ecedef] md:flex"
            aria-label="Back"
          >
            <ArrowLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => navigate(1)}
            className="hidden size-9 items-center justify-center rounded-lg text-[#8b8f98] hover:bg-[#1a1b1f] hover:text-[#ecedef] md:flex"
            aria-label="Forward"
          >
            <ArrowRight size={18} />
          </button>
          <form
            role="search"
            onSubmit={submitSearch}
            className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-[#26272c] bg-[#141518] px-3.5 transition-colors focus-within:border-[#F472B6] md:max-w-xl"
          >
            <Search size={18} className="shrink-0 text-[#5d616a]" />
            <input
              ref={searchRef}
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search songs, albums, artists or paste a link"
              aria-label="Search songs, albums, artists or paste a link"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#ecedef] outline-none placeholder:text-[#5d616a]"
            />
            {searchText ? (
              <button
                type="button"
                onClick={() => {
                  setSearchText('');
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="flex size-8 items-center justify-center rounded-lg text-[#5d616a] hover:text-[#ecedef]"
              >
                <X size={16} />
              </button>
            ) : (
              <span className="hidden rounded-md border border-[#26272c] px-1.5 py-0.5 text-[11px] text-[#5d616a] lg:inline">
                Ctrl K
              </span>
            )}
          </form>
        </header>

        <main className="min-w-0 flex-1 pb-24 md:pb-8">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#1c1d21] bg-[#0f1012]/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        {MOBILE_ITEMS.map((item) => {
          const Icon = item.icon;
          const selected = active(item);
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => navigate(item.path)}
              aria-current={selected ? 'page' : undefined}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 text-[10px] font-medium ${
                selected ? 'text-[#F472B6]' : 'text-[#8b8f98]'
              }`}
            >
              <Icon size={19} />
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default DowntifyNativeShell;
