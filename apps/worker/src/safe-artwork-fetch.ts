import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { verifyImageBufferDecodable } from '@yimsta/domain';

const MAX_ARTWORK_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_ATTEMPTS = 3;

export interface ArtworkAddressRecord {
  address: string;
  family: number;
}

export interface FetchArtworkOptions {
  signal?: AbortSignal;
  maxAttempts?: number;
  retryDelayMs?: number;
  lookupFn?: (hostname: string) => Promise<ArtworkAddressRecord[]>;
  requestFn?: (
    url: URL,
    address: ArtworkAddressRecord,
    signal: AbortSignal,
  ) => Promise<{
    status: number;
    headers: http.IncomingHttpHeaders;
    body: Buffer;
  }>;
  verifyDecodable?: boolean;
}

function isPublicIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a === 255 && b === 255 && c === 255) return false;
  return true;
}

export function isPublicArtworkAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPublicIpv4(address);
  if (family !== 6) return false;

  const normalized = address.toLowerCase().split('%')[0];
  // Only globally routable unicast IPv6 (2000::/3) is accepted. This
  // deliberately rejects mapped, transition, local, multicast and reserved ranges.
  if (!/^[23][0-9a-f]{3}:/.test(normalized)) return false;
  const secondHextet = normalized.split(':')[1] || '0';
  if ((normalized.startsWith('2001:') && Number.parseInt(secondHextet, 16) <= 0x01ff) ||
      normalized.startsWith('2001:db8:') || normalized.startsWith('2002:') ||
      normalized.startsWith('3fff:')) return false;
  return true;
}

export function orderPublicArtworkAddresses(
  records: ArtworkAddressRecord[],
): ArtworkAddressRecord[] {
  if (records.length === 0 || records.some((record) => !isPublicArtworkAddress(record.address))) {
    throw new Error('Artwork host resolves to a blocked address');
  }
  // Prefer public IPv4 before IPv6 so dual-stack CDNs work reliably inside IPv4-only Docker bridges,
  // while still keeping every validated public address available as a fallback.
  const ipv4 = records.filter((record) => record.family === 4 || net.isIP(record.address) === 4);
  const ipv6 = records.filter((record) => record.family === 6 || net.isIP(record.address) === 6);
  const ordered = [...ipv4, ...ipv6];
  return ordered.length > 0 ? ordered : [...records];
}

export function selectPublicArtworkAddress(
  records: ArtworkAddressRecord[],
): ArtworkAddressRecord {
  return orderPublicArtworkAddresses(records)[0];
}

async function resolvePublicAddresses(
  rawHostname: string,
  lookupFn?: (hostname: string) => Promise<ArtworkAddressRecord[]>,
): Promise<ArtworkAddressRecord[]> {
  const hostname = rawHostname.replace(/^\[|\]$/g, '');
  const ipFamily = net.isIP(hostname);
  if (ipFamily) {
    return orderPublicArtworkAddresses([{ address: hostname, family: ipFamily }]);
  }
  const records = lookupFn
    ? await lookupFn(hostname)
    : await dns.lookup(hostname, { all: true, verbatim: true });
  return orderPublicArtworkAddresses(records);
}

class BlockedArtworkAddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedArtworkAddressError';
  }
}

class HttpStatusError extends Error {
  constructor(public readonly status: number) {
    super(`Artwork HTTP status ${status}`);
    this.name = 'HttpStatusError';
  }
}

