import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryPubSub, type PubSub } from '@collabdocs/shared';
import { RedisPubSub } from '@collabdocs/shared/redis';

describe('PubSub contract suite (MemoryPubSub and RedisPubSub)', () => {
  let redisContainer: StartedTestContainer;
  let redisPubSub: RedisPubSub;

  beforeAll(async () => {
    redisContainer = await new GenericContainer('redis:7-alpine').withExposedPorts(6379).start();
    const url = `redis://${redisContainer.getHost()}:${redisContainer.getMappedPort(6379)}`;
    redisPubSub = new RedisPubSub({ redisUrl: url });
    await redisPubSub.waitUntilReady();
  });

  afterAll(async () => {
    await redisPubSub?.close();
    await redisContainer?.stop();
  });

  async function withImpl(kind: 'memory' | 'redis', fn: (pubsub: PubSub) => Promise<void>) {
    const pubsub: PubSub = kind === 'memory' ? new MemoryPubSub() : redisPubSub;
    await fn(pubsub);
  }

  describe.each(['memory', 'redis'] as const)('%s PubSub', (kind) => {
    it('delivers binary payloads intact to multiple subscribers and respects channel isolation', async () => {
      await withImpl(kind, async (pubsub) => {
        const receivedA1: Uint8Array[] = [];
        const receivedA2: Uint8Array[] = [];
        const receivedB: Uint8Array[] = [];

        const unsubA1 = await pubsub.subscribe('doc:alpha', (bytes) =>
          receivedA1.push(new Uint8Array(bytes)),
        );
        const unsubA2 = await pubsub.subscribe('doc:alpha', (bytes) =>
          receivedA2.push(new Uint8Array(bytes)),
        );
        const unsubB = await pubsub.subscribe('doc:beta', (bytes) =>
          receivedB.push(new Uint8Array(bytes)),
        );

        const payload = new Uint8Array([0, 1, 127, 128, 255, 42]);
        await pubsub.publish('doc:alpha', payload);

        const deadline = Date.now() + 2000;
        while ((receivedA1.length === 0 || receivedA2.length === 0) && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 15));
        }

        expect(receivedA1).toEqual([payload]);
        expect(receivedA2).toEqual([payload]);
        expect(receivedB).toEqual([]);

        await unsubA1();
        await pubsub.publish('doc:alpha', new Uint8Array([9, 9]));
        await new Promise((r) => setTimeout(r, 80));

        expect(receivedA1.length).toBe(1);
        expect(receivedA2.length).toBe(2);

        await unsubA2();
        await unsubB();
      });
    });
  });
});
