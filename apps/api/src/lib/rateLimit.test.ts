import { describe, expect, it } from 'vitest';
import { FixedWindowRateLimiter } from './rateLimit.js';

describe('FixedWindowRateLimiter', () => {
  it('blocks after the limit and recovers after the window', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(2, 1000, () => now);
    expect(limiter.consume('k').allowed).toBe(true);
    expect(limiter.consume('k').allowed).toBe(true);
    expect(limiter.consume('k').allowed).toBe(false);
    now = 1001;
    expect(limiter.consume('k').allowed).toBe(true);
  });

  it('isolates keys', () => {
    const limiter = new FixedWindowRateLimiter(1, 1000, () => 0);
    expect(limiter.consume('a').allowed).toBe(true);
    expect(limiter.consume('b').allowed).toBe(true);
  });

  it('does not grow without bound under a flood of unique keys', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(5, 1000, () => now);
    for (let i = 0; i < 5000; i += 1) limiter.consume(`ip-${i}`);
    now = 5000; // all windows expired
    limiter.consume('fresh');
    const size = (limiter as unknown as { buckets: Map<string, unknown> }).buckets.size;
    expect(size).toBeLessThan(10);
  });
});
