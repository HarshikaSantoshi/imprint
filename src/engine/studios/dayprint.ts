import { accentAt, mixHex, withAlpha } from '../palettes';
import { clamp } from '../rng';
import { type DrawEnv, type PlanEnv, type StyleDef } from '../styles/common';
import { FLUID } from './fluid';
import { MOSAIC } from './mosaic';
import { COLLAGE } from './collage';
import { INK } from './ink';
import type { FieldRect, MotifId, PrintData, Segment } from '../types';

const TAU = Math.PI * 2;

const FAMILY: Record<string, string[]> = {
  sweep: ['circle', 'nested', 'semi'],
  triangle: ['tri', 'bar3', 'rect'],
  square: ['rect', 'bar3', 'circle'],
  rings: ['nested', 'circle', 'dotgrid'],
  wave: ['arch', 'semi', 'bar3'],
  diamond: ['diamond', 'rect', 'semi'],
  spark: ['quarter', 'eye', 'circle'],
  petal: ['eye', 'semi', 'circle'],
};

const familyFor = (motif: MotifId): string[] => FAMILY[motif] ?? ['circle', 'semi', 'rect'];

export interface MosaicModule {
  kind: string;
  x: number;
  y: number;
  s: number;
  rot: number;
  colorIndex: number;
  tint: number;
  alpha: number;
  halo: boolean;
}

export interface MosaicPattern {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'dots' | 'bars';
}

export interface MosaicPlan {
  modules: MosaicModule[];
  patterns: MosaicPattern[];
}

