import type { Rng } from '../core/rng'

export const TAU = Math.PI * 2

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function smoothstep(t: number): number {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

/** Seeded 1-D value noise, wrapping over `size` lattice steps. */
export function makeNoise1D(rng: Rng, size = 128): (x: number) => number {
  const lattice: number[] = []
  for (let i = 0; i < size; i++) lattice.push(rng.next())
  return (x: number) => {
    const xi = Math.floor(x)
    const t = x - xi
    const i0 = ((xi % size) + size) % size
    const i1 = (i0 + 1) % size
    return lerp(lattice[i0], lattice[i1], smoothstep(t))
  }
}

export function energyAt(energy: number[], t: number): number {
  if (!energy.length) return 0
  const pos = clamp(t, 0, 1) * (energy.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(lo + 1, energy.length - 1)
  return lerp(energy[lo], energy[hi], pos - lo)
}

/** Map a 0..1 band value onto a palette index (with optional jitter). */
export function bandColor(palette: { colors: string[] }, band: number, jitter = 0): number {
  const n = palette.colors.length
  const idx = Math.round(band * (n - 1) + jitter)
  return clampIdx(idx, n)
}

export function clampIdx(i: number, n: number): number {
  return i < 0 ? 0 : i >= n ? n - 1 : i
}

/** Faint editorial frame around the artwork. */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  ink: string,
  alpha = 0.28,
): void {
  const m = Math.min(w, h) * 0.045
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = ink
  ctx.lineWidth = Math.max(1, Math.min(w, h) / 900)
  ctx.strokeRect(m, m, w - m * 2, h - m * 2)
  ctx.restore()
}