function defaultRequestToAddress(
  url: URL,
  address: ArtworkAddressRecord,
  signal: AbortSignal,
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const pinnedLookup = ((
      _hostname: string,
      _options: unknown,
      callback: (error: NodeJS.ErrnoException | null, resolvedAddress: string, family: number) => void,
    ) => {
      callback(null, address.address, address.family);
    }) as never;

    const req = transport.request(url, {
      method: 'GET',
      headers: {
        accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
        'user-agent': 'Yimzo/1.0 artwork fetcher',
      },
      lookup: pinnedLookup,
      servername: net.isIP(hostname) ? undefined : hostname,
    }, (res) => {
      const declaredLength = Number(res.headers['content-length']);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_ARTWORK_BYTES) {
        req.destroy(new Error('Artwork response exceeds 10 MB'));
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (chunk: Buffer | string) => {
        const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += part.length;
        if (total > MAX_ARTWORK_BYTES) {
          req.destroy(new Error('Artwork response exceeds 10 MB'));
          return;
        }
        chunks.push(part);
      });
      res.on('end', () => resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: Buffer.concat(chunks, total),
      }));
      res.on('error', reject);
    });

    const abort = () => req.destroy(new Error('Artwork request timed out or was aborted'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    req.setTimeout(REQUEST_TIMEOUT_MS, abort);
    req.on('error', reject);
    req.on('close', () => signal.removeEventListener('abort', abort));
    req.end();
  });
}

async function requestWithAddressFallback(
  url: URL,
  signal: AbortSignal,
  options?: FetchArtworkOptions,
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  let addresses: ArtworkAddressRecord[];
  try {
    addresses = await resolvePublicAddresses(url.hostname, options?.lookupFn);
  } catch (error) {
    throw new BlockedArtworkAddressError(
      error instanceof Error ? error.message : 'Artwork host resolves to a blocked address',
    );
  }

  const doRequest = options?.requestFn ?? defaultRequestToAddress;
  let lastError: unknown = null;
  for (const address of addresses) {
    if (signal.aborted) {
      throw new Error('Artwork request was aborted');
    }
    try {
      return await doRequest(url, address, signal);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Artwork request failed across all public addresses');
}

function isRetryableArtworkStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error('Artwork request was aborted'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Artwork request was aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function validateArtworkImageBuffer(
  buffer: Buffer,
): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
  const verified = await verifyImageBufferDecodable(buffer);
  if (!verified) return null;
  return { buffer, mime: verified.mime };
}

async function fetchArtworkOnce(
  input: string,
  options?: FetchArtworkOptions,
): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
  let current: URL;
  try {
    current = new URL(input);
  } catch {
    return null;
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (options?.signal?.aborted) controller.abort();
  else options?.signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      if (current.protocol !== 'http:' && current.protocol !== 'https:') return null;
      if (current.username || current.password || (current.port && current.port !== '80' && current.port !== '443')) {
        return null;
      }

      const response = await requestWithAddressFallback(current, controller.signal, options);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.location;
        if (!location || redirects === MAX_REDIRECTS) return null;
        current = new URL(location, current);
        continue;
      }
      if (isRetryableArtworkStatus(response.status)) {
        throw new HttpStatusError(response.status);
      }
      if (response.status < 200 || response.status >= 300 || response.body.length === 0) {
        return null;
      }

      const body = response.body;
      const shouldVerifyDecodable = options?.verifyDecodable !== false;
      if (shouldVerifyDecodable) {
        return await validateArtworkImageBuffer(body);
      }
      const isJpeg = body.length >= 12 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
      const isPng = body.length >= 12 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const isWebp = body.length >= 12 && body.subarray(0, 4).toString('ascii') === 'RIFF' && body.subarray(8, 12).toString('ascii') === 'WEBP';
      if (!isJpeg && !isPng && !isWebp) return null;
      return {
        buffer: body,
        mime: isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg',
      };
    }
    return null;
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export async function fetchArtworkSafely(
  input: string,
  options?: FetchArtworkOptions,
): Promise<{ buffer: Buffer; mime?: string } | null> {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const retryDelayMs = options?.retryDelayMs ?? (process.env.NODE_ENV === 'test' ? 10 : 250);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (options?.signal?.aborted) throw new Error('Artwork request was aborted');
    try {
      const result = await fetchArtworkOnce(input, options);
      return result;
    } catch (error) {
      if (options?.signal?.aborted) throw new Error('Artwork request was aborted');
      if (error instanceof BlockedArtworkAddressError) {
        return null;
      }
      if (error instanceof HttpStatusError && !isRetryableArtworkStatus(error.status)) {
        return null;
      }
      if (attempt + 1 < maxAttempts) {
        await sleep(retryDelayMs * (attempt + 1), options?.signal);
        continue;
      }
      return null;
    }
  }
  return null;
}

