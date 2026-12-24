import { accentAt, mixHex, withAlpha } from '../palettes';
import { makeFbm } from '../noise';
import { clamp, clamp01 } from '../rng';
import { type DrawEnv, type PlanEnv, type StyleDef } from '../styles/common';
import type { PrintData } from '../types';

const TAU = Math.PI * 2;

export interface MosaicTile {
  pts: { x: number; y: number }[];
  p1: number;
  p2: number;
  m: number;
  varAmt: number;
  depth: number;
  shade: number;
  gloss: number;
  streak: number;
  boundary: boolean;
}

export interface MosaicPlanV2 {
  archetype: number;
  jitter: number;
  gap: number;
  clip: { x: number; y: number; w: number; h: number };
  focal: { x: number; y: number };
  tiles: MosaicTile[];
}

function clipHalfPlane(
  poly: { x: number; y: number }[],
  nx: number,
  ny: number,
  c: number,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const da = nx * a.x + ny * a.y - c;
    const db = nx * b.x + ny * b.y - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

function polyArea(poly: { x: number; y: number }[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

function insetConvex(poly: { x: number; y: number }[], gap: number): { x: number; y: number }[] {
  const n = poly.length;
  if (n < 3) return poly;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  const sign = area >= 0 ? 1 : -1;
  const lines: { px: number; py: number; dx: number; dy: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy * sign;
    const ny = dx * sign;
    lines.push({ px: a.x + nx * gap, py: a.y + ny * gap, dx, dy });
  }
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n];
    const l2 = lines[i];
    const det = l1.dx * l2.dy - l1.dy * l2.dx;
    if (Math.abs(det) < 1e-6) {
      out.push({ x: l2.px, y: l2.py });
      continue;
    }
    const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / det;
    out.push({ x: l1.px + l1.dx * t, y: l1.py + l1.dy * t });
  }
  const before = polyArea(poly);
  const after = polyArea(out);
  if (!(after > before * 0.1)) {
    const cx = poly.reduce((s, p) => s + p.x, 0) / n;
    const cy = poly.reduce((s, p) => s + p.y, 0) / n;
    return poly.map((p) => ({ x: cx + (p.x - cx) * 0.7, y: cy + (p.y - cy) * 0.7 }));
  }
  return out;
}

export function planMosaicV2(data: PrintData, env: PlanEnv): MosaicPlanV2 {
  const { field, rng, params } = env;
  const density = params.density;
  const energy = clamp01(data.scalar.energy);
  const variation = clamp01(data.scalar.variation);
  const T = clamp01(variation * 1.15 - 0.08);
  const F = 1 - T;
  const P = clamp01((energy - 0.72) * 3.5) * clamp01(1 - (T - 0.65) * 3);
  const segs = data.segments.slice(0, 8);
  const clip = { x: field.x, y: field.y, w: field.w, h: field.h };
  const gap = 1;

  const fieldSeed = Math.floor(rng() * 2 ** 31);
  const warp = makeFbm(fieldSeed, 4);
  const pot = makeFbm((fieldSeed ^ 0x5f3759df) >>> 0, 3);
  const flowNoise = makeFbm((fieldSeed ^ 0x27d4eb2f) >>> 0, 2);
  const archetype = Math.floor(rng() * 5);
  const baseAngle = rng() * TAU;

  const cols = clamp(Math.round((28 + energy * 5) * (0.84 + 0.16 * density)), 24, 36);
  const rows = Math.max(8, Math.round((cols * field.h) / field.w));
  const cw = field.w / cols;
  const ch = field.h / rows;
  const jitter = clamp(0.16 + T * 0.16, 0.12, 0.36);
  const center = { x: field.x + field.w / 2, y: field.y + field.h / 2 };

  if (segs.length === 0) {
    return { archetype, jitter, gap, clip, focal: center, tiles: [] };
  }

  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const shares = segs.map((s) => Math.max(0, s.value) / total);
  const cum = [0];
  for (const sh of shares) cum.push(cum[cum.length - 1] + sh);
  const last = cum[cum.length - 1] > 0 ? cum[cum.length - 1] : 1;

  const anchors: { u: number; v: number; w: number }[] = [];
  for (let i = 0; i < segs.length; i++) {
    let best = { u: 0.5, v: 0.5 };
    let bd = i === 0 ? 1 : -1;
    for (let c = 0; c < 10; c++) {
      const cand = { u: 0.1 + rng() * 0.8, v: 0.1 + rng() * 0.8 };
      let m = Infinity;
      for (const a of anchors) m = Math.min(m, Math.hypot(a.u - cand.u, a.v - cand.v) * (a.w + 0.3));
      if (m > bd) {
        bd = m;
        best = cand;
      }
    }
    anchors.push({ u: best.u, v: best.v, w: Math.sqrt(shares[i]) });
  }

  const idAt = (u: number, v: number): number => {
    const uu = clamp01(u);
    const vv = clamp01(v);
    switch (archetype) {
      case 0:
        return vv;
      case 1:
        return uu * 0.62 + vv * 0.53;
      case 2:
        return Math.atan2(vv - 0.5, uu - 0.5) / TAU + 0.5;
      case 3:
        return Math.hypot(uu - 0.5, vv - 0.5) * 1.35;
      default: {
        let bi = 0;
        let bd = Infinity;
        for (let i = 0; i < anchors.length; i++) {
          const d = Math.hypot(anchors[i].u - uu, anchors[i].v - vv) / (anchors[i].w + 0.25);
          if (d < bd) {
            bd = d;
            bi = i;
          }
        }
        return cum[bi] + shares[bi] * 0.5;
      }
    }
  };
  const bandOf = (t: number): { p1: number; frac: number } => {
    const tt = clamp(t / last, 0, 0.999);
    let i = 0;
    while (i < segs.length - 1 && tt > cum[i + 1] / last) i++;
    return { p1: i, frac: (tt - cum[i] / last) / Math.max(1e-6, (cum[i + 1] - cum[i]) / last) };
  };

  const octaves: { s: number; ax: number; ay: number; o1: number; o2: number; o3: number }[] = [];
  const pushOct = (s: number, a: number) =>
    octaves.push({
      s,
      ax: a,
      ay: a * (0.85 + rng() * 0.3),
      o1: rng() * 40,
      o2: rng() * 40,
      o3: rng() * 40,
    });
  pushOct(0.9 + rng() * 0.5, 0.14 + 0.1 * F + 0.05 * energy);
  if (T > 0.25 || energy > 0.7) pushOct(2.6 + rng() * 1.4, 0.055 + 0.06 * T + 0.02 * energy);
  if (T > 0.45) pushOct(6 + rng() * 3, 0.02 + 0.03 * T);
  const swirl = (pot(3.3, 7.7) - 0.5) * TAU * (0.5 + energy);
  const cs = Math.cos(swirl);
  const sn = Math.sin(swirl);
  const D = (u: number, v: number): { dx: number; dy: number } => {
    let dx = 0;
    let dy = 0;
    for (const o of octaves) {
      const ox = (warp(u * o.s + o.o1, v * o.s + o.o2) - 0.5) * 2 * o.ax;
      const oy = (warp(u * o.s + o.o3, v * o.s + o.o1 + 17.3) - 0.5) * 2 * o.ay;
      dx += ox * cs - oy * sn;
      dy += ox * sn + oy * cs;
    }
    return { dx, dy };
  };

  const blend = 0.014 + P * 0.016 + T * 0.006;
  const single = segs.length <= 2;
  const OFFS: [number, number][] = [
    [0, 0],
    [blend, 0],
    [-blend, 0],
    [0, blend],
    [0, -blend],
  ];
  const fieldAt = (x: number, y: number): { p1: number; p2: number; m: number; u: number; v: number } => {
    const u = clamp01((x - field.x) / field.w);
    const v = clamp01((y - field.y) / field.h);
    const d = D(u, v);
    const wu = u + d.dx;
    const wv = v + d.dy;
    const weights = new Map<number, number>();
    let fracMid = 0.5;
    for (const [ou, ov] of OFFS) {
      const b = bandOf(idAt(wu + ou, wv + ov));
      fracMid = b.frac;
      weights.set(b.p1, (weights.get(b.p1) ?? 0) + 1);
    }
    let p1 = 0;
    let p2 = 0;
    let w1 = 0;
    let w2 = 0;
    for (const [idx, w] of weights) {
      if (w > w1) {
        p2 = p1;
        w2 = w1;
        p1 = idx;
        w1 = w;
      } else if (w > w2) {
        p2 = idx;
        w2 = w;
      }
    }
    let m = w1 + w2 > 0 ? w2 / (w1 + w2) : 0;
    if (single) {
      p2 = (p1 + 1) % 5;
      m = clamp01(0.18 + 0.32 * Math.sin(fracMid * Math.PI) + 0.25 * (pot(u * 3.1 + 4.4, v * 3.1 + 8.2) - 0.3));
    }
    return { p1, p2, m, u, v };
  };

  let domIdx = 0;
  for (let i = 1; i < segs.length; i++) if (segs[i].value > segs[domIdx].value) domIdx = i;
  let fx = 0;
  let fy = 0;
  let fn = 0;
  for (let gy = 0; gy < 14; gy++) {
    for (let gx = 0; gx < 18; gx++) {
      const x = field.x + ((gx + 0.5) / 18) * field.w;
      const y = field.y + ((gy + 0.5) / 14) * field.h;
      if (fieldAt(x, y).p1 === domIdx) {
        fx += x;
        fy += y;
        fn++;
      }
    }
  }
  const focal = {
    x: clamp(
      (fn > 0 ? fx / fn : center.x) * 0.7 + center.x * 0.3,
      field.x + field.w * 0.2,
      field.x + field.w * 0.8,
    ),
    y: clamp(
      (fn > 0 ? fy / fn : center.y) * 0.7 + center.y * 0.3,
      field.y + field.h * 0.2,
      field.y + field.h * 0.8,
    ),
  };

  const diag = Math.hypot(field.w, field.h);
  const sigma = diag * (0.26 + 0.06 * F);
  const swirlDir = rng() < 0.5 ? 1 : -1;
  const flowAngle = (x: number, y: number): number => {
    const u = (x - field.x) / field.w;
    const v = (y - field.y) / field.h;
    const dx = x - focal.x;
    const dy = y - focal.y;
    const d = Math.hypot(dx, dy);
    const sw = Math.exp(-(d * d) / (2 * sigma * sigma)) * 0.92;
    const n = (flowNoise(u * 1.25 + 7.3, v * 1.25 + 3.9) - 0.5) * 2;
    const base = baseAngle + n * (1.0 + 0.5 * T);
    const tang = Math.atan2(dy, dx) + (Math.PI / 2) * swirlDir;
    const vx = Math.cos(base) * (1 - sw) + Math.cos(tang) * sw;
    const vy = Math.sin(base) * (1 - sw) + Math.sin(tang) * sw;
    return Math.atan2(vy, vx);
  };

  interface BasePt {
    x: number;
    y: number;
  }
  const basePts: BasePt[] = [];
  const stepLen = Math.min(cw, ch) * 0.085;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let x = field.x + (c + 0.5 + (rng() - 0.5) * jitter) * cw;
      let y = field.y + (r + 0.5 + (rng() - 0.5) * jitter) * ch;
      for (let s = 0; s < 6; s++) {
        const a = flowAngle(x, y);
        const speed = 0.65 + 0.7 * flowNoise(x * 0.004 + 2.2, y * 0.004 + 9.1);
        const nx = x + Math.cos(a) * stepLen * speed;
        const ny = y + Math.sin(a) * stepLen * speed;
        if (nx < field.x + 2 || nx > field.x + field.w - 2 || ny < field.y + 2 || ny > field.y + field.h - 2) {
          break;
        }
        x = nx;
        y = ny;
      }
      basePts.push({ x, y });
    }
  }

  const p1grid = basePts.map((p) => fieldAt(p.x, p.y).p1);
  const boundaryFlag: boolean[] = new Array(basePts.length).fill(false);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      let b = false;
      if (c + 1 < cols && p1grid[i + 1] !== p1grid[i]) b = true;
      if (c - 1 >= 0 && p1grid[i - 1] !== p1grid[i]) b = true;
      if (r + 1 < rows && p1grid[i + cols] !== p1grid[i]) b = true;
      if (r - 1 >= 0 && p1grid[i - cols] !== p1grid[i]) b = true;
      if (!b && single) {
        const u = clamp01((basePts[i].x - field.x) / field.w);
        const v = clamp01((basePts[i].y - field.y) / field.h);
        if (Math.abs(pot(u * 6.5 + 3.1, v * 6.5 + 8.8) - 0.5) < 0.055) b = true;
      }
      boundaryFlag[i] = b;
    }
  }

  interface TilePt {
    x: number;
    y: number;
    boundary: boolean;
  }
  const all: TilePt[] = basePts.map((p, i) => ({ x: p.x, y: p.y, boundary: boundaryFlag[i] }));
  const MAX_POINTS = 1200;
  for (let i = 0; i < basePts.length && all.length + 1 < MAX_POINTS; i++) {
    if (!boundaryFlag[i]) continue;
    const a = flowAngle(basePts[i].x, basePts[i].y);
    for (let k = 0; k < 2 && all.length < MAX_POINTS; k++) {
      const side = k === 0 ? -1 : 1;
      const off = (0.3 + rng() * 0.12) * cw * side;
      all.push({
        x: clamp(
          basePts[i].x + Math.cos(a) * off + (rng() - 0.5) * cw * 0.12,
          field.x + 2,
          field.x + field.w - 2,
        ),
        y: clamp(
          basePts[i].y + Math.sin(a) * off + (rng() - 0.5) * ch * 0.12,
          field.y + 2,
          field.y + field.h - 2,
        ),
        boundary: true,
      });
    }
  }

  const bucket = Math.max(cw, ch) * 1.6;
  const hash = new Map<string, number[]>();
  all.forEach((p, i) => {
    const key = `${Math.floor(p.x / bucket)},${Math.floor(p.y / bucket)}`;
    const arr = hash.get(key);
    if (arr) arr.push(i);
    else hash.set(key, [i]);
  });

  const tiles: MosaicTile[] = [];
  const fSigma = diag * 0.17;
  for (let i = 0; i < all.length; i++) {
    const pi = all[i];
    let poly: BasePt[] = [
      { x: field.x, y: field.y },
      { x: field.x + field.w, y: field.y },
      { x: field.x + field.w, y: field.y + field.h },
      { x: field.x, y: field.y + field.h },
    ];
    const bx = Math.floor(pi.x / bucket);
    const by = Math.floor(pi.y / bucket);
    for (let gy = by - 2; gy <= by + 2 && poly.length >= 3; gy++) {
      for (let gx = bx - 2; gx <= bx + 2 && poly.length >= 3; gx++) {
        const cell = hash.get(`${gx},${gy}`);
        if (!cell) continue;
        for (const j of cell) {
          if (j === i) continue;
          const pj = all[j];
          const nx = pj.x - pi.x;
          const ny = pj.y - pi.y;
          const k = (pj.x * pj.x + pj.y * pj.y - pi.x * pi.x - pi.y * pi.y) / 2;
          poly = clipHalfPlane(poly, nx, ny, k);
          if (poly.length < 3) break;
        }
      }
    }
    if (poly.length < 3) continue;
    const rawArea = polyArea(poly);
    if (rawArea < cw * ch * 0.004) continue;
    const tileGap = clamp(0.06 * Math.sqrt(rawArea), 0.9, 1.9);

    const f = fieldAt(pi.x, pi.y);
    const dx = pi.x - focal.x;
    const dy = pi.y - focal.y;
    const d = Math.hypot(dx, dy);
    const focalW = Math.exp(-(d * d) / (2 * fSigma * fSigma));
    const u = f.u;
    const v = f.v;
    let p1 = f.p1;
    let p2 = f.p2;
    let m = f.m;
    const accNoise = pot(u * 5.3 + 6.6, v * 5.3 + 1.2);
    if (accNoise > 0.68 - 0.22 * focalW) {
      p2 = (p1 + 2) % 5;
      m = clamp01(0.55 + 0.35 * focalW + 0.2 * (accNoise - 0.5));
    }
    const varAmt = (pot(u * 4.3 + 1.7, v * 4.3 + 6.1) - 0.5) * 2;
    let depth = clamp01((pot(u * 7.1 + 9.3, v * 7.1 + 2.9) - 0.42) * 1.8);
    if (pi.boundary) depth = Math.max(depth, 0.62 + 0.25 * pot(u * 9 + 1.1, v * 9 + 4.4));
    const shade = clamp01(pot(u * 9.7 + 3.3, v * 9.7 + 5.5));
    const gloss = clamp01(pot(u * 8.3 + 4.1, v * 8.3 + 7.7) * 0.85 + focalW * 0.45 - 0.4);
    const streak = pot(u * 11.3 + 2.6, v * 11.3 + 9.9);

    tiles.push({
      pts: insetConvex(poly, tileGap),
      p1,
      p2,
      m,
      varAmt,
      depth,
      shade,
      gloss,
      streak,
      boundary: pi.boundary,
    });
  }

  return { archetype, jitter, gap, clip, focal, tiles };
}

