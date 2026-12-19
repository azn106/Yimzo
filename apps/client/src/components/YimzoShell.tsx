import { Suspense, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AudioLines, ChartNoAxesCombined, ChevronLeft, ChevronRight, Download, LayoutDashboard, Library, LogOut, Menu, MoreHorizontal, Search, Settings, Smartphone, Users, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import YimzoMiniPlayer from './YimzoMiniPlayer';

interface InstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>; }
type Props = { user: { username?: string; role?: string } | null; onLogout: () => void; installPromptEvent: InstallPromptEvent | null; onInstall: () => void; };
type QueueJob = { id: string; status?: string; tracks?: Array<{ title?: string; artist?: string; status?: string; progress?: number }>; job?: { title?: string; totalTracks?: number; completedTracks?: number }; errorMessage?: string };
const navigation = [
  { label: 'Overview', description: 'Platform health and activity', to: '/', icon: LayoutDashboard, end: true },
  { label: 'Discover', description: 'Find artists, albums and playlists', to: '/catalogue', icon: Library, end: false },
  { label: 'Library', description: 'Your music collection', to: '/library', icon: Library, end: false },
  { label: 'Charts', description: 'Trending tracks, albums, artists and playlists', to: '/charts', icon: ChartNoAxesCombined, end: false },
  { label: 'Downloads', description: 'Import and download music', to: '/download', icon: Download, end: false },
  { label: 'Audio Studio', description: 'Stems and processing jobs', to: '/pipelines', icon: AudioLines, end: false },
];
function pageTitle(pathname: string) {
  if (pathname.startsWith('/catalogue')) return 'Discover';
  if (pathname.startsWith('/charts')) return 'Charts';
  if (pathname.startsWith('/library')) return 'Library management';
  if (pathname.startsWith('/download')) return 'Downloads';
  if (pathname.startsWith('/pipelines')) return 'Audio Studio';
  if (pathname.startsWith('/users')) return 'Users';
  if (pathname.startsWith('/settings')) return 'Settings';
  return 'Overview';
}
export default function YimzoShell({ user, onLogout, installPromptEvent, onInstall }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('yimzo_sidebar_collapsed') === 'true'; } catch { return false; }
  });
  const [downloadOverlayOpen, setDownloadOverlayOpen] = useState(false);
  const [downloadJobs, setDownloadJobs] = useState<QueueJob[]>([]);
  const [downloadError, setDownloadError] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const title = pageTitle(location.pathname);
  const closeMobile = () => setMobileOpen(false);
  const closeMore = () => setMobileMoreOpen(false);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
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
    navigate(value ? '/catalogue?search=' + encodeURIComponent(value) : '/catalogue');
  };
  const sidebar = (mobile = false) => (
    <div className="flex h-full min-h-0 flex-col">
      <div className={'flex h-[76px] shrink-0 items-center gap-3 border-b border-white/[0.07] ' + (sidebarCollapsed && !mobile ? 'justify-center px-2' : 'px-5')}>
        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]"><img src="/yimzo-icon-192.png" alt="Yimzo" className="h-full w-full object-cover" /></div>
        {(!sidebarCollapsed || mobile) && <div className="min-w-0"><div className="text-[17px] font-bold tracking-tight text-white">Yimzo</div><div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Audio platform</div></div>}
        {mobile && <button type="button" onClick={closeMobile} className="ml-auto rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white" aria-label="Close menu"><X className="h-5 w-5" /></button>}
      </div>
      <nav aria-label="Main navigation" className={'flex-1 space-y-1 overflow-y-auto py-6 ' + (sidebarCollapsed && !mobile ? 'px-2' : 'px-3')}>
        {(!sidebarCollapsed || mobile) && <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-600">Workspace</p>}
        {navigation.map((item) => {
          const Icon = item.icon;
          return <NavLink key={item.to} to={item.to} end={item.end} onClick={closeMobile} title={sidebarCollapsed && !mobile ? item.label : undefined}
            className={({ isActive }) => 'group flex min-h-11 items-center gap-3 rounded-xl transition-colors duration-150 ' + (sidebarCollapsed && !mobile ? 'justify-center px-2 ' : 'px-3 ') + (isActive ? 'bg-[var(--yimzo-accent-soft)] text-white ring-1 ring-inset ring-[var(--yimzo-accent-border)]' : 'text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100')}
            style={({ isActive }) => isActive ? { color: 'var(--yimzo-accent)' } : undefined}>
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {(!sidebarCollapsed || mobile) && <><span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{item.label}</span><span className="mt-0.5 block truncate text-[10px] text-zinc-600 group-hover:text-zinc-500">{item.description}</span></span><ChevronRight className="h-3.5 w-3.5 text-zinc-700 opacity-0 transition group-hover:opacity-100" /></>}
          </NavLink>;
        })}
        {user?.role === 'admin' && <>
          {(!sidebarCollapsed || mobile) && <p className="px-3 pb-2 pt-7 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-600">Administration</p>}
          <NavLink to="/users" onClick={closeMobile} title={sidebarCollapsed && !mobile ? 'Users' : undefined}
            className={({ isActive }) => 'flex min-h-11 items-center gap-3 rounded-xl text-[13px] font-semibold transition-colors ' + (sidebarCollapsed && !mobile ? 'justify-center px-2 ' : 'px-3 ') + (isActive ? 'bg-[var(--yimzo-accent-soft)] text-white' : 'text-zinc-400 hover:bg-white/[0.045] hover:text-white')}
            style={({ isActive }) => isActive ? { color: 'var(--yimzo-accent)' } : undefined}>
            <Users className="h-[18px] w-[18px] shrink-0" />{(!sidebarCollapsed || mobile) && 'Users'}
          </NavLink>
        </>}
      </nav>
      <div className={'shrink-0 border-t border-white/[0.07] p-3 ' + (sidebarCollapsed && !mobile ? 'space-y-2' : '')}>
        {!mobile && <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className={'mb-2 flex w-full items-center gap-3 rounded-xl px-2 py-2 text-xs font-medium text-zinc-500 transition hover:bg-white/[0.05] hover:text-white ' + (sidebarCollapsed ? 'justify-center' : '')}>{sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}{!sidebarCollapsed && 'Collapse sidebar'}</button>}
        {installPromptEvent && <button type="button" onClick={onInstall} title="Install Yimzo" className={'mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-white/[0.08] ' + (sidebarCollapsed && !mobile ? 'px-1' : '')}><Smartphone className="h-4 w-4" />{(!sidebarCollapsed || mobile) && 'Install Yimzo'}</button>}
        <button type="button" onClick={() => { navigate('/settings'); closeMobile(); }} title="Account settings" className={'flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-white/[0.05] ' + (sidebarCollapsed && !mobile ? 'justify-center' : '')}>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-xs font-bold text-zinc-200">{(user?.username?.[0] || 'U').toUpperCase()}</div>
          {(!sidebarCollapsed || mobile) && <><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-zinc-200">{user?.username || 'Signed in'}</span><span className="mt-0.5 block text-[10px] capitalize text-zinc-500">{user?.role || 'User'} · Settings</span></span><Settings className="h-4 w-4 text-zinc-500" /></>}
        </button>
        <button type="button" onClick={onLogout} title="Sign out" className={'mt-1 flex w-full items-center gap-3 rounded-xl px-2 py-2 text-xs font-medium text-zinc-500 transition hover:bg-rose-400/[0.07] hover:text-rose-300 ' + (sidebarCollapsed && !mobile ? 'justify-center' : '')}><LogOut className="h-4 w-4" />{(!sidebarCollapsed || mobile) && 'Sign out'}</button>
      </div>
    </div>
  );
  return (
    <div data-yimzo-shell className="flex h-[100dvh] min-h-0 overflow-hidden bg-[#0b0c0e] text-zinc-100" style={{ '--yimzo-accent': '#F472B6', '--yimzo-accent-soft': 'rgba(244,114,182,.11)', '--yimzo-accent-border': 'rgba(244,114,182,.25)' } as CSSProperties}>
      <aside className={'hidden shrink-0 border-r border-white/[0.07] bg-[#0f1012] transition-[width] duration-200 md:block ' + (sidebarCollapsed ? 'w-[76px]' : 'w-[248px]')}>{sidebar()}</aside>
      {mobileOpen && <div className="fixed inset-0 z-[100] md:hidden"><button type="button" aria-label="Close navigation" onClick={closeMobile} className="absolute inset-0 bg-black/70 backdrop-blur-sm" /><aside className="relative h-full w-[min(84vw,300px)] border-r border-white/10 bg-[#0f1012] shadow-2xl">{sidebar(true)}</aside></div>}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[68px] shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#0b0c0e]/90 px-3 backdrop-blur-xl sm:gap-3 sm:px-5 lg:px-7">
          <button type="button" onClick={() => navigate(-1)} aria-label="Go back" className="hidden rounded-lg p-2 text-zinc-500 transition hover:bg-white/[0.06] hover:text-white sm:inline-flex"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => navigate(1)} aria-label="Go forward" className="hidden rounded-lg p-2 text-zinc-500 transition hover:bg-white/[0.06] hover:text-white sm:inline-flex"><ChevronRight className="h-4 w-4" /></button>
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white md:hidden" aria-label="Open navigation"><Menu className="h-5 w-5" /></button>
          <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="hidden rounded-lg p-2 text-zinc-500 transition hover:bg-white/[0.06] hover:text-white md:inline-flex">{sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}</button>
          <div className="hidden min-w-0 sm:block"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600"><span>Yimzo</span><ChevronRight className="h-3 w-3" /><span className="text-zinc-400">{title}</span></div><h1 className="mt-0.5 truncate text-base font-semibold tracking-tight text-zinc-100">{title}</h1></div>
          <form onSubmit={submitGlobalSearch} className="relative ml-auto flex min-w-0 flex-1 items-center sm:ml-4 sm:max-w-[420px]">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
            <input value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} aria-label="Search music catalogue" placeholder="Search songs, artists, albums…" className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.035] pl-9 pr-3 text-xs text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-[var(--yimzo-accent-border)] focus:bg-white/[0.055]" />
          </form>
          <div className="relative">
            <button type="button" onClick={() => setDownloadOverlayOpen((open) => !open)} aria-expanded={downloadOverlayOpen} aria-label="Open download panel" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 transition hover:border-[var(--yimzo-accent-border)] hover:bg-[var(--yimzo-accent-soft)]">
              <Download className="h-4 w-4 text-[var(--yimzo-accent)]" /><span className="hidden sm:inline">Downloads</span>
              {downloadJobs.some((job) => ['queued', 'processing', 'downloading'].includes(String(job.status))) && <i className="h-1.5 w-1.5 rounded-full bg-emerald-300" />}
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
        <main className="min-h-0 flex-1 overflow-y-auto pb-2"><div className="mx-auto min-h-full w-full max-w-[1680px] px-4 py-6 pb-5 sm:px-6 sm:py-8 lg:px-10"><Suspense fallback={<div className="flex min-h-64 items-center justify-center text-sm text-zinc-400" role="status" aria-live="polite">Loading page...</div>}><Outlet context={{ user }} /></Suspense></div></main>
        <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-40 shrink-0 md:bottom-0"><YimzoMiniPlayer /></div>
        <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-white/[0.08] bg-[#101115]/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur-xl md:hidden">
          {navigation.filter((item) => ['/','/catalogue','/library','/download'].includes(item.to)).map((item) => { const Icon = item.icon; return <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => 'flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-semibold transition ' + (isActive ? 'text-[var(--yimzo-accent)]' : 'text-zinc-500 hover:text-zinc-200')}><Icon className="h-[19px] w-[19px]" /><span>{item.label === 'Overview' ? 'Home' : item.label}</span></NavLink>; })}
          <button type="button" onClick={() => setMobileMoreOpen(true)} aria-expanded={mobileMoreOpen} className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-semibold text-zinc-500 hover:text-zinc-200"><MoreHorizontal className="h-[19px] w-[19px]" /><span>More</span></button>
        </nav>
        {mobileMoreOpen && <div className="fixed inset-0 z-[90] md:hidden">
          <button type="button" aria-label="Close more menu" onClick={closeMore} className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <section className="absolute inset-x-0 bottom-0 rounded-t-[22px] border-t border-white/10 bg-[#15171c] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
            <div className="mb-3 flex items-center justify-between"><p className="text-sm font-bold text-white">More</p><button type="button" onClick={closeMore} aria-label="Close more menu" className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]"><X className="h-4 w-4" /></button></div>
            {navigation.filter((item) => ['/charts','/pipelines'].includes(item.to) || (item.to === '/users' && user?.role === 'admin')).map((item) => { const Icon = item.icon; return <NavLink key={item.to} to={item.to} onClick={closeMore} className="flex h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"><Icon className="h-4 w-4 text-zinc-500" />{item.label}<ChevronRight className="ml-auto h-4 w-4 text-zinc-600" /></NavLink>; })}
            <button type="button" onClick={() => { closeMore(); navigate('/settings'); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"><Settings className="h-4 w-4 text-zinc-500" />Settings<ChevronRight className="ml-auto h-4 w-4 text-zinc-600" /></button>
            <button type="button" onClick={() => { closeMore(); onLogout(); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-400 hover:bg-rose-400/[0.07] hover:text-rose-300"><LogOut className="h-4 w-4" />Sign out</button>
          </section>
        </div>}
      </div>
    </div>
  );
}
