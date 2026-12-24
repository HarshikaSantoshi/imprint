import { accentAt, withAlpha } from '../palettes';
import { drawMotif } from '../motifs';
import { FONT_MONO, drawTracked } from '../frame';
import type { MarkKind, MotifId, PrintData } from '../types';
import { clamp } from '../rng';
import {
  clearBlend,
  kindColorIndex,
  sampleSeries,
  setLayerBlend,
  type DrawEnv,
  type PlanEnv,
} from './common';

export interface GeometryTick {
  x: number;
  kind: MarkKind;
  weight: number;
  colorIndex: number;
}

export interface GeometryBlock {
  x: number;
  y: number;
  w: number;
  h: number;
  colorIndex: number;
  motif: MotifId;
  stamps: { x: number; y: number }[];
}

export interface GeometryVertex {
  x: number;
  y: number;
}

export interface GeometryProfile {
  label: string;
  colorIndex: number;
  baseY: number;
  labelY: number;
  vertices: GeometryVertex[];
}

export interface GeometryPlan {
  markStrip: { y: number; baselineY: number; ticks: GeometryTick[] } | null;
  blocks: GeometryBlock[];
  profiles: GeometryProfile[];
}

export function planGeometry(data: PrintData, env: PlanEnv): GeometryPlan {
  const { field, rng, params } = env;
  const density = params.density;
  const variation = clamp(data.scalar.variation, 0, 1);

  let markStrip: GeometryPlan['markStrip'] = null;
  const contentTop = field.y + (data.marks.length > 0 ? 58 : 0);
  if (data.marks.length > 0) {
    const ticks = data.marks.slice(0, 90).map((m) => ({
      x: field.x + 8 + clamp(m.position, 0, 1) * (field.w - 16),
      kind: m.kind,
      weight: clamp(m.weight, 0, 1),
      colorIndex: kindColorIndex(m.kind),
    }));
    markStrip = { y: field.y, baselineY: field.y + 26, ticks };
  }

  const contentH = field.y + field.h - contentTop;

  const blocks: GeometryBlock[] = [];
  let columnW = 0;
  if (data.segments.length > 0) {
    columnW = clamp(field.w * 0.34, 170, 330);
    const segs = data.segments.slice(0, 8);
    const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
    const gap = 8;
    const availH = contentH - gap * (segs.length - 1);
    let y = contentTop;
    for (const seg of segs) {
      const share = Math.max(0, seg.value) / total;
      const h = Math.max(26, share * availH);
      const stampCount = clamp(Math.round(share * 20 * density) + 1, 1, 20);
      const cell = 30;
      const cols = Math.max(1, Math.floor((columnW - 28) / cell));
      const stamps: { x: number; y: number }[] = [];
      for (let i = 0; i < stampCount; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        stamps.push({
          x: field.x + 16 + col * cell + cell / 2,
          y: y + 16 + row * cell + cell / 2,
        });
      }
      blocks.push({
        x: field.x,
        y,
        w: columnW,
        h: Math.min(h, contentH),
        colorIndex: seg.colorIndex,
        motif: seg.motif,
        stamps,
      });
      y += h + gap;
    }
  }

  const profiles: GeometryProfile[] = [];
  const vectors = data.vectors.slice(0, 3);
  if (vectors.length > 0) {
    const px = field.x + (columnW > 0 ? columnW + 46 : 0);
    const pw = field.w - (columnW > 0 ? columnW + 46 : 0);
    const bandH = contentH / vectors.length;
    const steps = clamp(Math.round(34 * density), 14, 52);
    const energy = clamp(data.scalar.energy, 0, 1);
    vectors.forEach((vec, vi) => {
      const bandTop = contentTop + bandH * vi;
      const baseY = bandTop + bandH - 26;
      const amp = (bandH - 60) * (0.55 + 0.45 * energy);
      const colorIndex = (vi * 2) % 5;
      const vertices: GeometryVertex[] = [];
      for (let i = 0; i < steps; i++) {
        const v = sampleSeries(vec.series, (i + 0.5) / steps);
        const h = Math.max(4, clamp(v, 0, 1) * amp);
        const jitter = (rng() - 0.5) * 2 * variation * 9;
        vertices.push({
          x: px + (i + 0.5) * (pw / steps),
          y: baseY - h + jitter,
        });
      }
      profiles.push({
        label: vec.label,
        colorIndex,
        baseY,
        labelY: bandTop + 14,
        vertices,
      });
    });
  }

  return { markStrip, blocks, profiles };
}

