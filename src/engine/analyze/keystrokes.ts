import { clamp, clamp01 } from '../rng';
import { resampleSeries } from '../styles/common';
import type { MarkEvent, Segment } from '../types';

export type KeyEventType = 'char' | 'space' | 'enter' | 'backspace';

export interface KeyEvent {
  t: number;
  dt: number;
  type: KeyEventType;
}

export interface KeyStats {
  keys: number;
  chars: number;
  corrections: number;
  pauses: number;
  elapsedMs: number;
  wpm: number;
  steadiness: number;
}

export interface KeyFeatures {
  speed: number[];
  segments: Segment[];
  marks: MarkEvent[];
  stats: KeyStats;
}

const PAUSE_MS = 650;
const MAX_EVENTS = 3000;

export function speedFromInterval(dt: number): number {
  if (dt <= 0) return 0.5;
  return clamp01(1 - (dt - 70) / 480);
}

export function analyzeKeystrokes(events: KeyEvent[], points = 256): KeyFeatures {
  const evs = events.slice(0, MAX_EVENTS);
  const n = evs.length;

  const speedRaw = evs.map((e) => (e.type === 'backspace' ? 0.35 : speedFromInterval(e.dt)));
  const speed: number[] = [];
  let smooth = 0.5;
  for (let i = 0; i < n; i++) {
    smooth = smooth * 0.65 + speedRaw[i] * 0.35;
    speed.push(smooth);
  }

  const marks: MarkEvent[] = [];
  const pauseIdx: number[] = [];
  for (let i = 0; i < n; i++) {
    const e = evs[i];
    if (i > 0 && e.dt > PAUSE_MS) {
      marks.push({
        position: i / Math.max(1, n - 1),
        weight: clamp(Math.log2(e.dt / PAUSE_MS) / 3 + 0.2, 0.15, 1),
        kind: 'pause',
        label: 'Pause',
      });
      pauseIdx.push(i);
    }
    if (e.type === 'backspace') {
      marks.push({
        position: i / Math.max(1, n - 1),
        weight: 0.6,
        kind: 'correction',
        label: 'Correction',
      });
    }
  }

  const segments: Segment[] = [];
  const bounds = [0, ...pauseIdx, n];
  for (let b = 0; b < bounds.length - 1; b++) {
    const count = bounds[b + 1] - bounds[b];
    if (count <= 0) continue;
    segments.push({
      label: `Run ${segments.length + 1}`,
      value: count,
      colorIndex: segments.length % 5,
      motif: 'tick',
    });
  }
  const merged = segments.slice(0, 8);
  if (segments.length > 8) {
    const rest = segments.slice(8).reduce((s, x) => s + x.value, 0);
    if (rest > 0) {
      merged[merged.length - 1] = {
        ...merged[merged.length - 1],
        value: merged[merged.length - 1].value + rest,
      };
    }
  }

  const chars = evs.filter((e) => e.type !== 'backspace').length;
  const corrections = evs.filter((e) => e.type === 'backspace').length;
  const pauses = pauseIdx.length;
  const elapsedMs = n > 1 ? evs[n - 1].t - evs[0].t : 0;
  const wpm = elapsedMs > 1500 ? Math.round((chars / 5) / (elapsedMs / 60000)) : 0;

  const active = evs.filter((e) => e.dt > 0 && e.dt <= PAUSE_MS).map((e) => e.dt);
  const activeMean = active.length ? active.reduce((s, x) => s + x, 0) / active.length : 0;
  const activeStd = active.length
    ? Math.sqrt(active.reduce((s, x) => s + (x - activeMean) * (x - activeMean), 0) / active.length)
    : 0;
  const steadiness =
    active.length >= 4 && activeMean > 0 ? clamp01(1 - activeStd / activeMean / 1.4) : 0;

  return {
    speed: resampleSeries(speed, points),
    segments: merged,
    marks: marks.slice(0, 90),
    stats: {
      keys: n,
      chars,
      corrections,
      pauses,
      elapsedMs,
      wpm,
      steadiness,
    },
  };
}
