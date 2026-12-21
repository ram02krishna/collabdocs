import { Redis } from 'ioredis';
import type { Logger } from '@collabdocs/shared';

export class TokenBucket {
  private tokens: number;
  private lastRefillAt: number;

  constructor(
    private readonly refillPerSec: number,
    private readonly burst: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.tokens = burst;
    this.lastRefillAt = this.now();
  }

  consume(cost = 1): boolean {
    const current = this.now();
    const elapsedSec = Math.max(0, (current - this.lastRefillAt) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.burst, this.tokens + elapsedSec * this.refillPerSec);
      this.lastRefillAt = current;
    }

    if (this.tokens < cost) {
      return false;
    }

    this.tokens -= cost;
    return true;
  }
}

export interface UserRateLimiter {
  consume(userId: string): boolean | Promise<boolean>;
  close?: () => Promise<void>;
}

export class MemoryUserRateLimiter implements UserRateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly refillPerSec = 1000,
    private readonly burst = 1500,
  ) {}

  consume(userId: string): boolean {
    if (this.buckets.size > 10_000) {
      this.buckets.clear();
    }
    let bucket = this.buckets.get(userId);
    if (!bucket) {
      bucket = new TokenBucket(this.refillPerSec, this.burst);
      this.buckets.set(userId, bucket);
    }
    return bucket.consume(1);
  }
}

export class RedisUserRateLimiter implements UserRateLimiter {
  private readonly redis: Redis;
  private readonly fallback: MemoryUserRateLimiter;

  constructor(
    redisUrl: string,
    private readonly maxPerSecond = 1000,
    private readonly logger?: Logger,
  ) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    this.redis.on('error', (err) => {
      this.logger?.warn({ err }, 'RedisUserRateLimiter connection error');
    });
    this.fallback = new MemoryUserRateLimiter(maxPerSecond, maxPerSecond * 2);
  }

  async consume(userId: string): Promise<boolean> {
    try {
      const bucketSec = Math.floor(Date.now() / 1000);
      const key = `rl:ws:user:${userId}:${bucketSec}`;
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.expire(key, 2);
      }
      return count <= this.maxPerSecond;
    } catch (err) {
      this.logger?.warn({ err }, 'RedisUserRateLimiter unavailable; using memory fallback');
      return this.fallback.consume(userId);
    }
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}
