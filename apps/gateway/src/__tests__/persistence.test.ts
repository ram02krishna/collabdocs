import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { SignJWT } from 'jose';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEMO_USERS,
  DEMO_WORKSPACE_ID,
  PostgresDocStore,
  appendUpdate,
  createDb,
  docSnapshots,
  documents,
  loadDocState,
  runMigrations,
  seedDatabase,
  type DbClient,
  type DocStore,
} from '@collabdocs/db';
import { WS_CLOSE_CODE, WS_MESSAGE_TYPE, createLogger, type Role } from '@collabdocs/shared';
import { PersistenceQueue } from '../persistenceQueue.js';
import { createGatewayServer } from '../server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GATEWAY_DIST_ENTRY = path.resolve(__dirname, '../../dist/index.js');
const SECRET = 'test-persistence-secret-at-least-32-chars';

async function mintTicket(userId: string, docId: string, role: Role = 'editor') {
  const key = new TextEncoder().encode(SECRET);
  return new SignJWT({ userId, docId, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(key);
}

async function connectWsDoc(
  port: number,
  docId: string,
  ticket: string,
  existingDoc?: Y.Doc,
): Promise<{
  ws: WebSocket;
  doc: Y.Doc;
  waitForSync: () => Promise<void>;
  close: () => Promise<void>;
}> {
  const doc = existingDoc ?? new Y.Doc();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${ticket}`);
  ws.binaryType = 'arraybuffer';

  let syncedResolve!: () => void;
  let synced = false;
  const syncedPromise = new Promise<void>((resolve) => {
    syncedResolve = resolve;
  });

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return;
    if (ws.readyState === WebSocket.OPEN) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.SYNC);
      syncProtocol.writeUpdate(encoder, update);
      ws.send(encoding.toUint8Array(encoder));
    }
  };
  doc.on('update', onUpdate);

  ws.on('open', () => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.writeSyncStep1(encoder, doc);
    ws.send(encoding.toUint8Array(encoder));
  });

  ws.on('message', (data) => {
    const decoder = decoding.createDecoder(new Uint8Array(data as ArrayBuffer));
    const type = decoding.readVarUint(decoder);
    if (type !== WS_MESSAGE_TYPE.SYNC) return;
    const remaining = decoding.readTailAsUint8Array(decoder);
    const peek = decoding.createDecoder(remaining);
    const syncType = decoding.readVarUint(peek);

    const syncDecoder = decoding.createDecoder(remaining);
    const replyEncoder = encoding.createEncoder();
    encoding.writeVarUint(replyEncoder, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.readSyncMessage(syncDecoder, replyEncoder, doc, 'remote');

    if (syncType === syncProtocol.messageYjsSyncStep2 && !synced) {
      synced = true;
      syncedResolve();
    }
    if (encoding.length(replyEncoder) > 1 && ws.readyState === WebSocket.OPEN) {
      ws.send(encoding.toUint8Array(replyEncoder));
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    doc,
    waitForSync: () => syncedPromise,
    close: () =>
      new Promise<void>((resolve) => {
        doc.off('update', onUpdate);
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

async function startChildGateway(
  databaseUrl: string,
  port: number,
  batchWindowMs = 200,
): Promise<{ killHard: () => Promise<void>; stopGraceful: () => Promise<void> }> {
  const child = spawn(process.execPath, [GATEWAY_DIST_ENTRY], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      GATEWAY_PORT: String(port),
      GATEWAY_BATCH_WINDOW_MS: String(batchWindowMs),
      WS_TICKET_SECRET: SECRET,
      DATABASE_URL: databaseUrl,
    },
    stdio: 'ignore',
  });

  // Poll /healthz until ready
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (res.ok) break;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 30));
  }

  return {
    killHard: () =>
      new Promise<void>((resolve) => {
        if (child.killed || child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
        child.kill('SIGKILL');
      }),
    stopGraceful: () =>
      new Promise<void>((resolve) => {
        if (child.killed || child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}

describe('apps/gateway Phase 6 durable persistence', () => {
  let container: StartedPostgreSqlContainer;
  let dbClient: DbClient;
  let databaseUrl: string;
  let docStore: PostgresDocStore;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    databaseUrl = container.getConnectionUri();
    await runMigrations(databaseUrl);
    await seedDatabase(databaseUrl);
    dbClient = createDb(databaseUrl);
    docStore = new PostgresDocStore(dbClient.db);
  });

  afterAll(async () => {
    await dbClient?.close();
    await container?.stop();
  });

  it('loads snapshot + updates in order from Postgres and survives gateway restart', async () => {
    const docId = randomUUID();
    await dbClient.db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Load Order Doc',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });

    // Seed an initial snapshot + 1 update row directly in Postgres
    const snapDoc = new Y.Doc();
    snapDoc.getText('content').insert(0, 'Snap ');
    const snapBytes = Y.encodeStateAsUpdate(snapDoc);

    const deltaDoc = new Y.Doc();
    Y.applyUpdate(deltaDoc, snapBytes);
    deltaDoc.getText('content').insert(5, 'Delta ');
    const deltaUpdate = Y.encodeStateAsUpdate(deltaDoc, Y.encodeStateVector(snapDoc));

    const uId = await appendUpdate(dbClient.db, docId, deltaUpdate, DEMO_USERS[0].id);
    await dbClient.db.insert(docSnapshots).values({
      docId,
      state: snapBytes,
      upToUpdateId: uId,
    });

    const gw1 = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw1', level: 'silent' }),
      docStore,
      batchWindowMs: 50,
    });
    const p1 = await gw1.listen(0);

    const c1 = await connectWsDoc(p1, docId, await mintTicket(DEMO_USERS[0].id, docId));
    await c1.waitForSync();
    expect(c1.doc.getText('content').toString()).toBe('Snap Delta ');

    c1.doc.getText('content').insert(11, 'Live!');
    await c1.close();
    await gw1.close(); // Flushes pending batch and closes with 1001

    // Start a fresh gateway against the same Postgres
    const gw2 = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw2', level: 'silent' }),
      docStore,
      batchWindowMs: 50,
    });
    const p2 = await gw2.listen(0);

    const c2 = await connectWsDoc(p2, docId, await mintTicket(DEMO_USERS[1].id, docId));
    await c2.waitForSync();
    expect(c2.doc.getText('content').toString()).toBe('Snap Delta Live!');

    await c2.close();
    await gw2.close();
  });

  it('closes sockets with 1011 when DocStore load fails without caching the failed room', async () => {
    let shouldFail = true;
    const flakyStore: DocStore = {
      async load() {
        if (shouldFail) {
          throw new Error('Postgres temporarily unavailable');
        }
        return { updates: [] };
      },
      async append() {},
    };

    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw-fail-load', level: 'silent' }),
      docStore: flakyStore,
    });
    const port = await gw.listen(0);
    const docId = randomUUID();

    const ws1 = new WebSocket(
      `ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${await mintTicket(DEMO_USERS[0].id, docId)}`,
    );
    const code1 = await new Promise<number>((resolve) => ws1.once('close', resolve));
    expect(code1).toBe(WS_CLOSE_CODE.INTERNAL_ERROR);
    expect(gw.roomManager.getRoom(docId)).toBeUndefined();

    // Now recovery succeeds because failed room wasn't cached
    shouldFail = false;
    const c2 = await connectWsDoc(port, docId, await mintTicket(DEMO_USERS[0].id, docId));
    await c2.waitForSync();
    await c2.close();
    await gw.close();
  });

  it('retries failed persistence inserts with backoff without losing queued bytes', async () => {
    let attempts = 0;
    const appended: Uint8Array[] = [];
    const flakyStore: DocStore = {
      async load() {
        return { updates: [] };
      },
      async append(_docId, update) {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Transient DB error');
        }
        appended.push(update);
      },
    };

    const queue = new PersistenceQueue({
      docId: randomUUID(),
      docStore: flakyStore,
      logger: createLogger({ service: 'pq-test', level: 'silent' }),
      batchWindowMs: 20,
    });

    const d = new Y.Doc();
    d.getText('t').insert(0, 'important');
    queue.enqueue(Y.encodeStateAsUpdate(d));
    expect(queue.getQueuedBytes()).toBeGreaterThan(0);

    // Wait for initial failure + backoff retry
    await new Promise((r) => setTimeout(r, 250));
    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(appended.length).toBe(1);
    expect(queue.getQueuedBytes()).toBe(0);
    await queue.dispose();
  });

  it('enforces maxDocBytes guard with close code 1009', async () => {
    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw-size', level: 'silent' }),
      maxDocBytes: 100,
    });
    const port = await gw.listen(0);
    const docId = randomUUID();

    const c = await connectWsDoc(port, docId, await mintTicket(DEMO_USERS[0].id, docId));
    await c.waitForSync();

    const closedPromise = new Promise<number>((resolve) => c.ws.once('close', resolve));
    c.doc.getText('big').insert(0, 'x'.repeat(300));

    expect(await closedPromise).toBe(WS_CLOSE_CODE.MESSAGE_TOO_BIG);
    await gw.close();
  });

  it('recovers edits when gateway is SIGKILLed inside the batching window (20 iterations)', async () => {
    for (let i = 0; i < 20; i += 1) {
      const docId = randomUUID();
      await dbClient.db.insert(documents).values({
        id: docId,
        workspaceId: DEMO_WORKSPACE_ID,
        title: `Crash Doc ${i}`,
        type: 'doc',
        createdBy: DEMO_USERS[0].id,
      });

      const port1 = 4300 + i * 2;
      const port2 = 4301 + i * 2;

      const gw1 = await startChildGateway(databaseUrl, port1, 400);
      const clientA = await connectWsDoc(port1, docId, await mintTicket(DEMO_USERS[0].id, docId));
      await clientA.waitForSync();

      // Mutate inside the 400 ms batching window, then immediately SIGKILL gw1 before flush!
      const marker = `crash-survive-${i}`;
      clientA.doc.getText('content').insert(0, marker);
      await new Promise((r) => setTimeout(r, 20));
      await gw1.killHard();
      await clientA.close();

      // Confirm Postgres did NOT receive the row before SIGKILL
      const midState = await loadDocState(dbClient.db, docId);
      expect(midState.updates.length).toBe(0);

      // Start gw2, reconnect clientA holding its local Y.Doc, and verify clientB receives the edit
      const gw2 = await startChildGateway(databaseUrl, port2, 30);
      const reconnectedA = await connectWsDoc(
        port2,
        docId,
        await mintTicket(DEMO_USERS[0].id, docId),
        clientA.doc,
      );
      await reconnectedA.waitForSync();

      const clientB = await connectWsDoc(port2, docId, await mintTicket(DEMO_USERS[1].id, docId));
      await clientB.waitForSync();

      expect(clientB.doc.getText('content').toString()).toBe(marker);

      await reconnectedA.close();
      await clientB.close();
      await gw2.stopGraceful();
    }
  }, 120_000);
});
