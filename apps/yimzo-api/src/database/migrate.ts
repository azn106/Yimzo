import { migrateFromEnvironment } from './migration-runner.js';

migrateFromEnvironment().catch((error: unknown) => {
  console.error('Yimzo native database migration failed:', error);
  process.exitCode = 1;
});
