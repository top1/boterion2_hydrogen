export interface SeededRng {
  /** Returns a deterministic float in [0, 1). */
  next(): number;
  /** Returns a deterministic float in [min, max). */
  range(min: number, max: number): number;
  /** Returns a deterministic integer in [min, max] (inclusive). */
  int(min: number, max: number): number;
  /** Picks a deterministic element from a non-empty readonly array. */
  pick<T>(arr: readonly T[]): T;
}

/**
 * Creates a deterministic Mulberry32 pseudo-random number generator.
 */
export function createRng(seed: number): SeededRng {
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const range = (min: number, max: number): number => {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return lo + next() * (hi - lo);
  };

  const int = (min: number, max: number): number => {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    if (lo >= hi) {
      return lo;
    }
    return lo + Math.floor(next() * (hi - lo + 1));
  };

  const pick = <T>(arr: readonly T[]): T => {
    if (arr.length === 0) {
      throw new Error("Cannot pick an element from an empty array");
    }
    const index = Math.floor(next() * arr.length);
    const value = arr[index];
    if (value === undefined) {
      throw new Error(`RNG pick index out of bounds: ${index}`);
    }
    return value;
  };

  return { next, range, int, pick };
}
