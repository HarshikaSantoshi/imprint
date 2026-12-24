import { accentAt, withAlpha } from '../palettes';
import { drawMotif } from '../motifs';
import type { MarkKind, MotifId, PrintData } from '../types';
import { clamp } from '../rng';
import {
  clearBlend,
  kindColorIndex,
  sampleSeries,
  setLayerBlend,
  strokeSmooth,
  taperedRibbon,
  type DrawEnv,
  type PlanEnv,
} from './common';

export interface FlowRidge {
  colorIndex: number;
  baseY: number;
  fillDepth: number;
  phase1: number;
  phase2: number;
  pts: { x: number; y: number }[];
}

export interface FlowMark {
  x: number;
  y: number;
  kind: MarkKind;
  weight: number;
  colorIndex: number;
}

export interface FlowRiverSeg {
  x0: number;
  x1: number;
  colorIndex: number;
  motif: MotifId;
}

export interface FlowPlan {
  ridges: FlowRidge[];
  marks: FlowMark[];
  markY: number;
  river: {
    path: { x: number; y: number }[];
    segs: FlowRiverSeg[];
  } | null;
}

export function planFlow(data: PrintData, env: PlanEnv): FlowPlan {
  const { field, rng, params } = env;
  const density = params.density;
  const variation = clamp(data.scalar.variation, 0, 1);
  const energy = clamp(data.scalar.energy, 0, 1);

  const hasRiver = data.segments.length > 0;
  const hasMarks = data.marks.length > 0;

  const riverY = field.y + field.h - (hasMarks ? 54 : 32);
  const markY = field.y + field.h - 10;

  let river: FlowPlan['river'] = null;
  if (hasRiver) {
    const n = clamp(Math.round(60 * density), 30, 90);
    const path: { x: number; y: number }[] = [];
    const phase = rng() * Math.PI * 2;
    const meander = 13 * (0.5 + variation * 1.1);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      path.push({
        x: field.x + 8 + t * (field.w - 16),
        y: riverY + Math.sin(t * Math.PI * 3 + phase) * meander,
      });
    }
    const segs = data.segments.slice(0, 8);
    const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
    let cursor = 0;
    const x0 = field.x + 8;
    const span = field.w - 16;
    river = {
      path,
      segs: segs.map((seg) => {
        const share = Math.max(0, seg.value) / total;
        const s = {
          x0: x0 + cursor * span,
          x1: x0 + (cursor + share) * span,
          colorIndex: seg.colorIndex,
          motif: seg.motif,
        };
        cursor += share;
        return s;
      }),
    };
  }

  const vectors = data.vectors.slice(0, 3);
  const reserveBottom = (hasRiver ? 82 : 26) + (hasMarks ? 26 : 0);
  const ridges: FlowRidge[] = [];
  const spacing = (field.h - reserveBottom) / (vectors.length + 0.7);
  const amp = spacing * 0.62 * (0.55 + 0.45 * energy);
  vectors.forEach((vec, vi) => {
    const n = clamp(Math.round(84 * density), 40, 120);
    const baseY = field.y + spacing * (vi + 0.9);
    const phase1 = rng() * Math.PI * 2;
    const phase2 = rng() * Math.PI * 2;
    const wobbleAmp = 2.5 + variation * 9;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const v = sampleSeries(vec.series, t);
      const wobble =
        (Math.sin(t * Math.PI * 2.2 + phase1) * 0.62 + Math.sin(t * Math.PI * 5.3 + phase2) * 0.38) *
        wobbleAmp;
      pts.push({
        x: field.x + 10 + t * (field.w - 20),
        y: baseY - clamp(v, 0, 1) * amp - wobble,
      });
    }
    ridges.push({ colorIndex: (vi * 2) % 5, baseY, fillDepth: spacing * 0.55, phase1, phase2, pts });
  });

  const marks: FlowMark[] = data.marks.slice(0, 90).map((m) => ({
    x: field.x + 8 + clamp(m.position, 0, 1) * (field.w - 16),
    y: markY,
    kind: m.kind,
    weight: clamp(m.weight, 0, 1),
    colorIndex: kindColorIndex(m.kind),
  }));

  return { ridges, marks, markY, river };
}

