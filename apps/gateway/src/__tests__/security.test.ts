import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { SignJWT } from 'jose';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEMO_USERS,
  DEMO_WORKSPACE_ID,
  PostgresDocStore,
  createDb,
  docPermissions,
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

const SECRET = 'test-security-secret-at-least-32-chars';

async function mintTicket(userId: string, docId: string, role: Role) {
  const key = new TextEncoder().encode(SECRET);
  return new SignJWT({ userId, docId, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(key);
}

async function connectClient(port: number, docId: string, ticket: string) {
  const doc = new Y.Doc();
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

describe('apps/gateway Phase 9 security & abuse limits', () => {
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

  it('ignores forged sync step2 and update messages from a viewer', async () => {
    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw-forged', level: 'silent' }),
    });
    const port = await gw.listen(0);
    const docId = randomUUID();

    const editor = await connectClient(
      port,
      docId,
      await mintTicket(randomUUID(), docId, 'editor'),
    );
    const viewer = await connectClient(
      port,
      docId,
      await mintTicket(randomUUID(), docId, 'viewer'),
    );
    await Promise.all([editor.waitForSync(), viewer.waitForSync()]);

    editor.doc.getText('content').insert(0, 'CleanText');
    await new Promise((r) => setTimeout(r, 80));

    // Forge both an incremental update and a raw step2 payload from viewer
    viewer.doc.getText('content').insert(0, 'FORGED_UPDATE ');
    const fakeDoc = new Y.Doc();
    fakeDoc.getText('content').insert(0, 'FORGED_STEP2 ');
    const step2Enc = encoding.createEncoder();
    encoding.writeVarUint(step2Enc, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.writeSyncStep2(step2Enc, fakeDoc);
    viewer.ws.send(encoding.toUint8Array(step2Enc));

    await new Promise((r) => setTimeout(r, 100));
    expect(editor.doc.getText('content').toString()).toBe('CleanText');
    expect(gw.roomManager.getRoom(docId)?.doc.getText('content').toString()).toBe('CleanText');

    fakeDoc.destroy();
    await editor.close();
    await viewer.close();
    await gw.close();
  });

  it('enforces live downgrade and access revocation across two Redis gateway nodes within 2 seconds', async () => {
    const docId = randomUUID();
    await dbClient.db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Revocation Cross-Node Doc',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });

    const strangerId = randomUUID();
    // Create a user with no workspace membership, initially granted editor via doc_permissions
    const { users } = await import('@collabdocs/db');
    await dbClient.db.insert(users).values({
      id: strangerId,
      email: `revoked-${strangerId}@collabdocs.dev`,
      name: 'Temp Collaborator',
      passwordHash: 'unused',
    });
    await dbClient.db.insert(docPermissions).values({ docId, userId: strangerId, role: 'editor' });

    const startNode = async (nodeId: string) => {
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
        resolveRole: (uId, dId) => getEffectiveRole(dbClient.db, uId, dId),
      });
      const port = await server.listen(0);
      return {
        port,
        server,
        stop: async () => {
          await server.close();
          await ticketStore.close();
          await pubsub.close();
        },
      };
    };

    const node1 = await startNode('sec-1');
    const node2 = await startNode('sec-2');
    const apiPubSub = new RedisPubSub({ redisUrl });
    await apiPubSub.waitUntilReady();

    const ownerClient = await connectClient(
      node1.port,
      docId,
      await mintTicket(DEMO_USERS[0].id, docId, 'owner'),
    );
    const guestClient = await connectClient(
      node2.port,
      docId,
      await mintTicket(strangerId, docId, 'editor'),
    );
    await Promise.all([ownerClient.waitForSync(), guestClient.waitForSync()]);

    // Downgrade guest to viewer in Postgres and publish control event
    await dbClient.sql`
      UPDATE doc_permissions SET role = 'viewer'
      WHERE doc_id = ${docId} AND user_id = ${strangerId}
    `;
    await publishControlEvent(apiPubSub, {
      type: 'role_changed',
      docId,
      userId: strangerId,
      role: 'viewer',
    });

    await new Promise((r) => setTimeout(r, 150));

    // Guest is now downgraded on node2, so writes are ignored while socket stays open
    guestClient.doc.getText('content').insert(0, 'ShouldBeDropped ');
    await new Promise((r) => setTimeout(r, 150));
    expect(ownerClient.doc.getText('content').toString()).toBe('');

    // Now revoke guest's access completely -> closed with 4403 within 2s
    await dbClient.sql`
      DELETE FROM doc_permissions
      WHERE doc_id = ${docId} AND user_id = ${strangerId}
    `;

    const closedAtPromise = new Promise<{ code: number; elapsedMs: number }>((resolve) => {
      const t0 = Date.now();
      guestClient.ws.once('close', (code) => resolve({ code, elapsedMs: Date.now() - t0 }));
    });

    await publishControlEvent(apiPubSub, {
      type: 'access_revoked',
      docId,
      userId: strangerId,
    });

    const closeResult = await closedAtPromise;
    expect(closeResult.code).toBe(WS_CLOSE_CODE.FORBIDDEN);
    expect(closeResult.elapsedMs).toBeLessThan(2000);

    await ownerClient.close();
    await apiPubSub.close();
    await node1.stop();
    await node2.stop();
  });

  it('closes a flooding client with 4408 without disturbing normal clients', async () => {
    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw-flood', level: 'silent' }),
      connRatePerSec: 10,
      connBurst: 5,
      maxRateViolations: 3,
    });
    const port = await gw.listen(0);
    const docId = randomUUID();

    const normal = await connectClient(
      port,
      docId,
      await mintTicket(randomUUID(), docId, 'editor'),
    );
    const abuser = await connectClient(
      port,
      docId,
      await mintTicket(randomUUID(), docId, 'editor'),
    );
    await Promise.all([normal.waitForSync(), abuser.waitForSync()]);

    const abuserClosePromise = new Promise<number>((resolve) => {
      abuser.ws.once('close', (code) => resolve(code));
    });

    // Flood binary frames far exceeding burst=5 + maxRateViolations=3
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.writeSyncStep1(enc, abuser.doc);
    const frame = encoding.toUint8Array(enc);

    for (let i = 0; i < 20; i += 1) {
      if (abuser.ws.readyState === WebSocket.OPEN) {
        abuser.ws.send(frame);
      }
    }

    expect(await abuserClosePromise).toBe(WS_CLOSE_CODE.RATE_LIMITED);
    // Normal client stays connected and healthy
    expect(normal.ws.readyState).toBe(WebSocket.OPEN);

    await normal.close();
    await gw.close();
  });

  it('enforces per-user and per-doc connection caps with 4408', async () => {
    const gw = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw-caps', level: 'silent' }),
      maxConnectionsPerUser: 2,
      maxConnectionsPerDoc: 3,
    });
    const port = await gw.listen(0);
    const docId = randomUUID();
    const userA = randomUUID();

    const a1 = await connectClient(port, docId, await mintTicket(userA, docId, 'editor'));
    const a2 = await connectClient(port, docId, await mintTicket(userA, docId, 'editor'));
    await Promise.all([a1.waitForSync(), a2.waitForSync()]);

    // 3rd connection from userA hits maxConnectionsPerUser=2
    const a3Ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${await mintTicket(userA, docId, 'editor')}`,
    );
    const a3Code = await new Promise<number>((resolve) => a3Ws.once('close', resolve));
    expect(a3Code).toBe(WS_CLOSE_CODE.RATE_LIMITED);

    // 3rd room connection from userB succeeds (room count=3)
    const b1 = await connectClient(port, docId, await mintTicket(randomUUID(), docId, 'editor'));
    await b1.waitForSync();

    // 4th room connection from userC hits maxConnectionsPerDoc=3
    const c1Ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${await mintTicket(randomUUID(), docId, 'editor')}`,
    );
    const c1Code = await new Promise<number>((resolve) => c1Ws.once('close', resolve));
    expect(c1Code).toBe(WS_CLOSE_CODE.RATE_LIMITED);

    await a1.close();
    await a2.close();
    await b1.close();
    await gw.close();
  });
});
