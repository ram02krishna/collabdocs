import { createDb, runMigrations } from '@collabdocs/db';
import { MemoryPubSub, createLogger } from '@collabdocs/shared';
import { loadDotEnv } from '@collabdocs/shared/env';
import { RedisPubSub } from '@collabdocs/shared/redis';
import { createApp } from './app.js';
import { loadApiConfig } from './config.js';

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadApiConfig();
  const logger = createLogger({
    service: 'api',
    level: config.LOG_LEVEL,
  });

  if (config.AUTO_MIGRATE === 'true') {
    logger.info('Applying database migrations');
    await runMigrations(config.DATABASE_URL);
  }

  const dbClient = createDb(config.DATABASE_URL);
  const redisPubSub = config.REDIS_URL
    ? new RedisPubSub({ redisUrl: config.REDIS_URL, logger })
    : null;
  const pubsub = redisPubSub ?? new MemoryPubSub();

  const app = createApp({
    db: dbClient.db,
    pingDb: dbClient.ping,
    pingRedis: redisPubSub ? () => redisPubSub.ping() : undefined,
    config,
    logger,
    pubsub,
  });

  const port = config.PORT ?? config.API_PORT;
  const server = app.listen(port, '0.0.0.0', () => {
    logger.info({ port, redis: Boolean(redisPubSub) }, 'API server listening');
  });
  // Match Render/cloud proxy idle timeouts to avoid intermittent 502 Bad Gateway errors.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down API server');
    server.closeAllConnections?.();
    server.close(async () => {
      await redisPubSub?.close();
      await dbClient.close();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  const logger = createLogger({ service: 'api' });
  logger.error({ err }, 'API startup failed');
  process.exit(1);
});
