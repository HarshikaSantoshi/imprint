import type { Rng } from '../core/rng'
import type { Features } from '../core/signature'
import type { Palette } from '../core/palettes'
import type { RenderParams } from '../core/render'
import { TAU, bandColor, drawFrame, energyAt, lerp } from './util'

// GEOMETRY — flat marks placed on a measured grid.
// Energy values decide occupancy, mark size, mark family and colour band;
// markers become accent crosshairs; tempo skews mark rotation.

export function renderGeometry(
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

  const eMean = f.energy.reduce((a, b) => a + b, 0) / Math.max(1, f.energy.length)
  const cols = Math.max(6, Math.round(lerp(9, 20, p.density) * (0.7 + eMean * 0.6)))
  const rows = Math.max(4, Math.round(cols * (ih / iw)))
  const cw = iw / cols
  const ch = ih / rows
  const baseRot = p.rotation * Math.PI * 0.5

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c
      const band = energyAt(f.energy, ((idx * 7 + r * 3) % 64) / 63)
      const band2 = energyAt(f.energy, (idx % 64) / 63)
      const v = band * 0.65 + band2 * 0.35

      if (!rng.chance(0.08 + p.density * (0.15 + v * 0.95))) continue

      const cx = ix + (c + 0.5) * cw + rng.gauss() * cw * f.spread * 0.22
      const cy = iy + (r + 0.5) * ch + rng.gauss() * ch * f.spread * 0.22
      const size = Math.min(cw, ch) * (0.18 + v * 0.85) * (0.65 + p.scale * 0.9)
      const col = palette.colors[bandColor(palette, v, rng.range(-0.6, 0.6))]
      const rot = baseRot + (rng.next() - 0.5) * 0.5 + (f.tempo - 0.5) * 0.9

      const roll = rng.next()
      const kind =
        v < 0.28
          ? roll < 0.55
            ? 'dot'
            : 'line'
          : v < 0.55
            ? roll < 0.4
              ? 'ring'
              : roll < 0.75
                ? 'arc'
                : 'line'
            : roll < 0.38
              ? 'square'
              : roll < 0.66
                ? 'bar'
                : roll < 0.86
                  ? 'semi'
                  : 'ring'

      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(rot)
      ctx.fillStyle = col
      ctx.strokeStyle = col
      ctx.lineWidth = Math.max(S * 0.0015, size * 0.09)
      switch (kind) {
        case 'square':
          ctx.fillRect(-size / 2, -size / 2, size, size)
          break
        case 'bar':
          ctx.fillRect(-size * 0.18, -size * 0.95, size * 0.36, size * 1.9)
          break
        case 'dot':
          ctx.beginPath()
          ctx.arc(0, 0, size * 0.24, 0, TAU)
          ctx.fill()
          break
        case 'ring':
          ctx.beginPath()
          ctx.arc(0, 0, size * 0.42, 0, TAU)
          ctx.stroke()
          break
        case 'arc':
          ctx.beginPath()
          ctx.arc(-size * 0.35, -size * 0.35, size * 0.7, 0, Math.PI / 2)
          ctx.stroke()
          break
        case 'semi':
          ctx.beginPath()
          ctx.arc(0, size * 0.3, size * 0.5, Math.PI, TAU)
          ctx.closePath()
          ctx.fill()
          break
        case 'line':
          ctx.beginPath()
          ctx.moveTo(-size * 0.5, 0)
          ctx.lineTo(size * 0.5, 0)
          ctx.stroke()
          break
      }
      ctx.restore()
    }
  }

  // markers → accent anchors
  const accent = palette.colors[palette.colors.length - 1]
  for (const mk of f.markers) {
    const px = ix + mk.x * iw
    const py = iy + mk.y * ih
    const rad = S * (0.012 + mk.intensity * 0.05) * (0.6 + p.scale * 0.8)
    ctx.save()
    ctx.strokeStyle = accent
    ctx.fillStyle = accent
    ctx.lineWidth = Math.max(S * 0.002, rad * 0.14)
    ctx.beginPath()
    ctx.arc(px, py, rad, 0, TAU)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(px, py, rad * 0.32, 0, TAU)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(px - rad * 1.5, py)
    ctx.lineTo(px - rad * 1.15, py)
    ctx.moveTo(px + rad * 1.15, py)
    ctx.lineTo(px + rad * 1.5, py)
    ctx.moveTo(px, py - rad * 1.5)
    ctx.lineTo(px, py - rad * 1.15)
    ctx.moveTo(px, py + rad * 1.15)
    ctx.lineTo(px, py + rad * 1.5)
    ctx.stroke()
    ctx.restore()
  }

  drawFrame(ctx, w, h, palette.ink)
}
