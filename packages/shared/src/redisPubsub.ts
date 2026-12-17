import { Redis } from 'ioredis';
import type { Logger } from './logger.js';
import type { PubSub, PubSubHandler, Unsubscribe } from './pubsub.js';

export interface RedisPubSubOptions {
  redisUrl: string;
  logger?: Logger;
}

/**
 * Redis-backed PubSub using a dedicated subscriber connection and binary messageBuffer
 * delivery, automatically re-subscribing to active channels upon reconnect.
 */
export class RedisPubSub implements PubSub {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly logger?: Logger;
  private readonly handlers = new Map<string, Set<PubSubHandler>>();
  private closed = false;

  constructor(options: RedisPubSubOptions) {
    this.logger = options.logger;
    this.pub = new Redis(options.redisUrl, { maxRetriesPerRequest: null, lazyConnect: false });
    this.sub = new Redis(options.redisUrl, { maxRetriesPerRequest: null, lazyConnect: false });

    this.pub.on('error', (err) => {
      this.logger?.warn({ err }, 'Redis publisher error');
    });
    this.sub.on('error', (err) => {
      this.logger?.warn({ err }, 'Redis subscriber error');
    });

    this.sub.on('ready', () => {
      const activeChannels = Array.from(this.handlers.keys());
      if (activeChannels.length > 0) {
        void this.sub.subscribe(...activeChannels).catch((err: unknown) => {
          this.logger?.error({ err }, 'Failed to resubscribe Redis channels after reconnect');
        });
      }
    });

    this.sub.on('messageBuffer', (channelBuf: Buffer, messageBuf: Buffer) => {
      const channel = channelBuf.toString('utf8');
      const set = this.handlers.get(channel);
      if (!set || set.size === 0) return;
      const bytes = new Uint8Array(messageBuf.buffer, messageBuf.byteOffset, messageBuf.byteLength);
      for (const handler of [...set]) {
        handler(bytes);
      }
    });
  }

  async waitUntilReady(): Promise<void> {
    await Promise.all([this.pub.ping(), this.sub.ping()]);
  }

  async ping(): Promise<boolean> {
    const res = await this.pub.ping();
    return res === 'PONG';
  }

  async publish(channel: string, bytes: Uint8Array): Promise<void> {
    if (this.closed) return;
    await this.pub.publish(channel, Buffer.from(bytes));
  }

  async subscribe(channel: string, handler: PubSubHandler): Promise<Unsubscribe> {
    let set = this.handlers.get(channel);
    const isFirst = !set;
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
    }
    set.add(handler);

    if (isFirst && !this.closed) {
      await this.sub.subscribe(channel);
    }

    return async () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(channel);
        if (!this.closed && this.sub.status === 'ready') {
          await this.sub.unsubscribe(channel).catch(() => undefined);
        }
      }
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.handlers.clear();

    const closeClient = async (client: Redis): Promise<void> => {
      if (client.status !== 'ready') {
        client.disconnect();
        return;
      }
      await Promise.race([
        client.quit().catch(() => undefined),
        new Promise<void>((resolve) =>
          setTimeout(() => {
            client.disconnect();
            resolve();
          }, 500),
        ),
      ]);
    };

    await Promise.allSettled([closeClient(this.sub), closeClient(this.pub)]);
  }
}