export function planMosaic(data: PrintData, env: PlanEnv): MosaicPlan {
  const { field, rng, params } = env;
  const energy = clamp(data.scalar.energy, 0, 1);
  const segs = data.segments.slice(0, 8);
  if (segs.length === 0) return { modules: [], patterns: [] };

  const cols = 4 + Math.floor(rng() * 3);
  const rows = Math.max(3, Math.round((cols * field.h) / field.w));
  const cellW = field.w / cols;
  const cellH = field.h / rows;
  const nCells = cols * rows;
  const owner = new Int16Array(nCells).fill(-1);
  const cellCenter = (i: number) => ({
    x: field.x + (i % cols) * cellW + cellW / 2,
    y: field.y + Math.floor(i / cols) * cellH + cellH / 2,
  });

  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const shares = segs.map((s) => Math.max(0, s.value) / total);
  const order = segs.map((s, i) => ({ i, v: s.value })).sort((a, b) => b.v - a.v);
  const anchors: number[] = new Array(segs.length).fill(-1);
  const takeCell = (col: number, row: number): number => {
    const c = clamp(Math.round(col), 0, cols - 1);
    const r = clamp(Math.round(row), 0, rows - 1);
    let idx = r * cols + c;
    let guard = 0;
    while (anchors.includes(idx) && guard++ < nCells) {
      idx = (idx + 1 + Math.floor(rng() * 3)) % nCells;
    }
    return idx;
  };
  anchors[order[0].i] = takeCell(cols * 0.36, rows * 0.4);
  if (segs.length > 1) anchors[order[1].i] = takeCell(cols * 0.68, rows * 0.66);
  let cum = 0;
  segs.forEach((seg, i) => {
    if (anchors[i] >= 0) return;
    const pos = clamp(cum + shares[i] / 2, 0.02, 0.95);
    cum += shares[i];
    anchors[i] = takeCell(pos * cols * 0.92, (0.15 + rng() * 0.7) * rows);
  });

  const claimed: number[][] = segs.map(() => []);
  segs.forEach((seg, si) => {
    const quota = Math.max(1, Math.round(shares[si] * nCells * 0.78));
    const start = anchors[si];
    if (owner[start] !== -1) return;
    owner[start] = si;
    claimed[si].push(start);
    const startC = cellCenter(start);
    while (claimed[si].length < quota) {
      let best = -1;
      let bestScore = Infinity;
      for (const ci of claimed[si]) {
        const r0 = Math.floor(ci / cols);
        const c0 = ci % cols;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const rr = r0 + dr;
            const cc = c0 + dc;
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
            const ni = rr * cols + cc;
            if (owner[ni] !== -1) continue;
            const c = cellCenter(ni);
            const score = Math.hypot(c.x - startC.x, c.y - startC.y) / cellW + rng() * 1.4;
            if (score < bestScore) {
              bestScore = score;
              best = ni;
            }
          }
        }
      }
      if (best === -1) break;
      owner[best] = si;
      claimed[si].push(best);
    }
  });

  const modules: MosaicModule[] = [];
  const patterns: MosaicPattern[] = [];
  const maxV = segs.reduce((m, s) => Math.max(m, s.value), 0) || 1;

  segs.forEach((seg, si) => {
    const cells = claimed[si];
    if (cells.length === 0) return;
    const family = familyFor(seg.motif);
    const focalCell = cellCenter(anchors[si]);
    const scale = Math.sqrt(seg.value / maxV);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const ci of cells) {
      const c = cellCenter(ci);
      minX = Math.min(minX, c.x - cellW / 2);
      maxX = Math.max(maxX, c.x + cellW / 2);
      minY = Math.min(minY, c.y - cellH / 2);
      maxY = Math.max(maxY, c.y + cellH / 2);
    }
    const cover = Math.min(maxX - minX, maxY - minY);
    const focalS = clamp(cover * (0.58 + 0.34 * scale) * (1 + energy * 0.15), cellW * 0.9, Math.min(field.w, field.h) * 0.4);
    const isEmph = si === order[0].i || (segs.length > 1 && si === order[1].i);
    modules.push({
      kind: family[0],
      x: focalCell.x,
      y: focalCell.y,
      s: focalS,
      rot: 0,
      colorIndex: seg.colorIndex,
      tint: isEmph ? 0.04 : 0.12,
      alpha: isEmph ? 0.95 : 0.85,
      halo: isEmph,
    });

    const others = cells.filter((c) => c !== anchors[si]);
    const moduleCount = clamp(
      Math.round(cells.length * (0.5 + 0.4 * params.density)) - 1,
      0,
      6,
    );
    for (let k = 0; k < moduleCount && k < others.length; k++) {
      const c = cellCenter(others[k]);
      modules.push({
        kind: family[1 + Math.floor(rng() * (family.length - 1))],
        x: c.x,
        y: c.y,
        s: Math.min(cellW, cellH) * (0.72 + rng() * 0.18),
        rot: Math.floor(rng() * 4) * (Math.PI / 2),
        colorIndex: seg.colorIndex,
        tint: 0.4 + rng() * 0.25,
        alpha: 0.9,
        halo: false,
      });
    }
    if (cells.length >= 4 && rng() < 0.7) {
      const pc = cellCenter(others[others.length - 1] ?? cells[cells.length - 1]);
      patterns.push({
        x: pc.x - cellW * 0.36,
        y: pc.y - cellH * 0.36,
        w: cellW * 0.72,
        h: cellH * 0.72,
        kind: rng() < 0.5 ? 'dots' : 'bars',
      });
    }
  });

  return { modules, patterns };
}

function drawModule(
  ctx: CanvasRenderingContext2D,
  m: MosaicModule,
  color: string,
  bg: string,
): void {
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(m.rot);
  const s = m.s / 2;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  switch (m.kind) {
    case 'circle':
      ctx.beginPath();
      ctx.arc(0, 0, s, 0, TAU);
      ctx.fill();
      break;
    case 'semi':
      ctx.beginPath();
      ctx.arc(0, s * 0.55, s, Math.PI, TAU);
      ctx.closePath();
      ctx.fill();
      break;
    case 'quarter':
      ctx.beginPath();
      ctx.moveTo(-s, s);
      ctx.arc(-s, s, s * 2, -Math.PI / 2, 0);
      ctx.closePath();
      ctx.fill();
      break;
    case 'rect':
      ctx.fillRect(-s * 0.78, -s * 0.78, m.s * 0.78, m.s * 0.78);
      break;
    case 'bar3':
      ctx.fillRect(-s * 0.75, -s, m.s * 0.2, m.s);
      ctx.fillRect(-s * 0.12, -s, m.s * 0.2, m.s);
      ctx.fillRect(s * 0.5, -s, m.s * 0.2, m.s);
      break;
    case 'tri':
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s, s * 0.8);
      ctx.lineTo(-s, s * 0.8);
      ctx.closePath();
      ctx.fill();
      break;
    case 'nested':
      ctx.beginPath();
      ctx.arc(0, 0, s, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = bg;
      ctx.lineWidth = m.s * 0.07;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.55, 0, TAU);
      ctx.stroke();
      break;
    case 'arch':
      ctx.beginPath();
      ctx.moveTo(-s * 0.8, s);
      ctx.lineTo(-s * 0.8, 0);
      ctx.arc(0, 0, s * 0.8, Math.PI, 0);
      ctx.lineTo(s * 0.8, s);
      ctx.closePath();
      ctx.fill();
      break;
    case 'eye':
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.arc(0, -s * 0.55, s * 0.85, Math.PI * 0.5, Math.PI * 1.5);
      ctx.lineTo(s, 0);
      ctx.arc(0, s * 0.55, s * 0.85, Math.PI * 1.5, Math.PI * 0.5);
      ctx.closePath();
      ctx.fill();
      break;
    case 'diamond':
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.7, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.7, 0);
      ctx.closePath();
      ctx.fill();
      break;
    case 'dotgrid':
      ctx.fillStyle = color;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          ctx.beginPath();
          ctx.arc((c - 1) * s * 0.55, (r - 1) * s * 0.55, s * 0.14, 0, TAU);
          ctx.fill();
        }
      }
      break;
  }
  ctx.restore();
}

