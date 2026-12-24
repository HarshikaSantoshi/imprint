import { clamp01 } from '../rng';
import { resampleSeries } from '../styles/common';
import type { MarkEvent, MotifId, Segment } from '../types';

export type CategoryId = 'move' | 'make' | 'work' | 'connect' | 'rest' | 'learn' | 'play' | 'care';
export type MoodId =
  | 'bright'
  | 'calm'
  | 'focused'
  | 'restless'
  | 'tender'
  | 'heavy'
  | 'playful'
  | 'wistful'
  | 'quiet';

export interface CategoryDef {
  id: CategoryId;
  label: string;
  motif: MotifId;
  colorIndex: number;
}

export interface MoodDef {
  id: MoodId;
  label: string;
  palette: string;
  energy: number;
  variation: number;
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'move', label: 'Move', motif: 'sweep', colorIndex: 0 },
  { id: 'make', label: 'Make', motif: 'triangle', colorIndex: 1 },
  { id: 'work', label: 'Work', motif: 'square', colorIndex: 2 },
  { id: 'connect', label: 'Connect', motif: 'rings', colorIndex: 3 },
  { id: 'rest', label: 'Rest', motif: 'wave', colorIndex: 4 },
  { id: 'learn', label: 'Learn', motif: 'diamond', colorIndex: 1 },
  { id: 'play', label: 'Play', motif: 'spark', colorIndex: 0 },
  { id: 'care', label: 'Care', motif: 'petal', colorIndex: 3 },
];

export const MOODS: MoodDef[] = [
  { id: 'bright', label: 'Bright', palette: 'citrus', energy: 1, variation: 0.35 },
  { id: 'calm', label: 'Calm', palette: 'botanical', energy: 0.55, variation: 0.18 },
  { id: 'focused', label: 'Focused', palette: 'ultramarine', energy: 0.8, variation: 0.22 },
  { id: 'restless', label: 'Restless', palette: 'riso', energy: 0.9, variation: 0.85 },
  { id: 'tender', label: 'Tender', palette: 'terracotta', energy: 0.6, variation: 0.25 },
  { id: 'heavy', label: 'Heavy', palette: 'dusk', energy: 0.4, variation: 0.4 },
  { id: 'playful', label: 'Playful', palette: 'newsprint', energy: 0.95, variation: 0.6 },
  { id: 'wistful', label: 'Wistful', palette: 'haze', energy: 0.5, variation: 0.3 },
  { id: 'quiet', label: 'Quiet', palette: 'mono', energy: 0.35, variation: 0.12 },
];

export const CATEGORY_MAP: Record<CategoryId, CategoryDef> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<CategoryId, CategoryDef>;

export const MOOD_MAP: Record<MoodId, MoodDef> = Object.fromEntries(
  MOODS.map((m) => [m.id, m]),
) as Record<MoodId, MoodDef>;

export interface DayActivity {
  id: string;
  name: string;
  minutes: number;
  category: CategoryId;
}

export interface DayInput {
  activities: DayActivity[];
  mood: MoodId;
}

export interface DayStats {
  totalMinutes: number;
  count: number;
  longestMinutes: number;
  longestName: string;
  categoryMinutes: Record<string, number>;
}

export interface DayFeatures {
  segments: Segment[];
  weightSeries: number[];
  marks: MarkEvent[];
  legend: { colorIndex: number; label: string; motif: MotifId }[];
  scalar: { energy: number; variation: number };
  stats: DayStats;
}

export function analyzeDay(input: DayInput, points = 256): DayFeatures {
  const acts = input.activities.filter((a) => a.minutes > 0 && a.name.trim().length > 0);
  const mood = MOOD_MAP[input.mood] ?? MOOD_MAP.calm;
  const total = acts.reduce((s, a) => s + a.minutes, 0);

  const segments: Segment[] = acts.slice(0, 8).map((a) => {
    const cat = CATEGORY_MAP[a.category] ?? CATEGORY_MAP.work;
    return {
      label: a.name.trim(),
      value: a.minutes,
      colorIndex: cat.colorIndex,
      motif: cat.motif,
    };
  });

  const maxMinutes = acts.reduce((m, a) => Math.max(m, a.minutes), 0) || 1;
  const weightSeries: number[] = [];
  let cumulative = 0;
  for (const a of acts) {
    const share = a.minutes / Math.max(1, total);
    const v = clamp01(a.minutes / maxMinutes);
    const steps = Math.max(1, Math.round(share * points));
    for (let i = 0; i < steps && weightSeries.length < points; i++) weightSeries.push(v);
    cumulative += a.minutes;
    void cumulative;
  }
  while (weightSeries.length < points) weightSeries.push(acts.length ? 0 : 0.5);

  const marks: MarkEvent[] = [];
  let acc = 0;
  for (const a of acts.slice(0, 8)) {
    marks.push({
      position: total > 0 ? acc / total : 0,
      weight: clamp01(Math.sqrt(a.minutes / maxMinutes)),
      kind: 'start',
      label: a.name.trim(),
    });
    acc += a.minutes;
  }

  const categoryMinutes: Record<string, number> = {};
  for (const a of acts) {
    categoryMinutes[a.category] = (categoryMinutes[a.category] ?? 0) + a.minutes;
  }
  const legend = CATEGORIES.filter((c) => (categoryMinutes[c.id] ?? 0) > 0)
    .slice(0, 8)
    .map((c) => ({
      colorIndex: c.colorIndex,
      label: `${c.label} · ${formatMinutes(categoryMinutes[c.id])}`,
      motif: c.motif,
    }));

  let longestMinutes = 0;
  let longestName = '';
  for (const a of acts) {
    if (a.minutes > longestMinutes) {
      longestMinutes = a.minutes;
      longestName = a.name.trim();
    }
  }

  return {
    segments,
    weightSeries: resampleSeries(weightSeries, points),
    marks,
    legend,
    scalar: { energy: clamp01(mood.energy), variation: clamp01(mood.variation) },
    stats: {
      totalMinutes: total,
      count: acts.length,
      longestMinutes,
      longestName,
      categoryMinutes,
    },
  };
}

export function formatMinutes(m: number): string {
  const mm = Math.max(0, Math.round(m));
  const h = Math.floor(mm / 60);
  const r = mm % 60;
  if (h === 0) return `${r}m`;
  if (r === 0) return `${h}h`;
  return `${h}h ${r}m`;
}

export const SAMPLE_DAY: DayActivity[] = [
  { id: 'd1', name: 'Morning walk', minutes: 35, category: 'move' },
  { id: 'd2', name: 'Deep work', minutes: 150, category: 'work' },
  { id: 'd3', name: 'Lunch with Sam', minutes: 45, category: 'connect' },
  { id: 'd4', name: 'Reading', minutes: 40, category: 'learn' },
  { id: 'd5', name: 'Cooking dinner', minutes: 50, category: 'care' },
  { id: 'd6', name: 'Board games', minutes: 75, category: 'play' },
  { id: 'd7', name: 'Stretching', minutes: 15, category: 'rest' },
];

export const SAMPLE_MOOD: MoodId = 'calm';
