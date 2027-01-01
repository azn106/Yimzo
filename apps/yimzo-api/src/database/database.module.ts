import { Global, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { readYimzoDatabaseConfig } from './database.config.js';
import { YIMZO_DATABASE_POOL } from './database.tokens.js';
import { YimzoDatabase } from './yimzo-database.service.js';

@Global()
@Module({
  providers: [
    {
      provide: YIMZO_DATABASE_POOL,
      useFactory: () => {
        const config = readYimzoDatabaseConfig();
        return {
          pool: new Pool({ connectionString: config.connectionString, max: 10, idleTimeoutMillis: 30_000 }),
          schema: config.schema,
        };
      },
    },
    YimzoDatabase,
  ],
  exports: [YimzoDatabase],
})
export class YimzoDatabaseModule {}
