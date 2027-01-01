import { describe, expect, it } from 'vitest';
import { hashPassword, normalizeUsername, validatePassword, verifyPassword } from './password.js';

describe('Yimzo password policy', () => {
  it('hashes passwords with scrypt and verifies without storing plaintext', async () => {
    const encoded = await hashPassword('correct horse battery staple');
    expect(encoded).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(encoded).not.toContain('correct horse');
    await expect(verifyPassword('correct horse battery staple', encoded)).resolves.toBe(true);
    await expect(verifyPassword('incorrect password', encoded)).resolves.toBe(false);
  });

  it('enforces Downtify username and password limits', () => {
    expect(normalizeUsername('music.admin')).toBe('music.admin');
    expect(() => normalizeUsername('ab')).toThrow('3–32');
    expect(() => normalizeUsername('bad name')).toThrow('3–32');
    expect(validatePassword('12345678')).toBe('12345678');
    expect(() => validatePassword('short')).toThrow('8 characters');
  });
});
