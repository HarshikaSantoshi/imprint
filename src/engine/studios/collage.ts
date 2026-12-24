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
  type Pt,
} from './paper';

export interface CollageFiber {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  alpha: number;
  light: boolean;
}

export interface CollageSpeck {
  x: number;
  y: number;
  r: number;
  alpha: number;
  light: boolean;
}

export interface PaperPiece {
  segmentIndex: number;
  colorIndex: number;
  pts: Pt[];
  tint: number;
  alpha: number;
  shadow: { dx: number; dy: number; a: number };
  fibers: CollageFiber[];
  speckles: CollageSpeck[];
  edgeAlpha: number;
  rough: number;
}

export interface CollagePlan {
  archetype: number;
  clip: { x: number; y: number; w: number; h: number };
  focal: Pt;
  pieces: PaperPiece[];
}

export function planCollage(data: PrintData, env: PlanEnv): CollagePlan {
  const { field, rng, params } = env;
  const energy = clamp01(data.scalar.energy);
  const variation = clamp01(data.scalar.variation);
  const T = clamp01(variation * 1.15 - 0.08);
  const segs = data.segments.slice(0, 8);
  const clip = { x: field.x, y: field.y, w: field.w, h: field.h };
  const focal = focalPoint(field, rng);
  const archetype = Math.floor(rng() * 3);
  const pieces: PaperPiece[] = [];
  if (segs.length === 0) return { archetype, clip, focal, pieces };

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
    spread: 0.85 + 0.25 * energy,
    archetype,
  });
  const fieldArea = field.w * field.h;
  const fillFactor = 1.16 + 0.16 * energy;

  const pushPiece = (
    segmentIndex: number,
    cx: number,
    cy: number,
    area: number,
    fractionTint: number,
    satellite: boolean,
  ) => {
    const seg = segs[segmentIndex];
    const aspect = 0.62 + rng() * 0.82;
    const rx = Math.sqrt((area * aspect) / Math.PI);
    const ry = Math.sqrt(area / (Math.PI * aspect));
    const rot = rng() * TAU;
    const rough = clamp01(0.16 + 0.5 * T + (satellite ? 0.12 : 0));
    const jag = 0.07 + 0.14 * rough + 0.035 * rng();
    const phases: [number, number, number] = [rng() * TAU, rng() * TAU, rng() * TAU];
    const pts = blobPoints({
      cx,
      cy,
      rx,
      ry,
      rot,
      phases,
      wobble: 0.11 + 0.1 * rough,
      jag,
      rng,
      n: 44,
    });
    const fibers: CollageFiber[] = [];
    const fiberCount = Math.round(26 + 30 * clamp01(area / (fieldArea * 0.2)));
    const fiberPts = sampleInterior(pts, fiberCount * 2, rng, 14);
    for (let i = 0; i < fiberPts.length - 1 && fibers.length < fiberCount; i += 2) {
      const a = fiberPts[i];
      const b = fiberPts[i + 1];
      const ang = rng() * TAU;
      const len = 3 + rng() * 12;
      fibers.push({
        x0: a.x,
        y0: a.y,
        x1: a.x + Math.cos(ang) * len,
        y1: a.y + Math.sin(ang) * len,
        alpha: 0.06 + rng() * 0.12,
        light: rng() < 0.55,
      });
    }
    const speckPts = sampleInterior(pts, Math.round(18 + 26 * clamp01(area / (fieldArea * 0.18))), rng, 14);
    const speckles: CollageSpeck[] = speckPts.map((p) => ({
      x: p.x,
      y: p.y,
      r: 0.45 + rng() * 0.95,
      alpha: 0.05 + rng() * 0.1,
      light: rng() < 0.5,
    }));
    const isMain = fractionTint === 0;
    pieces.push({
      segmentIndex,
      colorIndex: seg.colorIndex,
      pts,
      tint: isMain ? (segmentIndex === dominant ? 0.05 : 0.13 + rng() * 0.1) : fractionTint,
      alpha: 0.93 + rng() * 0.05,
      shadow: {
        dx: 3.5 + rng() * 4.5,
        dy: 4.5 + rng() * 5.5,
        a: 0.16 + rng() * 0.11,
      },
      fibers,
      speckles,
      edgeAlpha: 0.2 + rng() * 0.14,
      rough,
    });
    void satellite;
  };

  const single = segs.length === 1;
  segs.forEach((seg, i) => {
    const target = shares[i] * fieldArea * fillFactor;
    const base = centers[i];
    if (single) {
      const parts: { f: number; ox: number; oy: number; tint: number }[] = [
        { f: 0.6, ox: 0, oy: 0, tint: 0 },
        { f: 0.24, ox: (rng() - 0.5) * field.w * 0.22, oy: (rng() - 0.5) * field.h * 0.2, tint: 0.18 },
        { f: 0.16, ox: (rng() - 0.5) * field.w * 0.28, oy: (rng() - 0.5) * field.h * 0.24, tint: 0.3 },
      ];
      for (const part of parts) {
        pushPiece(i, base.x + part.ox, base.y + part.oy, target * part.f, part.tint, part.tint > 0);
      }
      return;
    }
    pushPiece(i, base.x, base.y, target * 0.84, 0, false);
    if (shares[i] > 0.06) {
      const offAng = rng() * TAU;
      const off = Math.min(field.w, field.h) * (0.08 + 0.12 * rng());
      pushPiece(
        i,
        base.x + Math.cos(offAng) * off,
        base.y + Math.sin(offAng) * off,
        target * 0.16,
        0.3 + rng() * 0.1,
        true,
      );
    }
  });

  pieces.sort((a, b) => a.segmentIndex - b.segmentIndex);
  return { archetype, clip, focal, pieces };
}

