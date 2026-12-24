import { accentAt, mixHex } from '../palettes';
import { makeFbm } from '../noise';
import { clamp, clamp01 } from '../rng';
import { type DrawEnv, type PlanEnv, type StyleDef } from '../styles/common';
import type { PrintData } from '../types';

const TAU = Math.PI * 2;

export interface FluidCell {
  p1: number;
  p2: number;
  m: number;
  a: number;
  v: number;
}

export interface FluidPlan {
  archetype: number;
  blend: number;
  nx: number;
  ny: number;
  clip: { x: number; y: number; w: number; h: number };
  cells: FluidCell[];
}

export function planFluid(data: PrintData, env: PlanEnv): FluidPlan {
  const { field, rng, params } = env;
  const density = params.density;
  const energy = clamp01(data.scalar.energy);
  const variation = clamp01(data.scalar.variation);
  const T = clamp01(variation * 1.15 - 0.08);
  const F = 1 - T;
  const P = clamp01((energy - 0.72) * 3.5) * clamp01(1 - (T - 0.65) * 3);
  const segs = data.segments.slice(0, 8);
  const clip = { x: field.x, y: field.y, w: field.w, h: field.h };

  const fieldSeed = Math.floor(rng() * 2 ** 31);
  const warpNoise = makeFbm(fieldSeed, 4);
  const potNoise = makeFbm((fieldSeed ^ 0x5f3759df) >>> 0, 3);
  const archetype = Math.floor(rng() * 5);

  const long = Math.max(field.w, field.h);
  const target = Math.round(clamp(150 + 70 * density, 140, 240));
  const nx = Math.max(24, Math.round((field.w / long) * target));
  const ny = Math.max(24, Math.round((field.h / long) * target));

  if (segs.length === 0) {
    return {
      archetype,
      blend: 0,
      nx,
      ny,
      clip,
      cells: Array.from({ length: nx * ny }, () => ({ p1: 0, p2: 1, m: 0, a: 0, v: 0 })),
    };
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
      for (const a of anchors) {
        m = Math.min(m, Math.hypot(a.u - cand.u, a.v - cand.v) * (a.w + 0.3));
      }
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
  pushOct(0.9 + rng() * 0.5, 0.14 + 0.1 * F + 0.06 * energy);
  if (T > 0.25 || energy > 0.7) pushOct(2.8 + rng() * 1.6, 0.06 + 0.08 * T + 0.03 * energy);
  if (T > 0.45) pushOct(7 + rng() * 4, 0.022 + 0.035 * T);
  const swirl = (potNoise(3.3, 7.7) - 0.5) * TAU * (0.5 + energy);
  const cs = Math.cos(swirl);
  const sn = Math.sin(swirl);

  const D = (u: number, v: number): { dx: number; dy: number } => {
    let dx = 0;
    let dy = 0;
    for (const o of octaves) {
      const ox = (warpNoise(u * o.s + o.o1, v * o.s + o.o2) - 0.5) * 2 * o.ax;
      const oy = (warpNoise(u * o.s + o.o3, v * o.s + o.o1 + 17.3) - 0.5) * 2 * o.ay;
      dx += ox * cs - oy * sn;
      dy += ox * sn + oy * cs;
    }
    return { dx, dy };
  };

  const blend = 0.012 + P * 0.016 + T * 0.006;
  const cells: FluidCell[] = [];
  const eps = 0.004;
  const single = segs.length <= 2;

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const u = (i + 0.5) / nx;
      const v = (j + 0.5) / ny;
      const d0 = D(u, v);
      const wu = u + d0.dx;
      const wv = v + d0.dy;

      const weights = new Map<number, number>();
      const offs: [number, number][] = [
        [0, 0],
        [blend, 0],
        [-blend, 0],
        [0, blend],
        [0, -blend],
      ];
      let fracMid = 0.5;
      for (const [ou, ov] of offs) {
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
        m = clamp01(Math.sin(fracMid * Math.PI) * 0.38);
      }

      const dA = D(u + eps, v);
      const dB = D(u, v + eps);
      const jxx = 1 + (dA.dx - d0.dx) / eps;
      const jxy = (dA.dy - d0.dy) / eps;
      const jyx = (dB.dx - d0.dx) / eps;
      const jyy = 1 + (dB.dy - d0.dy) / eps;
      const det = jxx * jyy - jxy * jyx;
      const v0 = clamp01((1 - det) * 2.2);

      const share = shares[p1] ?? shares[0];
      const cov = 0.55 + 0.45 * clamp01((potNoise(u * 1.3 + 21.7, v * 1.3 + 11.3) - 0.2) / 0.6);
      const a = clamp01((0.46 + 0.34 * Math.sqrt(share) + 0.22 * v0) * cov);
      cells.push({ p1, p2, m, a, v: v0 });
    }
  }

  return { archetype, blend, nx, ny, clip, cells };
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const num = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function drawFluid(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as FluidPlan;
  const { palette, midnight } = env;
  const dark = palette.dark || midnight;

  const off = document.createElement('canvas');
  off.width = plan.nx;
  off.height = plan.ny;
  const octx = off.getContext('2d');
  if (!octx) return;
  const img = octx.createImageData(plan.nx, plan.ny);
  const data = img.data as unknown as Uint8ClampedArray;
  for (let k = 0; k < plan.cells.length; k++) {
    const c = plan.cells[k];
    const a = Math.min(1, c.a * (dark ? 1.2 : 1));
    if (a <= 0.004) {
      data[k * 4 + 3] = 0;
      continue;
    }
    let col = mixHex(accentAt(palette, c.p1), accentAt(palette, c.p2), c.m);
    if (c.v > 0.05) {
      col = mixHex(col, accentAt(palette, (c.p1 + 2) % 5), Math.min(0.8, c.v * 0.85));
    }
    const [r, g, b] = parseHex(col);
    data[k * 4] = r;
    data[k * 4 + 1] = g;
    data[k * 4 + 2] = b;
    data[k * 4 + 3] = Math.round(a * 255);
  }
  octx.putImageData(img, 0, 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.clip();
  ctx.globalCompositeOperation = dark ? 'screen' : 'source-over';
  const anyCtx = ctx as CanvasRenderingContext2D & { imageSmoothingEnabled?: boolean };
  if (anyCtx.imageSmoothingEnabled !== undefined) anyCtx.imageSmoothingEnabled = true;
  ctx.drawImage(off, plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

export const FLUID: StyleDef = {
  id: 'dayprint-fluid',
  label: 'Fluid',
  blurb: 'Domain-warped poured pigment — pools, folds and marbled veins in one flowing field.',
  plan: planFluid,
  draw: drawFluid,
};
