import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const YOUTUBE_COOKIE_MAX_BYTES = 2 * 1024 * 1024;
const NETSCAPE_HEADER = '# Netscape HTTP Cookie File';
const LOCK_KEY = 'yimzo:youtube:cookies:write-lock';
const RELEASE_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

export interface CookieRedisLock {
  set(key: string, value: string, mode: 'PX', ttlMs: number, condition: 'NX'): Promise<unknown>;
  eval(script: string, numberOfKeys: number, ...args: Array<string | number>): Promise<unknown>;
}

export type YouTubeCookieHealthState = 'unknown' | 'valid' | 'signed_out' | 'no_account' | 'error' | 'bot_check';

export interface YouTubeCookieHealth {
  state: YouTubeCookieHealthState;
  checkedAt: string | null;
  refreshedAt: string | null;
  botCheckAt: string | null;
  message: string | null;
}

export interface CookieStoreStatus {
  configured: boolean;
  bytes: number;
  updatedAt: string | null;
  health: YouTubeCookieHealth;
}

function cookieKey(line: string): string | null {
  if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) return null;
  const fields = line.split('\t');
  if (fields.length !== 7) return null;
  const domain = fields[0].replace(/^#HttpOnly_/, '');
  return [domain.toLowerCase(), fields[2], fields[5]].join('\t');
}

export function validateNetscapeCookieFile(input: Buffer): void {
  if (!input.length) throw new Error('COOKIE_FILE_EMPTY');
  if (input.length > YOUTUBE_COOKIE_MAX_BYTES) throw new Error('COOKIE_FILE_TOO_LARGE');
  const text = input.toString('utf8');
  if (text.includes('\u0000') || text.includes('\ufffd')) throw new Error('COOKIE_FILE_INVALID_ENCODING');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!lines.some((line) => line.trim() === NETSCAPE_HEADER || line.trim() === '# HTTP Cookie File')) {
    throw new Error('COOKIE_FILE_NOT_NETSCAPE');
  }
  let records = 0;
  for (const line of lines) {
    if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue;
    const fields = line.split('\t');
    if (fields.length !== 7 || !fields[0].replace(/^#HttpOnly_/, '') || !fields[2] || !fields[5]) {
      throw new Error('COOKIE_FILE_INVALID_RECORD');
    }
    if (!/^-?\d+$/.test(fields[4])) throw new Error('COOKIE_FILE_INVALID_EXPIRY');
    records++;
  }
  if (!records) throw new Error('COOKIE_FILE_NO_COOKIES');
}

/** A Redis-coordinated cookie jar. Only short file mutations hold the distributed lock. */
export class YouTubeCookieStore {
  constructor(
    private readonly filePath: string,
    private readonly redis: CookieRedisLock,
    private readonly lockTtlMs = 15_000,
  ) {}

  private get generationPath(): string { return `${this.filePath}.generation`; }
  private get healthPath(): string { return `${this.filePath}.health.json`; }

  async getHealth(): Promise<YouTubeCookieHealth> {
    try {
      const parsed = JSON.parse(await fs.readFile(this.healthPath, 'utf8')) as Partial<YouTubeCookieHealth>;
      return {
        state: parsed.state ?? 'unknown',
        checkedAt: parsed.checkedAt ?? null,
        refreshedAt: parsed.refreshedAt ?? null,
        botCheckAt: parsed.botCheckAt ?? null,
        message: parsed.message ?? null,
      };
    } catch {
      return { state: 'unknown', checkedAt: null, refreshedAt: null, botCheckAt: null, message: null };
    }
  }

