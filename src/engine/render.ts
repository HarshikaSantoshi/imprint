import { hashString, mulberry32, seedHex } from './rng';
import { effectivePalette, getPalette, accentAt, withAlpha } from './palettes';
import { FORMATS, EXPORT_LONG_EDGE } from './formats';
import { computeField, drawFrame, drawTracked, FONT_MONO, FONT_SERIF } from './frame';
import { STYLES } from './styles';
import type { StyleDef } from './styles/common';
import type { CoreStyleId } from './types';
import { DAY_RENDERERS } from './studios/dayprint';
import { WORD_RENDERERS, WORD_BLACKOUT } from './studios/wordprint';
import { SOUND_STRANDS } from './studios/soundprint';
import { KEY_RIDGES } from './studios/keyprint';
import type { FieldRect, PrintData, RenderSettings, StudioId, StyleId } from './types';

export interface RenderTarget {
  studio: StudioId;
  data: PrintData | null;
  settings: RenderSettings;
  studioLabel: string;
  waitingText?: string;
}

function coreFallback(styleId: StyleId): StyleDef {
  if (styleId === 'geometry' || styleId === 'flow' || styleId === 'orbit') {
    const core: CoreStyleId = styleId;
    return STYLES[core] ?? STYLES.orbit;
  }
  return STYLES.orbit;
}

const SOUND_RENDERERS: Record<string, StyleDef> = { strands: SOUND_STRANDS };
const KEY_RENDERERS: Record<string, StyleDef> = { ridges: KEY_RIDGES };

function resolveRenderer(data: PrintData | null, styleId: StyleId): StyleDef {
  const fallback: StyleDef = coreFallback(styleId);
  if (!data) return fallback;
  if (data.studio === 'dayprint') {
    return DAY_RENDERERS[styleId] ?? DAY_RENDERERS.geometry;
  }
  if (data.studio === 'wordprint') {
    if (data.kept !== undefined) return WORD_BLACKOUT;
    if (data.words && data.words.length > 0) {
      return WORD_RENDERERS[styleId] ?? WORD_RENDERERS.geometry;
    }
    return fallback;
  }
  if (data.studio === 'soundprint') {
    return SOUND_RENDERERS[styleId] ?? fallback;
  }
  if (data.studio === 'keyprint') {
    return KEY_RENDERERS[styleId] ?? fallback;
  }
  return fallback;
}

export function computeSeed(
  studio: StudioId,
  data: PrintData | null,
  settings: RenderSettings,
): number {
  const canonical = data ? JSON.stringify(data) : 'empty';
  const str = `${studio}|${canonical}|${settings.styleId}|${settings.density.toFixed(2)}|${settings.ink.toFixed(2)}|${settings.variation}`;
  return hashString(str);
}

const grainTiles = new Map<string, HTMLCanvasElement>();

function getGrainTile(seed: number, strength: number): HTMLCanvasElement {
  const key = `${seed}:${strength}`;
  let tile = grainTiles.get(key);
  if (tile) return tile;
  tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const tctx = tile.getContext('2d')!;
  const rng = mulberry32(seed ^ 0x9e3779b9);
  for (let i = 0; i < 1600; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = 0.35 + rng() * 0.75;
    const a = rng() * 0.085 * strength;
    tctx.fillStyle = rng() < 0.5 ? `rgba(20,16,10,${a})` : `rgba(255,252,244,${a})`;
    tctx.beginPath();
    tctx.arc(x, y, r, 0, Math.PI * 2);
    tctx.fill();
  }
  grainTiles.set(key, tile);
  if (grainTiles.size > 40) {
    const first = grainTiles.keys().next().value;
    if (first !== undefined) grainTiles.delete(first);
  }
  return tile;
}

export function artField(W: number, H: number): FieldRect {
  const m = Math.round(Math.min(W, H) * 0.052);
  return { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
}

function applyGrain(
  ctx: CanvasRenderingContext2D,
  pxW: number,
  pxH: number,
  seed: number,
  strength: number,
): void {
  const tile = getGrainTile(seed, strength);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, pxW, pxH);
  ctx.restore();
}

export { applyGrain };