export function drawMosaic(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as MosaicPlan;
  const { palette } = env;
  for (const m of plan.modules) {
    const accent = accentAt(palette, m.colorIndex);
    const color = mixHex(accent, palette.bg, m.tint);
    drawModule(ctx, m, withAlpha(color, m.alpha), palette.bg);
    if (m.halo) {
      ctx.strokeStyle = withAlpha(accent, 0.65);
      ctx.lineWidth = Math.max(1.6, m.s * 0.035);
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.s * 0.63, 0, TAU);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = withAlpha(palette.ink, 0.28);
  ctx.fillStyle = withAlpha(palette.ink, 0.28);
  ctx.lineWidth = 1.3;
  for (const p of plan.patterns) {
    if (p.kind === 'dots') {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          ctx.beginPath();
          ctx.arc(p.x + (p.w / 3) * (c + 0.5), p.y + (p.h / 3) * (r + 0.5), 1.8, 0, TAU);
          ctx.fill();
        }
      }
    } else {
      for (let c = 0; c < 3; c++) {
        const x = p.x + (p.w / 3) * (c + 0.5);
        ctx.beginPath();
        ctx.moveTo(x, p.y + 2);
        ctx.lineTo(x, p.y + p.h - 2);
        ctx.stroke();
      }
    }
  }
}

export interface ArcShape {
  kind: 'semi' | 'quarter' | 'band' | 'pier' | 'tick';
  cx: number;
  cy: number;
  r: number;
  rot: number;
  w: number;
  h: number;
  x: number;
  y: number;
  a0: number;
  a1: number;
  colorIndex: number;
  tint: number;
  alpha: number;
  lw: number;
}

export interface ArcsPlan {
  shapes: ArcShape[];
}