function fillPiece(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  dx: number,
  dy: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.translate(dx, dy);
  ctx.fillStyle = withAlpha(color, alpha);
  traceClosedSmooth(ctx, pts);
  ctx.fill();
  ctx.restore();
}

export function drawCollage(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as CollagePlan;
  const { palette, midnight } = env;
  const dark = palette.dark || midnight;
  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.clip();

  for (const piece of plan.pieces) {
    const accent = accentAt(palette, piece.colorIndex);
    const color = mixHex(accent, palette.bg, piece.tint);
    const shadowColor = withAlpha('#000000', piece.shadow.a * (dark ? 1.15 : 1));

    ctx.save();
    ctx.translate(piece.shadow.dx, piece.shadow.dy);
    ctx.fillStyle = shadowColor;
    traceClosedSmooth(ctx, piece.pts);
    ctx.fill();
    ctx.restore();

    let ccx = 0;
    let ccy = 0;
    for (const p of piece.pts) {
      ccx += p.x;
      ccy += p.y;
    }
    ccx /= piece.pts.length;
    ccy /= piece.pts.length;
    ctx.fillStyle = `rgba(255, 252, 244, ${(dark ? 0.26 : 0.34).toFixed(3)})`;
    traceClosedSmooth(ctx, piece.pts.map((p) => ({ x: ccx + (p.x - ccx) * 1.016, y: ccy + (p.y - ccy) * 1.016 })));
    ctx.fill();
    ctx.fillStyle = withAlpha(color, piece.alpha);
    traceClosedSmooth(ctx, piece.pts);
    ctx.fill();

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of piece.pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const grad = ctx.createLinearGradient(minX, minY, maxX, maxY);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.015)');
    grad.addColorStop(0.58, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
    ctx.fillStyle = grad;
    traceClosedSmooth(ctx, piece.pts);
    ctx.fill();

    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    for (const f of piece.fibers) {
      ctx.strokeStyle = f.light
        ? `rgba(255, 253, 246, ${f.alpha.toFixed(3)})`
        : `rgba(28, 22, 16, ${f.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(f.x0, f.y0);
      ctx.lineTo(f.x1, f.y1);
      ctx.stroke();
    }
    for (const s of piece.speckles) {
      ctx.fillStyle = s.light
        ? `rgba(255, 253, 246, ${s.alpha.toFixed(3)})`
        : `rgba(28, 22, 16, ${s.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }

    ctx.strokeStyle = `rgba(255, 252, 244, ${(dark ? 0.3 : 0.42).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    traceClosedSmooth(ctx, piece.pts);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(mixHex(color, palette.ink, 0.3), piece.edgeAlpha);
    ctx.lineWidth = 1.25 + piece.rough * 0.9;
    traceClosedSmooth(ctx, piece.pts);
    ctx.stroke();
  }

  ctx.restore();
}

export const COLLAGE: StyleDef = {
  id: 'dayprint-collage',
  label: 'Collage',
  blurb: 'Torn-paper collage — layered irregular paper shapes with fibre grain, contact shadows and a focal mass.',
  plan: planCollage,
  draw: drawCollage,
};
