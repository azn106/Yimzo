import type { AppExperience } from '../types/app-experience.ts';

export interface AppIdentityConfig {
  id: AppExperience;
  name: string;
  subtitle: string;
  scopeLabel: string;
  description: string;
  accent: string;
  accentHover: string;
  accentGlow: string;
  accentSoft: string;
  accentBorder: string;
  manifest: string;
  favicon: string;
  appleTouchIcon: string;
  icon192: string;
  icon512: string;
  backgroundColor: string;
}

export const APP_IDENTITIES: Record<AppExperience, AppIdentityConfig> = {
  yimly: {
    id: 'yimly',
    name: 'Yimly',
    subtitle: 'Music player & discovery',
    scopeLabel: 'Music & Discovery',
    description: 'Discover, organise and play your music.',
    accent: '#F472B6',
    accentHover: '#DB2777',
    accentGlow: 'rgba(244, 114, 182, 0.28)',
    accentSoft: 'rgba(244, 114, 182, 0.14)',
    accentBorder: 'rgba(244, 114, 182, 0.34)',
    manifest: '/manifest-yimly.webmanifest',
    favicon: '/yimly-favicon.png',
    appleTouchIcon: '/yimly-apple-touch-icon.png',
    icon192: '/yimly-icon-192.png',
    icon512: '/yimly-icon-512.png',
    backgroundColor: '#10091F',
  },
  yimsta: {
    id: 'yimsta',
    name: 'Yimsta',
    subtitle: 'Karaoke & singing rooms',
    scopeLabel: 'Karaoke',
    description: 'Sing along and host karaoke sessions.',
    accent: '#F472B6',
    accentHover: '#DB2777',
    accentGlow: 'rgba(244, 114, 182, 0.28)',
    accentSoft: 'rgba(244, 114, 182, 0.14)',
    accentBorder: 'rgba(244, 114, 182, 0.34)',
    manifest: '/manifest-yimsta.webmanifest',
    favicon: '/yimsta-favicon.png',
    appleTouchIcon: '/yimsta-apple-touch-icon.png',
    icon192: '/yimsta-icon-192.png',
    icon512: '/yimsta-icon-512.png',
    backgroundColor: '#10091F',
  },
  yimzo: {
    id: 'yimzo',
    name: 'Yimzo',
    subtitle: 'Audio engine & platform control',
    scopeLabel: 'Management',
    description: 'Audio engine and music platform management.',
    accent: '#F472B6',
    accentHover: '#DB2777',
    accentGlow: 'rgba(244, 114, 182, 0.28)',
    accentSoft: 'rgba(244, 114, 182, 0.14)',
    accentBorder: 'rgba(244, 114, 182, 0.34)',
    manifest: '/manifest-yimzo.webmanifest',
    favicon: '/yimzo-favicon.png',
    appleTouchIcon: '/yimzo-apple-touch-icon.png',
    icon192: '/yimzo-icon-192.png',
    icon512: '/yimzo-icon-512.png',
    backgroundColor: '#10091F',
  },
};

const APP_PARAM_STORAGE_KEY = 'yim_active_app_experience';

export function isAppExperience(value: unknown): value is AppExperience {
  return value === 'yimly' || value === 'yimsta' || value === 'yimzo';
}

/** Resolve the optional AI Studio path prefix used to preview each app on one host. */
export function resolveAppExperienceFromPathname(pathname: string): AppExperience | null {
  const path = pathname.toLowerCase().replace(/\\/+$/, '') || '/';
  if (path === '/yimly' || path.startsWith('/yimly/')) return 'yimly';
  if (path === '/yimsta' || path.startsWith('/yimsta/')) return 'yimsta';
  return null;
}

/** React Router removes this prefix so each app can keep its existing root-relative routes. */
export function getAppExperienceBasePath(pathname: string): string {
  const experience = resolveAppExperienceFromPathname(pathname);
  return experience ? `/${experience}` : '/';
}

