import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { SignJWT } from 'jose';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import WebSocket from 'ws';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import {
  DEMO_USERS,
  DEMO_WORKSPACE_ID,
  PostgresDocStore,
  createDb,
  docUpdates,
  documents,
  type DocStore,
} from '@collabdocs/db';
import { MemoryPubSub, WS_MESSAGE_TYPE, createLogger, type PubSub } from '@collabdocs/shared';
import { RedisPubSub } from '@collabdocs/shared/redis';
import { MemoryDocStore } from '../../apps/gateway/src/docStore.js';
import { createGatewayServer } from '../../apps/gateway/src/server.js';
import { RedisTicketStore } from '../../apps/gateway/src/ticketStore.js';
import { compactDocument } from '../../apps/worker/src/compactor.js';

const USE_EXTERNAL_DB = process.env.USE_EXTERNAL_DB === '1';
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://collabdocs:collabdocs_dev_password@127.0.0.1:5433/collabdocs';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
const SECRET = 'bench-secret-change-me-at-least-32-chars';

class CountingMemoryDocStore extends MemoryDocStore {
  public readonly appendCounts = new Map<string, number>();

  override async append(docId: string, update: Uint8Array): Promise<void> {
    this.appendCounts.set(docId, (this.appendCounts.get(docId) ?? 0) + 1);
    return super.append(docId, update);
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx]!.toFixed(2));
}

async function mintTicket(userId: string, docId: string): Promise<string> {
  const key = new TextEncoder().encode(SECRET);
  return new SignJWT({ userId, docId, role: 'editor' })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime('120s')
    .sign(key);
}

interface BenchClient {
  ws: WebSocket;
  doc: Y.Doc;
  waitForSync: () => Promise<void>;
  close: () => void;
}