export function drawFlow(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as FlowPlan;
  const { palette, params, midnight } = env;
  const ink = palette.ink;
  const inkWeight = params.ink;

  for (const r of plan.ridges) {
    const color = accentAt(palette, r.colorIndex);
    if (r.pts.length > 1) {
      const first = r.pts[0];
      const last = r.pts[r.pts.length - 1];
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < r.pts.length - 1; i++) {
        const mx = (r.pts[i].x + r.pts[i + 1].x) / 2;
        const my = (r.pts[i].y + r.pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(r.pts[i].x, r.pts[i].y, mx, my);
      }
      ctx.lineTo(last.x, last.y);
      ctx.lineTo(last.x, r.baseY + r.fillDepth);
      ctx.lineTo(first.x, r.baseY + r.fillDepth);
      ctx.closePath();
      setLayerBlend(ctx, midnight);
      ctx.fillStyle = withAlpha(color, 0.13);
      ctx.fill();
      clearBlend(ctx);

      ctx.save();
      ctx.translate(2.5, 3);
      setLayerBlend(ctx, midnight);
      taperedRibbon(ctx, r.pts, 7.5 * inkWeight, 2);
      ctx.fillStyle = withAlpha(color, 0.16);
      ctx.fill();
      clearBlend(ctx);
      ctx.restore();

      setLayerBlend(ctx, midnight);
      taperedRibbon(ctx, r.pts, 5 * inkWeight, 1.4);
      ctx.fillStyle = withAlpha(color, 0.3);
      ctx.fill();
      clearBlend(ctx);

      taperedRibbon(ctx, r.pts, 2 * inkWeight, 0.7);
      ctx.fillStyle = withAlpha(color, 0.92);
      ctx.fill();

      ctx.strokeStyle = withAlpha(ink, 0.16);
      ctx.lineWidth = 0.8;
      strokeSmooth(ctx, r.pts);
      ctx.stroke();
    }
  }

  if (plan.river) {
    const { path, segs } = plan.river;
    const segPts = (seg: FlowRiverSeg) => {
      const pts = path.filter((p) => p.x >= seg.x0 - 1 && p.x <= seg.x1 + 1);
      if (pts.length < 2) return null;
      pts.unshift({ x: seg.x0, y: pts[0].y });
      pts.push({ x: seg.x1, y: pts[pts.length - 1].y });
      return pts;
    };
    for (const widths of [22, 13] as const) {
      for (const seg of segs) {
        const pts = segPts(seg);
        if (!pts) continue;
        setLayerBlend(ctx, midnight);
        ctx.strokeStyle = withAlpha(accentAt(palette, seg.colorIndex), widths === 22 ? 0.14 : 0.26);
        ctx.lineWidth = widths * inkWeight;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        strokeSmooth(ctx, pts);
        ctx.stroke();
        clearBlend(ctx);
      }
    }
    for (const seg of segs) {
      const pts = segPts(seg);
      if (!pts) continue;
      ctx.strokeStyle = withAlpha(accentAt(palette, seg.colorIndex), 0.92);
      ctx.lineWidth = 5 * inkWeight;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      strokeSmooth(ctx, pts);
      ctx.stroke();
    }

    for (const seg of segs) {
      const midX = (seg.x0 + seg.x1) / 2;
      let midY = plan.river.path[0].y;
      let best = Infinity;
      for (const p of plan.river.path) {
        const d = Math.abs(p.x - midX);
        if (d < best) {
          best = d;
          midY = p.y;
        }
      }
      drawMotif(ctx, seg.motif, midX, midY, 10, 0, palette.bg, 0.85);
    }
  }

  for (const m of plan.marks) {
    const color = accentAt(palette, m.colorIndex);
    if (m.kind === 'pause') {
      const r = 3.5 + 7.5 * m.weight;
      setLayerBlend(ctx, midnight);
      for (const [rr, aa, dx, dy] of [
        [r * 1.35, 0.14, 1.5, 1.5],
        [r, 0.2, 0.8, 0.8],
        [r * 0.6, 0.3, 0, 0],
      ] as const) {
        ctx.fillStyle = withAlpha(color, aa);
        ctx.beginPath();
        ctx.arc(m.x + dx, m.y + dy, rr, 0, Math.PI * 2);
        ctx.fill();
      }
      clearBlend(ctx);
      ctx.fillStyle = withAlpha(color, 0.9);
      ctx.beginPath();
      ctx.arc(m.x, m.y, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (m.kind === 'correction') {
      const s = 4.5 + 3 * m.weight;
      ctx.strokeStyle = withAlpha(color, 0.95);
      ctx.lineWidth = 2.2 * inkWeight;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(m.x - s, m.y - s);
      ctx.lineTo(m.x + s, m.y + s);
      ctx.moveTo(m.x + s, m.y - s);
      ctx.lineTo(m.x - s, m.y + s);
      ctx.stroke();
    } else if (m.kind === 'punct') {
      drawMotif(ctx, 'diamond', m.x, m.y, 3.6 + 3.4 * m.weight, 0, color, 0.95);
    } else {
      const h = 9 + 10 * m.weight;
      ctx.strokeStyle = withAlpha(color, 0.95);
      ctx.lineWidth = 2.4 * inkWeight;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(m.x, m.y - h);
      ctx.lineTo(m.x, m.y + 1);
      ctx.stroke();
    }
  }
}

export default {
  id: 'flow',
  label: 'Flow',
  blurb: 'Tapered ink ribbons, layered ridges and a meandering river — your signal as soft topography.',
  plan: planFlow,
  draw: drawFlow,
};
