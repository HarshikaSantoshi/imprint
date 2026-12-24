import type { AudioFeatures } from './audio';
import type { KeyFeatures } from './keystrokes';
import type { DayFeatures, MoodId } from './day';
import { MOOD_MAP, formatMinutes } from './day';
import type { TextFeatures } from './text';
import type { PrintData } from '../types';
import { clamp01 } from '../rng';

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

const BAND_LABELS = ['Sub · below 250 Hz', 'Low · 250 Hz–1 kHz', 'Mid · 1–4 kHz', 'Air · above 4 kHz'];

export function buildSoundprintData(f: AudioFeatures): PrintData {
  const st = f.stats;
  const intensityPct = Math.round(st.intensity * 100);
  const variationPct = Math.round(st.variation * 100);
  const brightnessKhz = (st.brightnessHz / 1000).toFixed(1);

  return {
    studio: 'soundprint',
    title: 'Spectral study',
    subtitle: `${formatTime(f.duration)} of sound · ${st.onsetCount} onsets · ${(f.sampleRate / 1000).toFixed(1)} kHz`,
    coreLabel: formatTime(f.duration),
    captions: [
      `ENERGY ${intensityPct}%`,
      `BRIGHTNESS ${brightnessKhz} kHz`,
      `VARIATION ${variationPct}%`,
      `ONSETS ${st.onsetCount}`,
    ],
    vectors: [
      { id: 'energy', label: 'Energy', series: f.energy },
      { id: 'brightness', label: 'Brightness', series: f.brightness },
    ],
    segments: f.bands.map((band, i) => ({
      label: BAND_LABELS[i],
      value: Math.max(0.001, st.bandShare[i]),
      colorIndex: i,
      motif: 'dot',
    })),
    marks: f.onsets.map((o) => ({
      position: o.position,
      weight: o.weight,
      kind: 'onset' as const,
      label: 'Onset',
    })),
    legend: f.bands.map((_, i) => ({ colorIndex: i, label: BAND_LABELS[i], motif: 'dot' as const })),
    scalar: {
      energy: clamp01(st.intensity * 1.4),
      variation: clamp01(st.variation),
    },
    bandSeries: f.bands,
  };
}

export function buildKeyprintData(f: KeyFeatures): PrintData {
  const st = f.stats;
  const steadinessPct = st.keys > 3 ? Math.round(st.steadiness * 100) : 0;

  return {
    studio: 'keyprint',
    title: 'Rhythm study',
    subtitle: `${st.keys} keystrokes · ${st.pauses} pauses · ${st.corrections} corrections`,
    coreLabel: st.wpm > 0 ? `${st.wpm} WPM` : st.keys > 0 ? `${st.keys} KEYS` : '',
    captions: [
      `KEYS ${st.keys}`,
      `WPM ${st.wpm > 0 ? st.wpm : '—'}`,
      `PAUSES ${st.pauses}`,
      `CORRECTIONS ${st.corrections}`,
      `STEADINESS ${st.keys > 3 ? `${steadinessPct}%` : '—'}`,
    ],
    vectors: [{ id: 'speed', label: 'Typing speed', series: f.speed }],
    segments: f.segments,
    marks: f.marks,
    legend: [
      { colorIndex: 2, label: 'Pause', motif: 'dot' },
      { colorIndex: 1, label: 'Correction', motif: 'tick' },
    ],
    scalar: {
      energy: clamp01(f.speed.reduce((s, x) => s + x, 0) / Math.max(1, f.speed.length) * 1.3),
      variation: clamp01(1 - st.steadiness),
    },
  };
}

export function buildDayprintData(f: DayFeatures, mood: MoodId): PrintData {
  const moodDef = MOOD_MAP[mood] ?? MOOD_MAP.calm;
  const st = f.stats;
  const entries = Object.entries(st.categoryMinutes).sort((a, b) => b[1] - a[1]);
  const topCat = entries.length > 0 ? entries[0] : null;
  const topLabel = topCat ? topCat[0].charAt(0).toUpperCase() + topCat[0].slice(1) : '—';

  return {
    studio: 'dayprint',
    title: `a ${moodDef.label.toLowerCase()} day`,
    subtitle: `${st.count} activities · ${formatMinutes(st.totalMinutes)} tracked`,
    coreLabel: formatMinutes(st.totalMinutes),
    captions: [
      `TRACKED ${formatMinutes(st.totalMinutes)}`,
      `ACTIVITIES ${st.count}`,
      `LONGEST ${st.longestMinutes ? formatMinutes(st.longestMinutes) : '—'}`,
      `TOP THREAD ${topLabel.toUpperCase()}`,
    ],
    vectors: [{ id: 'weight', label: 'Weight of the hour', series: f.weightSeries }],
    segments: f.segments,
    marks: f.marks,
    legend: f.legend,
    scalar: f.scalar,
  };
}

export function buildWordprintData(
  f: TextFeatures,
  opts?: { kept?: number[]; focal?: string },
): PrintData {
  const topPunct = f.punctCounts.slice(0, 4);
  const words = f.tokens.slice(0, 400);
  const kept = Array.isArray(opts?.kept) ? [...opts!.kept!].sort((a, b) => a - b) : undefined;
  const blackout = kept !== undefined;

  let focal = f.heroWord?.word ?? null;
  if (opts?.focal) {
    const wanted = opts.focal.toLowerCase();
    if (words.some((w) => w.t.toLowerCase() === wanted)) {
      focal = opts.focal;
    }
  }
  const focalCount = focal
    ? words.find((w) => w.t.toLowerCase() === focal!.toLowerCase())?.c ?? 1
    : 0;
  const focalLabel =
    focal && focalCount > 1 ? `“${focal}” ×${focalCount}` : focal ? `“${focal}”` : null;

  return {
    studio: 'wordprint',
    title: blackout ? 'a found poem' : focal ? `“${focal}”` : 'a text',
    subtitle: blackout
      ? `blackout poem · ${kept!.length} of ${words.length} words kept`
      : focalLabel
        ? `${focalLabel} · ${f.words} words · ${f.unique} unique · ${f.sentences} sentences`
        : `${f.words} words · ${f.unique} unique · ${f.sentences} sentences`,
    coreLabel: blackout
      ? `${kept!.length}/${words.length}`
      : focal
        ? focal.slice(0, 6)
        : `${f.words}w`,
    captions: blackout
      ? [
          `KEPT ${kept!.length}`,
          `STRUCK ${words.length - kept!.length}`,
          `WORDS ${words.length}`,
          `SENTENCES ${f.sentences}`,
        ]
      : [
          `WORDS ${f.words}`,
          `UNIQUE ${f.unique}`,
          `SENTENCES ${f.sentences}`,
          `AVG ${f.avgLength.toFixed(1)} LETTERS`,
          `REPEATED ${f.repeated}`,
        ],
    vectors: [
      { id: 'length', label: 'Word length', series: f.lengthSeries },
      { id: 'repeat', label: 'Repetition', series: f.repeatSeries },
    ],
    segments: f.segments,
    marks: f.marks,
    legend: topPunct.map((p, i) => ({
      colorIndex: 3,
      label: `${p.label} ×${p.count}`,
      motif: (['diamond', 'dot', 'tick', 'spark'] as const)[i % 4],
    })),
    scalar: f.scalar,
    words,
    ...(blackout ? { kept } : {}),
    ...(opts?.focal && focal === opts.focal ? { focal: opts.focal } : {}),
  };
}
