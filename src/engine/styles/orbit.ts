import { accentAt, mixHex, withAlpha } from '../palettes';
import { drawMotif } from '../motifs';
import { FONT_MONO } from '../frame';
import type { MarkKind, MotifId, PrintData } from '../types';
import { clamp } from '../rng';
import {
  clearBlend,
  kindColorIndex,
  sampleSeries,
  setLayerBlend,
  traceClosedSmooth,
  type DrawEnv,
  type PlanEnv,
} from './common';

export interface OrbitBar {
  ang: number;
  len: number;
  t: number;
}

export interface OrbitRing {
  colorIndex: number;
  base: number;
  cx: number;
  cy: number;
  pts: { x: number; y: number }[];
}

export interface OrbitArc {
  a0: number;
  a1: number;
  mid: number;
  colorIndex: number;
  motif: MotifId;
}

export interface OrbitMark {
  ang: number;
  kind: MarkKind;
  weight: number;
  colorIndex: number;
}

export interface OrbitPlan {
  cx: number;
  cy: number;
  R: number;
  r0: number;
  arcR: number;
  rot: number;
  bars: OrbitBar[];
  rings: OrbitRing[];
  arcs: OrbitArc[];
  marks: OrbitMark[];
  coreR: number;
  coreLabel: string;
}

export function planOrbit(data: PrintData, env: PlanEnv): OrbitPlan {
  const { field, rng, params } = env;
  const density = params.density;
  const variation = clamp(data.scalar.variation, 0, 1);
  const energy = clamp(data.scalar.energy, 0, 1);

  const cx = field.x + field.w / 2;
  const cy = field.y + field.h / 2;
  const R = Math.min(field.w, field.h) / 2 - 6;
  const rot = rng() * Math.PI * 2;

  const r0 = R * 0.615;
  const arcR = R * 0.555;

  const bars: OrbitBar[] = [];
  const vectors = data.vectors;
  if (vectors.length > 0) {
    const count = clamp(Math.round(240 * density), 140, 340);
    const maxLen = (R - r0 - 24) * (0.45 + 0.55 * energy);
    for (let i = 0; i < count; i++) {
      const v = sampleSeries(vectors[0].series, i / (count - 1));
      const t = vectors.length > 1 ? sampleSeries(vectors[1].series, i / (count - 1)) : 0.5;
      bars.push({
        ang: rot + (i / count) * Math.PI * 2,
        len: 5 + clamp(v, 0, 1) * maxLen,
        t: clamp(t, 0, 1),
      });
    }
  }

  const rings: OrbitRing[] = [];
  for (let j = 0; j < Math.min(2, Math.max(0, vectors.length - 1)); j++) {
    const vec = vectors[j + 1];
    const base = R * (j === 0 ? 0.46 : 0.355);
    const amp = R * 0.055 * (1 + variation * 0.6);
    const pts: { x: number; y: number }[] = [];
    const n = 96;
    for (let k = 0; k < n; k++) {
      const ang = rot + (k / n) * Math.PI * 2;
      const v = sampleSeries(vec.series, k / (n - 1));
      const r = base + (clamp(v, 0, 1) - 0.5) * 2 * amp;
      pts.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
    }
    rings.push({ colorIndex: (j * 2 + 2) % 5, base, cx, cy, pts });
  }

  const arcs: OrbitArc[] = [];
  if (data.segments.length > 0) {
    const segs = data.segments.slice(0, 8);
    const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
    const gap = 0.024;
    let cursor = rot;
    for (const seg of segs) {
      const share = Math.max(0, seg.value) / total;
      const span = share * Math.PI * 2;
      const a0 = cursor + gap / 2;
      const a1 = a0 + Math.max(0.02, span - gap);
      arcs.push({ a0, a1, mid: (a0 + a1) / 2, colorIndex: seg.colorIndex, motif: seg.motif });
      cursor += span;
    }
  }

  const marks: OrbitMark[] = data.marks.slice(0, 120).map((m) => ({
    ang: rot + clamp(m.position, 0, 1) * Math.PI * 2,
    kind: m.kind,
    weight: clamp(m.weight, 0, 1),
    colorIndex: kindColorIndex(m.kind),
  }));

  return {
    cx,
    cy,
    R,
    r0,
    arcR,
    rot,
    bars,
    rings,
    arcs,
    marks,
    coreR: R * 0.15 * (0.85 + 0.5 * energy),
    coreLabel: data.coreLabel ?? '',
  };
}

function taperedPetal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ang: number,
  r0: number,
  r1: number,
  w0: number,
  w1: number,
): void {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const px = -sa;
  const py = ca;
  ctx.beginPath();
  ctx.moveTo(cx + ca * r0 + px * w0, cy + sa * r0 + py * w0);
  ctx.lineTo(cx + ca * r1 + px * w1, cy + sa * r1 + py * w1);
  ctx.lineTo(cx + ca * r1 - px * w1, cy + sa * r1 - py * w1);
  ctx.lineTo(cx + ca * r0 - px * w0, cy + sa * r0 - py * w0);
  ctx.closePath();
}

