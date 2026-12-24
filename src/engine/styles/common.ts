import type { Rng } from '../rng';
import type { FieldRect, MarkKind, Palette, PrintData } from '../types';

export interface PlanEnv {
  W: number;
  H: number;
  field: FieldRect;
  rng: Rng;
  params: {
    density: number;
    ink: number;
    variation: number;
  };
  measure?: (text: string, font: string) => number;
}

export interface DrawEnv {
  palette: Palette;
  midnight: boolean;
  editorial: boolean;
  params: {
    density: number;
    ink: number;
    variation: number;
  };
  W: number;
  H: number;
}

export interface StyleDef {
  id: string;
  label: string;
  blurb: string;
  plan: (data: PrintData, env: PlanEnv) => object;
  draw: (ctx: CanvasRenderingContext2D, plan: object, env: DrawEnv) => void;
}

export function kindColorIndex(kind: MarkKind): number {
  switch (kind) {
    case 'onset':
    case 'beat':
      return 0;
    case 'correction':
      return 1;
    case 'pause':
      return 2;
    case 'punct':
      return 3;
    case 'start':
    default:
      return 4;
  }
}

export function sampleSeries(series: number[], t: number): number {
  if (series.length === 0) return 0;
  if (series.length === 1) return series[0];
  const pos = Math.max(0, Math.min(1, t)) * (series.length - 1);
  const i = Math.floor(pos);
  const j = Math.min(series.length - 1, i + 1);
  const frac = pos - i;
  return series[i] + (series[j] - series[i]) * frac;
}

export function resampleSeries(series: number[], points: number): number[] {
  if (series.length === 0) return new Array(points).fill(0);
  if (series.length === 1) return new Array(points).fill(series[0]);
  const out = new Array<number>(points);
  for (let i = 0; i < points; i++) {
    const pos = (i / (points - 1)) * (series.length - 1);
    const idx = Math.floor(pos);
    const j = Math.min(series.length - 1, idx + 1);
    out[i] = series[idx] + (series[j] - series[idx]) * (pos - idx);
  }
  return out;
}

export function setLayerBlend(ctx: CanvasRenderingContext2D, midnight: boolean): void {
  ctx.globalCompositeOperation = midnight ? 'screen' : 'multiply';
}

export function clearBlend(ctx: CanvasRenderingContext2D): void {
  ctx.globalCompositeOperation = 'source-over';
}

export function taperedRibbon(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  startW: number,
  endW: number,
): void {
  const n = pts.length;
  if (n < 2) return;
  const left: { x: number; y: number }[] = [];
  const right: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const w = (startW + (endW - startW) * (i / (n - 1))) / 2;
    left.push({ x: p.x - dy * w, y: p.y + dx * w });
    right.push({ x: p.x + dy * w, y: p.y - dx * w });
  }
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
}

export function strokeSmooth(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) return;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

export function traceClosedSmooth(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
): void {
  const n = pts.length;
  if (n < 3) return;
  ctx.beginPath();
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  let m = mid(pts[n - 1], pts[0]);
  ctx.moveTo(m.x, m.y);
  for (let i = 0; i < n; i++) {
    const next = pts[(i + 1) % n];
    const mm = mid(pts[i], next);
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mm.x, mm.y);
  }
  ctx.closePath();
}
