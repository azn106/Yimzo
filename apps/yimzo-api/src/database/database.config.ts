export interface YimzoDatabaseConfig {
  connectionString: string;
  schema: string;
}

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

function readUrl(
  variable: 'YIMZO_DATABASE_URL' | 'YIMZO_MIGRATION_DATABASE_URL',
  env: NodeJS.ProcessEnv,
): string {
  const connectionString = env[variable]?.trim();
  if (!connectionString) {
    throw new Error(
      variable + ' is required; native Yimzo never falls back to legacy DATABASE_URL.',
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

  return connectionString;
}

function readSchema(env: NodeJS.ProcessEnv): string {
  const schema = env.YIMZO_DATABASE_SCHEMA?.trim() || 'yimzo_native';
  if (!IDENTIFIER.test(schema)) {
    throw new Error('YIMZO_DATABASE_SCHEMA must be a safe lowercase PostgreSQL identifier.');
  }
  return schema;
}

export function readYimzoDatabaseConfig(env: NodeJS.ProcessEnv = process.env): YimzoDatabaseConfig {
  return { connectionString: readUrl('YIMZO_DATABASE_URL', env), schema: readSchema(env) };
}

export function readYimzoMigrationDatabaseConfig(env: NodeJS.ProcessEnv = process.env): YimzoDatabaseConfig {
  return { connectionString: readUrl('YIMZO_MIGRATION_DATABASE_URL', env), schema: readSchema(env) };
}

