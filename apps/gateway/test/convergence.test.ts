import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import * as Y from 'yjs';
import { CANVAS_FIELDS } from '@collabdocs/crdt';
import { CANVAS_OP_FIELDS, MemoryPubSub, createLogger, docChannel } from '@collabdocs/shared';
import { RoomManager } from '../src/roomManager.js';

test('wire schema and CRDT agree on canvas fields', () => {
  assert.deepEqual([...CANVAS_OP_FIELDS].sort(), [...CANVAS_FIELDS].sort());
});

const register = (value: number, lamport: number) =>
  JSON.stringify({ value, ts: { lamport, clientId: 'u' } });

// Run with both Yjs client-id orderings, since Y.Map breaks ties by client id.
for (const [idA, idB] of [
  [1, 2],
  [2, 1],
]) {
  test(`two gateways keep the newest canvas write (client ids ${idA}/${idB})`, async () => {
    const bus = new MemoryPubSub();
    let connected = false;
    const held: Array<() => void> = [];
    // Delays delivery so both nodes write before hearing from each other.
    const pubsub = {
      publish: async (channel: string, bytes: Uint8Array) => {
        if (channel !== docChannel('d') || connected) return bus.publish(channel, bytes);
        held.push(() => void bus.publish(channel, bytes));
      },
      subscribe: bus.subscribe.bind(bus),
    };
    const logger = createLogger({ service: 'test', level: 'silent' });
    const nodes = [new RoomManager({ logger, pubsub }), new RoomManager({ logger, pubsub })];
    const docs: Y.Doc[] = [];
    for (const [i, node] of nodes.entries()) {
      await node.restoreDocument('d', Y.encodeStateAsUpdate(new Y.Doc()));
      const doc = node.getRoom('d')!.doc;
      doc.clientID = [idA, idB][i]!;
      docs.push(doc);
    }

    docs[0]!.getMap('canvas_registers').set('s:x', register(100, 9)); // newer
    docs[1]!.getMap('canvas_registers').set('s:x', register(200, 3)); // older
    connected = true;
    held.splice(0).forEach((deliver) => deliver());
    await sleep(20);

    for (const doc of docs) {
      assert.equal(doc.getMap('canvas_registers').get('s:x'), register(100, 9));
    }
    await Promise.all(nodes.map((node) => node.closeAll()));
  });
}
