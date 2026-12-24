// The shared "feature signature": every studio reduces its captured input to
// this normalized numeric shape. Renderers consume only this — which is what
// guarantees that input data genuinely drives the composition.

export interface Marker {
  /** 0..1 horizontal position / angle fraction */
  x: number
  /** 0..1 vertical position / intensity fraction */
  y: number
  /** 0..1 strength — drives size / emphasis */
  intensity: number
  /** semantic class 0..5 (studio-defined) */
  cls: number
}

export interface Features {
  /** 64 normalized values 0..1 — the core energy curve */
  energy: number[]
  /** salient points (peaks, key positions, letter marks) in 0..1 space */
  markers: Marker[]
  /** token classes for each captured unit (letters, keys, digits…) */
  tokens: number[]
  /** 0..1 — how dispersed the composition is */
  spread: number
  /** 0..1 — rhythm / speed of the input */
  tempo: number
  /** 0..1 — texture amount */
  grain: number
}

export const ENERGY_BINS = 64

export function resample(data: number[], n: number): number[] {
  if (data.length === 0) return new Array(n).fill(0)
  if (data.length === 1) return new Array(n).fill(data[0])
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const pos = (i / (n - 1)) * (data.length - 1)
    const lo = Math.floor(pos)
    const hi = Math.min(lo + 1, data.length - 1)
    const t = pos - lo
    out.push(data[lo] * (1 - t) + data[hi] * t)
  }
  return out
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function mean(data: number[]): number {
  if (!data.length) return 0
  let s = 0
  for (const v of data) s += v
  return s / data.length
}

export function stddev(data: number[]): number {
  if (data.length < 2) return 0
  const m = mean(data)
  let s = 0
  for (const v of data) s += (v - m) * (v - m)
  return Math.sqrt(s / data.length)
}

export function median(data: number[]): number {
  if (!data.length) return 0
  const sorted = [...data].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Round-trip-safe, stable textual signature used for seeding + storage. */
export function featuresSignature(f: Features): string {
  const r = (v: number) => Math.round(v * 10000) / 10000
  const e = f.energy.map(r).join(',')
  const m = f.markers.map((mk) => `${r(mk.x)};${r(mk.y)};${r(mk.intensity)};${mk.cls}`).join('|')
  const t = f.tokens.join(',')
  return `E[${e}]M[${m}]T[${t}]S[${r(f.spread)};${r(f.tempo)};${r(f.grain)}]`
}

/** A neutral signature for empty/placeholder states. */
export function emptyFeatures(): Features {
  return {
    energy: new Array(ENERGY_BINS).fill(0),
    markers: [],
    tokens: [],
    spread: 0.5,
    tempo: 0.5,
    grain: 0.2,
  }
}
