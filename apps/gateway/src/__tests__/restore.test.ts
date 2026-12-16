import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WS_MESSAGE_TYPE, createLogger, type Role } from '@collabdocs/shared';
import { createGatewayServer, type GatewayServer } from '../server.js';

const SECRET = 'test-restore-secret-at-least-32-chars';

async function mintTicket(userId: string, docId: string, role: Role = 'editor') {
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

async function waitUntil(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for restore sync');
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('apps/gateway Phase 8 live forward version restore', () => {
  let gateway: GatewayServer;
  let port: number;

  beforeAll(async () => {
    gateway = createGatewayServer({
      wsTicketSecret: SECRET,
      logger: createLogger({ service: 'gw-restore-test', level: 'silent' }),
    });
    port = await gateway.listen(0);
  });

  afterAll(async () => {
    await gateway.close();
  });

  it('restores an earlier XmlFragment version forward so both connected clients converge without reload', async () => {
    const docId = randomUUID();
    const c1 = await connectClient(port, docId, await mintTicket(randomUUID(), docId));
    const c2 = await connectClient(port, docId, await mintTicket(randomUUID(), docId));
    await Promise.all([c1.waitForSync(), c2.waitForSync()]);

    // Author v1 content
    const p1 = new Y.XmlElement('paragraph');
    p1.insert(0, [new Y.XmlText('Version One Content')]);
    c1.doc.getXmlFragment('content').insert(0, [p1]);

    await waitUntil(() =>
      c2.doc.getXmlFragment('content').toString().includes('Version One Content'),
    );
    const v1State = Y.encodeStateAsUpdate(c1.doc);

    // Mutate to v2
    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Temporary Draft')]);
    c2.doc.getXmlFragment('content').insert(1, [p2]);

    await waitUntil(() => c1.doc.getXmlFragment('content').toString().includes('Temporary Draft'));

    // Trigger forward restore via gateway internal endpoint
    const restoreRes = await fetch(`http://127.0.0.1:${port}/internal/docs/${docId}/restore`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': SECRET,
      },
      body: JSON.stringify({
        stateBase64: Buffer.from(v1State).toString('base64'),
      }),
    });
    expect(restoreRes.status).toBe(200);

    await waitUntil(
      () =>
        !c1.doc.getXmlFragment('content').toString().includes('Temporary Draft') &&
        !c2.doc.getXmlFragment('content').toString().includes('Temporary Draft') &&
        c1.doc.getXmlFragment('content').toString().includes('Version One Content') &&
        c2.doc.getXmlFragment('content').toString().includes('Version One Content'),
    );

    // Verify clients can continue editing forward after restore
    const p3 = new Y.XmlElement('paragraph');
    p3.insert(0, [new Y.XmlText('Post-Restore Edit')]);
    c1.doc.getXmlFragment('content').insert(1, [p3]);
    await waitUntil(() =>
      c2.doc.getXmlFragment('content').toString().includes('Post-Restore Edit'),
    );

    await c1.close();
    await c2.close();
  });
});
