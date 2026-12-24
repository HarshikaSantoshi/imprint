import type { Rng } from '../rng';
import type { FieldRect, Segment } from '../types';

export const TAU = Math.PI * 2;

export interface Pt {
  x: number;
  y: number;
}

export function polygonArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

export function pointInPolygon(x: number, y: number, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function scalePolygon(pts: Pt[], cx: number, cy: number, s: number): Pt[] {
  return pts.map((p) => ({ x: cx + (p.x - cx) * s, y: cy + (p.y - cy) * s }));
}

export function boundsOf(pts: Pt[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

export function sampleInterior(
  pts: Pt[],
  count: number,
  rng: Rng,
  triesPerPoint = 24,
): Pt[] {
  const b = boundsOf(pts);
  const out: Pt[] = [];
  let guard = 0;
  const maxGuard = count * triesPerPoint + 80;
  while (out.length < count && guard++ < maxGuard) {
    const x = b.x0 + rng() * (b.x1 - b.x0);
    const y = b.y0 + rng() * (b.y1 - b.y0);
    if (pointInPolygon(x, y, pts)) out.push({ x, y });
  }
  return out;
}

export interface BlobParams {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
  phases: [number, number, number];
  wobble: number;
  jag: number;
  rng: Rng;
  n?: number;
  lobes?: number;
}

export function blobPoints(p: BlobParams): Pt[] {
  const n = p.n ?? 32;
  const cr = Math.cos(p.rot);
  const sr = Math.sin(p.rot);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * TAU;
    const lobe =
      1 +
      p.wobble * 0.62 * Math.sin(2 * th + p.phases[0]) +
      p.wobble * 0.4 * Math.sin(3 * th + p.phases[1]) +
      p.wobble * 0.24 * Math.sin(5 * th + p.phases[2]);
    const tear = 1 + (p.rng() - 0.5) * p.jag;
    const notch = p.jag > 0.03 && p.rng() < 0.2 ? -(0.05 + p.rng() * 0.11) * p.jag * 10 : 0;
    const r = Math.max(0.35, lobe * tear + notch);
    const ex = Math.cos(th) * p.rx * r;
    const ey = Math.sin(th) * p.ry * r;
    out.push({ x: p.cx + ex * cr - ey * sr, y: p.cy + ex * sr + ey * cr });
  }
  return out;
}

export interface LayoutOptions {
  segments: Segment[];
  field: FieldRect;
  focal: Pt;
  dominant: number;
  rng: Rng;
  spread: number;
  archetype: number;
}

export function layoutCenters(opts: LayoutOptions): Pt[] {
  const { segments, field, focal, dominant, rng, spread, archetype } = opts;
  const diag = Math.hypot(field.w, field.h);
  const centers: Pt[] = segments.map(() => ({ x: focal.x, y: focal.y }));
  if (segments.length === 0) return centers;
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const others: number[] = [];
  for (let i = 0; i < segments.length; i++) if (i !== dominant) others.push(i);
  centers[dominant] = {
    x: focal.x + (rng() - 0.5) * field.w * 0.04,
    y: focal.y + (rng() - 0.5) * field.h * 0.04,
  };
  const baseAngle = rng() * TAU;
  const driftAngle = -0.65 + rng() * 1.3;
  others.forEach((idx, k) => {
    const share = Math.max(0, segments[idx].value) / total;
    const u = others.length > 1 ? (k + 0.5) / others.length : 0.5;
    let dx = 0;
    let dy = 0;
    if (archetype === 0) {
      const ang = baseAngle + k * 2.399963 + (rng() - 0.5) * 0.5;
      const dist = diag * (0.1 + 0.2 * rng() + 0.12 * (1 - share)) * spread;
      dx = Math.cos(ang) * dist;
      dy = Math.sin(ang) * dist;
    } else if (archetype === 1) {
      const y = field.y + field.h * (0.12 + u * 0.76);
      const side = k % 2 === 0 ? -1 : 1;
      const x = focal.x + side * field.w * (0.08 + 0.22 * rng()) * spread + (rng() - 0.5) * field.w * 0.12;
      dx = x - focal.x;
      dy = y - focal.y;
    } else {
      const along = (u - 0.5) * diag * 0.62 * spread;
      const across = (rng() - 0.5) * diag * 0.26 * spread;
      dx = Math.cos(driftAngle) * along - Math.sin(driftAngle) * across;
      dy = Math.sin(driftAngle) * along + Math.cos(driftAngle) * across;
    }
    const padX = field.w * 0.06;
    const padY = field.h * 0.06;
    centers[idx] = {
      x: Math.max(field.x - padX, Math.min(field.x + field.w + padX, focal.x + dx)),
      y: Math.max(field.y - padY, Math.min(field.y + field.h + padY, focal.y + dy)),
    };
  });
  return centers;
}

export function focalPoint(field: FieldRect, rng: Rng): Pt {
  return {
    x: field.x + field.w * (0.42 + rng() * 0.16),
    y: field.y + field.h * (0.42 + rng() * 0.16),
  };
}
