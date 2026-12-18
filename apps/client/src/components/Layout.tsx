import { Suspense, useEffect, useState, ReactNode } from 'react';
import { Outlet, useNavigate, NavLink, useLocation } from 'react-router-dom';
import {
  Home,
  Music,
  Mic,
  Settings,
  Users,
  LogOut,
  Disc,
  Menu,
  X,
  Download,
  ChevronUp,
  ChevronDown,
  ListMusic,
  Compass,
  Smartphone,
} from 'lucide-react';
import { clearAuthToken } from '../lib/auth';
import NowPlayingOverlay from './NowPlayingOverlay';
import NowPlayingPanel from './NowPlayingPanel';
import { usePlayback } from '../context/PlaybackContext';
import { detectDeviceType, type DeviceType } from '../lib/deviceDetection';
import type { AppExperience } from '../types/app-experience';
import { APP_IDENTITIES, buildLoginRedirectUrl } from '../lib/app-identity';
import YimzoShell from './YimzoShell';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function Layout({ experience }: { experience: AppExperience }) {
  const { currentSong, queue, togglePlay } = usePlayback();
  const hasActivePlayback = Boolean(currentSong || queue.length > 0);
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expandedSection, setExpandedSection] = useState<'jukebox' | 'settings' | null>(null);
  const [deviceType, setDeviceType] = useState<DeviceType>(() => detectDeviceType());
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const identity = APP_IDENTITIES[experience];

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'include' })
      .then(async res => {
        if (!res.ok) {
          const err = new Error(res.status === 401 ? 'Session expired' : 'Not authenticated');
          (err as Error & { status?: number }).status = res.status;
          throw err;
        }
        if (res.headers.get('content-type')?.includes('application/json')) {
          return await res.json();
        }
        throw new Error('Invalid auth response');
      })
      .then(data => {
        if (cancelled) return;
        setUser(data.user);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const baseRedirect = buildLoginRedirectUrl(location.pathname, location.search);
        const status = (err as { status?: number })?.status;
        if (status === 401) {
          const sep = baseRedirect.includes('?') ? '&' : '?';
          navigate(`${baseRedirect}${sep}reason=expired`, { replace: true });
        } else {
          navigate(baseRedirect, { replace: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPromptEvent(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setInstallPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    try {
      const choice = await installPromptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPromptEvent(null);
      }
    } catch {
      setInstallPromptEvent(null);
    }
  };

  // Close the drawer when the destination changes, including Jukebox tab changes.
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search, location.key]);

  // Keep the relevant section expanded while navigating within it.
  // Only one submenu can be open at a time.
  useEffect(() => {
    if (location.pathname.startsWith('/library')) {
      setExpandedSection('jukebox');
    } else if (['/settings', '/download', '/users'].includes(location.pathname)) {
      setExpandedSection('settings');
    } else {
      setExpandedSection(null);
    }
  }, [location.pathname]);

  useEffect(() => {
    const updateDeviceType = () => setDeviceType(detectDeviceType());
    window.addEventListener('resize', updateDeviceType);
    window.addEventListener('orientationchange', updateDeviceType);
    return () => {
      window.removeEventListener('resize', updateDeviceType);
      window.removeEventListener('orientationchange', updateDeviceType);
    };
  }, []);

  const [isWideLandscapeScreen, setIsWideLandscapeScreen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return deviceType === 'tv' &&
      window.screen.width >= 1000 &&
      window.screen.width > window.screen.height && window.innerWidth < 900;
  });

  useEffect(() => {
    const updateScreenLayout = () => {
      setIsWideLandscapeScreen(
        detectDeviceType() === 'tv' &&
        window.screen.width >= 1000 &&
        window.screen.width > window.screen.height && window.innerWidth < 900
      );
    };
    window.addEventListener('resize', updateScreenLayout);
    window.addEventListener('orientationchange', updateScreenLayout);
    return () => {
      window.removeEventListener('resize', updateScreenLayout);
      window.removeEventListener('orientationchange', updateScreenLayout);
    };
  }, []);

  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(min-width: 1280px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqlDesktop = window.matchMedia('(min-width: 1280px)');
    const onChangeDesktop = (e: MediaQueryListEvent | MediaQueryList) => {
      setIsDesktop(e.matches);
    };
    if (mqlDesktop.addEventListener) {
      mqlDesktop.addEventListener('change', onChangeDesktop as (e: MediaQueryListEvent) => void);
    } else {
      mqlDesktop.addListener(onChangeDesktop);
    }

    const mqlDesktopTV = window.matchMedia(
      '(min-width: 900px) and (min-height: 500px), (orientation: landscape) and (min-width: 800px) and (min-height: 480px)'
    );
    const onChangeDesktopTV = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) {
        setMobileMenuOpen(false);
      }
    };
    if (mqlDesktopTV.addEventListener) {
      mqlDesktopTV.addEventListener('change', onChangeDesktopTV as (e: MediaQueryListEvent) => void);
    } else {
      mqlDesktopTV.addListener(onChangeDesktopTV);
    }

    return () => {
      if (mqlDesktop.removeEventListener) {
        mqlDesktop.removeEventListener('change', onChangeDesktop as (e: MediaQueryListEvent) => void);
      } else {
        mqlDesktop.removeListener(onChangeDesktop);
      }
      if (mqlDesktopTV.removeEventListener) {
        mqlDesktopTV.removeEventListener('change', onChangeDesktopTV as (e: MediaQueryListEvent) => void);
      } else {
        mqlDesktopTV.removeListener(onChangeDesktopTV);
      }
    };
  }, []);

  // Desktop keyboard shortcut: Space toggles play/pause when not typing in form controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      if (
        activeTag === 'input' || 
        activeTag === 'textarea' || 
        document.activeElement?.getAttribute('contenteditable') === 'true'
      ) {
        return;
      }
      if (experience === 'yimly' && e.code === 'Space' && currentSong) {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentSong, togglePlay, experience]);

  const isRightPanelRoute =
    experience === 'yimly' &&
    (location.pathname === '/' ||
      location.pathname.startsWith('/discover') ||
      location.pathname.startsWith('/library') ||
      location.pathname.startsWith('/artist/') ||
      location.pathname.startsWith('/album/') ||
      location.pathname.startsWith('/playlist/') ||
      location.pathname.startsWith('/song/'));
  const isRightPanelVisible = isDesktop && isRightPanelRoute;

  const isBottomOverlayVisible = experience === 'yimly' && !isRightPanelVisible && hasActivePlayback;

  const handleLogout = async () => {
    clearAuthToken();
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    navigate('/login');
  };

  if (loading) {
    return (
      <div
        data-app-identity={identity.id}
        className="flex h-screen items-center justify-center bg-[#0A0B10] text-white"
      >
        <div className="flex flex-col items-center gap-3">
          <div
            className="w-14 h-14 rounded-2xl overflow-hidden flex items-center justify-center border border-white/15"
            style={{ boxShadow: `0 12px 30px -6px ${identity.accentGlow}` }}
          >
            <img src={identity.icon192} alt={identity.name} className="w-full h-full object-cover animate-pulse" />
          </div>
          <span className="text-xs text-zinc-400 font-medium tracking-wide">
            Loading {identity.name}...
          </span>
        </div>
      </div>
    );
  }

  if (experience === 'yimzo') {
    return <YimzoShell user={user} onLogout={handleLogout} installPromptEvent={installPromptEvent} onInstall={handleInstallApp} />;
  }

  return (
    <div
      data-device-type={deviceType}
      data-app-experience={experience}
      data-app-identity={identity.id}
      className={`w-full h-screen bg-[#0A0B10] text-zinc-100 overflow-hidden font-sans yk-desktop-layout ${
        isWideLandscapeScreen ? 'yk-tv-landscape' : ''
      } ${isRightPanelVisible ? 'yk-has-right-panel' : ''}`}
    >
      {/* Desktop & Tablet Sidebar */}
      <aside className="yk-desktop-sidebar col-start-1 row-start-1 h-full w-full min-w-0 flex flex-col bg-[#11121A] border-r border-white/5">
        {/* Brand Header */}
        <div className="p-6 pb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl overflow-hidden flex items-center justify-center border border-white/15 shrink-0"
              style={{ boxShadow: `0 8px 20px -4px ${identity.accentGlow}` }}
            >
              <img src={identity.icon192} alt={identity.name} className="w-full h-full object-cover" style={experience === 'yimsta' ? { filter: 'hue-rotate(65deg) saturate(1.1)' } : undefined} />
            </div>
            <div>
              <span className="text-xl font-bold tracking-tight text-white block leading-none">{identity.name}</span>
              <span className="text-[10px] text-zinc-400 font-medium tracking-wider uppercase mt-1 block">{identity.scopeLabel}</span>
            </div>
          </div>
        </div>

        <NavigationSections
          user={user}
          expandedSection={expandedSection}
          onToggleSection={(section) => setExpandedSection(current => current === section ? null : section)}
          variant="desktop"
          onNavigate={() => {}}
          experience={experience}
        />

        {/* Install App Prompt (only when browser fires beforeinstallprompt) */}
        {installPromptEvent && (
          <div className="px-3 pb-2">
            <button
              type="button"
              onClick={() => void handleInstallApp()}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-white transition-opacity hover:opacity-90 border border-white/10"
              style={{ backgroundColor: identity.accent }}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Install {identity.name} App</span>
            </button>
          </div>
        )}

        {/* User Profile & Logout */}
        <div className="p-3 border-t border-white/5 bg-[#0D0E15]">
          <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171824] border border-white/5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-white/10 flex items-center justify-center text-xs font-bold text-white shrink-0">
                {user?.username?.[0]?.toUpperCase() || 'U'}
              </div>
              <div className="min-w-0">
                <span className="text-xs font-semibold text-white block truncate">{user?.username}</span>
                <span className="text-[10px] text-zinc-400 capitalize block truncate">{user?.role || 'User'}</span>
              </div>
            </div>
            <button
              onClick={() => navigate('/settings')}
              className="mr-1 p-1.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors shrink-0"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors shrink-0"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Backdrop & Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 yk-mobile-drawer flex">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-4/5 max-w-xs bg-[#11121A] border-r border-white/10 h-full flex flex-col z-10 p-5">
            <div className="flex items-center justify-between pb-6 border-b border-white/5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl overflow-hidden flex items-center justify-center border border-white/15">
                  <img src={identity.icon192} alt={identity.name} className="w-full h-full object-cover" style={experience === 'yimsta' ? { filter: 'hue-rotate(65deg) saturate(1.1)' } : undefined} />
                </div>
                <span className="text-lg font-bold text-white">{identity.name}</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-zinc-400 hover:text-white rounded-lg"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <NavigationSections
              user={user}
              expandedSection={expandedSection}
              onToggleSection={(section) => setExpandedSection(current => current === section ? null : section)}
              variant="mobile"
              onNavigate={() => setMobileMenuOpen(false)}
              experience={experience}
            />

            {installPromptEvent && (
              <div className="pb-3">
                <button
                  type="button"
                  onClick={() => void handleInstallApp()}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold text-white"
                  style={{ backgroundColor: identity.accent }}
                >
                  <Smartphone className="w-4 h-4" />
                  <span>Install {identity.name} App</span>
                </button>
              </div>
            )}

            <div className="pt-4 border-t border-white/5 flex items-center justify-between">
              <div className="min-w-0">
                <span className="text-sm font-semibold text-white block truncate">{user?.username}</span>
                <span className="text-xs text-zinc-400 capitalize">{user?.role}</span>
              </div>
              <button onClick={() => { setMobileMenuOpen(false); navigate('/settings'); }} className="p-2 text-zinc-400 hover:text-white rounded-lg" title="Settings"><Settings className="w-5 h-5" /></button>
              <button
                onClick={handleLogout}
                className="p-2 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors"
                title="Logout"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 min-h-0 flex-1 w-full flex-col overflow-hidden bg-[#0A0B10] yk-main-content">
        {/* Mobile Header Bar */}
        <div className="yk-mobile-header px-4 py-3 bg-[#11121A] border-b border-white/5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg overflow-hidden flex items-center justify-center border border-white/15">
              <img src={identity.icon192} alt={identity.name} className="w-full h-full object-cover" style={experience === 'yimsta' ? { filter: 'hue-rotate(65deg) saturate(1.1)' } : undefined} />
            </div>
            <span className="font-bold text-white tracking-tight">{identity.name}</span>
          </div>
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 text-zinc-300 hover:text-white rounded-lg bg-zinc-800/60"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        {/* Centre content occupies the middle column; compact player overlays only this area when right panel is hidden. */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0A0B10]">
          <main className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${isBottomOverlayVisible ? 'pb-24 sm:pb-20' : 'pb-8'}`}>
            <Suspense
              fallback={
                <div className="flex min-h-64 items-center justify-center text-sm text-zinc-400" role="status" aria-live="polite">
                  Loading page...
                </div>
              }
            >
              <Outlet context={{ user }} />
            </Suspense>
          </main>
          {isBottomOverlayVisible && <NowPlayingOverlay />}
        </div>
      </div>

      {/* Right panel is a separate full-height grid column, visible only on desktop music routes */}
      {isRightPanelVisible && (
        <aside className="hidden xl:flex yk-right-panel xl:col-start-3 xl:row-start-1 h-full min-h-0 w-full min-w-0 overflow-hidden border-l border-white/5 bg-[#11121A]">
          <NowPlayingPanel />
        </aside>
      )}
    </div>
  );
}

type NavigationSection = 'jukebox' | 'settings';

function NavigationSections({
  user,
  expandedSection,
  onToggleSection,
  variant,
  onNavigate,
  experience,
}: {
  user: any;
  experience: AppExperience;
  expandedSection: NavigationSection | null;
  onToggleSection: (section: NavigationSection) => void;
  variant: 'desktop' | 'mobile';
  onNavigate: () => void;
}) {
  const isMobile = variant === 'mobile';
  const location = useLocation();
  const identity = APP_IDENTITIES[experience];
  const iconSize = isMobile ? 'w-5 h-5' : 'w-4 h-4';
  const isJukeboxActive = location.pathname === '/library' && (!location.search || location.search === '?tab=home');
  const isSettingsHomeActive = location.pathname === '/settings';

  if (experience === 'yimzo') {
    return (
      <nav onClick={(event) => { if (isMobile && (event.target as HTMLElement).closest('a')) onNavigate(); }} className={isMobile ? 'flex-1 py-6 space-y-2 overflow-y-auto' : 'flex-1 px-3 py-4 space-y-1.5 overflow-y-auto'}>
        {!isMobile && <div className="px-3 pb-2 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">Management</div>}
        <NavItem to="/" icon={<Home className={iconSize} />} label="Dashboard" onNavigate={onNavigate} experience={experience} />
        <NavItem to="/library" icon={<Music className={iconSize} />} label="Library" onNavigate={onNavigate} experience={experience} />
        <NavItem to="/pipelines" icon={<Download className={iconSize} />} label="Pipelines" onNavigate={onNavigate} experience={experience} />
        {user?.role === 'admin' && <NavItem to="/users" icon={<Users className={iconSize} />} label="Users" onNavigate={onNavigate} experience={experience} />}
      </nav>
    );
  }

  if (experience === 'yimsta') {
    return (
      <nav onClick={(event) => { if (isMobile && (event.target as HTMLElement).closest('a')) onNavigate(); }} className={isMobile ? 'flex-1 py-6 space-y-2 overflow-y-auto' : 'flex-1 px-3 py-4 space-y-1.5 overflow-y-auto'}>
        {!isMobile && <div className="px-3 pb-2 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">Karaoke</div>}
        <NavItem to="/" icon={<Home className={iconSize} />} label="Karaoke" onNavigate={onNavigate} experience={experience} />
        <NavItem to="/library" icon={<Music className={iconSize} />} label="Add Songs" onNavigate={onNavigate} experience={experience} />
      </nav>
    );
  }

  return (
    <nav
      onClick={(event) => {
        if (isMobile && (event.target as HTMLElement).closest('a')) onNavigate();
      }}
      className={isMobile ? 'flex-1 py-6 space-y-2 overflow-y-auto' : 'flex-1 px-3 py-4 space-y-1.5 overflow-y-auto'}
    >
      {!isMobile && (
        <div className="px-3 pb-2 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">Discover & Play</div>
      )}
      <NavItem to="/" icon={<Compass className={iconSize} />} label="Discover" onNavigate={onNavigate} experience={experience} />

      <div className="space-y-1">
        <div
          className={`flex items-center rounded-xl transition-colors ${isJukeboxActive ? 'border' : 'hover:bg-white/5'}`}
          style={isJukeboxActive ? { backgroundColor: identity.accentSoft, borderColor: identity.accentBorder } : undefined}
        >
          <NavLink
            to="/library"
            onClick={() => {
              onNavigate();
              window.dispatchEvent(new Event('yimly:navigate-library-section'));
            }}
            className={`flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${isJukeboxActive ? 'font-semibold text-white' : 'text-zinc-400 hover:text-white'}`}
            style={isJukeboxActive ? { color: identity.accent } : undefined}
            aria-current={isJukeboxActive ? 'page' : undefined}
          >
            <Music className={iconSize} /><span>Library</span>
          </NavLink>
          <button type="button" onClick={() => onToggleSection('jukebox')} className="mr-1 p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors" aria-label={expandedSection === 'jukebox' ? 'Collapse Library menu' : 'Expand Library menu'} aria-expanded={expandedSection === 'jukebox'}>
            {expandedSection === 'jukebox' ? <ChevronUp className={iconSize} /> : <ChevronDown className={iconSize} />}
          </button>
        </div>
        {expandedSection === 'jukebox' && (
          <div className="pl-4 space-y-1">
            <NavItem to="/library?tab=songs" icon={<Music className={iconSize} />} label="Songs" onNavigate={onNavigate} experience={experience} />
            <NavItem to="/library?tab=albums" icon={<Disc className={iconSize} />} label="Albums" onNavigate={onNavigate} experience={experience} />
            <NavItem to="/library?tab=artists" icon={<Mic className={iconSize} />} label="Artists" onNavigate={onNavigate} experience={experience} />
            <NavItem to="/library?tab=playlists" icon={<ListMusic className={iconSize} />} label="Playlists" onNavigate={onNavigate} experience={experience} />
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div
          className={`flex items-center rounded-xl transition-colors ${isSettingsHomeActive ? 'border' : 'hover:bg-white/5'}`}
          style={isSettingsHomeActive ? { backgroundColor: identity.accentSoft, borderColor: identity.accentBorder } : undefined}
        >
          <NavLink
            to="/settings"
            onClick={onNavigate}
            className={`flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${isSettingsHomeActive ? 'font-semibold text-white' : 'text-zinc-400 hover:text-white'}`}
            style={isSettingsHomeActive ? { color: identity.accent } : undefined}
            aria-current={location.pathname === '/settings' ? 'page' : undefined}
          >
            <Settings className={iconSize} /><span>Settings</span>
          </NavLink>
          <button type="button" onClick={() => onToggleSection('settings')} className="mr-1 p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors" aria-label={expandedSection === 'settings' ? 'Collapse Settings menu' : 'Expand Settings menu'} aria-expanded={expandedSection === 'settings'}>
            {expandedSection === 'settings' ? <ChevronUp className={iconSize} /> : <ChevronDown className={iconSize} />}
          </button>
        </div>
      </div>
    </nav>
  );
}

function NavItem({
  to,
  icon,
  label,
  badge,
  activeWhen,
  onNavigate,
  experience,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  badge?: string;
  activeWhen?: boolean;
  onNavigate?: () => void;
  experience: AppExperience;
}) {
  const location = useLocation();
  const identity = APP_IDENTITIES[experience];
  const currentUrl = location.pathname + location.search;

  let isActive = activeWhen ?? false;
  if (activeWhen === undefined) {
    if (to === '/') {
      isActive = location.pathname === '/' || location.pathname === '/discover';
    } else if (to.includes('?')) {
      isActive = currentUrl === to;
    } else {
      isActive = location.pathname === to && (!location.search || location.search === '?tab=home');
    }
  }

  return (
    <NavLink
      to={to}
      onClick={() => {
        onNavigate?.();
        if (to.startsWith('/library')) {
          window.dispatchEvent(new Event('yimly:navigate-library-section'));
        }
      }}
      className={
        `flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all text-sm font-medium ${
          isActive
            ? 'font-semibold border shadow-sm'
            : 'text-zinc-400 hover:text-white hover:bg-white/5'
        }`
      }
      style={
        isActive
          ? {
              backgroundColor: identity.accentSoft,
              color: identity.accent,
              borderColor: identity.accentBorder,
            }
          : undefined
      }
    >
      <div className="flex items-center gap-3">
        {icon}
        <span>{label}</span>
      </div>
      {badge && (
        <span
          className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border"
          style={{
            backgroundColor: identity.accentSoft,
            color: identity.accent,
            borderColor: identity.accentBorder,
          }}
        >
          {badge}
        </span>
      )}
    </NavLink>
  );
}