function drawPlaceholder(
  ctx: CanvasRenderingContext2D,
  target: RenderTarget,
  seed: number,
  W: number,
  H: number,
): void {
  const palette = effectivePalette(getPalette(target.settings.paletteId), target.settings.bgMode);
  const ink = palette.ink;
  const cx = W / 2;
  const cy = H / 2 + 30;

  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 11px ${FONT_MONO}`;
  ctx.fillStyle = withAlpha(ink, 0.82);
  drawTracked(ctx, `IMPRINT — ${target.studioLabel}`, 64, 80, 2.6);
  ctx.fillStyle = withAlpha(ink, 0.5);
  drawTracked(ctx, `EDITION ${seedHex(seed)}`, W - 64, 80, 2.6, 'right');

  ctx.strokeStyle = withAlpha(ink, 0.2);
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 8]);
  for (const r of [110, 210, 310]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = withAlpha(accentAt(palette, 0), 0.85);
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `italic 500 32px ${FONT_SERIF}`;
  ctx.fillStyle = withAlpha(ink, 0.75);
  ctx.textAlign = 'center';
  ctx.fillText(target.waitingText ?? 'Waiting for your input', cx, H - 150);
  ctx.font = `500 10.5px ${FONT_MONO}`;
  ctx.fillStyle = withAlpha(ink, 0.5);
  drawTracked(ctx, 'EVERYTHING LEAVES A MARK', cx, H - 122, 2, 'center');
  ctx.textAlign = 'left';
}

export function renderPrint(
  canvas: HTMLCanvasElement,
  pxW: number,
  pxH: number,
  target: RenderTarget,
): number {
  const { data, settings } = target;
  const fmt = FORMATS[settings.formatId];
  const W = fmt.w;
  const H = fmt.h;
  const ctx = canvas.getContext('2d')!;
  canvas.width = Math.max(1, Math.round(pxW));
  canvas.height = Math.max(1, Math.round(pxH));
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);

  const palette = effectivePalette(getPalette(settings.paletteId), settings.bgMode);
  const seed = computeSeed(target.studio, data, settings);

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  if (settings.bgMode === 'tint' && data) {
    const field = computeField(W, H, data.legend.length);
    const grad = ctx.createRadialGradient(
      field.x + field.w / 2,
      field.y + field.h / 2,
      40,
      field.x + field.w / 2,
      field.y + field.h / 2,
      Math.max(W, H) * 0.62,
    );
    grad.addColorStop(0, withAlpha(accentAt(palette, 0), 0.14));
    grad.addColorStop(1, withAlpha(accentAt(palette, 0), 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  if (!data) {
    drawPlaceholder(ctx, target, seed, W, H);
    applyGrain(ctx, canvas.width, canvas.height, seed, 0.7);
    return seed;
  }

  const editorial = settings.frameMode === 'print';
  const style = resolveRenderer(data, settings.styleId);
  const field = editorial ? computeField(W, H, data.legend.length) : artField(W, H);
  const env = {
    W,
    H,
    field,
    rng: mulberry32(seed),
    params: {
      density: settings.density,
      ink: settings.ink,
      variation: settings.variation,
    },
    measure: (text: string, font: string) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    },
  };
  const plan = style.plan(data, env);

  if (editorial) {
    drawFrame(
      ctx,
      {
        studioLabel: target.studioLabel,
        title: data.title,
        subtitle: data.subtitle,
        captions: data.captions,
        legend: data.legend,
        edition: seedHex(seed),
      },
      palette,
      W,
      H,
    );
  }

  style.draw(ctx, plan, {
    palette,
    midnight: settings.bgMode === 'midnight',
    editorial,
    params: {
      density: settings.density,
      ink: settings.ink,
      variation: settings.variation,
    },
    W,
    H,
  });

  applyGrain(ctx, canvas.width, canvas.height, seed, 0.7);
  return seed;
}

export function renderThumb(
  target: RenderTarget,
  size = 640,
  type: 'image/png' | 'image/jpeg' = 'image/jpeg',
  quality = 0.9,
): string {
  const fmt = FORMATS[target.settings.formatId];
  const long = Math.max(fmt.w, fmt.h);
  const pxW = Math.round((size * fmt.w) / long);
  const pxH = Math.round((size * fmt.h) / long);
  const canvas = document.createElement('canvas');
  renderPrint(canvas, pxW, pxH, target);
  return type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
}

export function exportPNG(target: RenderTarget, filename: string): void {
  const fmt = FORMATS[target.settings.formatId];
  const long = Math.max(fmt.w, fmt.h);
  const pxW = Math.round((EXPORT_LONG_EDGE * fmt.w) / long);
  const pxH = Math.round((EXPORT_LONG_EDGE * fmt.h) / long);
  const canvas = document.createElement('canvas');
  renderPrint(canvas, pxW, pxH, target);
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

export function exportFilename(studio: string, seed: number): string {
  return `imprint-${studio}-${seedHex(seed).toLowerCase()}.png`;
}
