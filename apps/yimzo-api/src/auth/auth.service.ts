import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { YimzoDatabase } from '../database/yimzo-database.service.js';
import { normalizeUsername, verifyPassword } from './password.js';

const SESSION_DAYS = 30;
const SESSION_COOKIE = 'downtify_session';
const DUMMY_PASSWORD_HASH = 'scrypt$32768$8$1$AAECAwQFBgcICQoLDA0ODw$1PCdQIbKymqq-TuldbJ2FGttUEH4NJZt2y0nl3xHqku0rveXCbiQLuqmH0mU3x4vPMv5y1Np_1LuVedLpcgp6Q';

export interface UserRow {
  id: string;
  username: string;
  role: 'admin' | 'user';
  default_password: boolean;
}

@Injectable()
export class YimzoAuthService {
  constructor(private readonly db: YimzoDatabase) {}

  async login(usernameInput: string, password: string, userAgent = ''): Promise<{ token: string; user: UserRow }> {
    let username: string;
    try { username = normalizeUsername(usernameInput).toLowerCase(); }
    catch { username = usernameInput.trim().toLowerCase().slice(0, 32); }
    const users = this.db.table('users');
    const result = await this.db.query<UserRow & { password_hash: string }>(
      `SELECT id, username, role, default_password, password_hash FROM ${users} WHERE username_normalized = $1 LIMIT 1`,
      [username],
    );
    const user = result.rows[0];
    const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || !valid) throw new UnauthorizedException('Wrong username or password');

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.db.query(
      `INSERT INTO ${this.db.table('sessions')} (id, user_id, token_hash, expires_at, client_name) VALUES ($1, $2, $3, now() + ($4 * interval '1 day'), $5)`,
      [randomUUID(), user.id, tokenHash, SESSION_DAYS, userAgent.slice(0, 256)],
    );
    await this.db.query(
      `UPDATE ${users} SET last_login_at = now() WHERE id = $1`,
      [user.id],
    );
    return { token, user: this.publicUser(user) };
  }

  async session(token: string): Promise<UserRow | null> {
    if (!token) return null;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const result = await this.db.query<UserRow>(
      `SELECT u.id, u.username, u.role, u.default_password
       FROM ${this.db.table('sessions')} s
       JOIN ${this.db.table('users')} u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
       LIMIT 1`,
      [tokenHash],
    );
    return result.rows[0] ?? null;
  }

  async logout(token: string): Promise<void> {
    if (!token) return;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.db.query(
      `UPDATE ${this.db.table('sessions')} SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    );
  }

  publicUser(user: UserRow): UserRow {
    return { id: user.id, username: user.username, role: user.role, default_password: user.default_password };
  }

  static cookieName(): string { return SESSION_COOKIE; }
}
