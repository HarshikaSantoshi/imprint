import { accentAt, mixHex, withAlpha } from '../palettes';
import { makeFbm } from '../noise';
import { clamp, clamp01 } from '../rng';
import { sampleSeries, type DrawEnv, type PlanEnv, type StyleDef } from '../styles/common';
import type { PrintData } from '../types';

const TAU = Math.PI * 2;

export interface InkStrand {
  band: number;
  colorIndex: number;
  p2: number;
  m: number;
  pts: { x: number; y: number }[];
  widths: number[];
  alpha: number;
  haloAlpha: number;
}

export interface OnsetSplash {
  x: number;
  y: number;
  rot: number;
  len: number;
  curve: number;
  width: number;
  colorIndex: number;
  alpha: number;
}

export interface SoundStrandPlan {
  clip: { x: number; y: number; w: number; h: number };
  flowAngle: number;
  energyMean: number;
  strands: InkStrand[];
  splashes: OnsetSplash[];
}

function fallbackBands(data: PrintData, energy: number[], points: number): number[][] {
  const shares = [0.25, 0.25, 0.25, 0.25];
  data.segments.slice(0, 4).forEach((s, i) => {
    shares[i] = Math.max(0.01, s.value);
  });
  const sum = shares.reduce((a, b) => a + b, 0) || 1;
  return [0, 1, 2, 3].map((b) => {
    const w = shares[b] / sum;
    return Array.from({ length: points }, (_, i) => {
      const e = energy.length ? sampleSeries(energy, i / Math.max(1, points - 1)) : 0.5;
      return clamp01(e * (0.45 + 1.2 * w));
    });
  });
}

