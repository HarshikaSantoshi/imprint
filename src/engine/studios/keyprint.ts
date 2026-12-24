import { accentAt, withAlpha } from '../palettes';
import { makeFbm } from '../noise';
import { clamp, clamp01, hashString, mulberry32 } from '../rng';
import { sampleSeries, type DrawEnv, type PlanEnv, type StyleDef } from '../styles/common';
import type { PrintData } from '../types';

const TAU = Math.PI * 2;

export interface RidgeRun {
  pts: { x: number; y: number }[];
}

export interface KeyRidge {
  runs: RidgeRun[];
  closed: boolean;
  colorIndex: number;
  alpha: number;
  width: number;
}

export interface KeyCorrectionMark {
  x: number;
  y: number;
  rot: number;
  size: number;
  colorIndex: number;
  weight: number;
}

export interface KeyPauseMark {
  x: number;
  y: number;
  r: number;
  colorIndex: number;
}

export interface KeyRidgePlan {
  clip: { x: number; y: number; w: number; h: number };
  core: { x: number; y: number };
  rx: number;
  ry: number;
  spacing: number;
  ridgeCount: number;
  ridges: KeyRidge[];
  corrections: KeyCorrectionMark[];
  pauses: KeyPauseMark[];
}

function sampleSpeed(data: PrintData, t: number): number {
  const vec = data.vectors.find((v) => v.id === 'speed') ?? data.vectors[0];
  if (!vec || vec.series.length === 0) return clamp01(data.scalar.energy);
  return clamp01(sampleSeries(vec.series, t));
}

export function planKeyRidges(data: PrintData, env: PlanEnv): KeyRidgePlan {
  const { field, params } = env;
  const clip = { x: field.x, y: field.y, w: field.w, h: field.h };
  const stableSeed = hashString(`keyprint-ridges|${params.variation}`);
  const rng = mulberry32(stableSeed);
  const fbm = makeFbm((stableSeed ^ 0x51ed270b) >>> 0, 3);

  const speedVec = data.vectors.find((v) => v.id === 'speed') ?? data.vectors[0];
  const speedMean = speedVec && speedVec.series.length
    ? speedVec.series.reduce((s, v) => s + clamp01(v), 0) / speedVec.series.length
    : clamp01(data.scalar.energy);
  const variation = clamp01(data.scalar.variation);
  const densityFactor = 0.85 + 0.3 * params.density;

  const core = {
    x: field.x + field.w * (0.5 + (rng() - 0.5) * 0.07),
    y: field.y + field.h * (0.5 + (rng() - 0.5) * 0.07),
  };
  const rx = field.w * 0.385;
  const ry = field.h * 0.385;
  const outer = Math.min(rx, ry) * 0.97;
  const inner = outer * 0.14;
  const targetSpacing = ((outer - inner) * (0.021 + 0.02 * (1 - speedMean))) / densityFactor;
  const spacing = Math.max(4.5, targetSpacing);
  const ridgeCount = clamp(Math.floor((outer - inner) / spacing), 16, 52);
  const actualSpacing = (outer - inner) / Math.max(1, ridgeCount);

  const warpAmp = 0.09 + 0.09 * variation + 0.03 * rng();
  const ph1 = rng() * TAU;
  const ph2 = rng() * TAU;
  const ph3 = rng() * TAU;
  const baseRot = (rng() - 0.5) * 0.45;
  const cr = Math.cos(baseRot);
  const sr = Math.sin(baseRot);

  const pauses = data.marks
    .filter((m) => m.kind === 'pause')
    .slice(0, 10)
    .map((m) => ({
      angle: -Math.PI / 2 + clamp01(m.position) * TAU,
      weight: clamp01(m.weight),
    }));
  const correctionsRaw = data.marks
    .filter((m) => m.kind === 'correction')
    .slice(0, 12);

  const corrections: KeyCorrectionMark[] = correctionsRaw.map((m, ci) => {
    const angle = -Math.PI / 2 + clamp01(m.position) * TAU;
    const rFrac = 0.28 + 0.46 * (((ci + 1) * 0.6180339887) % 1);
    const ex = Math.cos(angle) * rx * rFrac;
    const ey = Math.sin(angle) * ry * rFrac;
    return {
      x: core.x + ex * cr - ey * sr,
      y: core.y + ex * sr + ey * cr,
      rot: angle + Math.PI / 2 + baseRot,
      size: (12 + 16 * clamp01(m.weight)) * (0.85 + 0.2 * params.density),
      colorIndex: ci % 2 === 0 ? 1 : 3,
      weight: clamp01(m.weight),
    };
  });

  const samples = 176;
  const ridges: KeyRidge[] = [];
  const minR = Math.min(rx, ry);
  const corrSigma = minR * 0.19;
  const pauseMarks: KeyPauseMark[] = [];

  for (let k = 0; k < ridgeCount; k++) {
    const v = (k + 0.7) / (ridgeCount + 0.4);
    const baseR = inner + (outer - inner) * v;
    const runs: RidgeRun[] = [];
    let current: { x: number; y: number }[] = [];
    let gapCount = 0;
    for (let j = 0; j < samples; j++) {
      const th = (j / samples) * TAU;
      let inGap = false;
      for (const p of pauses) {
        let d = Math.abs(th - p.angle);
        if (d > Math.PI) d = TAU - d;
        if (d < 0.032 + 0.085 * p.weight) {
          inGap = true;
          break;
        }
      }
      if (inGap) {
        gapCount++;
        if (current.length >= 2) runs.push({ pts: current });
        current = [];
        continue;
      }
      const u = ((th + Math.PI) / TAU) % 1;
      const speedAt = sampleSpeed(data, u);
      const rhythmMod = 1 + 0.26 * (0.5 - speedAt) * Math.sin(Math.PI * v);
      const ang = th + baseRot;
      const nx = Math.cos(th) * 1.55 + 3.1;
      const ny = Math.sin(th) * 1.55 + v * 2.2 + 7.7;
      const n1 = (fbm(nx, ny) - 0.5) * 2;
      const n2 = (fbm(nx * 1.8 + 11.3, ny * 1.8 + 4.1) - 0.5) * 2;
      const radial =
        1 +
        warpAmp * 0.62 * Math.sin(2 * ang + ph1 + v * 0.7) +
        warpAmp * 0.42 * Math.sin(3 * ang + ph2 - v * 1.1) +
        warpAmp * 0.5 * n1 +
        warpAmp * 0.18 * n2;
      const r = baseR * Math.max(0.55, radial) * rhythmMod;
      let x = core.x + Math.cos(ang) * r * (rx / outer);
      let y = core.y + Math.sin(ang) * r * (ry / outer);

      for (const c of corrections) {
        const dx = x - c.x;
        const dy = y - c.y;
        const d = Math.hypot(dx, dy);
        if (d < corrSigma * 3 && d > 0.001) {
          const force = Math.exp(-(d * d) / (2 * corrSigma * corrSigma)) * minR * 0.055 * (0.6 + c.weight);
          x += (dx / d) * force;
          y += (dy / d) * force;
        }
      }
      x = clamp(x, field.x - 2, field.x + field.w + 2);
      y = clamp(y, field.y - 2, field.y + field.h + 2);
      current.push({ x, y });
    }
    if (current.length >= 2) runs.push({ pts: current });
    const closed = gapCount === 0 && runs.length === 1;
    if (closed && runs[0].pts.length >= 2) {
      const p0 = runs[0].pts[0];
      runs[0].pts.push({ x: p0.x, y: p0.y });
    }
    if (runs.length === 0) continue;
    const isAccent = k % 9 === 4;
    ridges.push({
      runs,
      closed,
      colorIndex: isAccent ? 0 : -1,
      alpha: isAccent ? 0.62 : 0.74 + 0.16 * ((k * 37) % 5) / 4,
      width: (1.9 + 0.55 * (k % 3)) * params.ink * (0.85 + 0.2 * params.density),
    });
  }

  pauses.forEach((p, pi) => {
    const rFrac = 0.36 + 0.28 * (((pi + 1) * 0.6180339887) % 1);
    const ex = Math.cos(p.angle) * rx * rFrac;
    const ey = Math.sin(p.angle) * ry * rFrac;
    pauseMarks.push({
      x: core.x + ex * cr - ey * sr,
      y: core.y + ex * sr + ey * cr,
      r: 4.5 + 4 * p.weight,
      colorIndex: 2,
    });
  });

  return {
    clip,
    core,
    rx,
    ry,
    spacing: actualSpacing,
    ridgeCount: ridges.length,
    ridges,
    corrections,
    pauses: pauseMarks,
  };
}

