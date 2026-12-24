import { accentAt, mixHex, withAlpha } from '../palettes';
import { clamp01 } from '../rng';
import { type DrawEnv, type PlanEnv, type StyleDef, traceClosedSmooth } from '../styles/common';
import type { PrintData } from '../types';
import {
  TAU,
  blobPoints,
  focalPoint,
  layoutCenters,
  sampleInterior,
  scalePolygon,
  type Pt,
} from './paper';

export interface InkGranule {
  x: number;
  y: number;
  r: number;
  alpha: number;
  light: boolean;
}

export interface InkWash {
  segmentIndex: number;
  p1: number;
  p2: number;
  m: number;
  pts: Pt[];
  cx: number;
  cy: number;
  alpha: number;
  bleed: number;
  edgeAlpha: number;
  edgeWidth: number;
  granulation: InkGranule[];
}

export interface InkPlan {
  archetype: number;
  clip: { x: number; y: number; w: number; h: number };
  focal: Pt;
  diffusion: number;
  washes: InkWash[];
}

export function planInk(data: PrintData, env: PlanEnv): InkPlan {
  const { field, rng, params } = env;
  const energy = clamp01(data.scalar.energy);
  const variation = clamp01(data.scalar.variation);
  const T = clamp01(variation * 1.15 - 0.08);
  const diffusion = clamp01(0.24 + 0.58 * T + 0.2 * energy);
  const segs = data.segments.slice(0, 8);
  const clip = { x: field.x, y: field.y, w: field.w, h: field.h };
  const focal = focalPoint(field, rng);
  const archetype = Math.floor(rng() * 3);
  const washes: InkWash[] = [];
  if (segs.length === 0) return { archetype, clip, focal, diffusion, washes };

  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const shares = segs.map((s) => Math.max(0, s.value) / total);
  let dominant = 0;
  for (let i = 1; i < segs.length; i++) if (shares[i] > shares[dominant]) dominant = i;
  const centers = layoutCenters({
    segments: segs,
    field,
    focal,
    dominant,
    rng,
    spread: 0.8 + 0.3 * diffusion,
    archetype,
  });
  const fieldArea = field.w * field.h;
  const fillFactor = 0.98 + 0.14 * energy;

  const pushWash = (
    segmentIndex: number,
    cx: number,
    cy: number,
    area: number,
    mixP2: number,
    bleedBoost: number,
  ) => {
    const seg = segs[segmentIndex];
    const aspect = 0.68 + rng() * 0.7;
    const rx = Math.sqrt((area * aspect) / Math.PI);
    const ry = Math.sqrt(area / (Math.PI * aspect));
    const rot = rng() * TAU;
    const phases: [number, number, number] = [rng() * TAU, rng() * TAU, rng() * TAU];
    const pts = blobPoints({
      cx,
      cy,
      rx,
      ry,
      rot,
      phases,
      wobble: 0.09 + 0.12 * diffusion,
      jag: 0.025 + 0.05 * diffusion + 0.02 * rng(),
      rng,
      n: 38,
    });
    const granCount = Math.round(22 + 46 * clamp01(area / (fieldArea * 0.16)));
    const granPts = sampleInterior(pts, granCount, rng, 16);
    const granulation: InkGranule[] = granPts.map((p) => ({
      x: p.x,
      y: p.y,
      r: 0.65 + rng() * 1.5,
      alpha: 0.09 + rng() * 0.16,
      light: rng() < 0.42,
    }));
    const p1 = seg.colorIndex;
    const p2 = (p1 + 1 + Math.floor(rng() * 3)) % 5;
    washes.push({
      segmentIndex,
      p1,
      p2,
      m: mixP2,
      pts,
      cx,
      cy,
      alpha: Math.max(0.14, Math.min(0.27, 0.16 + 0.065 * energy + 0.03 * rng())),
      bleed: 0.038 + 0.085 * diffusion + bleedBoost,
      edgeAlpha: 0.36 + 0.22 * T + 0.06 * rng(),
      edgeWidth: 1.75 + 1.9 * T + 0.6 * rng(),
      granulation,
    });
  };

  const single = segs.length === 1;
  segs.forEach((seg, i) => {
    const target = shares[i] * fieldArea * fillFactor;
    const base = centers[i];
    if (single) {
      const parts: { f: number; ox: number; oy: number; mix: number; boost: number }[] = [
        { f: 0.56, ox: 0, oy: 0, mix: 0.14, boost: 0 },
        { f: 0.26, ox: (rng() - 0.5) * field.w * 0.24, oy: (rng() - 0.5) * field.h * 0.22, mix: 0.3, boost: 0.015 },
        { f: 0.18, ox: (rng() - 0.5) * field.w * 0.3, oy: (rng() - 0.5) * field.h * 0.26, mix: 0.44, boost: 0.025 },
      ];
      for (const part of parts) {
        pushWash(i, base.x + part.ox, base.y + part.oy, target * part.f, part.mix, part.boost);
      }
      return;
    }
    pushWash(i, base.x, base.y, target * 0.82, 0.12 + rng() * 0.12, 0);
    if (shares[i] > 0.055) {
      const offAng = rng() * TAU;
      const off = Math.min(field.w, field.h) * (0.1 + 0.15 * rng()) * (0.8 + 0.4 * diffusion);
      pushWash(
        i,
        base.x + Math.cos(offAng) * off,
        base.y + Math.sin(offAng) * off,
        target * 0.18,
        0.28 + rng() * 0.16,
        0.02,
      );
    }
  });

  washes.sort((a, b) => a.segmentIndex - b.segmentIndex);
  return { archetype, clip, focal, diffusion, washes };
}

