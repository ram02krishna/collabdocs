import { describe, expect, it } from 'vitest';
import { generateKeyBetween, generateNKeysBetween } from './fractionalIndex.js';

describe('fractional index', () => {
  it('always yields keys strictly between neighbours across random inserts', () => {
    // Deterministic PRNG so failures are reproducible.
    let seed = 42;
    const rnd = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed % n;
    };
    const keys: string[] = [generateKeyBetween(null, null)];
    for (let i = 0; i < 2000; i += 1) {
      const sorted = [...keys].sort();
      const idx = rnd(sorted.length + 1);
      const a = idx === 0 ? null : sorted[idx - 1]!;
      const b = idx === sorted.length ? null : sorted[idx]!;
      const key = generateKeyBetween(a, b);
      if (a !== null) expect(key > a).toBe(true);
      if (b !== null) expect(key < b).toBe(true);
      expect(key.endsWith('0')).toBe(false);
      keys.push(key);
    }
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('generates N ordered keys', () => {
    const keys = generateNKeysBetween(null, null, 8);
    expect(keys).toHaveLength(8);
    expect([...keys].sort()).toEqual(keys);
  });

  it('rejects inverted bounds', () => {
    expect(() => generateKeyBetween('b', 'a')).toThrow();
  });
});