export function drawMosaicV2(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as MosaicPlanV2;
  const { palette, midnight } = env;
  const dark = palette.dark || midnight;

  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.clip();

  const grout = mixHex(palette.bg, palette.ink, dark ? 0.14 : 0.26);
  ctx.fillStyle = grout;
  ctx.fillRect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);

  const shadow = withAlpha('#000000', dark ? 0.5 : 0.3);
  for (const t of plan.tiles) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of t.pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const w = maxX - minX;
    const h = maxY - minY;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    ctx.save();
    ctx.translate(0.7, 0.9);
    ctx.fillStyle = shadow;
    ctx.beginPath();
    t.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    let col = mixHex(accentAt(palette, t.p1), accentAt(palette, t.p2), t.m * 0.6);
    if (t.depth > 0.04) {
      col = mixHex(col, accentAt(palette, (t.p1 + 2) % 5), Math.min(0.55, t.depth * 0.55));
    }
    if (t.varAmt > 0) col = mixHex(col, palette.bg, t.varAmt * 0.16);
    else col = mixHex(col, palette.ink, -t.varAmt * 0.11);

    ctx.fillStyle = col;
    ctx.beginPath();
    t.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();

    const grad = ctx.createLinearGradient(minX, minY, maxX, maxY);
    grad.addColorStop(0, `rgba(255, 255, 255, ${(0.15 * (0.6 + 0.4 * t.shade)).toFixed(3)})`);
    grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.02)');
    grad.addColorStop(0.56, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.2)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    t.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();

    if (t.streak > 0.58) {
      ctx.save();
      ctx.beginPath();
      t.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.clip();
      const ang = Math.atan2(h, w) + (t.shade - 0.5) * 0.7;
      const ox = Math.cos(ang) * w * 0.42;
      const oy = Math.sin(ang) * h * 0.42;
      ctx.strokeStyle = `rgba(0, 0, 0, ${(0.045 + (t.streak - 0.58) * 0.12).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.5, Math.min(w, h) * 0.07);
      ctx.beginPath();
      ctx.moveTo(cx - ox, cy - oy);
      ctx.lineTo(cx + ox, cy + oy);
      ctx.stroke();
      ctx.restore();
    }

    if (t.gloss > 0.3) {
      const ang = Math.atan2(h, w) - 0.45;
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.08 + 0.24 * t.gloss).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx - w * 0.16, cy - h * 0.16, w * 0.26, h * 0.11, ang, 0, TAU);
      ctx.fill();
    }
  }

  ctx.restore();
}

export const MOSAIC: StyleDef = {
  id: 'dayprint-mosaic',
  label: 'Mosaic',
  blurb: 'Hand-set tesserae — a flowing pigment field built from irregular glass fragments with grout, bevel and shadow.',
  plan: planMosaicV2,
  draw: drawMosaicV2,
};
