import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  fetchArtworkSafely,
  isPublicArtworkAddress,
  orderPublicArtworkAddresses,
  selectPublicArtworkAddress,
} from '../../apps/worker/src/safe-artwork-fetch.js';

const execFileAsync = promisify(execFile);

async function makeValidPng(): Promise<Buffer> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-safe-art-'));
  try {
    const out = path.join(dir, 'cover.png');
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x1DB954:s=32x32',
      '-frames:v', '1', out,
    ]);
    return await fs.readFile(out);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe('safe artwork fetch SSRF guards', () => {
  it('accepts globally routable IPv4 and IPv6 addresses', () => {
    expect(isPublicArtworkAddress('8.8.8.8')).toBe(true);
    expect(isPublicArtworkAddress('1.1.1.1')).toBe(true);
    expect(isPublicArtworkAddress('2606:4700:4700::1111')).toBe(true);
  });

  it('rejects DNS answers containing even one non-public address', () => {
    expect(() => selectPublicArtworkAddress([{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }])).toThrow(/blocked address/);
    expect(() => orderPublicArtworkAddresses([{ address: '2606:4700:4700::1111', family: 6 }, { address: '127.0.0.1', family: 4 }])).toThrow(/blocked address/);
    expect(selectPublicArtworkAddress([{ address: '1.1.1.1', family: 4 }])).toEqual({ address: '1.1.1.1', family: 4 });
  });

  it('orders public IPv4 before IPv6 and falls back across all validated public addresses', async () => {
    const png = await makeValidPng();
    const triedAddresses: string[] = [];

    const res = await fetchArtworkSafely('https://i.scdn.co/image/cover.png', {
      retryDelayMs: 1,
      lookupFn: async () => [
        { address: '2606:4700:4700::1111', family: 6 },
        { address: '104.18.10.20', family: 4 },
      ],
      requestFn: async (_url, addr) => {
        triedAddresses.push(addr.address);
        if (addr.address === '104.18.10.20') {
          return {
            status: 200,
            headers: { 'content-type': 'image/png' },
            body: png,
          };
        }
        throw new Error('ENETUNREACH');
      },
    });

    expect(triedAddresses).toEqual(['104.18.10.20']);
    expect(res?.mime).toBe('image/png');
    expect(res?.buffer.equals(png)).toBe(true);

    // Also verify second public address fallback if first public address socket connect fails
    const fallbackAttempts: string[] = [];
    const fallbackRes = await fetchArtworkSafely('https://i.scdn.co/image/cover.png', {
      maxAttempts: 1,
      lookupFn: async () => [
        { address: '2606:4700:4700::1111', family: 6 },
        { address: '104.18.10.20', family: 4 },
      ],
      requestFn: async (_url, addr) => {
        fallbackAttempts.push(addr.address);
        if (addr.family === 4) {
          throw new Error('ECONNRESET');
        }
        return {
          status: 200,
          headers: { 'content-type': 'image/png' },
          body: png,
        };
      },
    });

    expect(fallbackAttempts).toEqual(['104.18.10.20', '2606:4700:4700::1111']);
    expect(fallbackRes?.buffer.equals(png)).toBe(true);
  });

  it('aborts an in-flight image request when the download job is cancelled', async () => {
    const controller = new AbortController();
    let startedResolve!: () => void;
    const started = new Promise<void>((resolve) => { startedResolve = resolve; });
    const pending = fetchArtworkSafely('https://i.scdn.co/image/slow-cover.png', {
      signal: controller.signal,
      maxAttempts: 1,
      lookupFn: async () => [{ address: '104.18.10.20', family: 4 }],
      requestFn: async (_url, _address, signal) => {
        startedResolve();
        return await new Promise((_resolve, reject) => {
          if (signal.aborted) {
            reject(new Error('aborted'));
            return;
          }
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      },
    });

    await started;
    controller.abort();
    await expect(pending).rejects.toThrow(/aborted/i);
  });

  it('rejects corrupt non-image payloads even when Content-Type claims image/jpeg', async () => {
    const htmlPayload = Buffer.from('<html><body>502 Bad Gateway</body></html>', 'utf8');
    const truncatedJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

    for (const payload of [htmlPayload, truncatedJpeg]) {
      const res = await fetchArtworkSafely('https://i.ytimg.com/vi/abc/hqdefault.jpg', {
        maxAttempts: 1,
        lookupFn: async () => [{ address: '142.250.180.14', family: 4 }],
        requestFn: async () => ({
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
          body: payload,
        }),
      });
      expect(res).toBeNull();
    }
  });

  it('retries transient HTTP 503 errors and does not retry 404', async () => {
    const png = await makeValidPng();
    let calls503 = 0;
    const recovered = await fetchArtworkSafely('https://is1-ssl.mzstatic.com/image/thumb/cover.png', {
      maxAttempts: 3,
      retryDelayMs: 1,
      lookupFn: async () => [{ address: '17.253.144.10', family: 4 }],
      requestFn: async () => {
        calls503++;
        if (calls503 < 2) {
          return { status: 503, headers: {}, body: Buffer.from('unavailable') };
        }
        return { status: 200, headers: { 'content-type': 'image/png' }, body: png };
      },
    });
    expect(calls503).toBe(2);
    expect(recovered?.buffer.equals(png)).toBe(true);

    let calls404 = 0;
    const missing = await fetchArtworkSafely('https://i.ytimg.com/vi/missing/maxresdefault.jpg', {
      maxAttempts: 3,
      retryDelayMs: 1,
      lookupFn: async () => [{ address: '142.250.180.14', family: 4 }],
      requestFn: async () => {
        calls404++;
        return { status: 404, headers: {}, body: Buffer.from('not found') };
      },
    });
    expect(calls404).toBe(1);
    expect(missing).toBeNull();
  });

  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '192.0.2.1',
    '192.88.99.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '2001:2::1',
    'ff02::1',
    '2002::1',
  ])('rejects non-public address %s', (address) => {
    expect(isPublicArtworkAddress(address)).toBe(false);
  });

  it('fails closed for loopback and credential-bearing artwork URLs', async () => {
    await expect(fetchArtworkSafely('http://127.0.0.1/image.png')).resolves.toBeNull();
    await expect(fetchArtworkSafely('http://user:pass@example.com/image.png')).resolves.toBeNull();
  });

  it('rejects unsupported URL schemes without making a request', async () => {
    await expect(fetchArtworkSafely('file:///etc/passwd')).resolves.toBeNull();
    await expect(fetchArtworkSafely('data:image/png;base64,AAAA')).resolves.toBeNull();
  });
});

