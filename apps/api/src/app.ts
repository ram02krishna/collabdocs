import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Application } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Database } from '@collabdocs/db';
import { AppError, MemoryPubSub, type Logger, type PubSub } from '@collabdocs/shared';
import type { ApiConfig } from './config.js';
import { createApiMetrics, type ApiMetrics } from './metrics.js';
import { ResendEmailService, type EmailService } from './lib/email.js';
import {
  verifyGoogleCredential as defaultVerifyGoogleCredential,
  type VerifyGoogleCredentialFn,
} from './lib/google.js';
import { FixedWindowRateLimiter, type RateLimiter } from './lib/rateLimit.js';
import { S3ObjectStorage, type ObjectStorage } from './lib/s3.js';
import { createRequireAuth } from './middleware/auth.js';
import { requireCsrfHeader } from './middleware/csrf.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createImportRouter } from './routes/importPdf.js';
import { createDocumentsRouter } from './routes/documents.js';
import { createShareLinksRouter } from './routes/shareLinks.js';
import { createSearchRouter } from './routes/search.js';
import { createUploadsRouter } from './routes/uploads.js';
import { createWorkspacesRouter } from './routes/workspaces.js';

export interface CreateAppDeps {
  db: Database;
  pingDb: () => Promise<boolean>;
  pingRedis?: () => Promise<boolean>;
  config: ApiConfig;
  logger: Logger;
  pubsub?: PubSub;
  storage?: ObjectStorage;
  ipRateLimiter?: RateLimiter;
  emailRateLimiter?: RateLimiter;
  emailService?: EmailService;
  verifyGoogleCredential?: VerifyGoogleCredentialFn;
  metrics?: ApiMetrics;
}

export function createApp(deps: CreateAppDeps): Application {
  const { db, pingDb, pingRedis, config, logger } = deps;
  const pubsub = deps.pubsub ?? new MemoryPubSub();
  const storage = deps.storage ?? new S3ObjectStorage(config);
  const ipRateLimiter = deps.ipRateLimiter ?? new FixedWindowRateLimiter(30, 60_000);
  const emailRateLimiter = deps.emailRateLimiter ?? new FixedWindowRateLimiter(10, 60_000);
  const emailService = deps.emailService ?? new ResendEmailService(config, logger);
  const verifyGoogleCredential = deps.verifyGoogleCredential ?? defaultVerifyGoogleCredential;
  const metrics = deps.metrics ?? createApiMetrics();

  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = new Set(
    config.WEB_ORIGIN.split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
  if (config.NODE_ENV === 'development') {
    for (const origin of Array.from(allowedOrigins)) {
      try {
        const parsed = new URL(origin);
        if (parsed.hostname === 'localhost') {
          parsed.hostname = '127.0.0.1';
          allowedOrigins.add(parsed.origin);
        } else if (parsed.hostname === '127.0.0.1') {
          parsed.hostname = 'localhost';
          allowedOrigins.add(parsed.origin);
        }
      } catch {
        // ignore invalid URL; config schema already validates it
      }
    }
  }

  const corsOptions: cors.CorsOptions = {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.has(origin.replace(/\/+$/, ''))) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Requested-With', 'Authorization'],
  };

  app.use(
    helmet({
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    }),
  );
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => {
    const start = performance.now();
    res.on('finish', () => {
      const routePath =
        req.route && typeof req.route.path === 'string'
          ? `${req.baseUrl}${req.route.path}`
          : req.path === '/healthz' || req.path === '/readyz' || req.path === '/metrics'
            ? req.path
            : 'unmatched';
      const labels = {
        method: req.method,
        route: routePath,
        status_code: String(res.statusCode),
      };
      metrics.httpRequestsTotal.inc(labels);
      metrics.httpRequestDurationSeconds.observe(labels, (performance.now() - start) / 1000);
    });
    next();
  });
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => {
        const headerId = req.headers['x-request-id'];
        return typeof headerId === 'string' && headerId.length > 0 ? headerId : randomUUID();
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  app.get('/', (_req, res) => {
    res.status(200).json({ ok: true, service: 'collabdocs-api', health: '/healthz', ready: '/readyz' });
  });

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get('/metrics', async (_req, res, next) => {
    try {
      res.setHeader('Content-Type', metrics.registry.contentType);
      res.status(200).send(await metrics.registry.metrics());
    } catch (err) {
      next(err);
    }
  });

  app.get('/readyz', async (_req, res) => {
    try {
      const dbOk = await pingDb();
      const redisOk = pingRedis ? await pingRedis() : true;
      if (!dbOk || !redisOk) {
        res.status(503).json({
          ok: false,
          postgres: dbOk ? 'up' : 'down',
          ...(pingRedis ? { redis: redisOk ? 'up' : 'down' } : {}),
        });
        return;
      }
      res.status(200).json({ ok: true, postgres: 'up', ...(pingRedis ? { redis: 'up' } : {}) });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  const requireAuth = createRequireAuth(config);

  app.use('/api', requireCsrfHeader);
  app.use(
    '/api/auth',
    createAuthRouter({
      db,
      config,
      requireAuth,
      ipRateLimiter,
      emailRateLimiter,
      emailService,
      verifyGoogleCredential,
      logger,
    }),
  );
  app.use('/api/workspaces', createWorkspacesRouter(db, requireAuth, pubsub));
  app.use(
    '/api/docs',
    createDocumentsRouter({
      db,
      config,
      pubsub,
      requireAuth,
    }),
  );
  app.use('/api/share-links', createShareLinksRouter(db, pubsub, requireAuth));
  app.use('/api/import', createImportRouter(db, config, requireAuth));
  app.use('/api/ask', createAskRouter(db, config, requireAuth));
  app.use('/api/search', createSearchRouter(db, requireAuth));
  app.use('/api/uploads', createUploadsRouter(db, storage, requireAuth));

  app.use((_req, _res, next) => {
    next(AppError.notFound('Route not found'));
  });

  app.use(createErrorHandler(logger));

  return app;
}