const LAYER_SCALES = [1.7, 1.1, 0.5, 0];
const LAYER_ALPHAS = [0.27, 0.38, 0.62, 0.9];

export function drawInk(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as InkPlan;
  const { palette, midnight, params } = env;
  const dark = palette.dark || midnight;
  const boost = dark ? 1.25 : 1;

  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.clip();
  ctx.globalCompositeOperation = dark ? 'screen' : 'multiply';

  for (const wash of plan.washes) {
    const base = mixHex(accentAt(palette, wash.p1), accentAt(palette, wash.p2), wash.m);
    for (let l = 0; l < LAYER_SCALES.length; l++) {
      const scale = 1 + wash.bleed * LAYER_SCALES[l];
      const pts = l === LAYER_SCALES.length - 1 ? wash.pts : scalePolygon(wash.pts, wash.cx, wash.cy, scale);
      ctx.fillStyle = withAlpha(base, wash.alpha * LAYER_ALPHAS[l] * boost);
      traceClosedSmooth(ctx, pts);
      ctx.fill();
    }

    const edgeColor = mixHex(base, accentAt(palette, wash.p2), 0.26);
    ctx.strokeStyle = withAlpha(edgeColor, Math.min(0.78, wash.edgeAlpha * boost));
    ctx.lineWidth = wash.edgeWidth * params.ink * (dark ? 1.1 : 1);
    traceClosedSmooth(ctx, wash.pts);
    ctx.stroke();

    for (const g of wash.granulation) {
      const col = g.light
        ? mixHex(base, palette.bg, 0.55)
        : mixHex(base, palette.ink, 0.32);
      ctx.fillStyle = withAlpha(col, Math.min(0.55, g.alpha * boost));
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r, 0, TAU);
      ctx.fill();
    }
  }

  ctx.restore();
}

export const INK: StyleDef = {
  id: 'dayprint-ink',
  label: 'Ink',
  blurb: 'Watercolour washes — translucent overlapping pigment blooms with soft bleeding edges, pooling and granulation.',
  plan: planInk,
  draw: drawInk,
};