export function drawKeyRidges(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as KeyRidgePlan;
  const { palette, params } = env;

  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const ridge of plan.ridges) {
    const color = ridge.colorIndex < 0 ? palette.ink : accentAt(palette, ridge.colorIndex);
    ctx.strokeStyle = withAlpha(color, ridge.alpha);
    ctx.lineWidth = ridge.width;
    for (const run of ridge.runs) {
      if (run.pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(run.pts[0].x, run.pts[0].y);
      for (let i = 1; i < run.pts.length; i++) ctx.lineTo(run.pts[i].x, run.pts[i].y);
      if (ridge.closed) ctx.closePath();
      ctx.stroke();
    }
  }

  for (const p of plan.pauses) {
    ctx.strokeStyle = withAlpha(accentAt(palette, p.colorIndex), 0.55);
    ctx.lineWidth = 1.6 * params.ink;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, TAU);
    ctx.stroke();
  }

  for (const c of plan.corrections) {
    const color = accentAt(palette, c.colorIndex);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.strokeStyle = withAlpha(color, 0.96);
    ctx.lineWidth = 3.5 * params.ink;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-c.size, 0);
    ctx.lineTo(c.size, 0);
    ctx.stroke();
    ctx.lineWidth = 2.3 * params.ink;
    ctx.beginPath();
    ctx.moveTo(-c.size * 0.35, -c.size * 0.4);
    ctx.lineTo(c.size * 0.35, c.size * 0.4);
    ctx.stroke();
    ctx.fillStyle = withAlpha(color, 0.92);
    ctx.beginPath();
    ctx.arc(0, 0, c.size * 0.26, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

export const KEY_RIDGES: StyleDef = {
  id: 'keyprint-ridges',
  label: 'Ridges',
  blurb: 'Fingerprint-like ink contours — nested warped ridges spaced by your rhythm, parted by pauses and marked by corrections.',
  plan: planKeyRidges,
  draw: drawKeyRidges,
};
