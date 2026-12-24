import type { Rng } from '../core/rng'
import type { Features } from '../core/signature'
import type { Palette } from '../core/palettes'
import type { RenderParams } from '../core/render'
import { TAU, bandColor, drawFrame, energyAt, lerp, makeNoise1D } from './util'

// FLOW — horizontal ribbons drawn through a seeded noise field.
// The energy curve sets each ribbon's amplitude (at its band) and an envelope
// along the horizontal axis, so the input silhouette is legible in the waves;
// tempo sets wiggle frequency; markers become knots.

export function renderFlow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: Rng,
  f: Features,
  palette: Palette,
  p: RenderParams,
): void {
  const S = Math.min(w, h)
  const m = S * 0.09
  const ix = m
  const iy = m
  const iw = w - m * 2
  const ih = h - m * 2

  const lines = Math.max(14, Math.round(lerp(26, 70, p.density)))
  const noise = makeNoise1D(rng, 128)
  const noise2 = makeNoise1D(rng, 128)
  const steps = 90
  const freq = lerp(1.2, 4.5, f.tempo) * (0.7 + p.density * 0.6)
  const baseAmp = ih * 0.085 * (0.55 + p.scale * 0.9)

  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.rotate((p.rotation - 0.5) * 0.5)
  ctx.translate(-w / 2, -h / 2)

  for (let j = 0; j < lines; j++) {
    const t = lines === 1 ? 0.5 : j / (lines - 1)
    const yBase = iy + t * ih
    const band = energyAt(f.energy, t)
    const amp = baseAmp * (0.2 + band * 1.5) * (0.8 + rng.next() * 0.4)
    const lw = Math.max(S * 0.0009, S * 0.0045 * (0.25 + band * 1.3) * (0.5 + p.scale))
    const col = palette.colors[bandColor(palette, band, rng.range(-0.4, 0.4))]
    const phase = rng.next() * 100
    const accent = j % 9 === 4

    ctx.beginPath()
    for (let i = 0; i <= steps; i++) {
      const u = i / steps
      const x = ix + u * iw
      const env = 0.35 + 0.65 * energyAt(f.energy, u)
      const n1 = noise(phase + u * freq * 4) - 0.5
      const n2 = noise2(phase * 0.7 + u * freq * 9) - 0.5
      const y = yBase + (n1 * 1.6 + n2 * 0.5) * amp * env
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = accent ? palette.colors[palette.colors.length - 1] : col
    ctx.lineWidth = accent ? lw * 1.5 : lw
    ctx.globalAlpha = accent ? 0.95 : 0.82
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  // markers → knots
  const accent = palette.colors[palette.colors.length - 1]
  for (const mk of f.markers) {
    const px = ix + mk.x * iw
    const py = iy + mk.y * ih
    const rad = S * (0.006 + mk.intensity * 0.022) * (0.6 + p.scale * 0.9)
    ctx.beginPath()
    ctx.arc(px, py, rad, 0, TAU)
    ctx.fillStyle = accent
    ctx.fill()
    ctx.beginPath()
    ctx.arc(px, py, rad * 2.4, 0, TAU)
    ctx.strokeStyle = accent
    ctx.lineWidth = Math.max(1, S * 0.0012)
    ctx.stroke()
  }
  ctx.restore()

  drawFrame(ctx, w, h, palette.ink)
}
