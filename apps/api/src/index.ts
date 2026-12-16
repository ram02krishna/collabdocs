import { createDb } from '@collabdocs/db';
import { MemoryPubSub, createLogger } from '@collabdocs/shared';
import { createApp } from './app.js';
import { loadApiConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadApiConfig();
  const logger = createLogger({
    service: 'api',
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });

  const dbClient = createDb(config.DATABASE_URL);
  const pubsub = new MemoryPubSub();

  const app = createApp({
    db: dbClient.db,
    pingDb: dbClient.ping,
    config,
    logger,
    pubsub,
  });

  const server = app.listen(config.API_PORT, () => {
    logger.info({ port: config.API_PORT }, 'API server listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down API server');
    server.close(async () => {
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
