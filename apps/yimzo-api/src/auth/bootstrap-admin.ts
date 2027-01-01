import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { readYimzoDatabaseConfig } from '../database/database.config.js';
import { hashPassword, normalizeUsername, validatePassword } from './password.js';

async function bootstrapAdmin(): Promise<void> {
  const username = normalizeUsername(process.env.YIMZO_BOOTSTRAP_ADMIN_USERNAME ?? 'admin');
  const password = validatePassword(process.env.YIMZO_BOOTSTRAP_ADMIN_PASSWORD ?? '');
  const config = readYimzoDatabaseConfig();
  const pool = new Pool({ connectionString: config.connectionString });
  const users = `"${config.schema}"."users"`;
  try {
    const existing = await pool.query(`SELECT 1 FROM ${users} LIMIT 1`);
    if (existing.rowCount) throw new Error('Yimzo already has an account; bootstrap will not modify existing users.');
    const hash = await hashPassword(password);
    await pool.query(
      `INSERT INTO ${users} (id, username, username_normalized, password_hash, role, default_password) VALUES ($1, $2, $3, $4, 'admin', false)`,
      [randomUUID(), username, username.toLowerCase(), hash],
    );
    console.info('Created the first Yimzo administrator account.');
  } finally {
    await pool.end();
  }
}

bootstrapAdmin().catch((error: unknown) => {
  console.error('Yimzo administrator bootstrap failed:', error);
  process.exitCode = 1;
});
