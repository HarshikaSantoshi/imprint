import type { Rng } from '../core/rng'
import type { Features } from '../core/signature'
import type { Palette } from '../core/palettes'
import type { RenderParams } from '../core/render'
import { TAU, bandColor, drawFrame, energyAt, lerp } from './util'

// ORBIT — concentric rings, arcs and ticks around a focal point.
// Radial bands of the energy curve set each ring's weight; the full curve is
// folded around the circle (r*11 + s*5) so arc presence, span and colour
// follow the input. Tempo sets segment count; markers orbit as bodies.

export function renderOrbit(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: Rng,
  f: Features,
  palette: Palette,
  p: RenderParams,
): void {
  const S = Math.min(w, h)
  const cx = w / 2 + (rng.next() - 0.5) * w * 0.04 * f.spread
  const cy = h / 2 + (rng.next() - 0.5) * h * 0.04 * f.spread
  const R = S * 0.4 * (0.8 + p.scale * 0.3)
  const eMean = f.energy.reduce((a, b) => a + b, 0) / Math.max(1, f.energy.length)
  const rings = Math.max(6, Math.round(lerp(9, 22, p.density) * (0.75 + eMean * 0.5)))
  const rotBase = p.rotation * TAU

  ctx.save()
  for (let r = 0; r < rings; r++) {
    const t = rings === 1 ? 0.5 : r / (rings - 1)
    const bandR = energyAt(f.energy, t)
    const radius = R * (0.14 + 0.86 * Math.pow(t, 0.9)) * (0.94 + bandR * 0.1)
    const segs = Math.max(10, Math.round(lerp(20, 64, p.density) * (0.7 + f.tempo * 0.8)))
    const gap = TAU / segs
    const lw = Math.max(S * 0.0011, S * 0.006 * (0.2 + bandR * 1.2) * (0.45 + p.scale * 0.8))
    const col = palette.colors[bandColor(palette, bandR, rng.range(-0.5, 0.5))]

    ctx.strokeStyle = col
    ctx.fillStyle = col
    ctx.lineWidth = lw
    ctx.lineCap = 'round'

    for (let s = 0; s < segs; s++) {
      const band = energyAt(f.energy, ((r * 11 + s * 5) % 64) / 63)
      if (!rng.chance(0.12 + p.density * (0.15 + band * 0.9))) continue
      const a0 = rotBase + s * gap + rng.range(-0.25, 0.25) * gap
      const span = gap * (0.15 + band * 1.15) * (0.6 + p.scale * 0.6)
      const roll = rng.next()
      if (roll < 0.62) {
        ctx.beginPath()
        ctx.arc(cx, cy, radius, a0, a0 + Math.min(span, gap * 1.4))
        ctx.stroke()
      } else if (roll < 0.86) {
        const inner = radius - lw * (1.5 + band * 4)
        const outer = radius + lw * (1.5 + band * 4)
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a0) * inner, cy + Math.sin(a0) * inner)
        ctx.lineTo(cx + Math.cos(a0) * outer, cy + Math.sin(a0) * outer)
        ctx.stroke()
      } else {
        const rr = lw * (0.8 + band * 1.2)
        ctx.beginPath()
        ctx.arc(cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, rr, 0, TAU)
        ctx.fill()
      }
    }
  }

  // markers → orbiting bodies
  const accent = palette.colors[palette.colors.length - 1]
  for (const mk of f.markers) {
    const ang = rotBase + mk.x * TAU
    const rr = R * (0.22 + mk.y * 0.82)
    const px = cx + Math.cos(ang) * rr
    const py = cy + Math.sin(ang) * rr
    const rad = S * (0.006 + mk.intensity * 0.02) * (0.6 + p.scale * 0.8)
    ctx.beginPath()
    ctx.arc(px, py, rad, 0, TAU)
    ctx.fillStyle = accent
    ctx.fill()
    ctx.beginPath()
    ctx.arc(px, py, rad * 2.6, 0, TAU)
    ctx.strokeStyle = accent
    ctx.lineWidth = Math.max(1, S * 0.0012)
    ctx.stroke()
  }

  // core
  ctx.beginPath()
  ctx.arc(cx, cy, S * 0.006 + S * 0.004 * eMean, 0, TAU)
  ctx.fillStyle = palette.ink
  ctx.fill()
  ctx.restore()

  drawFrame(ctx, w, h, palette.ink)
}
