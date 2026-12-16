import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { SignJWT } from 'jose';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import {
  DEMO_USERS,
  DEMO_WORKSPACE_ID,
  PostgresDocStore,
  createDb,
  documents,
  getEffectiveRole,
  runMigrations,
  seedDatabase,
  type DbClient,
} from '@collabdocs/db';
import {
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  createLogger,
  publishControlEvent,
  type Role,
} from '@collabdocs/shared';
import { RedisPubSub } from '@collabdocs/shared/redis';
import { createGatewayServer } from '../server.js';
import { RedisTicketStore } from '../ticketStore.js';

const SECRET = 'test-multinode-secret-at-least-32-chars';

async function mintTicket(userId: string, docId: string, role: Role = 'editor') {
  const key = new TextEncoder().encode(SECRET);
  return new SignJWT({ userId, docId, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(key);
}

async function connectNodeClient(port: number, docId: string, ticket: string, doc = new Y.Doc()) {
  const awareness = new Awareness(doc);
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
    if (type === WS_MESSAGE_TYPE.SYNC) {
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
    } else if (type === WS_MESSAGE_TYPE.AWARENESS) {
      const payload = decoding.readVarUint8Array(decoder);
      applyAwarenessUpdate(awareness, payload, 'remote');
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    doc,
    awareness,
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

async function waitUntil(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for multi-node convergence');
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('apps/gateway Phase 7 multi-node Redis fan-out (Testcontainers)', () => {
  let pgContainer: StartedPostgreSqlContainer;
  let redisContainer: StartedTestContainer;
  let dbClient: DbClient;
  let redisUrl: string;

  beforeAll(async () => {
    pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    redisContainer = await new GenericContainer('redis:7-alpine').withExposedPorts(6379).start();
    const dbUrl = pgContainer.getConnectionUri();
    redisUrl = `redis://${redisContainer.getHost()}:${redisContainer.getMappedPort(6379)}`;
    await runMigrations(dbUrl);
    await seedDatabase(dbUrl);
    dbClient = createDb(dbUrl);
  });

  afterAll(async () => {
    await dbClient?.close();
    await pgContainer?.stop();
    await redisContainer?.stop();
  });

  async function startNode(nodeId: string) {
    const pubsub = new RedisPubSub({ redisUrl });
    await pubsub.waitUntilReady();
    const ticketStore = new RedisTicketStore(redisUrl);
    const docStore = new PostgresDocStore(dbClient.db);
    const server = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: `gw-${nodeId}`, level: 'silent' }),
      nodeId,
      pubsub,
      ticketStore,
      docStore,
      resolveRole: (userId, docId) => getEffectiveRole(dbClient.db, userId, docId),
      batchWindowMs: 40,
    });
    const port = await server.listen(0);
    return {
      port,
      server,
      pubsub,
      stop: async () => {
        await server.close();
        await ticketStore.close();
        await pubsub.close();
      },
    };
  }

  it('converges edits and awareness across two gateway nodes, and survives node failure', async () => {
    const docId = randomUUID();
    await dbClient.db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Multi-Node Doc',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });

    const node1 = await startNode('node-1');
    const node2 = await startNode('node-2');

    const t1 = await mintTicket(DEMO_USERS[0].id, docId, 'editor');
    const t2 = await mintTicket(DEMO_USERS[1].id, docId, 'editor');

    const c1 = await connectNodeClient(node1.port, docId, t1);
    const c2 = await connectNodeClient(node2.port, docId, t2);
    await Promise.all([c1.waitForSync(), c2.waitForSync()]);

    // Replaying c1's ticket on node2 is rejected via shared RedisTicketStore
    const replayWs = new WebSocket(`ws://127.0.0.1:${node2.port}/ws?doc=${docId}&ticket=${t1}`);
    const replayCode = await new Promise<number>((resolve) => replayWs.once('close', resolve));
    expect(replayCode).toBe(WS_CLOSE_CODE.UNAUTHENTICATED);

    // Concurrent edits on different nodes converge through Redis pub/sub
    c1.doc.getText('content').insert(0, 'FromNode1 ');
    c2.doc.getText('content').insert(0, 'FromNode2 ');

    await waitUntil(
      () =>
        c1.doc.getText('content').toString() === c2.doc.getText('content').toString() &&
        c1.doc.getText('content').toString().includes('FromNode1') &&
        c1.doc.getText('content').toString().includes('FromNode2'),
    );

    // Awareness relays across nodes and clears on disconnect
    c1.awareness.setLocalStateField('user', { name: 'Alice Node1' });
    const awEnc = encoding.createEncoder();
    encoding.writeVarUint(awEnc, WS_MESSAGE_TYPE.AWARENESS);
    encoding.writeVarUint8Array(awEnc, encodeAwarenessUpdate(c1.awareness, [c1.doc.clientID]));
    c1.ws.send(encoding.toUint8Array(awEnc));

    await waitUntil(
      () => c2.awareness.getStates().get(c1.doc.clientID)?.user?.name === 'Alice Node1',
    );

    // Stop node1; data persisted to Postgres survives and c1 reconnects to node2
    await c1.close();
    await node1.stop();

    await waitUntil(() => !c2.awareness.getStates().has(c1.doc.clientID));

    const c3 = await connectNodeClient(
      node2.port,
      docId,
      await mintTicket(DEMO_USERS[0].id, docId, 'editor'),
    );
    await c3.waitForSync();
    expect(c3.doc.getText('content').toString()).toBe(c2.doc.getText('content').toString());

    // Control event published by API closes affected sockets across nodes with 4403
    const apiPubSub = new RedisPubSub({ redisUrl });
    await apiPubSub.waitUntilReady();
    const closedPromise = new Promise<number>((resolve) => c3.ws.once('close', resolve));
    await publishControlEvent(apiPubSub, { type: 'doc_deleted', docId });
    expect(await closedPromise).toBe(WS_CLOSE_CODE.FORBIDDEN);

    await apiPubSub.close();
    await c2.close();
    await node2.stop();
  });
});
