import { Suspense, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Activity, AudioLines, ChartNoAxesCombined, Mic2, ChartNoAxesColumn, WandSparkles, Gauge, ChevronLeft, ChevronRight, Download, LayoutDashboard, Library, ListMusic, LogOut, Menu, MoreHorizontal, Music2, Search, Settings, Keyboard, Smartphone, Users, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import YimzoMiniPlayer from './YimzoMiniPlayer';

interface InstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>; }
type Props = { user: { username?: string; role?: string } | null; onLogout: () => void; installPromptEvent: InstallPromptEvent | null; onInstall: () => void; };
type QueueJob = { id: string; status?: string; tracks?: Array<{ title?: string; artist?: string; status?: string; progress?: number }>; job?: { title?: string; totalTracks?: number; completedTracks?: number }; errorMessage?: string };
const navigation = [
  { label: 'Home', to: '/', icon: LayoutDashboard, end: true },
  { label: 'Discover', to: '/catalogue', icon: Library, end: false },
  { label: 'Search', to: '/search', icon: Search, end: false },
  { label: 'Library', to: '/library', icon: Library, end: false },
  { label: 'Songs', to: '/songs', icon: Music2, end: false },
  { label: 'Playlists', to: '/playlists', icon: ListMusic, end: false },
  { label: 'Downloads', to: '/queue', icon: Download, end: false },
  { label: 'Monitor', to: '/monitor', icon: Activity, end: false },
  { label: 'Podcasts', to: '/podcasts', icon: Mic2, end: false },
  { label: 'Charts', to: '/charts', icon: ChartNoAxesCombined, end: false },
  { label: 'Statistics', to: '/stats', icon: ChartNoAxesColumn, end: false },
  { label: 'Similar', to: '/similar', icon: WandSparkles, end: false },
  { label: 'Maintenance', to: '/maintenance', icon: Gauge, end: false },
  { label: 'Audio Studio', to: '/pipelines', icon: AudioLines, end: false },
];
export default function YimzoShell({ user, onLogout, installPromptEvent, onInstall }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('yimzo_sidebar_collapsed') === 'true'; } catch { return false; }
  });
  const [downloadOverlayOpen, setDownloadOverlayOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [downloadJobs, setDownloadJobs] = useState<QueueJob[]>([]);
  const [downloadError, setDownloadError] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const closeMobile = () => setMobileOpen(false);
  const closeMore = () => setMobileMoreOpen(false);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName || '')) return;
      setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => {
    try { window.localStorage.setItem('yimzo_sidebar_collapsed', String(sidebarCollapsed)); } catch { /* Storage may be unavailable in private browsing. */ }
  }, [sidebarCollapsed]);
  useEffect(() => {
    if (!downloadOverlayOpen) return;
    let active = true;
    const load = async () => {
      try {
        const response = await fetch('/api/downloader/jobs', { credentials: 'include', headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('Download queue is currently unavailable.');
        const payload = await response.json();
        if (active) { setDownloadJobs(Array.isArray(payload?.jobs) ? payload.jobs.slice(0, 6) : []); setDownloadError(''); }
      } catch (error) { if (active) setDownloadError(error instanceof Error ? error.message : 'Unable to load download jobs.'); }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [downloadOverlayOpen]);
  const submitGlobalSearch = (event: FormEvent) => {
    event.preventDefault();
    const value = globalSearch.trim();
    navigate(value ? '/search/' + encodeURIComponent(value) : '/search');
  };
  const sidebar = (mobile = false) => (
    <div className="flex h-full min-h-0 flex-col">
      <div className={'flex h-[72px] shrink-0 items-center gap-2.5 ' + (sidebarCollapsed && !mobile ? 'justify-center px-2' : 'px-4')}>
        <NavLink to="/" onClick={closeMobile} title="Yimzo home" className="flex min-w-0 items-center gap-2.5">
          <img src="/yimzo-icon-192.png" alt="Yimzo" className="h-7 w-7 shrink-0 rounded-lg object-cover" />
          {(!sidebarCollapsed || mobile) && <span className="truncate text-[19px] font-bold tracking-tight text-white">Yimzo</span>}
        </NavLink>
        {mobile && <button type="button" onClick={closeMobile} className="ml-auto rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white" aria-label="Close menu"><X className="h-5 w-5" /></button>}
      </div>
      <nav aria-label="Main navigation" className={'flex-1 space-y-0.5 overflow-y-auto py-3 ' + (sidebarCollapsed && !mobile ? 'px-2' : 'px-3')}>
        {navigation.filter((item) => item.to !== '/maintenance' || user?.role === 'admin').map((item) => {
          const Icon = item.icon;
          return <NavLink key={item.to} to={item.to} end={item.end} onClick={closeMobile}
            title={sidebarCollapsed && !mobile ? item.label : undefined}
            className={({ isActive }) => 'group relative flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ' + (sidebarCollapsed && !mobile ? 'justify-center px-2 ' : '') + (isActive ? 'bg-white/[0.075] text-white' : 'text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100')}>
            <Icon className={'h-[18px] w-[18px] shrink-0 ' + (location.pathname === item.to || (item.to !== '/' && location.pathname.startsWith(item.to)) ? 'text-[var(--yimzo-accent)]' : '')} />
            {(!sidebarCollapsed || mobile) && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
          </NavLink>;
        })}
        {user?.role === 'admin' && <NavLink to="/users" onClick={closeMobile}
          title={sidebarCollapsed && !mobile ? 'Users' : undefined}
          className={({ isActive }) => 'flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ' + (sidebarCollapsed && !mobile ? 'justify-center px-2 ' : '') + (isActive ? 'bg-white/[0.075] text-white' : 'text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100')}>
          <Users className="h-[18px] w-[18px] shrink-0" />{(!sidebarCollapsed || mobile) && 'Users'}
        </NavLink>}
      </nav>
      <div className="shrink-0 space-y-1 border-t border-white/[0.07] p-3">
        {installPromptEvent && <button type="button" onClick={onInstall} title="Install Yimzo" className={'mb-2 flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-white ' + (sidebarCollapsed && !mobile ? 'justify-center px-2' : '')}><Smartphone className="h-[18px] w-[18px]" />{(!sidebarCollapsed || mobile) && 'Install app'}</button>}
        <button type="button" onClick={() => { navigate('/settings'); closeMobile(); }} title="Settings" className={'flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm transition-colors ' + (sidebarCollapsed && !mobile ? 'justify-center px-2' : '') + (location.pathname.startsWith('/settings') ? ' bg-white/[0.075] font-semibold text-white' : ' font-medium text-zinc-400 hover:bg-white/[0.05] hover:text-white')}>
          <Settings className={'h-[18px] w-[18px] ' + (location.pathname.startsWith('/settings') ? 'text-[var(--yimzo-accent)]' : '')} />{(!sidebarCollapsed || mobile) && 'Settings'}
        </button>
        <button type="button" onClick={onLogout} title="Sign out" className={'flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-500 transition hover:bg-rose-400/[0.07] hover:text-rose-300 ' + (sidebarCollapsed && !mobile ? 'justify-center px-2' : '')}>
          <LogOut className="h-[18px] w-[18px]" />{(!sidebarCollapsed || mobile) && <><span>Sign out</span><span className="ml-auto max-w-[120px] truncate text-xs text-zinc-600">{user?.username || ''}</span></>}
        </button>
        <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="hidden h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-500 transition hover:bg-white/[0.05] hover:text-white xl:flex">
          {sidebarCollapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}{!sidebarCollapsed && 'Collapse sidebar'}
        </button>
      </div>
    </div>
  );
  return (
    <div data-yimzo-shell className="flex h-[100dvh] min-h-0 overflow-hidden bg-[#0b0c0e] text-zinc-100" style={{ '--yimzo-accent': '#F472B6', '--yimzo-accent-soft': 'rgba(244,114,182,.11)', '--yimzo-accent-border': 'rgba(244,114,182,.25)' } as CSSProperties}>
      <aside className={'hidden shrink-0 border-r border-white/[0.07] bg-[#0f1012] transition-[width] duration-200 md:block ' + (sidebarCollapsed ? 'w-[72px]' : 'w-[72px] xl:w-[248px]')}>{sidebar()}</aside>
      {mobileOpen && <div className="fixed inset-0 z-[100] md:hidden"><button type="button" aria-label="Close navigation" onClick={closeMobile} className="absolute inset-0 bg-black/70 backdrop-blur-sm" /><aside className="relative h-full w-[min(84vw,300px)] border-r border-white/10 bg-[#0f1012] shadow-2xl">{sidebar(true)}</aside></div>}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#0b0c0e]/85 px-4 backdrop-blur-xl sm:gap-3 sm:px-6 md:h-[72px] lg:px-10">
          <button type="button" onClick={() => navigate(-1)} aria-label="Go back" className="hidden rounded-lg p-2 text-zinc-500 transition hover:bg-white/[0.06] hover:text-white sm:inline-flex"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => navigate(1)} aria-label="Go forward" className="hidden rounded-lg p-2 text-zinc-500 transition hover:bg-white/[0.06] hover:text-white sm:inline-flex"><ChevronRight className="h-4 w-4" /></button>
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white md:hidden" aria-label="Open navigation"><Menu className="h-5 w-5" /></button>
          <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="hidden rounded-lg p-2 text-zinc-500 transition hover:bg-white/[0.06] hover:text-white md:inline-flex">{sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}</button>
          <NavLink to="/" className="mr-1 md:hidden" aria-label="Yimzo home"><img src="/yimzo-icon-192.png" alt="" className="h-[30px] w-[30px] rounded-lg object-cover" /></NavLink>
          <form onSubmit={submitGlobalSearch} className="relative ml-auto flex min-w-0 flex-1 items-center sm:ml-4 sm:max-w-[420px]">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
            <input value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} aria-label="Search music catalogue" placeholder="Search songs, artists, albums…" className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.035] pl-9 pr-3 text-xs text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-[var(--yimzo-accent-border)] focus:bg-white/[0.055]" />
          </form>
          <button type="button" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts" className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] text-zinc-500 transition hover:bg-white/[0.05] hover:text-white lg:inline-flex"><Keyboard className="h-4 w-4"/></button>
          <div className="relative">
            <button type="button" onClick={() => setDownloadOverlayOpen((open) => !open)} aria-expanded={downloadOverlayOpen} aria-label="Open download panel" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 transition hover:border-[var(--yimzo-accent-border)] hover:bg-[var(--yimzo-accent-soft)]">
              <Download className="h-4 w-4 text-[var(--yimzo-accent)]" /><span className="hidden sm:inline">Downloads</span>
              {downloadJobs.some((job) => ['queued', 'processing', 'downloading'].includes(String(job.status))) && <i className="h-1.5 w-1.5 rounded-full bg-pink-300" />}
            </button>
            {downloadOverlayOpen && <div className="absolute right-0 top-[calc(100%+12px)] z-50 w-[min(90vw,360px)] rounded-2xl border border-white/10 bg-[#15171c] p-4 shadow-2xl shadow-black/40">
              <div className="flex items-center justify-between"><div><p className="text-sm font-bold text-white">Download queue</p><p className="mt-1 text-[11px] text-zinc-500">Live server activity · refreshes every 5 seconds</p></div><button type="button" onClick={() => setDownloadOverlayOpen(false)} aria-label="Close download panel" className="rounded-lg p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4" /></button></div>
              {downloadError && <p role="alert" className="mt-3 rounded-lg bg-rose-400/10 px-3 py-2 text-[11px] text-rose-200">{downloadError}</p>}
              {!downloadError && downloadJobs.length === 0 && <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-5 text-center"><Download className="mx-auto h-5 w-5 text-[var(--yimzo-accent)]" /><p className="mt-2 text-xs font-semibold text-zinc-200">No download jobs found</p><p className="mt-1 text-[11px] leading-5 text-zinc-500">Jobs will appear here when the server receives a download.</p></div>}
              {downloadJobs.length > 0 && <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">{downloadJobs.map((job) => {
                const jobTitle = job.job?.title || job.tracks?.[0]?.title || 'Music download';
                const completed = Number(job.job?.completedTracks || 0);
                const total = Number(job.job?.totalTracks || job.tracks?.length || 0);
                const progress = total > 0 ? Math.round(completed / total * 100) : 0;
                return <div key={job.id} className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5"><div className="flex items-center justify-between gap-2"><p className="truncate text-xs font-semibold text-zinc-200">{jobTitle}</p><span className="shrink-0 text-[10px] capitalize text-zinc-500">{job.status || 'unknown'}</span></div><div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[var(--yimzo-accent)]" style={{ width: progress + '%' }} /></div><p className="mt-1.5 text-[10px] text-zinc-500">{completed}/{total} tracks completed</p></div>;
              })}</div>}
              <button type="button" onClick={() => { setDownloadOverlayOpen(false); navigate('/download'); }} className="mt-3 flex h-10 w-full items-center justify-center rounded-xl bg-[var(--yimzo-accent)] text-xs font-bold text-[#180d14] transition hover:brightness-110">Open download manager</button>
            </div>}
          </div>
        </header>
        {shortcutsOpen && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onMouseDown={(event) => { if (event.target === event.currentTarget) setShortcutsOpen(false); }}><section className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#17191e] p-6 shadow-2xl"><div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold text-white">Keyboard shortcuts</h2><button type="button" onClick={() => setShortcutsOpen(false)} aria-label="Close" className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4"/></button></div><ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">{[
          [['Space'], 'Play / pause'],
          [['→', '←'], 'Seek'],
          [['Shift', '→'], 'Next track'],
          [['Shift', '←'], 'Previous track'],
          [['↑', '↓'], 'Volume'],
          [['M'], 'Mute'],
          [['S'], 'Shuffle'],
          [['R'], 'Repeat'],
          [['L'], 'Lyrics'],
          [['Q'], 'Queue'],
          [['E'], 'Equalizer'],
          [['Ctrl', 'K'], 'Search'],
          [['Ctrl', 'F'], 'Find in playlist'],
          [['G', 'L'], 'Go to Library'],
          [['G', 'D'], 'Go to Queue'],
          [['Esc'], 'Close now playing'],
          [['?'], 'Show all shortcuts'],
        ].map(([keys, label]: [string | string[], string])=><li key={label} className="flex items-center justify-between gap-4 text-sm"><span className="text-zinc-300">{label}</span><span className="flex gap-1">{(Array.isArray(keys) ? keys : [keys]).map((key, idx)=><kbd key={`${key}-${idx}`} className="min-w-6 rounded-md border border-white/[0.12] bg-[#202126] px-1.5 py-0.5 text-center font-sans text-xs text-zinc-300">{key}</kbd>)}</span></li>)}</ul></section></div>}
        <main className="min-h-0 flex-1 overflow-y-auto pb-2"><div className="mx-auto min-h-full w-full max-w-[1680px] px-4 py-6 pb-5 sm:px-6 sm:py-8 lg:px-10"><Suspense fallback={<div className="flex min-h-64 items-center justify-center text-sm text-zinc-400" role="status" aria-live="polite">Loading page...</div>}><Outlet context={{ user }} /></Suspense></div></main>
        <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-40 shrink-0 md:bottom-0"><YimzoMiniPlayer /></div>
        <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-white/[0.08] bg-[#101115]/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur-xl md:hidden">
          {navigation.filter((item) => ['/','/catalogue','/library','/queue'].includes(item.to)).map((item) => { const Icon = item.icon; return <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => 'flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-semibold transition ' + (isActive ? 'text-[var(--yimzo-accent)]' : 'text-zinc-500 hover:text-zinc-200')}><Icon className="h-[19px] w-[19px]" /><span>{item.label === 'Overview' ? 'Home' : item.label}</span></NavLink>; })}
          <button type="button" onClick={() => setMobileMoreOpen(true)} aria-expanded={mobileMoreOpen} className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-semibold text-zinc-500 hover:text-zinc-200"><MoreHorizontal className="h-[19px] w-[19px]" /><span>More</span></button>
        </nav>
        {mobileMoreOpen && <div className="fixed inset-0 z-[90] md:hidden">
          <button type="button" aria-label="Close more menu" onClick={closeMore} className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <section className="absolute inset-x-0 bottom-0 rounded-t-[22px] border-t border-white/10 bg-[#15171c] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
            <div className="mb-3 flex items-center justify-between"><p className="text-sm font-bold text-white">More</p><button type="button" onClick={closeMore} aria-label="Close more menu" className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]"><X className="h-4 w-4" /></button></div>
            <div className="max-h-[60vh] overflow-y-auto">
              {navigation.filter((item) => ['/search','/songs','/playlists','/monitor','/podcasts','/charts','/stats','/similar','/pipelines'].includes(item.to) || (item.to === '/maintenance' && user?.role === 'admin')).map((item) => { const Icon = item.icon; return <NavLink key={item.to} to={item.to} onClick={closeMore} className="flex h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"><Icon className="h-4 w-4 text-zinc-500" />{item.label}<ChevronRight className="ml-auto h-4 w-4 text-zinc-600" /></NavLink>; })}
              {user?.role === 'admin' && <NavLink to="/users" onClick={closeMore} className="flex h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"><Users className="h-4 w-4 text-zinc-500" />Users<ChevronRight className="ml-auto h-4 w-4 text-zinc-600" /></NavLink>}
              <button type="button" onClick={() => { closeMore(); navigate('/settings'); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"><Settings className="h-4 w-4 text-zinc-500" />Settings<ChevronRight className="ml-auto h-4 w-4 text-zinc-600" /></button>
              <button type="button" onClick={() => { closeMore(); onLogout(); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-400 hover:bg-rose-400/[0.07] hover:text-rose-300"><LogOut className="h-4 w-4" />Sign out</button>
            </div>
          </section>
        </div>}
      </div>
    </div>
  );
}