export function planArcs(data: PrintData, env: PlanEnv): ArcsPlan {
  const { field, rng, params } = env;
  const energy = clamp(data.scalar.energy, 0, 1);
  const variation = clamp(data.scalar.variation, 0, 1);
  const T = clamp01t(variation);
  const segs = data.segments.slice(0, 8);
  const shapes: ArcShape[] = [];
  if (segs.length === 0) return { shapes };

  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const archetype = Math.floor(rng() * 3);

  const expanded: { seg: Segment; weight: number }[] = [];
  for (const seg of segs) {
    const share = Math.max(0, seg.value) / total;
    const copies = share > 0.28 ? clamp(Math.round(Math.sqrt(share) * 3), 2, 4) : 1;
    for (let c = 0; c < copies; c++) expanded.push({ seg, weight: Math.max(0, seg.value) / copies });
  }

  const pushSemi = (
    cx: number,
    cy: number,
    r: number,
    rot: number,
    colorIndex: number,
    tint: number,
    alpha: number,
  ) => shapes.push({ kind: 'semi', cx, cy, r, rot, w: 0, h: 0, x: 0, y: 0, a0: 0, a1: 0, colorIndex, tint, alpha, lw: 0 });
  const pushQuarter = (
    cx: number,
    cy: number,
    r: number,
    rot: number,
    colorIndex: number,
    tint: number,
    alpha: number,
  ) => shapes.push({ kind: 'quarter', cx, cy, r, rot, w: 0, h: 0, x: 0, y: 0, a0: 0, a1: 0, colorIndex, tint, alpha, lw: 0 });
  const pushPier = (x: number, y: number, w: number, h: number, colorIndex: number, tint: number, alpha: number) =>
    shapes.push({ kind: 'pier', cx: 0, cy: 0, r: 0, rot: 0, w, h, x, y, a0: 0, a1: 0, colorIndex, tint, alpha, lw: 0 });
  const pushBand = (
    cx: number,
    cy: number,
    r: number,
    a0: number,
    a1: number,
    lw: number,
    colorIndex: number,
    tint: number,
    alpha: number,
  ) => shapes.push({ kind: 'band', cx, cy, r, rot: 0, w: 0, h: 0, x: 0, y: 0, a0, a1, colorIndex, tint, alpha, lw });

  if (archetype === 0) {
    const D = field.h;
    const ex = expanded.map((e) => ({ seg: e.seg, weight: e.weight }));
    while (ex.length > 5) {
      let bi = 0;
      let bs = Infinity;
      for (let i = 0; i < ex.length - 1; i++) {
        const sc = ex[i].weight + ex[i + 1].weight;
        if (sc < bs) {
          bs = sc;
          bi = i;
        }
      }
      const keep = ex[bi].weight >= ex[bi + 1].weight ? ex[bi].seg : ex[bi + 1].seg;
      ex.splice(bi, 2, { seg: keep, weight: ex[bi].weight + ex[bi + 1].weight });
    }
    const weights = ex.map((e) => Math.sqrt(e.weight));
    const wSum = weights.reduce((s, w) => s + w, 0) || 1;
    const pier = field.w * Math.max(0.012, 0.02 / ex.length);
    const scale = (field.w * 0.9 - pier * ex.length) / (2 * wSum);
    const baseline = field.y + D * 0.74;
    let cursor = field.x + field.w * 0.05;
    ex.forEach((e, i) => {
      const seg = e.seg;
      const r = weights[i] * scale;
      const c = cursor + r;
      const flip = T > 0.55 && rng() < 0.3;
      const wob = energy > 0.7 ? (rng() - 0.5) * D * 0.03 : 0;
      pushSemi(c, baseline + wob, r, flip ? Math.PI : 0, seg.colorIndex, i % 2 === 0 ? 0.1 : 0.24, 0.94);
      if (r > field.w * 0.045) {
        pushSemi(c, baseline + wob, r * 0.62, flip ? Math.PI : 0, seg.colorIndex, 0.02, 0.94);
      }
      const pierH = D * 0.26 * (0.85 + rng() * 0.3);
      pushPier(c - r * 0.86, baseline + (flip ? -pierH : r * 0.02), r * 1.72, pier, seg.colorIndex, 0.32, 0.9);
      if (i < ex.length - 1) {
        pushQuarter(c + r + pier * 0.5, baseline + r * 0.32, pier * 3, rng() < 0.5 ? 0 : Math.PI / 2, seg.colorIndex, 0.28, 0.88);
      }
      cursor += r * 2 + pier;
    });
    const topScale = scale * 0.66;
    const topBase = field.y + D * 0.05;
    cursor = field.x + field.w * 0.07;
    [...ex].reverse().forEach((e, i) => {
      const seg = e.seg;
      const r = Math.sqrt(e.weight) * topScale;
      const c = cursor + r;
      pushSemi(c, topBase, r, Math.PI, seg.colorIndex, i % 2 === 0 ? 0.2 : 0.34, 0.92);
      if (r > field.w * 0.05) {
        pushSemi(c, topBase, r * 0.52, Math.PI, seg.colorIndex, 0.04, 0.92);
      }
      cursor += r * 2 + pier * 0.8;
    });
    const bandCx = field.x + field.w * (0.3 + rng() * 0.4);
    const bandCy = field.y + field.h * (0.38 + rng() * 0.2);
    pushBand(bandCx, bandCy, Math.max(field.w, field.h) * (0.55 + rng() * 0.3), rng() * TAU, rng() * TAU + Math.PI * 0.8, D * 0.085, segs[0].colorIndex, 0.4, 0.5);
  } else if (archetype === 1) {
    const chains = [
      { y: field.h * 0.3, side: 1 },
      { y: field.h * 0.74, side: -1 },
    ];
    const weights = segs.map((s) => Math.sqrt(Math.max(0, s.value)));
    const half = Math.ceil(segs.length / 2);
    const splits = segs.length >= 2 ? [segs.slice(0, half), segs.slice(half)] : [segs, segs];
    chains.forEach((chain, ci) => {
      const list = splits[ci].length > 0 ? splits[ci] : segs;
      const wSum = list.reduce((s, seg) => s + weights[segs.indexOf(seg)], 0) || 1;
      const scale = (field.w * 0.94) / (2 * wSum);
      let cursor = field.x + field.w * 0.03;
      list.forEach((seg, k) => {
        const r = weights[segs.indexOf(seg)] * scale;
        const c = cursor + r;
        const y = field.y + chain.y + (k % 2 === 0 ? -r * 0.25 : r * 0.25) * (T > 0.4 ? 1 : 0.3);
        const up = k % 2 === 0 ? chain.side : -chain.side;
        pushSemi(c, y, r, up > 0 ? 0 : Math.PI, seg.colorIndex, k % 2 === 0 ? 0.08 : 0.26, 0.94);
        if (r > field.w * 0.05 && rng() < 0.8) {
          pushSemi(c, y, r * 0.48, up > 0 ? Math.PI : 0, seg.colorIndex, 0.02, 0.94);
        }
        cursor += r * 2;
      });
    });
    pushBand(
      field.x + field.w * 0.5,
      field.y + field.h * 0.5,
      Math.max(field.w, field.h) * 0.62,
      Math.PI * 0.15 + rng() * 0.4,
      Math.PI * 0.15 + rng() * 0.4 + Math.PI * 0.9,
      field.h * 0.085,
      segs[0].colorIndex,
      0.4,
      0.5,
    );
    pushBand(
      field.x + field.w * (0.2 + rng() * 0.6),
      field.y + field.h * (0.2 + rng() * 0.6),
      Math.max(field.w, field.h) * (0.4 + rng() * 0.2),
      rng() * TAU,
      rng() * TAU + Math.PI * 0.7,
      field.h * 0.06,
      segs[segs.length - 1].colorIndex,
      0.42,
      0.45,
    );
    const q = segs.length;
    pushQuarter(field.x + field.w * 0.07, field.y + field.h * 0.1, field.h * 0.14, 0, segs[q - 1].colorIndex, 0.12, 0.92);
    pushQuarter(field.x + field.w * 0.93, field.y + field.h * 0.9, field.h * 0.14, Math.PI, segs[0].colorIndex, 0.12, 0.92);
  } else {
    const g = clamp(Math.ceil(Math.sqrt(expanded.length + 1)), 3, 5);
    const cellW = field.w / g;
    const cellH = field.h / g;
    const order = segs.map((s, i) => ({ i, v: s.value })).sort((a, b) => b.v - a.v);
    const focalCell = { c: Math.floor(g / 2) - (g > 3 ? 1 : 0), r: Math.floor(g / 2) };
    const cellIds: number[] = [];
    for (let k = 0; k < g * g; k++) cellIds.push(k);
    for (let k = cellIds.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [cellIds[k], cellIds[j]] = [cellIds[j], cellIds[k]];
    }
    const focalId = focalCell.r * g + focalCell.c;
    const queue = cellIds.filter((id) => id !== focalId);
    const placeAt = (id: number, seg: Segment, focal: boolean) => {
      const cx = field.x + ((id % g) + 0.5) * cellW;
      const cy = field.y + (Math.floor(id / g) + 0.5) * cellH;
      const s = Math.min(cellW, cellH) * (focal ? 1.7 : 0.86 + rng() * 0.16);
      const kindRoll = rng();
      if (kindRoll < 0.45) {
        pushSemi(cx, cy, s * 0.5, Math.floor(rng() * 4) * (Math.PI / 2), seg.colorIndex, focal ? 0.05 : 0.26, 0.94);
        if (focal || rng() < 0.6) {
          pushSemi(cx, cy, s * 0.28, Math.floor(rng() * 4) * (Math.PI / 2), seg.colorIndex, 0.02, 0.94);
        }
      } else if (kindRoll < 0.75) {
        pushQuarter(cx, cy, s * 0.62, Math.floor(rng() * 4) * (Math.PI / 2), seg.colorIndex, focal ? 0.05 : 0.3, 0.92);
      } else {
        pushSemi(cx, cy, s * 0.5, rng() < 0.5 ? 0 : Math.PI, seg.colorIndex, 0.22, 0.92);
        pushSemi(cx + s * 0.5, cy, s * 0.5, rng() < 0.5 ? Math.PI : 0, seg.colorIndex, 0.22, 0.92);
      }
    };
    const topSeg = expanded.reduce((a, b) => (b.weight > a.weight ? b : a), expanded[0]).seg;
    placeAt(focalId, topSeg, true);
    expanded.forEach((e, i) => {
      if (i === 0 && e.seg === topSeg) return;
      const id = queue.shift();
      if (id === undefined) return;
      placeAt(id, e.seg, false);
    });
    while (queue.length > 0) {
      const id = queue.shift()!;
      const filler = segs[Math.floor(rng() * segs.length)];
      const cx = field.x + ((id % g) + 0.5) * cellW;
      const cy = field.y + (Math.floor(id / g) + 0.5) * cellH;
      const s = Math.min(cellW, cellH) * (0.5 + rng() * 0.2);
      pushQuarter(cx, cy, s * 0.6, Math.floor(rng() * 4) * (Math.PI / 2), filler.colorIndex, 0.52, 0.8);
    }
    for (let b = 0; b < 2; b++) {
      pushBand(
        field.x + field.w * (0.2 + rng() * 0.6),
        field.y + field.h * (0.2 + rng() * 0.6),
        Math.max(field.w, field.h) * (0.45 + rng() * 0.35),
        rng() * TAU,
        rng() * TAU + Math.PI * (0.6 + rng() * 0.5),
        Math.min(field.w, field.h) * (0.06 + rng() * 0.04),
        segs[b % segs.length].colorIndex,
        0.42,
        0.45,
      );
    }
  }

  return { shapes };
}