export function drawOrbit(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as OrbitPlan;
  const { palette, params, midnight } = env;
  const ink = palette.ink;
  const inkWeight = params.ink;
  const { cx, cy, R, r0, arcR } = plan;

  ctx.strokeStyle = withAlpha(ink, 0.16);
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 7]);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.995, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(cx, cy, r0 - 12, 0, Math.PI * 2);
  ctx.stroke();

  for (const ring of plan.rings) {
    const color = accentAt(palette, ring.colorIndex);
    traceClosedSmooth(ctx, ring.pts);
    setLayerBlend(ctx, midnight);
    ctx.fillStyle = withAlpha(color, 0.11);
    ctx.fill();
    clearBlend(ctx);

    for (const [scale, alpha, lw] of [
      [0.955, 0.4, 1.3],
      [1, 0.85, 1.7],
      [1.045, 0.4, 1.3],
    ] as const) {
      const contour = ring.pts.map((p) => ({
        x: ring.cx + (p.x - ring.cx) * scale,
        y: ring.cy + (p.y - ring.cy) * scale,
      }));
      traceClosedSmooth(ctx, contour);
      ctx.strokeStyle = withAlpha(color, alpha * inkWeight);
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  }

  for (const arc of plan.arcs) {
    const color = accentAt(palette, arc.colorIndex);
    ctx.save();
    ctx.translate(2.5, 3);
    setLayerBlend(ctx, midnight);
    ctx.strokeStyle = withAlpha(color, 0.2);
    ctx.lineWidth = 17 * inkWeight;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, arc.a0, arc.a1);
    ctx.stroke();
    clearBlend(ctx);
    ctx.restore();

    setLayerBlendSource(ctx);
    ctx.strokeStyle = withAlpha(color, 0.9);
    ctx.lineWidth = 14 * inkWeight;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, arc.a0, arc.a1);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(color, 0.75);
    ctx.lineWidth = 3.4 * inkWeight;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR - 9 * inkWeight, arc.a0 + 0.02, arc.a1 - 0.02);
    ctx.stroke();

    const mx = cx + Math.cos(arc.mid) * arcR;
    const my = cy + Math.sin(arc.mid) * arcR;
    drawMotif(ctx, arc.motif, mx, my, 11, arc.mid, color, 0.95);
    drawMotif(ctx, arc.motif, mx, my, 5.5, arc.mid, palette.bg, 0.9);
  }

  const barW = plan.bars.length > 0 ? Math.max(1.5, (Math.PI * 2 * r0 / plan.bars.length) * 0.66) : 0;
  const barColor = (t: number) =>
    t < 0.5
      ? mixHex(accentAt(palette, 0), accentAt(palette, 1), t * 2)
      : mixHex(accentAt(palette, 1), accentAt(palette, 2), (t - 0.5) * 2);

  setLayerBlend(ctx, midnight);
  for (const b of plan.bars) {
    ctx.fillStyle = withAlpha(barColor(b.t), 0.3);
    taperedPetal(ctx, cx, cy, b.ang, r0, r0 + b.len, barW * 0.72, barW * 0.3);
    ctx.fill();
  }
  clearBlend(ctx);
  for (const b of plan.bars) {
    ctx.fillStyle = withAlpha(barColor(b.t), 0.9);
    taperedPetal(ctx, cx, cy, b.ang, r0, r0 + b.len, barW * 0.36, barW * 0.1);
    ctx.fill();
  }

  for (const m of plan.marks) {
    const color = accentAt(palette, m.colorIndex);
    if (m.kind === 'pause') {
      const r = 3 + 4 * m.weight;
      ctx.fillStyle = withAlpha(color, 0.25);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(m.ang) * (R * 0.955), cy + Math.sin(m.ang) * (R * 0.955), r * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = withAlpha(color, 0.95);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(m.ang) * (R * 0.955), cy + Math.sin(m.ang) * (R * 0.955), r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (m.kind === 'correction') {
      const px = cx + Math.cos(m.ang) * (R * 0.95);
      const py = cy + Math.sin(m.ang) * (R * 0.95);
      const s = 4 + 3 * m.weight;
      ctx.strokeStyle = withAlpha(color, 0.95);
      ctx.lineWidth = 2.1 * inkWeight;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - s, py - s);
      ctx.lineTo(px + s, py + s);
      ctx.moveTo(px + s, py - s);
      ctx.lineTo(px - s, py + s);
      ctx.stroke();
    } else {
      const len = 7 + 9 * m.weight;
      ctx.strokeStyle = withAlpha(color, 0.95);
      ctx.lineWidth = 2.2 * inkWeight;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(m.ang) * R * 0.995, cy + Math.sin(m.ang) * R * 0.995);
      ctx.lineTo(
        cx + Math.cos(m.ang) * (R * 0.995 - len),
        cy + Math.sin(m.ang) * (R * 0.995 - len),
      );
      ctx.stroke();
    }
  }

  ctx.fillStyle = withAlpha(ink, 0.96);
  ctx.beginPath();
  ctx.arc(cx, cy, plan.coreR, 0, Math.PI * 2);
  ctx.fill();
  for (const [dr, alpha, lw] of [
    [9, 0.55, 1.5],
    [18, 0.3, 1.2],
  ] as const) {
    ctx.strokeStyle = withAlpha(accentAt(palette, 0), alpha);
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, plan.coreR + dr, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (plan.coreLabel) {
    const fs = Math.max(14, Math.min(plan.coreR * 0.46, 30));
    ctx.font = `600 ${fs}px ${FONT_MONO}`;
    ctx.fillStyle = palette.bg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(plan.coreLabel, cx, cy + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}

function setLayerBlendSource(ctx: CanvasRenderingContext2D): void {
  ctx.globalCompositeOperation = 'source-over';
}

export default {
  id: 'orbit',
  label: 'Orbit',
  blurb: 'Tapered petals, topographic rings and proportional arcs — your data wrapped around a core.',
  plan: planOrbit,
  draw: drawOrbit,
};
