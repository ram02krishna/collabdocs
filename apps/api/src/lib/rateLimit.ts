export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(key: string): RateLimitResult;
  reset(): void;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private nextSweepAt = 0;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  consume(key: string): RateLimitResult {
    const current = this.now();
    this.sweep(current);
    const existing = this.buckets.get(key);

    if (!existing || current >= existing.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: current + this.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, this.maxRequests - 1),
        retryAfterSeconds: Math.ceil(this.windowMs / 1000),
      };
    }

    if (existing.count >= this.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - current) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - current) / 1000)),
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  /** Drops expired buckets so the map cannot grow without bound (e.g. random-email floods). */
  private sweep(current: number): void {
    if (current < this.nextSweepAt) return;
    this.nextSweepAt = current + this.windowMs;
    for (const [key, bucket] of this.buckets) {
      if (current >= bucket.resetAt) this.buckets.delete(key);
    }
  }
}
