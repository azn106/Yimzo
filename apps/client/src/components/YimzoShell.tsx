import { Suspense, useState, type CSSProperties } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, AudioLines, ChevronRight, Download, LayoutDashboard,
  Library, LogOut, Menu, Settings, Smartphone, Users, X,
} from 'lucide-react';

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

const navigation = [
  { label: 'Overview', description: 'Platform health and activity', to: '/', icon: LayoutDashboard, end: true },
  { label: 'Catalogue', description: 'Songs, artists and playlists', to: '/catalogue', icon: Library, end: false },
  { label: 'Downloads', description: 'Import and download music', to: '/download', icon: Download, end: false },
  { label: 'Audio Studio', description: 'Stems and processing jobs', to: '/pipelines', icon: AudioLines, end: false },
];

function pageTitle(pathname: string) {
  if (pathname.startsWith('/catalogue')) return 'Catalogue';
  if (pathname.startsWith('/library')) return 'Library management';
  if (pathname.startsWith('/download')) return 'Downloads';
  if (pathname.startsWith('/pipelines')) return 'Audio Studio';
  if (pathname.startsWith('/users')) return 'Users';
  if (pathname.startsWith('/settings')) return 'Settings';
  return 'Overview';
}

export default function YimzoShell({ user, onLogout, installPromptEvent, onInstall }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [downloadOverlayOpen, setDownloadOverlayOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const title = pageTitle(location.pathname);
  const closeMobile = () => setMobileOpen(false);

  const sidebar = (mobile = false) => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[76px] shrink-0 items-center gap-3 border-b border-white/[0.07] px-5">
        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]">
          <img src="/yimzo-icon-192.png" alt="Yimzo" className="h-full w-full object-cover" />
        </div>
        <div className="min-w-0">
          <div className="text-[17px] font-bold tracking-tight text-white">Yimzo</div>
          <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Audio platform</div>
        </div>
        {mobile && (
          <button type="button" onClick={closeMobile} className="ml-auto rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white" aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-6">
        <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-600">Workspace</p>
        {navigation.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={closeMobile}
              className={({ isActive }) =>
                `group flex min-h-11 items-center gap-3 rounded-xl px-3 transition-colors duration-150 ${
                  isActive
                    ? 'bg-[var(--yimzo-accent-soft)] text-white ring-1 ring-inset ring-[var(--yimzo-accent-border)]'
                    : 'text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100'
                }`
              }
              style={({ isActive }) => isActive ? { color: 'var(--yimzo-accent)' } : undefined}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold">{item.label}</span>
                <span className="mt-0.5 block truncate text-[10px] text-zinc-600 group-hover:text-zinc-500">{item.description}</span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-700 opacity-0 transition group-hover:opacity-100" />
            </NavLink>
          );
        })}

        {user?.role === 'admin' && (
          <>
            <p className="px-3 pb-2 pt-7 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-600">Administration</p>
            <NavLink
              to="/users"
              onClick={closeMobile}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-semibold transition-colors ${
                  isActive ? 'bg-[var(--yimzo-accent-soft)] text-white' : 'text-zinc-400 hover:bg-white/[0.045] hover:text-white'
                }`
              }
              style={({ isActive }) => isActive ? { color: 'var(--yimzo-accent)' } : undefined}
            >
              <Users className="h-[18px] w-[18px]" />
              Users
            </NavLink>
          </>
        )}
      </nav>

      <div className="shrink-0 border-t border-white/[0.07] p-3">
        {installPromptEvent && (
          <button type="button" onClick={onInstall} className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-white/[0.08]">
            <Smartphone className="h-4 w-4" /> Install Yimzo
          </button>
        )}
        <button type="button" onClick={() => { navigate('/settings'); closeMobile(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-white/[0.05]">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-xs font-bold text-zinc-200">
            {(user?.username?.[0] || 'U').toUpperCase()}
          </div>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-zinc-200">{user?.username || 'Signed in'}</span>
            <span className="mt-0.5 block text-[10px] capitalize text-zinc-500">{user?.role || 'User'} · Settings</span>
          </span>
          <Settings className="h-4 w-4 text-zinc-500" />
        </button>
        <button type="button" onClick={onLogout} className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium text-zinc-500 transition hover:bg-rose-400/[0.07] hover:text-rose-300">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div
      data-yimzo-shell
      className="flex h-[100dvh] min-h-0 overflow-hidden bg-[#0b0c0e] text-zinc-100"
      style={{
        '--yimzo-accent': '#F472B6',
        '--yimzo-accent-soft': 'rgba(244,114,182,.11)',
        '--yimzo-accent-border': 'rgba(244,114,182,.25)',
      } as CSSProperties}
    >
      <aside className="hidden w-[248px] shrink-0 border-r border-white/[0.07] bg-[#0f1012] md:block">
        {sidebar()}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-[100] md:hidden">
          <button type="button" aria-label="Close navigation" onClick={closeMobile} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
          <aside className="relative h-full w-[min(84vw,300px)] border-r border-white/10 bg-[#0f1012] shadow-2xl">
            {sidebar(true)}
          </aside>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[68px] shrink-0 items-center gap-3 border-b border-white/[0.07] bg-[#0b0c0e]/90 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white md:hidden" aria-label="Open navigation">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
              <span>Yimzo</span><ChevronRight className="h-3 w-3" /><span className="text-zinc-400">{title}</span>
            </div>
            <h1 className="mt-0.5 truncate text-base font-semibold tracking-tight text-zinc-100">{title}</h1>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 sm:flex">
              <Activity className="h-3.5 w-3.5 text-[var(--yimzo-accent)]" />
              <span className="text-[11px] font-medium text-zinc-400">Music workspace</span>
            </div>
            <div className="relative">
              <button type="button" onClick={() => setDownloadOverlayOpen((open) => !open)} aria-expanded={downloadOverlayOpen} aria-label="Open download panel" className="relative inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 transition hover:border-[var(--yimzo-accent-border)] hover:bg-[var(--yimzo-accent-soft)]">
                <Download className="h-4 w-4 text-[var(--yimzo-accent)]" /><span className="hidden sm:inline">Downloads</span>
              </button>
              {downloadOverlayOpen && <div className="absolute right-0 top-[calc(100%+12px)] z-50 w-[min(88vw,340px)] rounded-2xl border border-white/10 bg-[#15171c] p-4 shadow-2xl shadow-black/40">
                <div className="flex items-center justify-between"><div><p className="text-sm font-bold text-white">Download queue</p><p className="mt-1 text-[11px] text-zinc-500">Server download activity</p></div><button type="button" onClick={() => setDownloadOverlayOpen(false)} aria-label="Close download panel" className="rounded-lg p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4" /></button></div>
                <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-5 text-center"><Download className="mx-auto h-5 w-5 text-[var(--yimzo-accent)]" /><p className="mt-2 text-xs font-semibold text-zinc-200">View your download jobs</p><p className="mt-1 text-[11px] leading-5 text-zinc-500">Open the download manager to see progress, completed imports and failed jobs.</p></div>
                <button type="button" onClick={() => { setDownloadOverlayOpen(false); navigate('/download'); }} className="mt-3 flex h-10 w-full items-center justify-center rounded-xl bg-[var(--yimzo-accent)] text-xs font-bold text-[#180d14] transition hover:brightness-110">Open download manager</button>
              </div>}
            </div>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto min-h-full w-full max-w-[1680px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
            <Suspense
              fallback={
                <div className="flex min-h-64 items-center justify-center text-sm text-zinc-400" role="status" aria-live="polite">
                  Loading page...
                </div>
              }
            >
              <Outlet context={{ user }} />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