function clamp01t(v: number): number {
  return Math.max(0, Math.min(1, v * 1.15 - 0.08));
}

export function drawArcs(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as ArcsPlan;
  const { palette, params } = env;
  for (const s of plan.shapes) {
    const accent = accentAt(palette, s.colorIndex);
    const color = mixHex(accent, palette.bg, s.tint);
    ctx.save();
    ctx.translate(s.cx, s.cy);
    ctx.rotate(s.rot);
    ctx.fillStyle = withAlpha(color, s.alpha);
    ctx.strokeStyle = withAlpha(color, s.alpha);
    if (s.kind === 'semi') {
      ctx.beginPath();
      ctx.arc(0, 0, s.r, Math.PI, TAU);
      ctx.closePath();
      ctx.fill();
    } else if (s.kind === 'quarter') {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, s.r, -Math.PI / 2, 0);
      ctx.closePath();
      ctx.fill();
    } else if (s.kind === 'pier') {
      ctx.fillRect(s.x - s.cx, s.y - s.cy, s.w, s.h);
    } else if (s.kind === 'band') {
      ctx.rotate(-s.rot);
      ctx.lineWidth = Math.max(1, s.lw * params.ink);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, s.r, s.a0, s.a1);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export interface RoseLayer {
  kind: 'petals' | 'lances' | 'arcs' | 'lace' | 'dots' | 'scallop';
  r0: number;
  r1: number;
  count: number;
  colorIndex: number;
  tint: number;
  rot: number;
  jitter: number;
  gaps: boolean;
}

export interface RosePlan {
  cx: number;
  cy: number;
  R: number;
  symmetry: number;
  center: { r: number; colorIndex: number };
  layers: RoseLayer[];
  hairlines: number[];
  ticks: { a: number; r0: number; r1: number }[];
  dashedBoundary: boolean;
}

const ROSE_STYLES: RoseLayer['kind'][] = [
  'petals',
  'arcs',
  'lances',
  'lace',
  'dots',
  'scallop',
];

export function planRadialDay(data: PrintData, env: PlanEnv): RosePlan {
  const { field, rng, params } = env;
  const energy = clamp(data.scalar.energy, 0, 1);
  const variation = clamp(data.scalar.variation, 0, 1);
  const T = clamp01t(variation);
  const segs = data.segments.slice(0, 8);
  const cx = field.x + field.w / 2 + (rng() - 0.5) * field.w * 0.02;
  const cy = field.y + field.h / 2 + (rng() - 0.5) * field.h * 0.02;
  const R = Math.min(field.w, field.h) / 2 - 8;
  const symmetry = 5 + Math.floor(rng() * 5);

  if (segs.length === 0) {
    return {
      cx,
      cy,
      R,
      symmetry,
      center: { r: R * 0.05, colorIndex: 0 },
      layers: [],
      hairlines: [R * 0.95],
      ticks: [],
      dashedBoundary: true,
    };
  }

  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const ringSources: Segment[] =
    segs.length === 1
      ? [
          { ...segs[0], value: segs[0].value * 0.5 },
          { ...segs[0], value: segs[0].value * 0.3 },
          { ...segs[0], value: segs[0].value * 0.2 },
        ]
      : segs;

  const styleOffset = Math.floor(rng() * ROSE_STYLES.length);
  const layers: RoseLayer[] = [];
  const hairlines: number[] = [];
  const ticks: RosePlan['ticks'] = [];
  const inner = R * 0.15;
  const outer = R * 0.88;
  const shares = ringSources.map((s) => Math.max(0, s.value) / total);
  const bandTotal = shares.reduce((s, x) => s + x, 0) || 1;
  let r0 = inner;
  const singleAct = segs.length === 1;
  ringSources.forEach((seg, i) => {
    const thickness = Math.max(R * 0.05, (shares[i] / bandTotal) * (outer - inner));
    const r1 = Math.min(outer, r0 + thickness);
    const kind: RoseLayer['kind'] = singleAct
      ? (['petals', 'arcs', 'lace'] as const)[i % 3]
      : ROSE_STYLES[(styleOffset + i + Math.floor(rng() * 2)) % ROSE_STYLES.length];
    const count = symmetry * clamp(1 + Math.floor(Math.sqrt(seg.value) / 7), 1, 3);
    layers.push({
      kind,
      r0,
      r1,
      count,
      colorIndex: seg.colorIndex,
      tint: i % 2 === 0 ? 0.1 : 0.42,
      rot: i * 2.399963 + rng() * T * 0.4,
      jitter: T * 0.14,
      gaps: T > 0.5 && rng() < 0.5,
    });
    hairlines.push(r0);
    r0 = r1;
  });
  hairlines.push(R * 0.93);

  const tickCount = symmetry * 4;
  for (let k = 0; k < tickCount; k++) {
    ticks.push({
      a: (k / tickCount) * TAU + rng() * 0.05,
      r0: R * 0.9,
      r1: R * 0.955,
    });
  }

  layers.push({
    kind: 'lace',
    r0: R * 0.93,
    r1: R * 0.99,
    count: symmetry * 3,
    colorIndex: segs[segs.length - 1].colorIndex,
    tint: 0.15,
    rot: rng() * TAU,
    jitter: 0,
    gaps: false,
  });

  const centerIdx = segs.reduce((a, b) => (b.value > a.value ? b : a), segs[0]);
  return {
    cx,
    cy,
    R,
    symmetry,
    center: { r: R * 0.055 * (1 + 0.3 * energy), colorIndex: centerIdx.colorIndex },
    layers,
    hairlines,
    ticks,
    dashedBoundary: true,
  };
}

export function drawRadialDay(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as RosePlan;
  const { palette, params } = env;
  const { cx, cy, R } = plan;
  const polar = (a: number, r: number) => ({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });

  ctx.strokeStyle = withAlpha(palette.ink, 0.14);
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const r of plan.hairlines) {
    if (r >= R * 0.92) continue;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
  }

  for (const layer of plan.layers) {
    const accent = accentAt(palette, layer.colorIndex);
    const color = mixHex(accent, palette.bg, layer.tint);
    const slot = TAU / layer.count;
    const mid = (layer.r0 + layer.r1) / 2;
    const thick = layer.r1 - layer.r0;
    for (let k = 0; k < layer.count; k++) {
      const a = layer.rot + k * slot + layer.jitter * Math.sin(k * 12.9898);
      if (layer.kind === 'petals' || layer.kind === 'lances') {
        const hw = slot * (layer.kind === 'petals' ? 0.34 : 0.16);
        const b0 = polar(a - hw, layer.r0);
        const b1 = polar(a + hw, layer.r0);
        const tip = polar(a, layer.r1 * (layer.kind === 'petals' ? 1 : 1.02));
        const c0 = polar(a - hw * 0.5, (layer.r0 + layer.r1) * 0.53);
        const c1 = polar(a + hw * 0.5, (layer.r0 + layer.r1) * 0.53);
        ctx.fillStyle = withAlpha(color, 0.92);
        ctx.beginPath();
        ctx.moveTo(b0.x, b0.y);
        ctx.quadraticCurveTo(c0.x, c0.y, tip.x, tip.y);
        ctx.quadraticCurveTo(c1.x, c1.y, b1.x, b1.y);
        ctx.closePath();
        ctx.fill();
      } else if (layer.kind === 'arcs') {
        const span = slot * (layer.gaps ? 0.42 : 0.62);
        ctx.strokeStyle = withAlpha(color, 0.9);
        ctx.lineWidth = Math.max(2, thick * 0.55) * params.ink;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, mid, a, a + span);
        ctx.stroke();
      } else if (layer.kind === 'lace') {
        ctx.strokeStyle = withAlpha(color, 0.85);
        ctx.lineWidth = 1.2 * params.ink;
        const span = slot * 0.78;
        for (const rr of [layer.r0, layer.r1]) {
          ctx.beginPath();
          ctx.arc(cx, cy, rr, a, a + span);
          ctx.stroke();
        }
      } else if (layer.kind === 'dots') {
        const p = polar(a, mid);
        ctx.fillStyle = withAlpha(color, 0.9);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2, thick * 0.2), 0, TAU);
        ctx.fill();
      } else {
        const p = polar(a, mid);
        ctx.fillStyle = withAlpha(color, 0.88);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2.5, thick * 0.3), 0, TAU);
        ctx.fill();
      }
    }
  }

  ctx.strokeStyle = withAlpha(palette.ink, 0.4);
  ctx.lineWidth = 1.4 * params.ink;
  for (const t of plan.ticks) {
    const p0 = polar(t.a, t.r0);
    const p1 = polar(t.a, t.r1);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }

  const centerColor = accentAt(palette, plan.center.colorIndex);
  ctx.fillStyle = withAlpha(centerColor, 0.95);
  ctx.beginPath();
  ctx.arc(cx, cy, plan.center.r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = withAlpha(mixHex(centerColor, palette.bg, 0.3), 0.9);
  ctx.lineWidth = Math.max(1.5, plan.center.r * 0.28);
  ctx.beginPath();
  ctx.arc(cx, cy, plan.center.r * 1.8, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = withAlpha(centerColor, 0.55);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, plan.center.r * 2.6, 0, TAU);
  ctx.stroke();
}

export const DAY_GEOMETRY: StyleDef = {
  id: 'dayprint-geometry',
  label: 'Mosaic',
  blurb: 'A Bauhaus modular print — deliberate scaffold, focal hierarchy and controlled overlaps.',
  plan: planMosaic,
  draw: drawMosaic,
};

export const DAY_FLOW: StyleDef = {
  id: 'dayprint-flow',
  label: 'Arcs',
  blurb: 'Architectural interlocking arches, waves and curved bands filling the canvas.',
  plan: planArcs,
  draw: drawArcs,
};

export const DAY_ORBIT: StyleDef = {
  id: 'dayprint-orbit',
  label: 'Rosette',
  blurb: 'A large layered radial print — petal, arc and lace rings with fine contour detail.',
  plan: planRadialDay,
  draw: drawRadialDay,
};

export const DAY_RENDERERS: Record<string, StyleDef> = {
  geometry: DAY_GEOMETRY,
  flow: DAY_FLOW,
  orbit: DAY_ORBIT,
  fluid: FLUID,
  mosaic: MOSAIC,
  collage: COLLAGE,
  ink: INK,
};
