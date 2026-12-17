import dns from 'node:dns/promises';
import net from 'node:net';
import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { ArtworkSourceUrlSchema } from '@yimsta/contracts';

const MAX_UPLOADED_ARTWORK_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 5_000;

export type ValidatedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export function detectValidatedImageFormat(data: Buffer): ValidatedImageMime | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    data.length >= 8 &&
    data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString('ascii') === 'RIFF' &&
    data.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function isPublicIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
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

export function isPublicIpAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPublicIpv4(address);
  if (family !== 6) return false;

  const normalized = address.toLowerCase().split('%')[0];
  if (!/^[23][0-9a-f]{3}:/.test(normalized)) return false;
  const secondHextet = normalized.split(':')[1] || '0';
  if (
    (normalized.startsWith('2001:') && Number.parseInt(secondHextet, 16) <= 0x01ff) ||
    normalized.startsWith('2001:db8:') ||
    normalized.startsWith('2002:') ||
    normalized.startsWith('3fff:')
  ) {
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BadRequestException('Invalid artwork URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new BadRequestException('Artwork URL must use HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new BadRequestException('Artwork URL cannot contain embedded credentials');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new BadRequestException('Artwork URL cannot target non-standard ports');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new BadRequestException('Artwork URL host is not permitted');
  }

  const literalFamily = net.isIP(host);
  if (literalFamily) {
    if (!isPublicIpAddress(host)) {
      throw new BadRequestException('Artwork URL cannot target private or loopback networks');
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new BadRequestException('Artwork host could not be resolved');
  }

  if (addresses.length === 0 || addresses.some((entry) => !isPublicIpAddress(entry.address))) {
    throw new BadRequestException('Artwork URL resolves to a restricted network address');
  }

  return parsed;
}

export async function fetchSafeExternalArtwork(
  rawUrl: string,
): Promise<{ buffer: Buffer; mime: ValidatedImageMime }> {
  let currentUrl = rawUrl;
  let response: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validatedUrl = await assertSafeExternalUrl(currentUrl);
    response = await fetch(validatedUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': 'Yimzo/1.0 artwork fetcher',
        Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) {
        throw new BadRequestException('Artwork URL redirect could not be followed');
      }
      currentUrl = new URL(location, validatedUrl).toString();
      continue;
    }
    break;
  }

  if (!response?.ok) {
    throw new BadRequestException('Artwork URL did not return a valid HTTP 200 image');
  }

  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOADED_ARTWORK_BYTES) {
    throw new BadRequestException('Artwork exceeds the 5 MB size limit');
  }

  if (!response.body) {
    throw new BadRequestException('Artwork response body was empty');
  }

  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    total += chunk.length;
    if (total > MAX_UPLOADED_ARTWORK_BYTES) {
      await reader.cancel().catch(() => {});
      throw new BadRequestException('Artwork exceeds the 5 MB size limit');
    }
    chunks.push(chunk);
  }

  const buffer = Buffer.concat(chunks);
  const detectedMime = detectValidatedImageFormat(buffer);
  if (!detectedMime) {
    throw new BadRequestException('Artwork must be a valid JPEG, PNG, or WebP image');
  }

  return { buffer, mime: detectedMime };
}

export async function extractUploadedArtworkPayload(
  req: Request,
  file?: { buffer?: Buffer; mimetype?: string },
): Promise<{ buffer: Buffer; mime: ValidatedImageMime; sourceUrl?: string }> {
  if (file?.buffer?.length) {
    if (file.buffer.length > MAX_UPLOADED_ARTWORK_BYTES) {
      throw new BadRequestException('Artwork exceeds the 5 MB size limit');
    }
    const mime = detectValidatedImageFormat(file.buffer);
    if (!mime) {
      throw new BadRequestException('Uploaded artwork must be JPEG, PNG, or WebP');
    }
    return { buffer: file.buffer, mime };
  }

  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType.startsWith('image/')) {
    let data: Buffer;
    if (Buffer.isBuffer(req.body)) {
      data = req.body;
    } else {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req as unknown as AsyncIterable<Uint8Array>) {
        const bytes = Buffer.from(chunk);
        total += bytes.length;
        if (total > MAX_UPLOADED_ARTWORK_BYTES) {
          throw new BadRequestException('Artwork exceeds the 5 MB size limit');
        }
        chunks.push(bytes);
      }
      data = Buffer.concat(chunks);
    }

    if (!data.length) {
      throw new BadRequestException('Artwork payload was empty');
    }
    const mime = detectValidatedImageFormat(data);
    if (!mime) {
      throw new BadRequestException('Uploaded artwork must be JPEG, PNG, or WebP');
    }
    return { buffer: data, mime };
  }

  const parsed = ArtworkSourceUrlSchema.safeParse(req.body);
  if (parsed.success) {
    const fetched = await fetchSafeExternalArtwork(parsed.data.url);
    return { ...fetched, sourceUrl: parsed.data.url };
  }

  throw new BadRequestException('Provide an image upload ("file" multipart field or image/* body) or JSON { url }');
}