export function planSoundStrands(data: PrintData, env: PlanEnv): SoundStrandPlan {
  const { field, rng, params } = env;
  const density = params.density;
  const clip = { x: field.x, y: field.y, w: field.w, h: field.h };
  const energyVec = data.vectors.find((v) => v.id === 'energy') ?? data.vectors[0];
  const energy = energyVec?.series ?? [];
  const points = Math.max(32, energy.length || 128);
  const bands = data.bandSeries && data.bandSeries.length >= 4
    ? data.bandSeries.slice(0, 4).map((b) => (b.length ? b : new Array(points).fill(0.5)))
    : fallbackBands(data, energy, points);
  const energyMean = energy.length
    ? energy.reduce((s, v) => s + clamp01(v), 0) / energy.length
    : clamp01(data.scalar.energy);
  const variation = clamp01(data.scalar.variation);
  const shareVals = [0, 1, 2, 3].map((b) => {
    const seg = data.segments[b];
    return seg ? Math.max(0.02, seg.value) : 0.1;
  });
  const shareSum = shareVals.reduce((a, b) => a + b, 0);
  const shares = shareVals.map((v) => v / shareSum);

  const count = clamp(Math.round((26 + energyMean * 14) * (0.86 + 0.3 * density)), 18, 56);
  const bandCounts = [1, 1, 1, 1];
  const remaining = Math.max(0, count - 4);
  const rawQuota = shares.map((s) => remaining * s);
  const floors = rawQuota.map((q) => Math.floor(q));
  let left = remaining - floors.reduce((a, b) => a + b, 0);
  const fracOrder = [0, 1, 2, 3].sort((a, b) => (rawQuota[b] - floors[b]) - (rawQuota[a] - floors[a]));
  for (let b = 0; b < 4; b++) bandCounts[b] += floors[b];
  for (let k = 0; k < left; k++) bandCounts[fracOrder[k % 4]] += 1;
  const bandBag: number[] = [];
  for (let b = 0; b < 4; b++) {
    for (let k = 0; k < bandCounts[b]; k++) bandBag.push(b);
  }
  while (bandBag.length < count) bandBag.push(bandBag.length % 4);
  while (bandBag.length > count) bandBag.pop();
  for (let i = bandBag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bandBag[i], bandBag[j]] = [bandBag[j], bandBag[i]];
  }

  const flowAngle = (rng() - 0.5) * 0.16;
  const cosA = Math.cos(flowAngle);
  const sinA = Math.sin(flowAngle);
  const fbmSeed = Math.floor(rng() * 2 ** 31);
  const fbm = makeFbm(fbmSeed, 3);
  const onsets = data.marks
    .filter((m) => m.kind === 'onset' || m.kind === 'beat')
    .slice(0, 28)
    .map((m) => ({ pos: clamp01(m.position), weight: clamp01(m.weight) }));

  const baseWidth = (1.15 + 2.3 * energyMean) * params.ink * (0.8 + 0.3 * density);
  const strandPts = 76;
  const strands: InkStrand[] = [];
  const yCache: number[][] = [];

  bandBag.forEach((band, i) => {
    const lane = count > 1 ? i / (count - 1) : 0.5;
    const baseY =
      field.y + field.h * (0.08 + 0.84 * lane) +
      (rng() - 0.5) * field.h * 0.06;
    const phase1 = rng() * TAU;
    const phase2 = rng() * TAU;
    const phase3 = rng() * TAU;
    const amp1 = field.h * (0.025 + 0.055 * rng()) * (0.7 + 0.5 * variation);
    const amp2 = field.h * (0.014 + 0.03 * rng()) * (0.7 + 0.6 * variation);
    const freq1 = 0.8 + rng() * 1.5;
    const freq2 = 1.9 + rng() * 2.4;
    const noiseAmp = field.h * (0.012 + 0.02 * rng()) * (0.7 + 0.6 * variation);
    const onsetAmp = field.h * (0.035 + 0.045 * rng());
    const signs = onsets.map(() => (rng() < 0.5 ? -1 : 1));
    const pts: { x: number; y: number }[] = [];
    const widths: number[] = [];
    const ys: number[] = [];
    for (let k = 0; k < strandPts; k++) {
      const t = k / (strandPts - 1);
      const edge = Math.pow(Math.sin(Math.PI * t), 0.35);
      let x = field.x - field.w * 0.02 + t * field.w * 1.04;
      let y =
        baseY +
        Math.sin(t * TAU * freq1 + phase1) * amp1 +
        Math.sin(t * TAU * freq2 + phase2) * amp2 +
        (fbm(t * 1.6 + phase3, i * 0.17 + band * 0.9) - 0.5) * 2 * noiseAmp;
      let bump = 0;
      for (let o = 0; o < onsets.length; o++) {
        const on = onsets[o];
        const d = (t - on.pos) / 0.024;
        const g = Math.exp(-d * d) * on.weight;
        y += signs[o] * g * onsetAmp;
        bump += g;
      }
      const cx = x - field.x - field.w * 0.5;
      const cy = y - field.y - field.h * 0.5;
      x = field.x + field.w * 0.5 + cx * cosA - cy * sinA;
      y = field.y + field.h * 0.5 + cx * sinA + cy * cosA;
      const e = energy.length ? clamp01(sampleSeries(energy, t)) : energyMean;
      const b = clamp01(sampleSeries(bands[band], t));
      const w =
        baseWidth *
        (0.28 + 1.35 * e) *
        (0.72 + 0.5 * b) *
        (0.18 + 0.82 * edge) *
        (1 + 0.32 * Math.min(1, bump));
      pts.push({ x, y });
      widths.push(Math.max(0.25, w));
      ys.push(y);
    }
    strands.push({
      band,
      colorIndex: band,
      p2: (band + 1) % 4,
      m: 0.08 + rng() * 0.1,
      pts,
      widths,
      alpha: 0.42 + rng() * 0.18,
      haloAlpha: 0.1 + rng() * 0.06,
    });
    yCache.push(ys);
  });

  const order = strands.map((s, i) => ({ i, z: rng() }));
  order.sort((a, b) => a.z - b.z);
  const orderedStrands = order.map((o) => strands[o.i]);
  const orderedYs = order.map((o) => yCache[o.i]);

  const splashes: OnsetSplash[] = [];
  onsets.forEach((on, oi) => {
    const dominantBand = (() => {
      let best = 0;
      let bestV = -1;
      for (let b = 0; b < 4; b++) {
        const v = sampleSeries(bands[b], on.pos);
        if (v > bestV) {
          bestV = v;
          best = b;
        }
      }
      return best;
    })();
    const refIdx = Math.floor(rng() * orderedStrands.length);
    const k = Math.round(on.pos * (strandPts - 1));
    const refY = orderedYs[refIdx]?.[k] ?? field.y + field.h * 0.5;
    const refX = orderedStrands[refIdx]?.pts[k]?.x ?? field.x + on.pos * field.w;
    const arms = 3 + Math.floor(rng() * 2);
    for (let a = 0; a < arms; a++) {
      const rot = rng() * TAU;
      const len = (8 + 28 * on.weight) * (0.7 + 0.6 * rng()) * (0.8 + 0.3 * density);
      splashes.push({
        x: refX + (rng() - 0.5) * field.w * 0.02,
        y: refY + (rng() - 0.5) * field.h * 0.02,
        rot,
        len,
        curve: (rng() - 0.5) * 0.9,
        width: (0.9 + 1.8 * on.weight) * params.ink,
        colorIndex: dominantBand,
        alpha: 0.26 + 0.34 * on.weight,
      });
    }
    void oi;
  });

  return { clip, flowAngle, energyMean, strands: orderedStrands, splashes };
}

