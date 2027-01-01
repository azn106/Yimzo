import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const N = 32_768;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 64 * 1024 * 1024;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, KEY_LENGTH, { N, r: R, p: P, maxmem: MAX_MEMORY }) as Buffer;
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  try {
    const [scheme, nText, rText, pText, saltText, hashText] = encoded.split('$');
    if (scheme !== 'scrypt' || !nText || !rText || !pText || !saltText || !hashText) return false;
    const n = Number(nText), r = Number(rText), p = Number(pText);
    if (n !== N || r !== R || p !== P) return false;
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(hashText, 'base64url');
    if (salt.length !== 16 || expected.length !== KEY_LENGTH) return false;
    const actual = await scrypt(password, salt, KEY_LENGTH, { N: n, r, p, maxmem: MAX_MEMORY }) as Buffer;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function normalizeUsername(value: string): string {
  const username = value.trim();
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('Username must be 3–32 letters, numbers, dots, dashes or underscores.');
  }
  return username;
}

export function validatePassword(value: string): string {
  if (value.length < 8) throw new Error('Use at least 8 characters for the password.');
  if (value.length > 256) throw new Error('Password is too long.');
  return value;
}
