const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function charToDigit(ch: string): number {
  const idx = DIGITS.indexOf(ch);
  if (idx === -1) {
    throw new Error(`Invalid fractional index character: "${ch}"`);
  }
  return idx;
}

function validateKey(key: string): void {
  for (let i = 0; i < key.length; i += 1) {
    charToDigit(key[i]!);
  }
}

/**
 * Generates a lexicographically ordered base-62 fractional key strictly between `a` and `b`.
 * Pass `null` for an unbounded side (`generateKeyBetween(null, null)` returns `'V'`).
 */
export function generateKeyBetween(a: string | null, b: string | null): string {
  if (a !== null) validateKey(a);
  if (b !== null) validateKey(b);
  if (a !== null && b !== null && a >= b) {
    throw new Error(`Fractional key lower bound "${a}" must be < upper bound "${b}"`);
  }

  let prefix = '';
  let i = 0;
  let equalPrefix = true;

  while (true) {
    const lowDigit = a !== null && i < a.length ? charToDigit(a[i]!) : 0;
    const highDigit = b !== null && equalPrefix ? (i < b.length ? charToDigit(b[i]!) : BASE) : BASE;

    if (highDigit - lowDigit > 1) {
      const midDigit = lowDigit + Math.floor((highDigit - lowDigit) / 2);
      return `${prefix}${DIGITS[midDigit]!}`;
    }

    if (a !== null && i < a.length) {
      prefix += a[i]!;
      if (b !== null && equalPrefix && i < b.length && a[i] !== b[i]) {
        equalPrefix = false;
      }
    } else {
      prefix += DIGITS[lowDigit]!;
      if (b !== null && equalPrefix && i < b.length && b[i] !== DIGITS[lowDigit]) {
        equalPrefix = false;
      }
    }

    i += 1;
  }
}

export function generateNKeysBetween(a: string | null, b: string | null, count: number): string[] {
  if (count <= 0) return [];
  if (count === 1) return [generateKeyBetween(a, b)];
  const mid = generateKeyBetween(a, b);
  const leftCount = Math.floor(count / 2);
  const rightCount = count - leftCount - 1;
  return [
    ...generateNKeysBetween(a, mid, leftCount),
    mid,
    ...generateNKeysBetween(mid, b, rightCount),
  ];
}
