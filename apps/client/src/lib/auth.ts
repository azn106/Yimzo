/**
 * Browser authentication uses the API's HttpOnly yimsta_token cookie.
 * User JWTs are never persisted in localStorage/sessionStorage or copied into
 * Authorization headers. Guest controllers may still supply an explicit
 * guest credential to their own API/socket operation.
 */

export function getAuthToken(): string | null {
  return null;
}

export function getGuestToken(sessionId?: string): string | null {
  if (!sessionId || typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(`yimly_guest_${sessionId}`);
  } catch {
    return null;
  }
}

/** @deprecated User tokens are issued and stored only as HttpOnly cookies. */
export function setAuthToken(_token: string): void {
  // Deliberately do not persist bearer credentials in browser-accessible storage.
}

export function clearAuthToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('yimly_token');
  } catch {}
  try {
    sessionStorage.removeItem('yimly_token');
  } catch {}
  try {
    delete (window as Window & { __yimly_token?: string }).__yimly_token;
  } catch {}
}

let isFetchPatched = false;

/**
 * Ensure all API requests send the HttpOnly cookie, including requests routed
 * to the shared API through a different public app origin.
 */
export function initAuthFetchInterceptor(): void {
  if (isFetchPatched || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  isFetchPatched = true;
  const originalFetch = window.fetch.bind(window);

  const authFetch: typeof window.fetch = (input, init) => {
    const urlString =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const isApiCall = /(^|\/)api\//.test(urlString) || urlString.includes('/api/');
    if (!isApiCall) return originalFetch(input, init);

    const requestInit: RequestInit = { ...init, credentials: 'include' };
    return originalFetch(input, requestInit);
  };

  try {
    window.fetch = authFetch;
  } catch {
    try {
      Object.defineProperty(window, 'fetch', {
        value: authFetch,
        writable: true,
        configurable: true,
      });
    } catch {
      // The API transport can still set credentials explicitly per request.
    }
  }
}

clearAuthToken();
initAuthFetchInterceptor();
