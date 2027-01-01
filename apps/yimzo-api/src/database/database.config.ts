export interface YimzoDatabaseConfig {
  connectionString: string;
  schema: string;
}

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

export function readYimzoDatabaseConfig(
  env: NodeJS.ProcessEnv = process.env,
): YimzoDatabaseConfig {
  const connectionString = env.YIMZO_DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      'YIMZO_DATABASE_URL is required; the native Yimzo API never falls back to DATABASE_URL.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('YIMZO_DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('YIMZO_DATABASE_URL must use postgres:// or postgresql://.');
  }

  const schema = env.YIMZO_DATABASE_SCHEMA?.trim() || 'yimzo_native';
  if (!IDENTIFIER.test(schema)) {
    throw new Error('YIMZO_DATABASE_SCHEMA must be a safe lowercase PostgreSQL identifier.');
  }
  return { connectionString, schema };
}
