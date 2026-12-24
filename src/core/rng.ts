// Deterministic PRNG + string hashing. All randomness in renderers flows
// through this module so that identical inputs reproduce identical artwork.

export interface Rng {
  /** float in [0, 1) */
  next(): number
  /** float in [min, max) */
  range(min: number, max: number): number
  /** integer in [min, max] inclusive */
  int(min: number, max: number): number
  pick<T>(arr: readonly T[]): T
  /** approximately normal in [-1, 1] */
  gauss(): number
  /** 50/50 boolean with bias */
  chance(p: number): boolean
}

function mulberry32(a: number): () => number {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stable 32-bit hash of a string (cyrb53-style, compact variant). */
export function hashString(str: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0) || 1
}

export function makeRng(seed: string | number): Rng {
  const base = typeof seed === 'number' ? seed : hashString(seed)
  const next = mulberry32(base)
  const rng: Rng = {
    next,
    range: (min, max) => min + next() * (max - min),
    int: (min, max) => Math.floor(min + next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    gauss: () => {
      // sum of three uniforms, centered — cheap bell curve
      return (next() + next() + next()) / 1.5 - 1
    },
    chance: (p) => next() < p,
  }
  return rng
}