export function drawGeometry(
  ctx: CanvasRenderingContext2D,
  rawPlan: object,
  env: DrawEnv,
): void {
  const plan = rawPlan as GeometryPlan;
  const { palette, params, midnight, editorial } = env;
  const ink = palette.ink;
  const inkWeight = params.ink;

  if (plan.markStrip) {
    const { baselineY, ticks } = plan.markStrip;
    ctx.strokeStyle = withAlpha(ink, 0.22);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ticks.length ? ticks[0].x - 8 : env.W, baselineY);
    ctx.lineTo(env.W - (editorial ? 64 : 30), baselineY);
    ctx.stroke();

    for (const t of ticks) {
      const color = accentAt(palette, t.colorIndex);
      if (t.kind === 'pause') {
        for (const [r, a] of [
          [3.4 + 4.4 * t.weight, 0.2],
          [(3.4 + 4.4 * t.weight) * 0.62, 0.4],
        ] as const) {
          ctx.fillStyle = withAlpha(color, a);
          ctx.beginPath();
          ctx.arc(t.x, baselineY - 8, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (t.kind === 'correction') {
        const s = 4 + 3 * t.weight;
        ctx.strokeStyle = withAlpha(color, 0.95);
        ctx.lineWidth = 2.1 * inkWeight;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(t.x - s, baselineY - 8 - s);
        ctx.lineTo(t.x + s, baselineY - 8 + s);
        ctx.moveTo(t.x + s, baselineY - 8 - s);
        ctx.lineTo(t.x - s, baselineY - 8 + s);
        ctx.stroke();
      } else if (t.kind === 'punct') {
        drawMotif(ctx, 'diamond', t.x, baselineY - 8, 3.4 + 3.4 * t.weight, 0, color, 0.95);
      } else {
        const h = 8 + 9 * t.weight;
        ctx.strokeStyle = withAlpha(color, 0.9);
        ctx.lineWidth = 2.2 * inkWeight;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(t.x, baselineY - 1);
        ctx.lineTo(t.x, baselineY - 1 - h);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(color, 0.3);
        ctx.lineWidth = 2.2 * inkWeight;
        ctx.beginPath();
        ctx.moveTo(t.x + 3, baselineY - 1);
        ctx.lineTo(t.x + 3, baselineY + 1 - h);
        ctx.stroke();
      }
    }
  }

  for (const b of plan.blocks) {
    const color = accentAt(palette, b.colorIndex);
    ctx.fillStyle = withAlpha(ink, midnight ? 0.3 : 0.12);
    ctx.fillRect(b.x + 5, b.y + 6, b.w, b.h);

    setLayerBlend(ctx, midnight);
    ctx.fillStyle = withAlpha(color, 0.34);
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = withAlpha(color, 0.38);
    ctx.fillRect(b.x + 7, b.y + 7, b.w - 14, Math.max(4, b.h - 14));
    ctx.fillStyle = withAlpha(color, 0.44);
    ctx.fillRect(b.x + 14, b.y + 14, b.w - 28, Math.max(4, b.h - 28));
    clearBlend(ctx);

    ctx.strokeStyle = withAlpha(ink, 0.2);
    ctx.lineWidth = 1;
    ctx.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3);

    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();
    for (const s of b.stamps) {
      drawMotif(ctx, b.motif, s.x, s.y, 9.5, 0, palette.bg, 0.85);
    }
    ctx.restore();
  }

  for (const p of plan.profiles) {
    const color = accentAt(palette, p.colorIndex);
    const first = p.vertices[0];
    const last = p.vertices[p.vertices.length - 1];

    ctx.strokeStyle = withAlpha(ink, 0.22);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(first ? first.x - 6 : 64, p.baseY + 2);
    ctx.lineTo(env.W - (editorial ? 64 : 30), p.baseY + 2);
    ctx.stroke();

    if (editorial) {
      ctx.font = `600 10px ${FONT_MONO}`;
      ctx.fillStyle = withAlpha(ink, 0.55);
      drawTracked(ctx, p.label.toUpperCase(), first ? first.x - 6 : 64, p.labelY, 1.6);
    }

    if (first && last) {
      ctx.beginPath();
      ctx.moveTo(first.x, p.baseY);
      for (const v of p.vertices) ctx.lineTo(v.x, v.y);
      ctx.lineTo(last.x, p.baseY);
      ctx.closePath();
      setLayerBlend(ctx, midnight);
      ctx.fillStyle = withAlpha(color, 0.2);
      ctx.fill();
      clearBlend(ctx);

      ctx.strokeStyle = withAlpha(ink, 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const v of p.vertices) {
        ctx.moveTo(v.x, v.y);
        ctx.lineTo(v.x, p.baseY);
      }
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (const v of p.vertices) ctx.lineTo(v.x, v.y);
      setLayerBlend(ctx, midnight);
      ctx.strokeStyle = withAlpha(color, 0.45);
      ctx.lineWidth = 7 * inkWeight;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      clearBlend(ctx);
      ctx.strokeStyle = withAlpha(color, 0.95);
      ctx.lineWidth = 2 * inkWeight;
      ctx.stroke();

      for (const v of p.vertices) {
        drawMotif(ctx, 'diamond', v.x, v.y, 4.2, Math.PI / 4, color, 0.95);
      }
    }
  }
}

export default {
  id: 'geometry',
  label: 'Geometry',
  blurb: 'Layered strata, faceted ridgelines and isotype stamps — a constructivist reading of your data.',
  plan: planGeometry,
  draw: drawGeometry,
};