function ribbonPath(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  widths: number[],
  scale: number,
): void {
  const n = pts.length;
  if (n < 2) return;
  const left: { x: number; y: number }[] = [];
  const right: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const hw = (widths[i] * scale) / 2;
    left.push({ x: p.x - dy * hw, y: p.y + dx * hw });
    right.push({ x: p.x + dy * hw, y: p.y - dx * hw });
  }
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
}

export function drawSoundStrands(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as SoundStrandPlan;
  const { palette, midnight } = env;
  const dark = palette.dark || midnight;
  const boost = dark ? 1.35 : 1;

  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.clip.x, plan.clip.y, plan.clip.w, plan.clip.h);
  ctx.clip();
  ctx.globalCompositeOperation = dark ? 'screen' : 'multiply';

  for (const s of plan.strands) {
    const color = mixHex(accentAt(palette, s.colorIndex), accentAt(palette, s.p2), s.m);
    ctx.fillStyle = withAlpha(color, Math.min(0.8, s.haloAlpha * boost));
    ribbonPath(ctx, s.pts, s.widths, 1.75);
    ctx.fill();
    ctx.fillStyle = withAlpha(color, Math.min(0.88, s.alpha * boost));
    ribbonPath(ctx, s.pts, s.widths, 1);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  for (const sp of plan.splashes) {
    const color = accentAt(palette, sp.colorIndex);
    ctx.strokeStyle = withAlpha(color, Math.min(0.82, sp.alpha * boost));
    ctx.lineWidth = sp.width;
    const dx = Math.cos(sp.rot) * sp.len;
    const dy = Math.sin(sp.rot) * sp.len;
    const mx = sp.x + dx * 0.5 - dy * sp.curve * 0.35;
    const my = sp.y + dy * 0.5 + dx * sp.curve * 0.35;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y);
    ctx.quadraticCurveTo(mx, my, sp.x + dx, sp.y + dy);
    ctx.stroke();
  }

  ctx.restore();
}

export const SOUND_STRANDS: StyleDef = {
  id: 'soundprint-strands',
  label: 'Ink strands',
  blurb: 'Flowing layered ink strands — frequency bands colour the inks, amplitude swells their weight, onsets disturb the flow.',
  plan: planSoundStrands,
  draw: drawSoundStrands,
};