function connectBenchClient(
  port: number,
  docId: string,
  ticket: string,
  onMarkerReceived?: (fullText: string, receivedAt: number) => void,
): BenchClient {
  const doc = new Y.Doc();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${ticket}`);
  ws.binaryType = 'arraybuffer';

  let synced = false;
  let resolveSync!: () => void;
  const syncPromise = new Promise<void>((r) => {
    resolveSync = r;
  });

  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') {
      if (onMarkerReceived) {
        onMarkerReceived(doc.getText('content').toString(), performance.now());
      }
      return;
    }
    if (ws.readyState === WebSocket.OPEN) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, WS_MESSAGE_TYPE.SYNC);
      syncProtocol.writeUpdate(enc, update);
      ws.send(encoding.toUint8Array(enc));
    }
  });

  ws.on('open', () => {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.writeSyncStep1(enc, doc);
    ws.send(encoding.toUint8Array(enc));
  });

  ws.on('message', (data) => {
    const dec = decoding.createDecoder(new Uint8Array(data as ArrayBuffer));
    if (decoding.readVarUint(dec) !== WS_MESSAGE_TYPE.SYNC) return;
    const remaining = decoding.readTailAsUint8Array(dec);
    const peek = decoding.createDecoder(remaining);
    const syncType = decoding.readVarUint(peek);

    const sDec = decoding.createDecoder(remaining);
    const reply = encoding.createEncoder();
    encoding.writeVarUint(reply, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.readSyncMessage(sDec, reply, doc, 'remote');
    if (syncType === syncProtocol.messageYjsSyncStep2 && !synced) {
      synced = true;
      resolveSync();
    }
    if (encoding.length(reply) > 1 && ws.readyState === WebSocket.OPEN) {
      ws.send(encoding.toUint8Array(reply));
    }
  });

  return {
    ws,
    doc,
    waitForSync: () => syncPromise,
    close: () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
      doc.destroy();
    },
  };
}

async function measureTopology(db: ReturnType<typeof createDb>['db'] | null, nodeCount: 1 | 2) {
  const logger = createLogger({ service: 'gateway', level: 'silent' });
  const docStore: DocStore = db ? new PostgresDocStore(db) : new MemoryDocStore();
  const sharedMemPubSub = db ? null : new MemoryPubSub();
  const redisPubSubs: RedisPubSub[] = [];
  const gateways = [];
  const ports: number[] = [];

  for (let i = 0; i < nodeCount; i += 1) {
    let pubsub: PubSub;
    if (db) {
      const ps = new RedisPubSub({ redisUrl: REDIS_URL, logger });
      redisPubSubs.push(ps);
      pubsub = ps;
    } else {
      pubsub = sharedMemPubSub!;
    }

    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger,
      nodeId: `bench-gw-${nodeCount}-${i}`,
      docStore,
      pubsub,
      ...(db ? { ticketStore: new RedisTicketStore(REDIS_URL) } : {}),
      batchWindowMs: 150,
      maxConnectionsPerDoc: 100,
      maxConnectionsPerUser: 100,
    });
    gateways.push(gw);
    ports.push(await gw.listen(0));
  }

  const docIds: string[] = [];
  for (let d = 0; d < 5; d += 1) {
    const docId = randomUUID();
    docIds.push(docId);
    if (db) {
      await db.insert(documents).values({
        id: docId,
        workspaceId: DEMO_WORKSPACE_ID,
        title: `Bench Doc ${nodeCount}-${d}`,
        type: 'doc',
        createdBy: DEMO_USERS[0].id,
      });
    }
  }

  const sentTimestamps = new Map<string, number>();
  const recordedMarkers = new Set<string>();
  const latenciesMs: number[] = [];
  const clients: BenchClient[] = [];

  try {
    for (let i = 0; i < 50; i += 1) {
      const docId = docIds[i % docIds.length]!;
      const port = ports[i % ports.length]!;
      const isReceiver = i >= 45;
      const ticket = await mintTicket(DEMO_USERS[0].id, docId);
      clients.push(
        connectBenchClient(
          port,
          docId,
          ticket,
          isReceiver
            ? (fullText, receivedAt) => {
                for (const [marker, sentAt] of sentTimestamps.entries()) {
                  const key = `${docId}:${marker}`;
                  if (!recordedMarkers.has(key) && fullText.includes(marker)) {
                    recordedMarkers.add(key);
                    latenciesMs.push(receivedAt - sentAt);
                  }
                }
              }
            : undefined,
        ),
      );
    }

    await Promise.all(clients.map((c) => c.waitForSync()));

    for (let round = 0; round < 15; round += 1) {
      for (let d = 0; d < docIds.length; d += 1) {
        const sender = clients[d]!;
        const marker = `[M${round}-${d}]`;
        sentTimestamps.set(marker, performance.now());
        sender.doc.getText('content').insert(sender.doc.getText('content').length, marker);
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    await new Promise((r) => setTimeout(r, 400));
    const sorted = [...latenciesMs].sort((a, b) => a - b);

    return {
      nodes: nodeCount,
      clients: clients.length,
      samples: sorted.length,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
    };
  } finally {
    clients.forEach((c) => c.close());
    await Promise.all(gateways.map((g) => g.close()));
    await Promise.all(redisPubSubs.map((p) => p.close()));
    if (db) {
      for (const id of docIds) {
        await db.delete(documents).where(eq(documents.id, id));
      }
    }
  }
}

async function measureBatching(db: ReturnType<typeof createDb>['db'] | null) {
  const logger = createLogger({ service: 'gateway', level: 'silent' });

  async function runCase(batchWindowMs: number) {
    const docId = randomUUID();
    const memStore = new CountingMemoryDocStore();
    const docStore: DocStore = db ? new PostgresDocStore(db) : memStore;

    if (db) {
      await db.insert(documents).values({
        id: docId,
        workspaceId: DEMO_WORKSPACE_ID,
        title: `Batch ${batchWindowMs}`,
        type: 'doc',
        createdBy: DEMO_USERS[0].id,
      });
    }

    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger,
      docStore,
      batchWindowMs,
    });
    const port = await gw.listen(0);
    const client = connectBenchClient(port, docId, await mintTicket(DEMO_USERS[0].id, docId));
    try {
      await client.waitForSync();
      for (let i = 0; i < 120; i += 1) {
        client.doc.getText('content').insert(client.doc.getText('content').length, 'x');
        await new Promise((r) => setTimeout(r, 4));
      }
      await new Promise((r) => setTimeout(r, 250));
      await gw.roomManager.flushAll();

      if (db) {
        const rows = await db
          .select({ bytes: docUpdates.update })
          .from(docUpdates)
          .where(eq(docUpdates.docId, docId));
        return {
          batchWindowMs,
          rowCount: rows.length,
          totalBytes: rows.reduce((sum, r) => sum + r.bytes.byteLength, 0),
        };
      }
      const state = await memStore.load(docId);
      return {
        batchWindowMs,
        rowCount: memStore.appendCounts.get(docId) ?? state.updates.length,
        totalBytes: state.updates.reduce((sum, u) => sum + u.byteLength, 0),
      };
    } finally {
      client.close();
      await gw.close();
      if (db) {
        await db.delete(documents).where(eq(documents.id, docId));
      }
    }
  }

  return {
    unbatched: await runCase(1),
    batched: await runCase(150),
  };
}

async function measureCompaction(db: ReturnType<typeof createDb>['db'] | null) {
  const memStore = new MemoryDocStore();
  const docStore: DocStore = db ? new PostgresDocStore(db) : memStore;
  const docId = randomUUID();

  if (db) {
    await db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Bench Compaction',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });
  }

  try {
    const ydoc = new Y.Doc();
    ydoc.on('update', (upd: Uint8Array) => {
      void docStore.append(docId, upd);
    });
    for (let i = 0; i < 250; i += 1) {
      ydoc.getText('content').insert(ydoc.getText('content').length, `token-${i} `);
    }
    ydoc.destroy();
    await new Promise((r) => setTimeout(r, 150));

    const loadTimed = async (useSnapshot?: Uint8Array) => {
      const start = performance.now();
      const state = useSnapshot
        ? { snapshot: useSnapshot, updates: [] }
        : await docStore.load(docId);
      const replay = new Y.Doc();
      if (state.snapshot) Y.applyUpdate(replay, state.snapshot);
      for (const u of state.updates) Y.applyUpdate(replay, u);
      const encodedLen = Y.encodeStateAsUpdate(replay).byteLength;
      replay.destroy();
      const rawBytes =
        (state.snapshot?.byteLength ?? 0) + state.updates.reduce((acc, u) => acc + u.byteLength, 0);
      return {
        loadMs: Number((performance.now() - start).toFixed(2)),
        updateRows: state.updates.length,
        storedBytes: rawBytes,
        stateBytes: encodedLen,
      };
    };

    const before = await loadTimed();
    if (db) {
      const compactRes = await compactDocument(db, docId, { autoVersionCooldownMs: 0 });
      const after = await loadTimed();
      return { before, compactRes, after };
    }

    const loadedBefore = await memStore.load(docId);
    const compactDocTmp = new Y.Doc();
    for (const u of loadedBefore.updates) Y.applyUpdate(compactDocTmp, u);
    const mergedSnapshot = Y.encodeStateAsUpdate(compactDocTmp);
    compactDocTmp.destroy();
    const after = await loadTimed(mergedSnapshot);
    return {
      before,
      compactRes: {
        compacted: true,
        rowsMerged: loadedBefore.updates.length,
        bytesBefore: before.storedBytes,
        bytesAfter: mergedSnapshot.byteLength,
      },
      after,
    };
  } finally {
    if (db) {
      await db.delete(documents).where(eq(documents.id, docId));
    }
  }
}

async function main(): Promise<void> {
  const dbClient = USE_EXTERNAL_DB ? createDb(DATABASE_URL) : null;
  try {
    const db = dbClient ? dbClient.db : null;
    const singleNode = await measureTopology(db, 1);
    const twoNode = await measureTopology(db, 2);
    const batching = await measureBatching(db);
    const compaction = await measureCompaction(db);

    process.stdout.write(
      `${JSON.stringify(
        {
          mode: USE_EXTERNAL_DB ? 'postgres+redis' : 'in-process-memory',
          singleNode,
          twoNode,
          batching,
          compaction,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    await dbClient?.close();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${String(err)}\n`);
  process.exit(1);
});
