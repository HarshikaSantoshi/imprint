import { makeRng, hashString, type Rng } from './rng'
import { featuresSignature, type Features } from './signature'
import { getPalette, getBackground, type Palette } from './palettes'
import { getFormat } from './formats'
import { renderGeometry } from '../styles/geometry'
import { renderFlow } from '../styles/flow'
import { renderOrbit } from '../styles/orbit'

export type StyleId = 'geometry' | 'flow' | 'orbit'

export const STYLES: { id: StyleId; name: string; note: string }[] = [
  { id: 'geometry', name: 'Geometry', note: 'flat marks on a measured grid' },
  { id: 'flow', name: 'Flow', note: 'ribbons drawn through a noise field' },
  { id: 'orbit', name: 'Orbit', note: 'rings and arcs around a focal point' },
]

export interface ArtSettings {
  style: StyleId
  paletteId: string
  backgroundId: string
  formatId: string
  /** variation — changes composition without changing the input */
  variationSeed: number
  /** 0..1 mark count / line count */
  density: number
  /** 0..1 mark size */
  scale: number
  /** 0..1 mark rotation */
  rotation: number
}

export const DEFAULT_SETTINGS: ArtSettings = {
  style: 'geometry',
  paletteId: 'terracotta',
  backgroundId: 'paper',
  formatId: 'square',
  variationSeed: 1,
  density: 0.55,
  scale: 0.5,
  rotation: 0.25,
}

export interface RenderParams {
  density: number
  scale: number
  rotation: number
}

export interface StyleRenderer {
  (ctx: CanvasRenderingContext2D, w: number, h: number, rng: Rng, f: Features, palette: Palette, p: RenderParams): void
}

const RENDERERS: Record<StyleId, StyleRenderer> = {
  geometry: renderGeometry,
  flow: renderFlow,
  orbit: renderOrbit,
}

/**
 * Pure render: same features + settings ⇒ identical pixels.
 * `ctx` must be sized/scaled by the caller; all geometry is computed in
 * [0..w, 0..h] space.
 */
export function renderArtwork(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  features: Features,
  settings: ArtSettings,
): void {
  const bg = getBackground(settings.backgroundId)
  const palette = getPalette(settings.paletteId)

  ctx.save()
  ctx.fillStyle = bg.color
  ctx.fillRect(0, 0, w, h)

  // seed depends on the input signature, style and variation only —
  // adjusting sliders morphs the same composition rather than rescrambling it
  const seedStr = `${featuresSignature(features)}|${settings.style}|v${settings.variationSeed}`
  const rng = makeRng(hashString(seedStr))

  const params: RenderParams = {
    density: settings.density,
    scale: settings.scale,
    rotation: settings.rotation,
  }

  RENDERERS[settings.style](ctx, w, h, rng, features, palette, params)

  // paper grain — deterministic, subtle
  const grainStrength = 0.04 + features.grain * 0.1
  const dots = Math.round((w * h) / 900)
  ctx.save()
  ctx.globalAlpha = grainStrength
  for (let i = 0; i < dots; i++) {
    ctx.fillStyle = rng.chance(0.5) ? palette.ink : bg.ink
    const gx = rng.next() * w
    const gy = rng.next() * h
    const gr = rng.range(0.4, 1.1) * (w / 2048)
    ctx.fillRect(gx, gy, gr, gr)
  }
  ctx.restore()

  ctx.restore()
}

/** Renders at full export resolution on an off-screen canvas. */
export function renderToCanvas(features: Features, settings: ArtSettings): HTMLCanvasElement {
  const format = getFormat(settings.formatId)
  const canvas = document.createElement('canvas')
  canvas.width = format.w
  canvas.height = format.h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unavailable')
  renderArtwork(ctx, format.w, format.h, features, settings)
  return canvas
}

export async function exportPng(features: Features, settings: ArtSettings): Promise<Blob> {
  const canvas = renderToCanvas(features, settings)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('PNG export failed'))
    }, 'image/png')
  })
}

export function makeThumbDataUrl(features: Features, settings: ArtSettings, longEdge = 360): string {
  const format = getFormat(settings.formatId)
  const ratio = format.w / format.h
  const w = ratio >= 1 ? longEdge : Math.round(longEdge * ratio)
  const h = ratio >= 1 ? Math.round(longEdge / ratio) : longEdge
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  renderArtwork(ctx, w, h, features, settings)
  return canvas.toDataURL('image/jpeg', 0.72)
}
