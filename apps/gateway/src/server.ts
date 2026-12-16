import http from 'node:http';
import type { Gauge } from 'prom-client';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { z } from 'zod';
import type { DocStore } from '@collabdocs/db';
import { AppError, WS_CLOSE_CODE, type Logger, type PubSub, type Role } from '@collabdocs/shared';
import { RoomManager, type RoomConnection } from './roomManager.js';
import { verifyGatewayTicket } from './ticketAuth.js';
import { MemoryTicketStore, type TicketStore } from './ticketStore.js';

export const MAX_WS_PAYLOAD_BYTES = 1024 * 1024; // 1 MB

export interface GatewayServerOptions {
  wsTicketSecret: string;
  logger: Logger;
  nodeId?: string;
  ticketStore?: TicketStore;
  docStore?: DocStore;
  pubsub?: PubSub;
  resolveRole?: (userId: string, docId: string) => Promise<Role | null>;
  roomGracePeriodMs?: number;
  batchWindowMs?: number;
  maxDocBytes?: number;
  heartbeatIntervalMs?: number;
  persistQueueGauge?: Gauge<string>;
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
  const roomManager = new RoomManager({
    logger,
    nodeId: options.nodeId,
    docStore: options.docStore,
    pubsub: options.pubsub,
    resolveRole: options.resolveRole,
    roomGracePeriodMs: options.roomGracePeriodMs,
    batchWindowMs: options.batchWindowMs,
    maxDocBytes: options.maxDocBytes,
    persistQueueGauge: options.persistQueueGauge,
  });

  const restoreBodySchema = z.object({
    stateBase64: z.string().min(1),
    userId: z.string().uuid().optional(),
  });

  const httpServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    const restoreMatch = /^\/internal\/docs\/([0-9a-f-]+)\/restore$/i.exec(reqUrl.pathname);
    if (req.method === 'POST' && restoreMatch) {
      if (req.headers['x-internal-secret'] !== wsTicketSecret) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden' }));
        return;
      }

      const docId = restoreMatch[1]!;
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total <= 25 * 1024 * 1024) {
          chunks.push(chunk);
        }
      });
      req.on('end', () => {
        void (async () => {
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
      // Buffer frames synchronously until ticket auth AND room state loading complete.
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

        const conn: RoomConnection = {
          ws,
          userId: verified.userId,
          docId: verified.docId,
          role: verified.role,
          missedPongs: 0,
          awarenessClientId: null,
        };

        const room = await roomManager.addConnection(conn);
        if (!room || closedEarly || ws.readyState !== ws.OPEN) {
          if (room) {
            roomManager.removeConnection(conn);
          }
          return;
        }

        const dispatchBinaryFrame = (data: RawData, isBinary: boolean) => {
          if (!isBinary) return;
          const bytes =
            data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : Array.isArray(data)
                ? new Uint8Array(Buffer.concat(data))
                : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          roomManager.handleMessage(conn, bytes);
        };

        ws.off('message', onEarlyMessage);
        ws.off('close', onEarlyClose);

        allConnections.add(conn);

        for (const frame of earlyFrames) {
          dispatchBinaryFrame(frame.data, frame.isBinary);
        }

        ws.on('pong', () => {
          conn.missedPongs = 0;
        });

        ws.on('message', dispatchBinaryFrame);

        ws.on('close', () => {
          allConnections.delete(conn);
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
        httpServer.once('error', reject);
        httpServer.listen(port, () => {
          const addr = httpServer.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      }),
    close: async () => {
      clearInterval(heartbeatTimer);
      await roomManager.closeAll(WS_CLOSE_CODE.GOING_AWAY, 'Server shutting down');
      await new Promise<void>((resolve) => {
        wss.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}
