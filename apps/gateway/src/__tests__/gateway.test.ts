import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { WS_CLOSE_CODE, WS_MESSAGE_TYPE, createLogger, type Role } from '@collabdocs/shared';
import { createGatewayServer, type GatewayServer } from '../server.js';

const SECRET = 'test-gateway-ticket-secret-at-least-32-chars';

async function mintTicket(userId: string, docId: string, role: Role, jti = randomUUID()) {
  const key = new TextEncoder().encode(SECRET);
  return new SignJWT({ userId, docId, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(key);
}

interface TestClient {
  ws: WebSocket;
  doc: Y.Doc;
  awareness: Awareness;
  waitForSync: () => Promise<void>;
  close: () => Promise<void>;
}

async function connectTestClient(port: number, docId: string, ticket: string): Promise<TestClient> {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${ticket}`);
  ws.binaryType = 'arraybuffer';

  let syncedResolve!: () => void;
  let synced = false;
  const syncedPromise = new Promise<void>((resolve) => {
    syncedResolve = resolve;
  });

  const onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return;
    if (ws.readyState === WebSocket.OPEN) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.SYNC);
      syncProtocol.writeUpdate(encoder, update);
      ws.send(encoding.toUint8Array(encoder));
    }
  };
  doc.on('update', onDocUpdate);

  ws.on('open', () => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.writeSyncStep1(encoder, doc);
    ws.send(encoding.toUint8Array(encoder));
  });

  ws.on('message', (data) => {
    const bytes = new Uint8Array(data as ArrayBuffer);
    const decoder = decoding.createDecoder(bytes);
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
        doc.off('update', onDocUpdate);
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

async function waitUntil(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('apps/gateway v1 (WebSocket sync & awareness)', () => {
  let gateway: GatewayServer;
  let port: number;

  beforeAll(async () => {
    gateway = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gateway-test', level: 'silent' }),
      roomGracePeriodMs: 500,
    });
    port = await gateway.listen(0);
  });

  afterAll(async () => {
    await gateway.close();
  });

  it('converges edits across two ws clients', async () => {
    const docId = randomUUID();
    const t1 = await mintTicket(randomUUID(), docId, 'editor');
    const t2 = await mintTicket(randomUUID(), docId, 'editor');

    const c1 = await connectTestClient(port, docId, t1);
    const c2 = await connectTestClient(port, docId, t2);
    await Promise.all([c1.waitForSync(), c2.waitForSync()]);

    c1.doc.getText('test').insert(0, 'Hello ');
    c2.doc.getText('test').insert(0, 'World!');

    await waitUntil(
      () =>
        c1.doc.getText('test').toString() === c2.doc.getText('test').toString() &&
        c1.doc.getText('test').toString().length === 12,
    );

    expect(c1.doc.getText('test').toString()).toBe(c2.doc.getText('test').toString());
    await c1.close();
    await c2.close();
  });

  it('ignores mutating step2 and update messages from a viewer', async () => {
    const docId = randomUUID();
    const editorTicket = await mintTicket(randomUUID(), docId, 'editor');
    const viewerTicket = await mintTicket(randomUUID(), docId, 'viewer');

    const editor = await connectTestClient(port, docId, editorTicket);
    const viewer = await connectTestClient(port, docId, viewerTicket);
    await Promise.all([editor.waitForSync(), viewer.waitForSync()]);

    editor.doc.getText('test').insert(0, 'Initial');
    await waitUntil(() => viewer.doc.getText('test').toString() === 'Initial');

    // Viewer attempts a forged update
    viewer.doc.getText('test').insert(0, 'HACKED ');
    await new Promise((r) => setTimeout(r, 100));

    expect(editor.doc.getText('test').toString()).toBe('Initial');
    expect(gateway.roomManager.getRoom(docId)?.doc.getText('test').toString()).toBe('Initial');

    await editor.close();
    await viewer.close();
  });

  it('rejects reused tickets with close code 4401', async () => {
    const docId = randomUUID();
    const ticket = await mintTicket(randomUUID(), docId, 'editor');

    const first = await connectTestClient(port, docId, ticket);
    await first.waitForSync();

    const secondWs = new WebSocket(`ws://127.0.0.1:${port}/ws?doc=${docId}&ticket=${ticket}`);
    const closeCode = await new Promise<number>((resolve) => {
      secondWs.once('close', (code) => resolve(code));
    });

    expect(closeCode).toBe(WS_CLOSE_CODE.UNAUTHENTICATED);
    await first.close();
  });

  it('drops awareness spoof attempts for another connection clientId', async () => {
    const docId = randomUUID();
    const t1 = await mintTicket(randomUUID(), docId, 'editor');
    const t2 = await mintTicket(randomUUID(), docId, 'editor');

    const c1 = await connectTestClient(port, docId, t1);
    const c2 = await connectTestClient(port, docId, t2);
    await Promise.all([c1.waitForSync(), c2.waitForSync()]);

    // c1 registers its real awareness state
    c1.awareness.setLocalStateField('user', { name: 'Real Alice' });
    const realEnc = encoding.createEncoder();
    encoding.writeVarUint(realEnc, WS_MESSAGE_TYPE.AWARENESS);
    encoding.writeVarUint8Array(realEnc, encodeAwarenessUpdate(c1.awareness, [c1.doc.clientID]));
    c1.ws.send(encoding.toUint8Array(realEnc));

    await waitUntil(
      () => c2.awareness.getStates().get(c1.doc.clientID)?.user?.name === 'Real Alice',
    );

    // c2 attempts to spoof c1's clientID!
    const spoofDoc = new Y.Doc();
    Object.defineProperty(spoofDoc, 'clientID', { value: c1.doc.clientID });
    const spoofAwareness = new Awareness(spoofDoc);
    spoofAwareness.setLocalStateField('user', { name: 'Spoofed Alice' });
    const spoofEnc = encoding.createEncoder();
    encoding.writeVarUint(spoofEnc, WS_MESSAGE_TYPE.AWARENESS);
    encoding.writeVarUint8Array(spoofEnc, encodeAwarenessUpdate(spoofAwareness, [c1.doc.clientID]));
    c2.ws.send(encoding.toUint8Array(spoofEnc));

    await new Promise((r) => setTimeout(r, 100));
    expect(c1.awareness.getStates().get(c1.doc.clientID)?.user?.name).toBe('Real Alice');
    expect(
      gateway.roomManager.getRoom(docId)?.awareness.getStates().get(c1.doc.clientID)?.user?.name,
    ).toBe('Real Alice');

    spoofAwareness.destroy();
    spoofDoc.destroy();
    await c1.close();
    await c2.close();
  });
});
