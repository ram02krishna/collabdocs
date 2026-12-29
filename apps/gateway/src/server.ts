import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { Counter, Gauge } from 'prom-client';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { z } from 'zod';
import type { DocStore } from '@collabdocs/db';
import { AppError, WS_CLOSE_CODE, type Logger, type PubSub, type Role } from '@collabdocs/shared';
import { createGatewayMetrics, type GatewayMetrics } from './metrics.js';
import { MemoryUserRateLimiter, TokenBucket, type UserRateLimiter } from './rateLimit.js';
import { RoomManager, type RoomConnection } from './roomManager.js';
import { verifyGatewayTicket } from './ticketAuth.js';
import { MemoryTicketStore, type TicketStore } from './ticketStore.js';

export const MAX_WS_PAYLOAD_BYTES = 1024 * 1024; // 1 MB
export const DEFAULT_MAX_BUFFERED_BYTES = 4 * 1024 * 1024; // 4 MB
export const DEFAULT_SLOW_CONSUMER_MS = 10_000; // 10 s
const MAX_INTERNAL_BODY_BYTES = 25 * 1024 * 1024;

function secretsMatch(provided: string | string[] | undefined, expected: string): boolean {
  if (typeof provided !== 'string') return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export interface GatewayServerOptions {
  wsTicketSecret: string;
  logger: Logger;
  nodeId?: string;
  ticketStore?: TicketStore;
  docStore?: DocStore;
  pubsub?: PubSub;
  userRateLimiter?: UserRateLimiter;
  resolveRole?: (userId: string, docId: string) => Promise<Role | null>;
  roomGracePeriodMs?: number;
  batchWindowMs?: number;
  maxDocBytes?: number;
  maxConnectionsPerDoc?: number;
  maxConnectionsPerUser?: number;
  connRatePerSec?: number;
  connBurst?: number;
  maxRateViolations?: number;
  maxBufferedBytes?: number;
  slowConsumerMs?: number;
  backpressureCheckIntervalMs?: number;
  heartbeatIntervalMs?: number;
  persistQueueGauge?: Gauge<string>;
  slowConsumerCounter?: Counter<string>;
  metrics?: GatewayMetrics;
}

export interface GatewayServer {
  httpServer: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
  listen: (port: number) => Promise<number>;
  close: () => Promise<void>;
}

export function createGatewayServer(options: GatewayServerOptions): GatewayServer {
  const { wsTicketSecret, logger } = options;
  const ticketStore = options.ticketStore ?? new MemoryTicketStore();
  const userRateLimiter = options.userRateLimiter ?? new MemoryUserRateLimiter();
  const maxConnectionsPerUser = options.maxConnectionsPerUser ?? 20;
  const connRatePerSec = options.connRatePerSec ?? 200;
  const connBurst = options.connBurst ?? 400;
  const maxRateViolations = options.maxRateViolations ?? 10;
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  const slowConsumerMs = options.slowConsumerMs ?? DEFAULT_SLOW_CONSUMER_MS;
  const backpressureCheckIntervalMs = options.backpressureCheckIntervalMs ?? 1000;
  const metrics = options.metrics ?? createGatewayMetrics();

  const slowConsumerCounter = options.slowConsumerCounter ?? metrics.wsSlowConsumerClosesTotal;

  const roomManager = new RoomManager({
    logger,
    nodeId: options.nodeId,
    docStore: options.docStore,
    pubsub: options.pubsub,
    resolveRole: options.resolveRole,
    roomGracePeriodMs: options.roomGracePeriodMs,
    batchWindowMs: options.batchWindowMs,
    maxDocBytes: options.maxDocBytes,
    maxConnectionsPerDoc: options.maxConnectionsPerDoc,
    persistQueueGauge: options.persistQueueGauge ?? metrics.persistQueueBytes,
    metrics,
  });

  const restoreBodySchema = z.object({
    stateBase64: z.string().min(1),
    userId: z.string().uuid().optional(),
  });

  const httpServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'collabdocs-gateway', health: '/healthz' }));
      return;
    }

    if (reqUrl.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (reqUrl.pathname === '/metrics') {
      void metrics.registry
        .metrics()
        .then((body) => {
          res.writeHead(200, { 'Content-Type': metrics.registry.contentType });
          res.end(body);
        })
        .catch(() => {
          res.writeHead(500);
          res.end();
        });
      return;
    }

    const restoreMatch = /^\/internal\/docs\/([0-9a-f-]+)\/restore$/i.exec(reqUrl.pathname);
    if (req.method === 'POST' && restoreMatch) {
      if (!secretsMatch(req.headers['x-internal-secret'], wsTicketSecret)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden' }));
        return;
      }

      const docId = restoreMatch[1]!;
      const chunks: Buffer[] = [];
      let total = 0;
      let tooLarge = false;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_INTERNAL_BODY_BYTES) {
          tooLarge = true;
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        void (async () => {
          if (tooLarge) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Payload too large' }));
            return;
          }
          try {
            const parsed = restoreBodySchema.safeParse(
              JSON.parse(Buffer.concat(chunks).toString('utf8')),
            );
            if (!parsed.success) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Invalid restore payload' }));
              return;
            }
            const stateBytes = new Uint8Array(Buffer.from(parsed.data.stateBase64, 'base64'));
            await roomManager.restoreDocument(docId, stateBytes, parsed.data.userId);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            logger.error({ err, docId }, 'Internal restore failed');
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Internal restore failed' }));
          }
        })();
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const allConnections = new Set<RoomConnection>();
  const userConnectionCounts = new Map<string, number>();

  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;
  const heartbeatTimer = setInterval(() => {
    for (const conn of allConnections) {
      if (conn.missedPongs >= 2) {
        logger.warn({ docId: conn.docId, userId: conn.userId }, 'Terminating unresponsive socket');
        conn.ws.terminate();
        continue;
      }
      conn.missedPongs += 1;
      if (conn.ws.readyState === conn.ws.OPEN) {
        conn.ws.ping();
      }
    }
  }, heartbeatIntervalMs);

  const backpressureTimer = setInterval(() => {
    const now = Date.now();
    for (const conn of allConnections) {
      if (conn.ws.readyState !== conn.ws.OPEN) continue;
      if (conn.ws.bufferedAmount > maxBufferedBytes) {
        if (conn.highBufferSince === null || conn.highBufferSince === undefined) {
          conn.highBufferSince = now;
        } else if (now - conn.highBufferSince >= slowConsumerMs) {
          logger.warn(
            {
              docId: conn.docId,
              userId: conn.userId,
              bufferedAmount: conn.ws.bufferedAmount,
            },
            'Closing slow-consumer WebSocket connection (1013)',
          );
          slowConsumerCounter.inc();
          conn.ws.close(WS_CLOSE_CODE.SLOW_CONSUMER, 'Slow consumer backpressure');
        }
      } else {
        conn.highBufferSince = null;
      }
    }
  }, backpressureCheckIntervalMs);

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const docId = reqUrl.searchParams.get('doc') ?? '';
    const ticket = reqUrl.searchParams.get('ticket') ?? '';

    wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
      const earlyFrames: Array<{ data: RawData; isBinary: boolean }> = [];
      let closedEarly = false;
      const onEarlyMessage = (data: RawData, isBinary: boolean) => {
        earlyFrames.push({ data, isBinary });
      };
      const onEarlyClose = () => {
        closedEarly = true;
      };
      ws.on('message', onEarlyMessage);
      ws.once('close', onEarlyClose);
      // Errors (e.g. oversized frames) can surface before the connection is fully set up.
      const onEarlyError = (err: Error) => {
        logger.warn({ err, docId }, 'WebSocket error during handshake');
      };
      ws.on('error', onEarlyError);

      void (async () => {
        if (!docId || !ticket) {
          ws.close(WS_CLOSE_CODE.UNAUTHENTICATED, 'Missing doc or ticket');
          return;
        }

        let verified;
        try {
          verified = await verifyGatewayTicket({
            token: ticket,
            expectedDocId: docId,
            secret: wsTicketSecret,
            ticketStore,
          });
        } catch (err) {
          const closeCode =
            err instanceof AppError && err.wsCloseCode
              ? err.wsCloseCode
              : WS_CLOSE_CODE.UNAUTHENTICATED;
          ws.close(closeCode, err instanceof Error ? err.message : 'Unauthorized');
          return;
        }

        if (closedEarly || ws.readyState !== ws.OPEN) {
          return;
        }

        const currentUserConns = userConnectionCounts.get(verified.userId) ?? 0;
        if (currentUserConns >= maxConnectionsPerUser) {
          logger.warn(
            { userId: verified.userId, docId: verified.docId, count: currentUserConns },
            'Per-user WebSocket connection cap exceeded',
          );
          ws.close(WS_CLOSE_CODE.RATE_LIMITED, 'Too many open connections for user');
          return;
        }

        // Reserve the slot before any await so concurrent connects from the same user are counted
        // correctly, and release it exactly once on every exit path.
        userConnectionCounts.set(verified.userId, currentUserConns + 1);
        let slotReleased = false;
        const releaseUserSlot = (): void => {
          if (slotReleased) return;
          slotReleased = true;
          const remaining = (userConnectionCounts.get(verified.userId) ?? 1) - 1;
          if (remaining <= 0) {
            userConnectionCounts.delete(verified.userId);
          } else {
            userConnectionCounts.set(verified.userId, remaining);
          }
        };

        const conn: RoomConnection = {
          ws,
          userId: verified.userId,
          docId: verified.docId,
          role: verified.role,
          missedPongs: 0,
          awarenessClientId: null,
          tokenBucket: new TokenBucket(connRatePerSec, connBurst),
          rateViolations: 0,
          highBufferSince: null,
        };

        let room: Awaited<ReturnType<typeof roomManager.addConnection>>;
        try {
          room = await roomManager.addConnection(conn);
        } catch (err) {
          releaseUserSlot();
          logger.error({ err, docId: conn.docId }, 'Failed to add WebSocket connection to room');
          ws.close(WS_CLOSE_CODE.INTERNAL_ERROR, 'Failed to join document');
          return;
        }
        if (!room || closedEarly || ws.readyState !== ws.OPEN) {
          if (room) {
            roomManager.removeConnection(conn);
          }
          releaseUserSlot();
          return;
        }

        allConnections.add(conn);
        metrics.wsConnectionsActive.set(allConnections.size);

        let msgChain: Promise<void> = Promise.resolve();

        const processBytes = (bytes: Uint8Array) => {
          roomManager.handleMessage(conn, bytes);
        };

        const dispatchBinaryFrame = (data: RawData, isBinary: boolean) => {
          if (!isBinary) return;

          if (conn.tokenBucket && !conn.tokenBucket.consume(1)) {
            conn.rateViolations = (conn.rateViolations ?? 0) + 1;
            if (conn.rateViolations >= maxRateViolations) {
              logger.warn(
                { docId: conn.docId, userId: conn.userId, violations: conn.rateViolations },
                'Closing connection for exceeding per-connection rate limit (4408)',
              );
              metrics.wsRateLimitClosesTotal.inc();
              ws.close(WS_CLOSE_CODE.RATE_LIMITED, 'Rate limit exceeded');
            }
            return;
          }

          const bytes =
            data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : Array.isArray(data)
                ? new Uint8Array(Buffer.concat(data))
                : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

          const allowedOrPromise = userRateLimiter.consume(conn.userId);
          if (typeof allowedOrPromise === 'boolean') {
            if (!allowedOrPromise) {
              conn.rateViolations = (conn.rateViolations ?? 0) + 1;
              if (conn.rateViolations >= maxRateViolations) {
                logger.warn(
                  { docId: conn.docId, userId: conn.userId },
                  'Closing connection for exceeding per-user rate limit (4408)',
                );
                metrics.wsRateLimitClosesTotal.inc();
                ws.close(WS_CLOSE_CODE.RATE_LIMITED, 'User rate limit exceeded');
              }
              return;
            }
            processBytes(bytes);
            return;
          }

          msgChain = msgChain
            .then(async () => {
              const allowed = await allowedOrPromise;
              if (!allowed) {
                conn.rateViolations = (conn.rateViolations ?? 0) + 1;
                if (conn.rateViolations >= maxRateViolations && ws.readyState === ws.OPEN) {
                  logger.warn(
                    { docId: conn.docId, userId: conn.userId },
                    'Closing connection for exceeding per-user rate limit (4408)',
                  );
                  metrics.wsRateLimitClosesTotal.inc();
                  ws.close(WS_CLOSE_CODE.RATE_LIMITED, 'User rate limit exceeded');
                }
                return;
              }
              processBytes(bytes);
            })
            .catch((err: unknown) => {
              logger.warn(
                { err, docId: conn.docId, userId: conn.userId },
                'Failed to process WebSocket frame',
              );
            });
        };

        ws.off('message', onEarlyMessage);
        ws.off('close', onEarlyClose);
        ws.off('error', onEarlyError);

        for (const frame of earlyFrames) {
          dispatchBinaryFrame(frame.data, frame.isBinary);
        }

        ws.on('pong', () => {
          conn.missedPongs = 0;
        });

        ws.on('message', dispatchBinaryFrame);

        ws.on('close', () => {
          allConnections.delete(conn);
          metrics.wsConnectionsActive.set(allConnections.size);
          releaseUserSlot();
          roomManager.removeConnection(conn);
        });

        ws.on('error', (err) => {
          logger.warn({ err, docId: conn.docId, userId: conn.userId }, 'WebSocket error');
        });
      })();
    });
  });

  return {
    httpServer,
    wss,
    roomManager,
    listen: (port: number) =>
      new Promise<number>((resolve, reject) => {
        // Match Render/cloud proxy idle timeouts to avoid intermittent 502 Bad Gateway errors.
        httpServer.keepAliveTimeout = 120_000;
        httpServer.headersTimeout = 125_000;
        httpServer.once('error', reject);
        httpServer.listen(port, '0.0.0.0', () => {
          const addr = httpServer.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      }),
    close: async () => {
      clearInterval(heartbeatTimer);
      clearInterval(backpressureTimer);
      await roomManager.closeAll(WS_CLOSE_CODE.GOING_AWAY, 'Server shutting down');
      await new Promise<void>((resolve) => {
        wss.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}
