import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  YouTubeCookieRefreshService,
} from '../../packages/domain/src/youtube-cookie-refresh.js';
import { validateNetscapeCookieFile, YouTubeCookieStore, YOUTUBE_COOKIE_MAX_BYTES } from '../../packages/domain/src/youtube-cookie-store.js';

const HEADER = '# Netscape HTTP Cookie File\n';
const COOKIE_A = '.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\tfirst\n';
const COOKIE_B = '.youtube.com\tTRUE\t/\tTRUE\t1893456000\tHSID\tsecond\n';

class MemoryRedis {
  private value: string | null = null;
  async set(_key: string, value: string, _mode: 'PX', _ttl: number, _condition: 'NX') {
    if (this.value) return null;
    this.value = value;
    return 'OK';
  }
  async eval(_script: string, _keys: number, ...args: Array<string | number>) {
    if (this.value === String(args[1])) this.value = null;
    return 1;
  }
}

const roots: string[] = [];
async function createStore() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-cookie-test-'));
  roots.push(root);
  return {
    root,
    file: path.join(root, 'secrets', 'youtube', 'cookies.txt'),
    store: new YouTubeCookieStore(path.join(root, 'secrets', 'youtube', 'cookies.txt'), new MemoryRedis()),
  };
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('YouTubeCookieStore', () => {
  it('rejects non-Netscape input without touching an existing jar', async () => {
    const { store, file } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A));
    await expect(store.upload(Buffer.from('not a cookie file'))).rejects.toThrow('COOKIE_FILE_NOT_NETSCAPE');
    expect(await fs.readFile(file, 'utf8')).toBe(HEADER + COOKIE_A);
  });

  it('validates Netscape records and rejects malformed rows', () => {
    expect(() => validateNetscapeCookieFile(Buffer.from(HEADER + COOKIE_A))).not.toThrow();
    expect(() => validateNetscapeCookieFile(Buffer.from(HEADER + 'broken\trow\n'))).toThrow(
      'COOKIE_FILE_INVALID_RECORD',
    );
  });

  it('rejects oversized cookie files and accepts HttpOnly Netscape rows', () => {
    const httpOnly = Buffer.from(HEADER + '#HttpOnly_.youtube.com\\tTRUE\\t/\\tTRUE\\t1893456000\\tSID\\tsecret\\n');
    expect(() => validateNetscapeCookieFile(httpOnly)).not.toThrow();
    expect(() => validateNetscapeCookieFile(Buffer.alloc(YOUTUBE_COOKIE_MAX_BYTES + 1))).toThrow('COOKIE_FILE_TOO_LARGE');
  });
  it('stores uploaded jars with restrictive permissions and reports status', async () => {
    const { store, file } = await createStore();
    const status = await store.upload(Buffer.from(HEADER + COOKIE_A));
    expect(status.configured).toBe(true);
    expect(status.bytes).toBeGreaterThan(0);
    if (process.platform !== 'win32') {
      expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    }
  });

  it('creates and removes an isolated private cookie copy', async () => {
    const { store, file } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A));
    const privateCopy = await store.createPrivateCopy();
    expect(privateCopy).not.toBeNull();
    expect(privateCopy).not.toBe(file);
    expect(await fs.readFile(privateCopy!, 'utf8')).toBe(HEADER + COOKIE_A);
    await store.disposePrivateCopy(privateCopy!);
    await expect(fs.access(path.dirname(privateCopy!))).rejects.toThrow();
  });

  it('merges changed cookies into the latest jar without dropping unrelated cookies', async () => {
    const { store, file } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A + COOKIE_B));
    const privateCopy = await store.createPrivateCopy();
    const changed = COOKIE_A.replace('first', 'rotated');
    await fs.writeFile(privateCopy!, HEADER + changed);
    await store.mergePrivateCopy(privateCopy!);
    const merged = await fs.readFile(file, 'utf8');
    expect(merged).toContain(changed.trim());
    expect(merged).toContain(COOKIE_B.trim());
    await store.disposePrivateCopy(privateCopy!);
  });

  it('does not overwrite a newer shared cookie with an unchanged stale private copy', async () => {
    const { store, file } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A));
    const olderCopy = await store.createPrivateCopy();
    const newerCopy = await store.createPrivateCopy();
    await fs.writeFile(newerCopy!, HEADER + COOKIE_A.replace('first', 'new-value'));
    await store.mergePrivateCopy(newerCopy!);
    await store.mergePrivateCopy(olderCopy!);
    expect(await fs.readFile(file, 'utf8')).toContain('new-value');
    await store.disposePrivateCopy(olderCopy!);
    await store.disposePrivateCopy(newerCopy!);
  });
  it('does not merge an old private copy after the administrator replaces the jar', async () => {
    const { store, file } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A));
    const privateCopy = await store.createPrivateCopy();
    await fs.writeFile(privateCopy!, HEADER + COOKIE_A.replace('first', 'stale-refresh'));
    await store.upload(Buffer.from(HEADER + COOKIE_B));
    await store.mergePrivateCopy(privateCopy!);
    const current = await fs.readFile(file, 'utf8');
    expect(current).toContain(COOKIE_B.trim());
    expect(current).not.toContain('stale-refresh');
    await store.disposePrivateCopy(privateCopy!);
  });

  it('does not recreate cookies when a download finishes after the jar was deleted', async () => {
    const { store, file } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A));
    const privateCopy = await store.createPrivateCopy();
    await fs.writeFile(privateCopy!, HEADER + COOKIE_A.replace('first', 'rotated'));
    await store.remove();
    await store.mergePrivateCopy(privateCopy!);
    await expect(fs.access(file)).rejects.toThrow();
    await store.disposePrivateCopy(privateCopy!);
  });
  it('refreshes Google cookies and verifies the YouTube signed-in state', async () => {
    const { store, file } = await createStore();
    const googleSession = '.google.com\tTRUE\t/\tTRUE\t1893456000\tSID\tgoogle-session\n';
    await store.upload(Buffer.from(HEADER + googleSession));
    const calls: Array<{ url: string; cookie: string }> = [];
    const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, cookie: headers.Cookie ?? '' });
      if (url.includes('/RotateCookies')) {
        return new Response('', { status: 200, headers: { 'set-cookie': '__Secure-1PSIDTS=rotated; Domain=.google.com; Path=/; Secure; HttpOnly' } });
      }
      return new Response('{"LOGGED_IN":true}', { status: 200, headers: { 'set-cookie': 'VISITOR_INFO1_LIVE=updated; Domain=.youtube.com; Path=/; Secure' } });
    };
    const service = new YouTubeCookieRefreshService(store, fetcher);
    const health = await service.refresh();
    expect(health.state).toBe('valid');
    expect(calls.some((call) => call.url === 'https://accounts.google.com/RotateCookies' && call.cookie.includes('SID=google-session'))).toBe(true);
    expect(await fs.readFile(file, 'utf8')).toContain('#HttpOnly_.google.com');
    expect(await fs.readFile(file, 'utf8')).toContain('__Secure-1PSIDTS\trotated');
    expect(await fs.readFile(file, 'utf8')).toContain('VISITOR_INFO1_LIVE\tupdated');
  });

  it('classifies YouTube anti-bot pages in persistent session health', async () => {
    const { store } = await createStore();
    const googleSession = '.google.com\tTRUE\t/\tTRUE\t1893456000\tSID\tgoogle-session\n';
    await store.upload(Buffer.from(HEADER + googleSession));
    const service = new YouTubeCookieRefreshService(store, async (input) =>
      String(input).includes('/RotateCookies')
        ? new Response('', { status: 200 })
        : new Response("Sign in to confirm you're not a bot", { status: 200 }),
    );
    const health = await service.refresh();
    expect(health.state).toBe('bot_check');
    expect(health.botCheckAt).toBeTruthy();
    expect((await store.status()).health.state).toBe('bot_check');
  });
  it('reports no_account without making network requests', async () => {
    const { store } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_B));
    let called = false;
    const service = new YouTubeCookieRefreshService(store, async () => { called = true; return new Response(''); });
    const health = await service.refresh();
    expect(health.state).toBe('no_account');
    expect(called).toBe(false);
  });
  it('removes the shared jar and reports an unconfigured state', async () => {
    const { store } = await createStore();
    await store.upload(Buffer.from(HEADER + COOKIE_A));
    await store.remove();
    expect(await store.status()).toMatchObject({ configured: false, bytes: 0, updatedAt: null, health: { state: 'unknown' } });
  });
});
