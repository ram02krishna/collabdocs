import { PostgresDocStore, createDb } from '@collabdocs/db';
import { createLogger } from '@collabdocs/shared';
import { loadGatewayConfig } from './config.js';
import { MemoryDocStore } from './docStore.js';
import { createGatewayServer } from './server.js';

async function main(): Promise<void> {
  const config = loadGatewayConfig();
  const logger = createLogger({
    service: 'gateway',
    level: config.LOG_LEVEL,
  });

  const dbClient = config.DATABASE_URL ? createDb(config.DATABASE_URL) : null;
  const docStore = dbClient ? new PostgresDocStore(dbClient.db) : new MemoryDocStore();

  const gateway = createGatewayServer({
    wsTicketSecret: config.WS_TICKET_SECRET,
    logger,
    docStore,
    batchWindowMs: config.GATEWAY_BATCH_WINDOW_MS,
  });

  const port = await gateway.listen(config.GATEWAY_PORT);
  logger.info({ port, durable: Boolean(dbClient) }, 'Gateway server listening');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down gateway server');
    await gateway.close();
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