export function resolveAppExperienceFromInputs(params: {
  host: string;
  hostname: string;
  search?: string;
  appUrls?: Partial<Record<AppExperience, string>>;
  storedExperience?: string | null;
  pathname?: string;
}): AppExperience {
  const pathExperience = resolveAppExperienceFromPathname(params.pathname ?? '');
  if (pathExperience) return pathExperience;

  const currentHost = params.host.toLowerCase();
  if (params.appUrls) {
    for (const experience of ['yimly', 'yimsta', 'yimzo'] as const) {
      const configuredUrl = params.appUrls[experience];
      if (typeof configuredUrl !== 'string' || !configuredUrl.trim()) continue;
      try {
        if (new URL(configuredUrl).host.toLowerCase() === currentHost) {
          return experience;
        }
      } catch {
        // Ignore malformed appUrl entries
      }
    }
  }

  const hostLower = params.hostname.toLowerCase();
  if (hostLower.includes('yimly') || hostLower.includes('jukebox')) return 'yimly';
  if (hostLower.includes('yimsta') || hostLower.includes('karaoke')) return 'yimsta';
  if (hostLower.includes('yimzo')) return 'yimzo';

  if (params.search) {
    const appParam = new URLSearchParams(params.search).get('app')?.toLowerCase();
    if (isAppExperience(appParam)) return appParam;
  }

  if (isAppExperience(params.storedExperience)) {
    return params.storedExperience;
  }

  return 'yimzo';
}

export function resolveInitialBrowserAppExperience(): AppExperience {
  if (typeof window === 'undefined') return 'yimzo';
  const preset = (window as unknown as { __yim_app_identity?: string }).__yim_app_identity;
  let stored: string | null = null;
  try {
    stored = window.sessionStorage.getItem(APP_PARAM_STORAGE_KEY);
  } catch {
    stored = null;
  }
  const resolved = resolveAppExperienceFromInputs({
    host: window.location.host,
    hostname: window.location.hostname,
    pathname: window.location.pathname,
    search: window.location.search,
    storedExperience: stored ?? preset ?? null,
  });

  // Preserve ?app= selection for neutral hosts (e.g. localhost or preview URLs)
  // within the active PWA/browser session without overriding real domain hosts.
  const queryApp = new URLSearchParams(window.location.search).get('app')?.toLowerCase();
  if (isAppExperience(queryApp)) {
    try {
      window.sessionStorage.setItem(APP_PARAM_STORAGE_KEY, queryApp);
    } catch {
      // Ignore storage access restrictions
    }
  }

  return resolved;
}

export function applyDocumentAppIdentity(experience: AppExperience): AppIdentityConfig {
  const identity = APP_IDENTITIES[experience] ?? APP_IDENTITIES.yimzo;
  if (typeof document === 'undefined') return identity;

  const root = document.documentElement;
  root.style.setProperty('--accent', identity.accent);
  root.style.setProperty('--accent-hover', identity.accentHover);
  root.style.setProperty('--accent-glow', identity.accentGlow);
  root.style.setProperty('--accent-soft', identity.accentSoft);
  root.style.setProperty('--accent-border', identity.accentBorder);
  root.setAttribute('data-app-identity', identity.id);

  document.title = identity.name;
  (window as unknown as { __yim_app_identity?: AppExperience; __yim_app_name?: string }).__yim_app_identity =
    identity.id;
  (window as unknown as { __yim_app_name?: string }).__yim_app_name = identity.name;

  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifestLink && !manifestLink.href.endsWith(identity.manifest)) {
    manifestLink.href = identity.manifest;
  }

  const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (faviconLink) {
    faviconLink.type = 'image/png';
    faviconLink.href = identity.favicon;
  }

  const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleLink) {
    appleLink.href = identity.appleTouchIcon;
  }

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) themeMeta.content = identity.accent;

  const descMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (descMeta) descMeta.content = identity.description;

  const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  if (ogTitle) ogTitle.content = identity.name;

  const ogDesc = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
  if (ogDesc) ogDesc.content = identity.description;

  const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.content = identity.name;

  return identity;
}

/**
 * Validates and preserves only safe same-origin relative redirect targets
 * across authentication and session-expiry flows.
 */
export function sanitizeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  if (trimmed === '/login' || trimmed.startsWith('/login?') || trimmed === '/setup') {
    return fallback;
  }
  return trimmed;
}

export function buildLoginRedirectUrl(pathname: string, search = ''): string {
  const target = sanitizeRedirectPath(`${pathname}${search}`, '/');
  if (target === '/') return '/login';
  return `/login?redirect=${encodeURIComponent(target)}`;
}
