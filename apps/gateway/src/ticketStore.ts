import { Redis } from 'ioredis';
import type { Logger } from '@collabdocs/shared';

export interface TicketStore {
  /**
   * Attempts to mark a ticket jti as used for ttlSeconds.
   * Returns true if this is the first use, false if already consumed.
   */
  consumeOnce(jti: string, ttlSeconds: number): Promise<boolean>;
  close?: () => Promise<void>;
}

export class MemoryTicketStore implements TicketStore {
  private readonly used = new Map<string, number>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async consumeOnce(jti: string, ttlSeconds: number): Promise<boolean> {
    const current = this.now();
    for (const [key, expiresAt] of this.used) {
      if (expiresAt <= current) {
        this.used.delete(key);
      }
    }

    const existingExpiry = this.used.get(jti);
    if (existingExpiry !== undefined && existingExpiry > current) {
      return false;
    }

    this.used.set(jti, current + ttlSeconds * 1000);
    return true;
  }
}

export class RedisTicketStore implements TicketStore {
  private readonly redis: Redis;
  private readonly fallback = new MemoryTicketStore();

  constructor(
    redisUrl: string,
    private readonly logger?: Logger,
  ) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    this.redis.on('error', (err) => {
      this.logger?.warn({ err }, 'RedisTicketStore connection error');
    });
  }

  async consumeOnce(jti: string, ttlSeconds: number): Promise<boolean> {
    try {
      const res = await this.redis.set(`ws:jti:${jti}`, '1', 'EX', ttlSeconds, 'NX');
      return res === 'OK';
    } catch (err) {
      this.logger?.warn({ err }, 'RedisTicketStore unavailable; falling back to in-memory set');
      return this.fallback.consumeOnce(jti, ttlSeconds);
    }
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}