  async setHealth(health: YouTubeCookieHealth): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    await fs.chmod(path.dirname(this.filePath), 0o700);
    const temp = `${this.healthPath}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.writeFile(temp, JSON.stringify(health), { mode: 0o600, flag: 'wx' });
      await fs.rename(temp, this.healthPath);
      await fs.chmod(this.healthPath, 0o600);
    } finally {
      await fs.rm(temp, { force: true }).catch(() => undefined);
    }
  }

  private async readGeneration(): Promise<string> {
    try { return (await fs.readFile(this.generationPath, 'utf8')).trim() || '0'; } catch { return '0'; }
  }

  private async bumpGeneration(): Promise<string> {
    const next = (BigInt(await this.readGeneration()) + 1n).toString();
    const temp = `${this.generationPath}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.writeFile(temp, next, { mode: 0o600, flag: 'wx' });
      await fs.rename(temp, this.generationPath);
      await fs.chmod(this.generationPath, 0o600);
    } finally {
      await fs.rm(temp, { force: true }).catch(() => undefined);
    }
    return next;
  }

  private async withWriteLock<T>(operation: () => Promise<T>): Promise<T> {
    const token = crypto.randomUUID();
    const deadline = Date.now() + this.lockTtlMs;
    while (Date.now() < deadline) {
      const acquired = await this.redis.set(LOCK_KEY, token, 'PX', this.lockTtlMs, 'NX');
      if (acquired === 'OK') {
        try {
          return await operation();
        } finally {
          await this.redis.eval(RELEASE_LOCK_SCRIPT, 1, LOCK_KEY, token).catch(() => undefined);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('COOKIE_STORE_BUSY');
  }

  async status(): Promise<CookieStoreStatus> {
    try {
      const stat = await fs.stat(this.filePath);
      return { configured: stat.isFile() && stat.size > 0, bytes: stat.size, updatedAt: stat.mtime.toISOString(), health: await this.getHealth() };
    } catch {
      return { configured: false, bytes: 0, updatedAt: null, health: await this.getHealth() };
    }
  }

  async upload(input: Buffer): Promise<CookieStoreStatus> {
    validateNetscapeCookieFile(input);
    return this.withWriteLock(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
      await fs.chmod(path.dirname(this.filePath), 0o700);
      const tempPath = path.join(path.dirname(this.filePath), `.cookies-${crypto.randomUUID()}.tmp`);
      try {
        await fs.writeFile(tempPath, input, { mode: 0o600, flag: 'wx' });
        await fs.chmod(tempPath, 0o600);
        await this.bumpGeneration();
        await fs.rename(tempPath, this.filePath);
        await fs.chmod(this.filePath, 0o600);
        await this.setHealth({ state: 'unknown', checkedAt: null, refreshedAt: null, botCheckAt: null, message: null });
      } finally {
        await fs.rm(tempPath, { force: true }).catch(() => undefined);
      }
      return this.status();
    });
  }

  async remove(): Promise<void> {
    await this.withWriteLock(async () => {
      await this.bumpGeneration();
      await fs.rm(this.filePath, { force: true });
      await this.setHealth({ state: 'unknown', checkedAt: null, refreshedAt: null, botCheckAt: null, message: null });
    });
  }

  /** Creates an isolated 0600 copy for one yt-dlp process. Caller must dispose it. */
  async createPrivateCopy(): Promise<string | null> {
    return this.withWriteLock(async () => {
      try { await fs.access(this.filePath); } catch { return null; }
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-youtube-cookies-'));
      await fs.chmod(dir, 0o700);
      const copyPath = path.join(dir, 'cookies.txt');
      try {
        await fs.copyFile(this.filePath, copyPath);
        await fs.chmod(copyPath, 0o600);
        await fs.copyFile(this.filePath, path.join(dir, 'baseline.txt'));
        await fs.chmod(path.join(dir, 'baseline.txt'), 0o600);
        await fs.writeFile(path.join(dir, '.generation'), await this.readGeneration(), { mode: 0o600, flag: 'wx' });
        return copyPath;
      } catch (error) {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
    });
  }

  /** Merge a yt-dlp-mutated private jar into the newest shared jar without clobbering unrelated rows. */
  async mergePrivateCopy(privatePath: string): Promise<void> {
    const privateDir = path.dirname(privatePath);
    if (path.basename(privatePath) !== 'cookies.txt' || !path.basename(privateDir).startsWith('yimzo-youtube-cookies-')) {
      throw new Error('COOKIE_TEMP_PATH_INVALID');
    }
    let incoming: Buffer;
    try {
      incoming = await fs.readFile(privatePath);
    } catch {
      return;
    }
    if (!incoming.length || incoming.length > YOUTUBE_COOKIE_MAX_BYTES) return;
    const incomingText = incoming.toString('utf8');
    const incomingLines = incomingText.replace(/^\uFEFF/, '').split(/\r?\n/);
    const incomingCookies = new Map<string, string>();
    for (const line of incomingLines) {
      const key = cookieKey(line);
      if (key) incomingCookies.set(key, line);
    }
    let baselineText = '';
    try { baselineText = await fs.readFile(path.join(path.dirname(privatePath), 'baseline.txt'), 'utf8'); } catch { return; }
    const baselineCookies = new Map<string, string>();
    for (const line of baselineText.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const key = cookieKey(line);
      if (key) baselineCookies.set(key, line);
    }
    const changedCookies = new Map<string, string>();
    for (const [key, line] of incomingCookies) {
      if (baselineCookies.get(key) !== line) changedCookies.set(key, line);
    }
    if (!changedCookies.size) return;

    await this.withWriteLock(async () => {
      const privateGeneration = await fs.readFile(path.join(path.dirname(privatePath), '.generation'), 'utf8').catch(() => '');
      if (!privateGeneration || privateGeneration.trim() !== await this.readGeneration()) return;
      let currentText = NETSCAPE_HEADER + '\n';
      try {
        currentText = await fs.readFile(this.filePath, 'utf8');
      } catch {
        // The shared jar may have been removed while the job was running.
      }
      const currentLines = currentText.replace(/^\uFEFF/, '').split(/\r?\n/);
      const merged: string[] = [];
      const seen = new Set<string>();
      for (const line of currentLines) {
        const key = cookieKey(line);
        if (!key) {
          if (line && !merged.includes(line)) merged.push(line);
          continue;
        }
        if (changedCookies.has(key)) {
          merged.push(changedCookies.get(key)!);
          seen.add(key);
        } else {
          merged.push(line);
        }
      }
      for (const [key, line] of changedCookies) {
        if (!seen.has(key)) merged.push(line);
      }
      const output = Buffer.from(merged.join('\n').replace(/\n*$/, '\n'), 'utf8');
      validateNetscapeCookieFile(output);
      await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
      await fs.chmod(path.dirname(this.filePath), 0o700);
      const tempPath = path.join(path.dirname(this.filePath), `.cookies-${crypto.randomUUID()}.tmp`);
      try {
        await fs.writeFile(tempPath, output, { mode: 0o600, flag: 'wx' });
        await fs.rename(tempPath, this.filePath);
        await fs.chmod(this.filePath, 0o600);
      } finally {
        await fs.rm(tempPath, { force: true }).catch(() => undefined);
      }
    });
  }

  async disposePrivateCopy(privatePath: string): Promise<void> {
    const dir = path.dirname(privatePath);
    if (path.basename(privatePath) !== 'cookies.txt' || !path.basename(dir).startsWith('yimzo-youtube-cookies-')) {
      throw new Error('COOKIE_TEMP_PATH_INVALID');
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
}
