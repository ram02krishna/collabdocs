import http from 'node:http';
import { Registry, collectDefaultMetrics } from 'prom-client';
import { createDb } from '@collabdocs/db';
import { createLogger } from '@collabdocs/shared';
import { loadDotEnv } from '@collabdocs/shared/env';
import {
  cleanupExpiredTokensAndLinks,
  createCompactionMetrics,
  runCompactionPass,
} from './compactor.js';
import { loadWorkerConfig } from './config.js';
import { runIndexPass } from './indexer.js';

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadWorkerConfig();
  const logger = createLogger({
    service: 'worker',
    level: config.LOG_LEVEL,
  });

  const dbClient = createDb(config.DATABASE_URL, { max: 5 });
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const metrics = createCompactionMetrics(registry);

  const metricsServer = http.createServer(async (req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/metrics') {
      res.writeHead(200, { 'Content-Type': registry.contentType });
      res.end(await registry.metrics());
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => {
    metricsServer.listen(config.WORKER_METRICS_PORT, '0.0.0.0', () => resolve());
  });

  logger.info(
    { intervalMs: config.WORKER_INTERVAL_MS, metricsPort: config.WORKER_METRICS_PORT },
    'Worker started',
  );

  let running = false;
  let stopping = false;
  let passCount = 0;

  const tick = async () => {
    if (running || stopping) return;
    running = true;
    try {
      await runCompactionPass(dbClient.db, {
        rowThreshold: config.COMPACTION_ROW_THRESHOLD,
        maxAgeMs: config.COMPACTION_AGE_MS,
        logger,
        metrics,
      });
      if (config.AI_SERVICE_URL && config.AI_INTERNAL_SECRET) {
        const service = { url: config.AI_SERVICE_URL, secret: config.AI_INTERNAL_SECRET };
        await runIndexPass(dbClient.db, service, logger);
      }
      passCount += 1;
      if (passCount % 20 === 0) {
        await cleanupExpiredTokensAndLinks(dbClient.db);
      }
    } catch (err) {
      logger.error({ err }, 'Worker compaction pass failed');
    } finally {
      running = false;
    }
  };

  void tick();
  const interval = setInterval(() => void tick(), config.WORKER_INTERVAL_MS);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down worker');
    stopping = true;
    clearInterval(interval);
    await new Promise<void>((resolve) => metricsServer.close(() => resolve()));
    await dbClient.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  const logger = createLogger({ service: 'worker' });
  logger.error({ err }, 'Worker startup failed');
  process.exit(1);
});
