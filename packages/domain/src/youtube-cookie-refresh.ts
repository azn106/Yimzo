import fs from 'node:fs/promises';
import {
  YouTubeCookieStore,
  type YouTubeCookieHealth,
} from './youtube-cookie-store.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ROTATE_BODY = '[000,"-0000000000000000000"]';
const ACCOUNT_COOKIES = new Set(['SID', '__Secure-1PSID', '__Secure-3PSID', 'SAPISID', 'LOGIN_INFO']);
const LOGGED_IN = /"LOGGED_IN"\s*:\s*(true|false)/;
const BOT_CHECK = ["confirm you're not a bot", 'confirm you’re not a bot'];
const SIGNED_OUT = ['cookies are no longer valid', 'have likely been rotated in the browser'];

type CookieRow = { domain: string; includeSubdomains: string; path: string; secure: string; expires: string; name: string; value: string; httpOnly: boolean };
type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function key(cookie: CookieRow): string { return [cookie.domain.toLowerCase(), cookie.path, cookie.name].join('\t'); }

function parseJar(text: string): { comments: string[]; cookies: Map<string, CookieRow> } {
  const comments: string[] = [];
  const cookies = new Map<string, CookieRow>();
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) { if (line) comments.push(line); continue; }
    const fields = line.split('\t');
    if (fields.length !== 7) continue;
    const cookie: CookieRow = { domain: fields[0].replace(/^#HttpOnly_/, ''), includeSubdomains: fields[1], path: fields[2], secure: fields[3], expires: fields[4], name: fields[5], value: fields[6], httpOnly: line.startsWith('#HttpOnly_') };
    cookies.set(key(cookie), cookie);
  }
  return { comments, cookies };
}

function serializeJar(jar: { comments: string[]; cookies: Map<string, CookieRow> }): string {
  const header = jar.comments.length ? jar.comments : ['# Netscape HTTP Cookie File'];
  return [...header, ...Array.from(jar.cookies.values(), (c) => [(c.httpOnly ? '#HttpOnly_' : '') + c.domain, c.includeSubdomains, c.path, c.secure, c.expires, c.name, c.value].join('\t'))].join('\n') + '\n';
}

function domainMatches(cookie: CookieRow, host: string): boolean {
  const domain = cookie.domain.replace(/^\./, '').toLowerCase();
  return cookie.includeSubdomains === 'TRUE'
    ? host === domain || host.endsWith(`.${domain}`)
    : host === domain;
}

function cookieHeader(jar: Map<string, CookieRow>, host: string, requestPath: string): string {
  const now = Math.floor(Date.now() / 1000);
  return Array.from(jar.values())
    .filter((c) => domainMatches(c, host) && requestPath.startsWith(c.path) && (c.path.endsWith('/') || requestPath[c.path.length] === '/' || requestPath.length === c.path.length) && (c.expires === '0' || Number(c.expires) > now))
    .map((c) => `${c.name}=${c.value}`).join('; ');
}

function setCookieLines(headers: Headers): string[] {
  const extended = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof extended.getSetCookie === 'function') return extended.getSetCookie();
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function applySetCookies(jar: Map<string, CookieRow>, lines: string[], host: string): void {
  for (const raw of lines) {
    const parts = raw.split(';').map((part) => part.trim());
    const separator = parts[0]?.indexOf('=') ?? -1;
    if (separator <= 0) continue;
    const name = parts[0].slice(0, separator).trim();
    const value = parts[0].slice(separator + 1);
    let domain = host;
    let cookiePath = '/';
    let secure = false;
    let httpOnly = false;
    let expires = '0';
    for (const attr of parts.slice(1)) {
      const index = attr.indexOf('=');
      const attrName = (index < 0 ? attr : attr.slice(0, index)).toLowerCase();
      const attrValue = index < 0 ? '' : attr.slice(index + 1);
      if (attrName === 'domain' && attrValue) {
        const normalizedDomain = attrValue.toLowerCase();
        domain = normalizedDomain.startsWith('.') ? normalizedDomain : `.${normalizedDomain}`;
      }
      else if (attrName === 'path' && attrValue.startsWith('/')) cookiePath = attrValue;
      else if (attrName === 'secure') secure = true;
      else if (attrName === 'httponly') httpOnly = true;
      else if (attrName === 'max-age') {
        const seconds = Number(attrValue);
        if (Number.isFinite(seconds)) expires = seconds <= 0 ? '1' : String(Math.floor(Date.now() / 1000) + seconds);
      } else if (attrName === 'expires' && expires === '0') {
        const timestamp = Date.parse(attrValue);
        if (Number.isFinite(timestamp)) expires = String(Math.floor(timestamp / 1000));
      }
    }
    const cookie: CookieRow = { domain, includeSubdomains: domain.startsWith('.') ? 'TRUE' : 'FALSE', path: cookiePath, secure: secure ? 'TRUE' : 'FALSE', expires, name, value, httpOnly };
    jar.set(key(cookie), cookie);
  }
}

function hasAccountCookie(jar: Map<string, CookieRow>, domain: string): boolean {
  return Array.from(jar.values()).some((cookie) => {
    const cookieDomain = (cookie.domain.startsWith('.') ? cookie.domain.slice(1) : cookie.domain).toLowerCase();
    return ACCOUNT_COOKIES.has(cookie.name) && (cookieDomain === domain || cookieDomain.endsWith(`.${domain}`));
  });
}

