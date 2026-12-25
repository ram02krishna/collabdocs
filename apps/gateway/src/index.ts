import { PostgresDocStore, createDb, getEffectiveRole } from '@collabdocs/db';
import { MemoryPubSub, createLogger } from '@collabdocs/shared';
import { loadDotEnv } from '@collabdocs/shared/env';
import { RedisPubSub } from '@collabdocs/shared/redis';
import { loadGatewayConfig } from './config.js';
import { MemoryDocStore } from './docStore.js';
import { MemoryUserRateLimiter, RedisUserRateLimiter, type UserRateLimiter } from './rateLimit.js';
import { createGatewayServer } from './server.js';
import { MemoryTicketStore, RedisTicketStore, type TicketStore } from './ticketStore.js';

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadGatewayConfig();
  const logger = createLogger({
    service: 'gateway',
    level: config.LOG_LEVEL,
  });

  const dbClient = config.DATABASE_URL ? createDb(config.DATABASE_URL) : null;
  const docStore = dbClient ? new PostgresDocStore(dbClient.db) : new MemoryDocStore();

  const redisPubSub = config.REDIS_URL
    ? new RedisPubSub({ redisUrl: config.REDIS_URL, logger })
    : null;
  const pubsub = redisPubSub ?? new MemoryPubSub();
  const ticketStore: TicketStore = config.REDIS_URL
    ? new RedisTicketStore(config.REDIS_URL, logger)
    : new MemoryTicketStore();
  const userRateLimiter: UserRateLimiter = config.REDIS_URL
    ? new RedisUserRateLimiter(config.REDIS_URL, 1000, logger)
    : new MemoryUserRateLimiter();

  const gateway = createGatewayServer({
    wsTicketSecret: config.WS_TICKET_SECRET,
    logger,
    docStore,
    pubsub,
    ticketStore,
    userRateLimiter,
    resolveRole: dbClient
      ? (userId, docId) => getEffectiveRole(dbClient.db, userId, docId)
      : undefined,
    batchWindowMs: config.GATEWAY_BATCH_WINDOW_MS,
  });

  const port = await gateway.listen(config.PORT ?? config.GATEWAY_PORT);
  logger.info(
    { port, durable: Boolean(dbClient), redis: Boolean(redisPubSub) },
    'Gateway server listening',
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down gateway server');
    await gateway.close();
    await userRateLimiter.close?.();
    await ticketStore.close?.();
    await redisPubSub?.close();
    await dbClient?.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  const logger = createLogger({ service: 'gateway' });
  logger.error({ err }, 'Gateway startup failed');
  process.exit(1);
});
