import { createLogger } from '@collabdocs/shared';
import { loadGatewayConfig } from './config.js';
import { createGatewayServer } from './server.js';

async function main(): Promise<void> {
  const config = loadGatewayConfig();
  const logger = createLogger({
    service: 'gateway',
    level: config.LOG_LEVEL,
  });

  const gateway = createGatewayServer({
    wsTicketSecret: config.WS_TICKET_SECRET,
    logger,
  });

  const port = await gateway.listen(config.GATEWAY_PORT);
  logger.info({ port }, 'Gateway server listening');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down gateway server');
    await gateway.close();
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