function now(): string { return new Date().toISOString(); }

export class YouTubeCookieRefreshService {
  constructor(private readonly store: YouTubeCookieStore, private readonly fetcher: FetchLike = fetch) {}

  async refresh(): Promise<YouTubeCookieHealth> {
    const privatePath = await this.store.createPrivateCopy();
    if (!privatePath) {
      const health: YouTubeCookieHealth = { state: 'unknown', checkedAt: null, refreshedAt: null, botCheckAt: null, message: null };
      await this.store.setHealth(health);
      return health;
    }
    try {
      const original = await fs.readFile(privatePath, 'utf8');
      const jar = parseJar(original);
      if (!hasAccountCookie(jar.cookies, 'youtube.com') && !hasAccountCookie(jar.cookies, 'google.com')) {
        const health = { ...(await this.store.getHealth()), state: 'no_account' as const, checkedAt: now(), message: 'No signed-in Google session in this cookies.txt' };
        await this.store.setHealth(health);
        return health;
      }
      for (const host of ['accounts.google.com', 'accounts.youtube.com']) {
        if (!hasAccountCookie(jar.cookies, host.endsWith('google.com') ? 'google.com' : 'youtube.com')) continue;
        try {
          const response = await this.fetcher(`https://${host}/RotateCookies`, {
            method: 'POST', body: ROTATE_BODY, signal: AbortSignal.timeout(20_000),
            headers: { 'Content-Type': 'application/json', Origin: `https://${host}`, 'User-Agent': USER_AGENT, Cookie: cookieHeader(jar.cookies, host, '/RotateCookies') },
          });
          applySetCookies(jar.cookies, setCookieLines(response.headers), host);
        } catch { /* Rotation is undocumented and best-effort, as in Downtify. */ }
      }
      const response = await this.fetcher('https://www.youtube.com/', {
        signal: AbortSignal.timeout(20_000),
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9', Cookie: cookieHeader(jar.cookies, 'www.youtube.com', '/') },
      });
      const page = await response.text();
      applySetCookies(jar.cookies, setCookieLines(response.headers), 'www.youtube.com');
      const refreshedJar = serializeJar(jar);
      const refreshed = refreshedJar !== original;
      await fs.writeFile(privatePath, refreshedJar, { mode: 0o600 });
      await this.store.mergePrivateCopy(privatePath);
      const checkedAt = now();
      const previous = await this.store.getHealth();
      let health: YouTubeCookieHealth;
      if (BOT_CHECK.some((fragment) => page.toLowerCase().includes(fragment))) {
        health = { ...previous, state: 'bot_check', checkedAt, botCheckAt: checkedAt, message: 'YouTube returned an anti-bot verification page' };
      } else {
        const match = LOGGED_IN.exec(page);
        if (!match) health = { ...previous, state: 'error', checkedAt, message: `YouTube answered HTTP ${response.status} without its usual page` };
        else if (match[1] === 'true') health = { ...previous, state: 'valid', checkedAt, refreshedAt: refreshed ? checkedAt : previous.refreshedAt, message: null };
        else health = { ...previous, state: 'signed_out', checkedAt, message: 'YouTube signed this session out' };
      }
      await this.store.setHealth(health);
      return health;
    } catch (error) {
      const previous = await this.store.getHealth();
      const health = { ...previous, state: 'error' as const, checkedAt: now(), message: `YouTube could not be reached: ${error instanceof Error ? error.name : 'NetworkError'}` };
      await this.store.setHealth(health);
      return health;
    } finally {
      await this.store.disposePrivateCopy(privatePath).catch(() => undefined);
    }
  }
}

export function noteYouTubeYtDlpMessage(store: YouTubeCookieStore, message: string): Promise<void> {
  const lowered = message.toLowerCase();
  return store.getHealth().then((previous) => {
    if (SIGNED_OUT.some((fragment) => lowered.includes(fragment))) {
      return store.setHealth({ ...previous, state: 'signed_out', checkedAt: now(), message: 'yt-dlp reports that YouTube no longer accepts these cookies' });
    }
    if (BOT_CHECK.some((fragment) => lowered.includes(fragment))) {
      return store.setHealth({ ...previous, state: 'bot_check', botCheckAt: now(), message: 'YouTube requested anti-bot verification' });
    }
  });
}

export function startYouTubeCookieRefreshLoop(
  service: YouTubeCookieRefreshService,
  intervalMinutes = 15,
  onResult?: (health: YouTubeCookieHealth) => void,
): () => void {
  if (intervalMinutes <= 0) return () => undefined;
  const intervalMs = Math.max(5, Math.min(1440, intervalMinutes)) * 60_000;
  let interval: ReturnType<typeof setInterval> | null = null;
  const startup = setTimeout(() => {
    void service.refresh().then((health) => onResult?.(health)).catch(() => undefined);
    interval = setInterval(() => {
      void service.refresh().then((health) => onResult?.(health)).catch(() => undefined);
    }, intervalMs);
    interval.unref?.();
  }, 30_000);
  startup.unref?.();
  return () => { clearTimeout(startup); if (interval) clearInterval(interval); };
}