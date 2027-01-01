import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { YimzoAppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(YimzoAppModule, { bufferLogs: true });
  app.setGlobalPrefix('api');
  app.getHttpAdapter().getInstance().set('trust proxy', process.env.TRUST_PROXY === 'true');
  app.enableShutdownHooks();

  const port = Number.parseInt(process.env.PORT ?? '3101', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }

  await app.listen(port, host);
  console.info(`Yimzo native Downtify API listening on ${host}:${port}`);
}

bootstrap().catch((error: unknown) => {
  console.error('Failed to start Yimzo native Downtify API:', error);
  process.exitCode = 1;
});
