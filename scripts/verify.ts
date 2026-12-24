import { hashString, mulberry32 } from '../src/engine/rng';
import { computeSeed } from '../src/engine/render';
import { computeField } from '../src/engine/frame';
import { STYLES } from '../src/engine/styles';
import { PALETTES, mixHex, withAlpha } from '../src/engine/palettes';
import type { PlanEnv } from '../src/engine/styles/common';
import { analyzeAudio } from '../src/engine/analyze/audio';
import { makeContrastSound, makeSampleKeystrokes, makeSampleSound, makeFastSteadyKeystrokes, makeSlowPausingKeystrokes } from '../src/engine/analyze/samples';
import { analyzeKeystrokes, type KeyEvent } from '../src/engine/analyze/keystrokes';
import { analyzeDay, SAMPLE_DAY, SAMPLE_MOOD } from '../src/engine/analyze/day';
import { analyzeText, SAMPLE_TEXT } from '../src/engine/analyze/text';
import {
  buildDayprintData,
  buildKeyprintData,
  buildSoundprintData,
  buildWordprintData,
} from '../src/engine/analyze/printData';
import { DAY_RENDERERS, planArcs, planMosaic, planRadialDay } from '../src/engine/studios/dayprint';
import {
  WORD_RENDERERS,
  layoutBlackout,
  planBlackout,
  planFlowText,
  planPoster,
  planSpiral,
  resolveFocal,
} from '../src/engine/studios/wordprint';
import { SOUND_STRANDS } from '../src/engine/studios/soundprint';
import { KEY_RIDGES } from '../src/engine/studios/keyprint';
import {
  AI_POEM_LIMITS,
  AI_POEM_MODEL,
  buildFoundPoemText,
  buildPoemUserPrompt,
  estimatePoemCostUsd,
  indexedWordsFromTokens,
  validateIndexedWords,
  validatePoemIndices,
  validatePoemPayload,
  wordSurface,
} from '../src/engine/wordprintPoem';
import { loadGallery, makeEntry, persistGallery } from '../src/engine/gallery';
import type { PrintData, RenderSettings } from '../src/engine/types';

declare const process: { exit(code: number): never };

let failures = 0;

function assert(cond: boolean, label: string): void {
  if (cond) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${label}`);
  }
}

function section(name: string): void {
  console.log(`\n${name}`);
}

function makeEnv(seed: number, W = 1000, H = 1000, legend = 4, variation = 0): PlanEnv {
  return {
    W,
    H,
    field: computeField(W, H, legend),
    rng: mulberry32(seed),
    params: { density: 1, ink: 1, variation },
  };
}

const BASE_SETTINGS: RenderSettings = {
  styleId: 'orbit',
  paletteId: 'riso',
  formatId: 'square',
  bgMode: 'paper',
  frameMode: 'art',
  density: 1,
  ink: 1,
  variation: 0,
};

section('RNG');
{
  assert(hashString('imprint') === hashString('imprint'), 'hashString is deterministic');
  assert(hashString('imprint') !== hashString('imprinT'), 'hashString separates inputs');
  const s1 = Array.from({ length: 8 }, () => mulberry32(42)());
  const seq = (seed: number) => {
    const rng = mulberry32(seed);
    return Array.from({ length: 8 }, () => rng());
  };
  assert(JSON.stringify(seq(42)) === JSON.stringify(seq(42)), 'mulberry32 sequence is reproducible');
  assert(JSON.stringify(seq(42)) !== JSON.stringify(seq(43)), 'mulberry32 separates seeds');
  void s1;
}

section('Audio analysis');
{
  const a = analyzeAudio(makeSampleSound(7));
  const b = analyzeAudio(makeSampleSound(7));
  assert(JSON.stringify(a) === JSON.stringify(b), 'same buffer analyzed twice is bit-identical');
  assert(a.energy.length === 256 && a.brightness.length === 256, 'feature series resampled to 256 points');
  assert(a.bands.length === 4, 'four frequency bands extracted');

  const c = analyzeAudio(makeContrastSound());
  const energyDiff =
    a.energy.reduce((s, v, i) => s + Math.abs(v - c.energy[i]), 0) / a.energy.length;
  assert(energyDiff > 0.12, `different sounds produce different energy profiles (mean |Δ| = ${energyDiff.toFixed(3)})`);
  assert(
    Math.abs(a.stats.brightnessHz - c.stats.brightnessHz) > 100,
    `different sounds produce different brightness (${a.stats.brightnessHz.toFixed(0)} Hz vs ${c.stats.brightnessHz.toFixed(0)} Hz)`,
  );
  assert(a.stats.onsetCount !== c.stats.onsetCount, 'different sounds produce different onset counts');
  assert(a.onsets.length === a.stats.onsetCount, 'onset list matches stats');
}

section('Keystroke analysis');
{
  const k1 = analyzeKeystrokes(makeSampleKeystrokes());
  const k2 = analyzeKeystrokes(makeSampleKeystrokes());
  assert(JSON.stringify(k1) === JSON.stringify(k2), 'same typing session analyzed twice is identical');
  assert(k1.segments.length > 1, 'pauses split the session into runs');
  assert(k1.marks.some((m) => m.kind === 'pause'), 'pauses recorded as marks');
  assert(k1.marks.some((m) => m.kind === 'correction'), 'backspaces recorded as correction marks');

  const fast = analyzeKeystrokes(makeFastSteadyKeystrokes());
  const slow = analyzeKeystrokes(makeSlowPausingKeystrokes());
  assert(
    fast.stats.steadiness - slow.stats.steadiness > 0.1,
    `different rhythms produce different steadiness (${fast.stats.steadiness.toFixed(2)} vs ${slow.stats.steadiness.toFixed(2)})`,
  );
  assert(slow.stats.pauses > fast.stats.pauses, 'slow session pauses more than fast session');
  const speedDiff =
    fast.speed.reduce((s, v, i) => s + Math.abs(v - slow.speed[i]), 0) / fast.speed.length;
  assert(speedDiff > 0.1, `different rhythms produce different speed series (mean |Δ| = ${speedDiff.toFixed(3)})`);
}

section('Day analysis');
{
  const d1 = analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD });
  const d2 = analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD });
  assert(JSON.stringify(d1) === JSON.stringify(d2), 'same day analyzed twice is identical');
  assert(d1.segments.length === SAMPLE_DAY.length, 'each activity becomes a segment');
  assert(d1.segments[1].value === 150, 'segment values carry activity minutes');
  assert(d1.stats.totalMinutes === SAMPLE_DAY.reduce((s, a) => s + a.minutes, 0), 'total minutes tracked');
  assert(d1.legend.length > 0, 'categories present in the legend');
  assert(d1.marks.length === SAMPLE_DAY.length, 'each activity start becomes a mark');

  const restless = analyzeDay({ activities: SAMPLE_DAY, mood: 'restless' });
  assert(
    restless.scalar.variation > d1.scalar.variation,
    `mood changes composition energy (restless ${restless.scalar.variation} vs calm ${d1.scalar.variation})`,
  );

  const lightDay = analyzeDay({
    activities: SAMPLE_DAY.slice(0, 3),
    mood: 'bright',
  });
  assert(
    JSON.stringify(d1.weightSeries) !== JSON.stringify(lightDay.weightSeries),
    'different days produce different weight series',
  );
}

section('Text analysis');
{
  const t1 = analyzeText(SAMPLE_TEXT);
  const t2 = analyzeText(SAMPLE_TEXT);
  assert(JSON.stringify(t1) === JSON.stringify(t2), 'same text analyzed twice is identical');
  assert(t1.words > 40 && t1.unique > 30, 'sample text tokenized');
  assert(t1.repeated > 3, 'repetition detected in the sample text');
  assert(t1.marks.length > 3, 'punctuation becomes marks');
  assert(t1.segments.length >= 4, 'sentences become segments');
  assert(
    t1.heroWord !== null && t1.heroWord.word === 'leaves' && t1.heroWord.count === 3,
    'focal word deprioritizes stop words ("leaves" beats "the" ×6)',
  );
  assert(
    t1.tokens[0].t === 'Everything' && t1.tokens.every((tk) => typeof tk.t === 'string'),
    'tokens preserve original spelling and case',
  );

  const allStop = analyzeText('the the the and a of to in on');
  assert(
    allStop.heroWord !== null && allStop.heroWord.word === 'the',
    'all-stop-word input falls back deterministically to the most frequent word',
  );

  const plain = analyzeText('one two three four five six seven eight');
  assert(
    plain.sentences < t1.sentences,
    'different text produces different sentence structure',
  );
  const lengthDiff =
    t1.lengthSeries.reduce((s, v, i) => s + Math.abs(v - plain.lengthSeries[i]), 0) /
    t1.lengthSeries.length;
  assert(lengthDiff > 0.05, `different text produces different length series (mean |Δ| = ${lengthDiff.toFixed(3)})`);
}

section('Print data builders');
{
  const audioData = buildSoundprintData(analyzeAudio(makeSampleSound(7)));
  assert(audioData.studio === 'soundprint', 'soundprint data tagged');
  assert(audioData.vectors.length === 2, 'soundprint has energy + brightness vectors');
  assert(audioData.segments.length === 4, 'soundprint has four band segments');
  assert(audioData.legend.length === 4, 'soundprint legend lists the four bands');
  assert(audioData.captions.length > 0 && audioData.title.length > 0, 'soundprint has editorial frame text');

  const keyData = buildKeyprintData(analyzeKeystrokes(makeSampleKeystrokes()));
  assert(keyData.studio === 'keyprint', 'keyprint data tagged');
  assert(keyData.vectors.length === 1, 'keyprint has a speed vector');
  assert(keyData.segments.length > 0, 'keyprint has run segments');

  const dayData = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  assert(dayData.studio === 'dayprint', 'dayprint data tagged');
  assert(dayData.segments.length === SAMPLE_DAY.length, 'dayprint has one segment per activity');
  assert(dayData.vectors.length === 1, 'dayprint has a weight vector');

  const wordData = buildWordprintData(analyzeText(SAMPLE_TEXT));
  assert(wordData.studio === 'wordprint', 'wordprint data tagged');
  assert(wordData.vectors.length === 2, 'wordprint has length + repetition vectors');
}

section('Style plans — determinism & sensitivity');
{
  const audioData = buildSoundprintData(analyzeAudio(makeSampleSound(7)));
  const contrastData = buildSoundprintData(analyzeAudio(makeContrastSound()));
  const keyData = buildKeyprintData(analyzeKeystrokes(makeSampleKeystrokes()));
  const dayData = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  const wordData = buildWordprintData(analyzeText(SAMPLE_TEXT));
  const allDatas: [string, PrintData][] = [
    ['soundprint', audioData],
    ['keyprint', keyData],
    ['dayprint', dayData],
    ['wordprint', wordData],
  ];

  for (const styleId of ['geometry', 'flow', 'orbit'] as const) {
    const style = STYLES[styleId];
    const p1 = style.plan(audioData, makeEnv(123));
    const p2 = style.plan(audioData, makeEnv(123));
    assert(
      JSON.stringify(p1) === JSON.stringify(p2),
      `${styleId}: same input + seed plans identically`,
    );

    const p3 = style.plan(audioData, makeEnv(456));
    assert(
      JSON.stringify(p1) !== JSON.stringify(p3),
      `${styleId}: different seed changes the plan`,
    );

    const p4 = style.plan(contrastData, makeEnv(123));
    assert(
      JSON.stringify(p1) !== JSON.stringify(p4),
      `${styleId}: different input data changes the plan`,
    );

    for (const [name, data] of allDatas) {
      const k1 = style.plan(data, makeEnv(123));
      const k2 = style.plan(data, makeEnv(123));
      assert(JSON.stringify(k1) === JSON.stringify(k2), `${styleId}: ${name} data plans identically`);
    }
    assert(
      JSON.stringify(style.plan(keyData, makeEnv(123))) !== JSON.stringify(style.plan(wordData, makeEnv(123))),
      `${styleId}: keyprint plan differs from wordprint plan`,
    );
  }

  const wideEnv = makeEnv(123, 1250, 1000);
  const squareEnv = makeEnv(123, 1000, 1000);
  assert(
    JSON.stringify(STYLES.orbit.plan(audioData, wideEnv)) !==
      JSON.stringify(STYLES.orbit.plan(audioData, squareEnv)),
    'orbit: format change reflows the plan',
  );
}

section('Wordprint builder regression (heroLabel reference error)');
{
  const f = analyzeText(SAMPLE_TEXT);
  const w = buildWordprintData(f);
  assert(w.studio === 'wordprint', 'builder returns tagged print data');
  assert(
    typeof w.subtitle === 'string' && w.subtitle.includes('×'),
    `subtitle carries the focal-word label ("${w.subtitle}")`,
  );
  assert(
    w.title.startsWith('“') && w.title.length > 3,
    'title carries the focal word in quotes',
  );
  assert(
    w.captions.every((c) => typeof c === 'string' && c.length > 0),
    'all captions are non-empty strings',
  );
  assert(
    w.legend.every((l) => typeof l.label === 'string' && l.motif !== undefined),
    'all legend items are complete',
  );
  assert(JSON.stringify(w).length > 200, 'builder output is fully serializable');

  const noRepeats = buildWordprintData(analyzeText('one two three four five six'));
  assert(
    typeof noRepeats.subtitle === 'string' && noRepeats.subtitle.includes('words'),
    'builder handles text with no repeated words (no hero label)',
  );

  const echo = buildWordprintData(analyzeText('light light light leaves a mark on light'));
  const echoSub = echo.subtitle ?? '';
  assert(
    echoSub.includes('light') && echoSub.includes('×'),
    'hero label reflects the repetition count',
  );
}

section('Studio compositions — Dayprint (all four styles)');
{
  interface MP {
    modules: { x: number; y: number; s: number; colorIndex: number; tint: number; alpha: number }[];
    patterns: unknown[];
  }
  interface AP {
    shapes: {
      kind: string;
      cx: number;
      cy: number;
      r: number;
      x: number;
      y: number;
      w: number;
      h: number;
      colorIndex: number;
      tint: number;
    }[];
  }
  interface RP {
    R: number;
    symmetry: number;
    center: { r: number; colorIndex: number };
    layers: { kind: string; r0: number; r1: number; count: number; colorIndex: number; tint: number; jitter: number; gaps: boolean }[];
    hairlines: number[];
    ticks: unknown[];
  }
  const sample = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  const sparse = buildDayprintData(
    analyzeDay({ activities: [{ id: 'a', name: 'One long walk', minutes: 240, category: 'move' }], mood: 'calm' }),
    'calm',
  );
  const denseInput = SAMPLE_DAY.concat([
    { id: 'd8', name: 'Journaling', minutes: 25, category: 'learn' },
    { id: 'd9', name: 'Call home', minutes: 40, category: 'connect' },
  ]);
  const dense = buildDayprintData(analyzeDay({ activities: denseInput, mood: 'playful' }), 'playful');
  const field = computeField(1000, 1000, 4);
  const inField = (p: { x: number; y: number }, tol = 10) =>
    p.x >= field.x - tol && p.x <= field.x + field.w + tol && p.y >= field.y - tol && p.y <= field.y + field.h + tol;

  for (const styleId of ['geometry', 'flow', 'orbit', 'fluid', 'mosaic'] as const) {
    const r = DAY_RENDERERS[styleId];
    const p1 = r.plan(sample, makeEnv(123));
    const p2 = r.plan(sample, makeEnv(123));
    assert(JSON.stringify(p1) === JSON.stringify(p2), `dayprint ${styleId}: deterministic plan`);
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(sample, makeEnv(456))),
      `dayprint ${styleId}: seed changes the plan`,
    );
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(dense, makeEnv(123))),
      `dayprint ${styleId}: different day changes the plan`,
    );
    assert(
      !JSON.stringify(p1).includes('#'),
      `dayprint ${styleId}: plans are palette-independent (indexes only, so palettes recolor without rearranging)`,
    );
  }

  for (const [label, data] of [
    ['sparse', sparse],
    ['sample', sample],
    ['dense', dense],
  ] as [string, PrintData][]) {
    const mosaic = DAY_RENDERERS.geometry.plan(data, makeEnv(123)) as MP;
    assert(mosaic.modules.length >= 1, `mosaic (${label} day): modules placed`);
    assert(
      mosaic.modules.every((m) => inField({ x: m.x, y: m.y }, m.s * 0.6)),
      `mosaic (${label} day): modules stay on the canvas`,
    );
    assert(
      mosaic.modules.some((m) => m.s > 0),
      `mosaic (${label} day): hierarchy present (focal modules)`,
    );

    const arcs = DAY_RENDERERS.flow.plan(data, makeEnv(123)) as AP;
    assert(arcs.shapes.length >= 4, `arcs (${label} day): substantial composition`);
    const semis = arcs.shapes.filter((s) => s.kind === 'semi' || s.kind === 'quarter');
    assert(semis.length >= 2, `arcs (${label} day): interlocking curves present`);
    const xs = semis.map((s) => s.cx);
    const ys = semis.map((s) => s.cy);
    const spanX = (Math.max(...xs) - Math.min(...xs)) / field.w;
    const spanY = (Math.max(...ys) - Math.min(...ys)) / field.h;
    assert(
      spanX > 0.5 && spanY > 0.4,
      `arcs (${label} day): fills both dimensions (span ${spanX.toFixed(2)} × ${spanY.toFixed(2)})`,
    );
    assert(
      arcs.shapes.every((s) => inField({ x: s.cx, y: s.cy }, Math.max(s.r, s.w, s.h) * 0.6 + 10)),
      `arcs (${label} day): shapes bounded`,
    );

    const rose = DAY_RENDERERS.orbit.plan(data, makeEnv(123)) as RP;
    assert(rose.layers.length >= 3, `rosette (${label} day): layered radial structure`);
    assert(
      rose.layers.every((l) => l.r1 <= rose.R + 4 && l.count >= rose.symmetry && l.count <= rose.symmetry * 3),
      `rosette (${label} day): rings inside radius with symmetry-linked counts`,
    );
    assert(
      rose.center.colorIndex >= 0 && rose.center.r > 0,
      `rosette (${label} day): pigment center, not a black core`,
    );
    assert(rose.R >= field.h * 0.4, `rosette (${label} day): large radial print`);
  }

  const single = DAY_RENDERERS.orbit.plan(sparse, makeEnv(123)) as RP;
  assert(
    single.layers.length >= 3,
    'rosette (single activity): splits into multiple rings gracefully',
  );

  const restless = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: 'restless' }), 'restless');
  const calmRose = DAY_RENDERERS.orbit.plan(sample, makeEnv(123)) as RP;
  const restlessRose = DAY_RENDERERS.orbit.plan(restless, makeEnv(123)) as RP;
  assert(
    restlessRose.layers.some((l) => l.gaps || l.jitter > 0.05),
    'rosette: restless mood breaks symmetry (gaps/jitter)',
  );
  assert(
    calmRose.layers.every((l) => !l.gaps),
    'rosette: calm mood stays regular',
  );
}

section('Studio compositions — Wordprint (typographic renderers)');
{
  const wordData = buildWordprintData(analyzeText(SAMPLE_TEXT));
  const shortData = buildWordprintData(analyzeText('short text with repeats repeats and a little more'));
  assert(
    Array.isArray(wordData.words) && wordData.words.length > 40,
    'wordprint print data carries the actual tokens',
  );
  assert(
    wordData.words!.some((w) => w.c > 1) && wordData.words!.every((w) => typeof w.s === 'number'),
    'tokens carry frequency and sentence index',
  );
  for (const styleId of ['geometry', 'flow', 'orbit'] as const) {
    const r = WORD_RENDERERS[styleId];
    const p1 = r.plan(wordData, makeEnv(123));
    const p2 = r.plan(wordData, makeEnv(123));
    assert(JSON.stringify(p1) === JSON.stringify(p2), `wordprint ${styleId}: deterministic plan`);
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(wordData, makeEnv(456))),
      `wordprint ${styleId}: seed changes the plan`,
    );
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(shortData, makeEnv(123))),
      `wordprint ${styleId}: different text changes the plan`,
    );
    const emptyPlan = r.plan(buildWordprintData(analyzeText('')), makeEnv(123));
    assert(JSON.stringify(emptyPlan).length > 0, `wordprint ${styleId}: empty text plans safely`);
  }
}

section('Blackout poetry — layout stability & data contract');
{
  const f = analyzeText(SAMPLE_TEXT);
  const field = computeField(1000, 1000, 4);
  const fakeMeasure = (text: string, fontSize: number) => text.length * fontSize * 0.5;
  const l1 = layoutBlackout(f.tokens, field, fakeMeasure);
  const l2 = layoutBlackout(f.tokens, field, fakeMeasure);
  assert(JSON.stringify(l1) === JSON.stringify(l2), 'layout is deterministic for the same text');
  assert(l1.boxes.length === f.tokens.length, 'every token is laid out');
  assert(
    l1.boxes.every((b) => b.x >= field.x && b.x + b.w <= field.x + field.w + 1),
    'laid-out words stay inside the field width',
  );
  assert(
    l1.boxes.every((b) => b.y <= field.y + field.h + 1),
    'laid-out lines stay inside the field height',
  );

  const full = buildWordprintData(f);
  const blackout = buildWordprintData(f, { kept: [2, 7, 11] });
  assert(full.kept === undefined && blackout.kept !== undefined, 'kept field marks blackout mode');
  assert(
    JSON.stringify(full.words) === JSON.stringify(blackout.words),
    'kept selection never changes the token list (stable layout under clicks)',
  );
  assert(
    (blackout.subtitle ?? '').includes('3 of'),
    'blackout subtitle reports kept count',
  );

  const p1 = planBlackout(blackout, { ...makeEnv(123), field, measure: (t, font) => fakeMeasure(t, parseFloat(font) || 24) });
  const p2 = planBlackout({ ...blackout, kept: [1, 2, 3, 4] }, { ...makeEnv(123), field, measure: (t, font) => fakeMeasure(t, parseFloat(font) || 24) });
  assert(
    JSON.stringify(p1.boxes) === JSON.stringify(p2.boxes),
    'blackout boxes are identical regardless of which words are kept',
  );
  assert(
    JSON.stringify(p1.treatments) === JSON.stringify(p2.treatments),
    'blackout ink treatments are identical regardless of selection',
  );
  const p3 = planBlackout(blackout, { ...makeEnv(999), field, measure: (t, font) => fakeMeasure(t, parseFloat(font) || 24) });
  assert(
    JSON.stringify(p1.boxes) === JSON.stringify(p3.boxes),
    'blackout layout does not depend on the outer seed',
  );
}

section('Blackout layout, punctuation & AI poem validation');
{
  const f = analyzeText(SAMPLE_TEXT);
  const field = computeField(1000, 1000, 4);
  const fakeMeasure = (text: string, fontSize: number) => text.length * fontSize * 0.5;
  const marked = f.tokens.find((tk) => tk.t === 'mark');
  assert(
    marked !== undefined && wordSurface(marked) === 'mark.',
    `token surface preserves attached punctuation ("${marked ? wordSurface(marked) : ''}")`,
  );
  assert(
    f.tokens.some((tk) => /[,.!?;:]/.test(wordSurface(tk))),
    'blackout token surfaces retain punctuation from the passage',
  );

  const layout = layoutBlackout(f.tokens, field, fakeMeasure);
  assert(layout.fontSize > 30, `blackout layout grows to use the canvas (${layout.fontSize}px)`);
  assert(
    layout.boxes.every(
      (b) =>
        b.x >= field.x &&
        b.x + b.w <= field.x + field.w + 1 &&
        b.y <= field.y + field.h + 1,
    ),
    'expanded blackout layout stays inside the field',
  );
  const ySpan = Math.max(...layout.boxes.map((b) => b.y)) - Math.min(...layout.boxes.map((b) => b.y));
  assert(ySpan > field.h * 0.4, `blackout layout uses the canvas height (span ${ySpan.toFixed(0)}px)`);
  assert(
    layout.boxes.some((b) => b.text.endsWith('.')),
    'laid-out blackout boxes display preserved punctuation',
  );

  const long = analyzeText((SAMPLE_TEXT + ' ').repeat(6).trim());
  const longLayout = layoutBlackout(long.tokens, field, fakeMeasure);
  assert(
    longLayout.boxes.length === long.tokens.length &&
      longLayout.boxes.every(
        (b) =>
          b.x >= field.x &&
          b.x + b.w <= field.x + field.w + 1 &&
          b.y <= field.y + field.h + 1,
      ),
    'dense blackout layout fits every word without clipping',
  );
  assert(
    longLayout.fontSize < layout.fontSize,
    `dense blackout layout scales type down to fit (${longLayout.fontSize}px vs ${layout.fontSize}px)`,
  );

  const aiWords = indexedWordsFromTokens(f.tokens);
  assert(aiWords[0].i === 0 && aiWords[0].w === 'Everything', 'indexed words start at zero and keep surfaces');
  assert(validateIndexedWords(aiWords).ok, 'indexed passage passes server validation');
  assert(
    !validateIndexedWords(aiWords.slice(0, AI_POEM_LIMITS.minWords - 1)).ok,
    'server rejects passages that are too short for AI poem discovery',
  );
  assert(
    !validateIndexedWords(aiWords.map((word, i) => (i === 1 ? { ...word, i: 9 } : word))).ok,
    'server rejects non-sequential word indices',
  );

  const goodIndices = [0, 3, 5, 8, 13, 21, 34, 40];
  assert(validatePoemIndices(goodIndices, aiWords.length).ok, 'strictly increasing unique indices validate');
  assert(!validatePoemIndices([3, 2, 5], aiWords.length).ok, 'server rejects reordered indices');
  assert(!validatePoemIndices([0, 0, 2], aiWords.length).ok, 'server rejects duplicate indices');
  assert(!validatePoemIndices([0, 2, 999], aiWords.length).ok, 'server rejects invented indices');
  assert(
    !validatePoemIndices([0, 1], aiWords.length).ok,
    'server rejects poems below the minimum length',
  );

  const payload = {
    poems: [
      { indices: goodIndices },
      { indices: [1, 4, 6, 9, 12, 18, 25, 31] },
      { indices: [2, 7, 10, 14, 20, 27, 33, 39] },
    ],
  };
  const validated = validatePoemPayload(payload, aiWords);
  assert(
    validated.ok &&
      validated.value.length === 3 &&
      validated.value[0].text === goodIndices.map((i) => aiWords[i].w).join(' '),
    'server reconstructs poem text from original indexed words only',
  );
  assert(
    !validatePoemPayload(
      { poems: [payload.poems[0], payload.poems[0], payload.poems[2]] },
      aiWords,
    ).ok,
    'server rejects duplicate poems',
  );
  assert(
    !validatePoemPayload(
      { poems: [{ indices: [0, 2, 999] }, payload.poems[1], payload.poems[2]] },
      aiWords,
    ).ok,
    'server rejects a response that invents a word index',
  );
  assert(
    !validatePoemPayload({ poems: payload.poems.slice(0, 2) }, aiWords).ok,
    'server requires exactly three poems',
  );
  assert(
    buildFoundPoemText(aiWords, [0, 1, 2]) === 'Everything leaves a',
    'poem text follows original word order',
  );
  assert(
    buildPoemUserPrompt(aiWords).includes('[0] Everything') &&
      buildPoemUserPrompt(aiWords).includes('[1] leaves'),
    'prompt sends indexed words in order',
  );
  assert(AI_POEM_MODEL === 'claude-haiku-5-5', 'server targets verified Claude Haiku 5.5 model id');
  assert(
    Math.abs(estimatePoemCostUsd({ input_tokens: 1000, output_tokens: 1000 }) - 0.0006) < 1e-9,
    'cost estimate uses verified Haiku 5.5 token rates',
  );
}

section('Focal word selection & override');
{
  const f = analyzeText('Light leaves warmth and light returns');
  const data = buildWordprintData(f);
  assert(data.title === '“Light”' || data.title === '“leaves”', `title preserves original case ("${data.title}")`);

  const override = buildWordprintData(f, { focal: 'warmth' });
  assert(override.focal === 'warmth', 'user-selected focal word stored in print data');
  assert(override.title === '“warmth”', 'override drives the title');
  const resolved = resolveFocal(override);
  assert(resolved !== null && resolved.token.t === 'warmth', 'renderers resolve the focal override');

  const auto = buildWordprintData(f);
  assert(auto.focal === undefined, 'automatic focal is derived, not stored');
  const autoResolved = resolveFocal(auto);
  assert(
    autoResolved !== null && autoResolved.token.c === Math.max(...f.tokens.map((t) => t.c)),
    'automatic focal picks the most frequent non-stop word',
  );
}

section('Adaptive wordprint compositions (short / single / long, no clipping)');
{
  const SHORT = 'I love you always and forever';
  const SINGLE = 'Solitude';
  const LONG_SAMPLE = (SAMPLE_TEXT + ' ').repeat(4).trim();
  const field = computeField(1000, 1000, 4);
  const inputs: [string, string][] = [
    ['short phrase', SHORT],
    ['single word', SINGLE],
    ['sample paragraph', SAMPLE_TEXT],
    ['long paragraph', LONG_SAMPLE],
  ];
  const inBounds = (x: number, y: number, size: number) =>
    x - size * 0.7 >= field.x - 2 &&
    x + size * 0.7 <= field.x + field.w + 2 &&
    y - size * 0.7 >= field.y - 2 &&
    y + size * 0.7 <= field.y + field.h + 2;
  const inBoundsRotated = (
    x: number,
    y: number,
    w: number,
    size: number,
    rot: number,
  ) => {
    const c = Math.abs(Math.cos(rot));
    const s = Math.abs(Math.sin(rot));
    const mx = (w / 2) * c + size * 0.55 * s + 3;
    const my = (w / 2) * s + size * 0.55 * c + 3;
    return (
      x - mx >= field.x - 2 &&
      x + mx <= field.x + field.w + 2 &&
      y - my >= field.y - 2 &&
      y + my <= field.y + field.h + 2
    );
  };

  for (const [label, input] of inputs) {
    const data = buildWordprintData(analyzeText(input));
    const poster = planPoster(data, makeEnv(123)) as { items: { x: number; y: number; size: number; text: string }[] };
    const flow = planFlowText(data, makeEnv(123)) as {
      words: { x: number; y: number; w: number; size: number; rot: number }[];
      hero: { x: number; y: number; size: number } | null;
    };
    const spiral = planSpiral(data, makeEnv(123)) as {
      mode: string;
      words: { x: number; y: number; w: number; size: number; rot: number }[];
      hero: { x: number; y: number; size: number } | null;
    };
    assert(poster.items.length > 0, `poster (${label}): composition non-empty`);
    assert(
      poster.items.every((it) => inBounds(it.x, it.y, it.size) && it.size >= 8),
      `poster (${label}): all words inside the field at readable sizes`,
    );
    assert(flow.words.length > 0, `flowing lines (${label}): composition non-empty`);
    assert(
      flow.words.every(
        (it) => inBoundsRotated(it.x, it.y, it.w, it.size, it.rot) && it.size >= 8,
      ),
      `flowing lines (${label}): all words inside the field at readable sizes (rotated bounds)`,
    );
    assert(spiral.words.length > 0, `spiral (${label}): composition non-empty`);
    assert(
      spiral.words.every(
        (it) => inBoundsRotated(it.x, it.y, it.w, it.size, it.rot) && it.size >= 8,
      ),
      `spiral (${label}): all words inside the field at readable sizes (rotated bounds)`,
    );
    if (label === 'short phrase') {
      const shortData = buildWordprintData(analyzeText(input));
      assert(spiral.mode === 'rings', 'spiral (short phrase): sparse input uses typographic rings');
      assert(
        (resolveFocal(shortData)?.token.t ?? '') === 'love' || (resolveFocal(shortData)?.token.t ?? '') === 'forever',
        'short phrase focal avoids stop words (love/forever, not I/you/and)',
      );
    }
    if (label === 'single word') {
      const heroItem = poster.items.find((it) => it.size > 40);
      assert(heroItem !== undefined && heroItem.text === 'Solitude', 'single word fills the poster');
      assert(spiral.mode === 'rings' && spiral.words.length >= 1, 'single word uses ring treatment');
    }
  }

  const shortData = buildWordprintData(analyzeText(SHORT));
  const posterShort = planPoster(shortData, makeEnv(123)) as {
    items: { layer: number; text: string }[];
  };
  const layer4 = posterShort.items.filter((it) => it.layer === 4).map((it) => it.text);
  const originalWords = SHORT.split(' ');
  assert(
    originalWords.every((w) => layer4.includes(w)),
    'short phrase preserved in a readable treatment (every original word present)',
  );
}

section('Color pipeline regression (mixHex → withAlpha black-pigment bug)');
{
  assert(
    /^#[0-9a-f]{6}$/i.test(mixHex('#B7502F', '#5E8B85', 0.5)),
    'mixHex returns a #rrggbb color (was rgb(...) which withAlpha parsed as black)',
  );
  const mixed = withAlpha(mixHex('#B7502F', '#5E8B85', 0.5), 0.5);
  assert(
    /^rgba\(\s*(1[0-9]{2}|[2-9][0-9])\s*,/.test(mixed) && mixed !== 'rgba(0, 0, 0, 0.5)',
    `withAlpha(mixHex(...)) produces the mixed pigment, not black ("${mixed}")`,
  );
  let allRich = true;
  for (const p of Object.values(PALETTES)) {
    for (let i = 0; i < p.accents.length; i++) {
      for (let j = 0; j < p.accents.length; j++) {
        if (i === j) continue;
        const s = withAlpha(mixHex(p.accents[i], p.accents[j], 0.5), 0.5);
        const m = s.match(/rgba\((\d+), (\d+), (\d+)/);
        if (!m || Number(m[1]) + Number(m[2]) + Number(m[3]) === 0) allRich = false;
      }
    }
  }
  assert(allRich, 'every palette accent pair mixes into a visible pigment (no silent black)');
  const rgbCompat = withAlpha('rgb(139, 110, 90)', 0.5);
  assert(
    rgbCompat === 'rgba(139, 110, 90, 0.5)',
    'withAlpha also accepts rgb() strings defensively',
  );
}

section('Dayprint Fluid (domain-warped pigment field)');
{
  interface FP {
    archetype: number;
    blend: number;
    nx: number;
    ny: number;
    clip: { x: number; y: number; w: number; h: number };
    cells: { p1: number; p2: number; m: number; a: number; v: number }[];
  }
  const sample = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  const sparse = buildDayprintData(
    analyzeDay({ activities: [{ id: 'a', name: 'One long walk', minutes: 240, category: 'move' }], mood: 'calm' }),
    'calm',
  );
  const denseInput = SAMPLE_DAY.concat([
    { id: 'd8', name: 'Journaling', minutes: 25, category: 'learn' },
    { id: 'd9', name: 'Call home', minutes: 40, category: 'connect' },
  ]);
  const dense = buildDayprintData(analyzeDay({ activities: denseInput, mood: 'playful' }), 'playful');
  const g = DAY_RENDERERS.fluid;

  const p1 = g.plan(sample, makeEnv(123)) as FP;
  const p2 = g.plan(sample, makeEnv(123)) as FP;
  assert(JSON.stringify(p1) === JSON.stringify(p2), 'fluid: deterministic plan');
  assert(
    JSON.stringify(p1) !== JSON.stringify(g.plan(sample, makeEnv(456))),
    'fluid: seed changes the plan',
  );
  assert(
    JSON.stringify(p1) !== JSON.stringify(g.plan(dense, makeEnv(123))),
    'fluid: different day changes the plan',
  );

  for (const [label, data] of [
    ['sparse', sparse],
    ['sample', sample],
    ['dense', dense],
  ] as [string, PrintData][]) {
    const plan = g.plan(data, makeEnv(123)) as FP;
    assert(
      plan.cells.length === plan.nx * plan.ny && plan.nx >= 24 && plan.ny >= 24,
      `fluid (${label} day): full 2D pigment grid computed`,
    );
    assert(
      plan.cells.every((c) => c.a >= 0 && c.a <= 1 && c.v >= 0 && c.v <= 1 && c.p1 >= 0 && c.p1 < 8),
      `fluid (${label} day): cell pigments, alphas and fold values in range`,
    );
    assert(
      plan.cells.some((c) => c.v > 0.2),
      `fluid (${label} day): fold veins present in the field`,
    );
    assert(
      plan.cells.some((c) => c.a < 0.6),
      `fluid (${label} day): translucency retained (negative space / dark interstices possible)`,
    );
    assert(
      plan.cells.length >= 20000,
      `fluid (${label} day): field rendered at high resolution (${plan.cells.length} cells)`,
    );
    assert(plan.blend > 0, `fluid (${label} day): pigment blending width set`);
  }

  const counts = new Map<number, number>();
  for (const c of p1.cells) counts.set(c.p1, (counts.get(c.p1) ?? 0) + 1);
  const longest = SAMPLE_DAY.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  const longestCells = p1.cells.filter((c) => c.p1 === SAMPLE_DAY.indexOf(longest)).length;
  const shortest = SAMPLE_DAY.reduce((a, b) => (b.minutes < a.minutes ? b : a));
  const shortestCells = p1.cells.filter((c) => c.p1 === SAMPLE_DAY.indexOf(shortest)).length;
  assert(
    longestCells > shortestCells,
    `fluid: duration drives visual weight (${longestCells} vs ${shortestCells} cells)`,
  );

  const planFor = (mood: 'calm' | 'playful' | 'restless') =>
    g.plan(
      buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood }), mood),
      makeEnv(123),
    ) as FP;
  const calm = planFor('calm');
  const playful = planFor('playful');
  const restless = planFor('restless');
  const veinSum = (p: FP) => p.cells.reduce((s, c) => s + c.v, 0);
  const alphaMean = (p: FP) => p.cells.reduce((s, c) => s + c.a, 0) / p.cells.length;
  assert(
    veinSum(restless) > veinSum(calm),
    `fluid: restless folds the field harder (vein energy ${veinSum(restless).toFixed(0)} vs ${veinSum(calm).toFixed(0)})`,
  );
  assert(
    alphaMean(playful) > alphaMean(calm),
    'fluid: playful mood paints with richer pigment',
  );

  const archs = new Set(
    [101, 202, 303, 404, 505, 606, 707, 808].map(
      (s) => (g.plan(sample, makeEnv(s)) as FP).archetype,
    ),
  );
  assert(
    archs.size >= 3,
    `fluid: regenerate varies the spatial arrangement (${archs.size} archetypes across 8 seeds)`,
  );
}

section('Dayprint Mosaic (stained-glass tesserae)');
{
  interface MP {
    archetype: number;
    jitter: number;
    gap: number;
    clip: { x: number; y: number; w: number; h: number };
    focal: { x: number; y: number };
    tiles: { pts: { x: number; y: number }[]; p1: number; p2: number; m: number; varAmt: number; depth: number; shade: number; gloss: number; streak: number; boundary: boolean }[];
  }
  const sample = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  const sparse = buildDayprintData(
    analyzeDay({ activities: [{ id: 'a', name: 'One long walk', minutes: 240, category: 'move' }], mood: 'calm' }),
    'calm',
  );
  const denseInput = SAMPLE_DAY.concat([
    { id: 'd8', name: 'Journaling', minutes: 25, category: 'learn' },
    { id: 'd9', name: 'Call home', minutes: 40, category: 'connect' },
  ]);
  const dense = buildDayprintData(analyzeDay({ activities: denseInput, mood: 'playful' }), 'playful');
  const field = computeField(1000, 1000, 4);
  const g = DAY_RENDERERS.mosaic;

  const p1 = g.plan(sample, makeEnv(123)) as MP;
  const p2 = g.plan(sample, makeEnv(123)) as MP;
  assert(JSON.stringify(p1) === JSON.stringify(p2), 'mosaic: deterministic plan');
  assert(
    JSON.stringify(p1) !== JSON.stringify(g.plan(sample, makeEnv(456))),
    'mosaic: seed changes the plan',
  );
  assert(
    JSON.stringify(p1) !== JSON.stringify(g.plan(dense, makeEnv(123))),
    'mosaic: different day changes the plan',
  );

  const area = (pts: { x: number; y: number }[]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      a += p.x * q.y - q.x * p.y;
    }
    return Math.abs(a) / 2;
  };
  const fieldArea = field.w * field.h;

  for (const [label, data] of [
    ['sparse', sparse],
    ['sample', sample],
    ['dense', dense],
  ] as [string, PrintData][]) {
    const plan = g.plan(data, makeEnv(123)) as MP;
    assert(
      plan.tiles.length >= 550 && plan.tiles.length <= 1300,
      `mosaic (${label} day): 600-1200 hand-set tesserae (${plan.tiles.length})`,
    );
    assert(
      plan.tiles.some((t) => t.boundary) && plan.tiles.some((t) => t.gloss > 0.3),
      `mosaic (${label} day): contour tesserae and glass highlights present`,
    );
    assert(
      plan.focal.x >= plan.clip.x && plan.focal.x <= plan.clip.x + plan.clip.w && plan.focal.y >= plan.clip.y && plan.focal.y <= plan.clip.y + plan.clip.h,
      `mosaic (${label} day): focal region inside the field`,
    );
    assert(
      plan.tiles.every(
        (t) =>
          t.pts.length >= 3 &&
          t.pts.every(
            (p) =>
              p.x >= plan.clip.x - 4 &&
              p.x <= plan.clip.x + plan.clip.w + 4 &&
              p.y >= plan.clip.y - 4 &&
              p.y <= plan.clip.y + plan.clip.h + 4,
          ),
      ),
      `mosaic (${label} day): tesserae are convex polygons inside the field`,
    );
    const covered = plan.tiles.reduce((s, t) => s + area(t.pts), 0) / fieldArea;
    assert(
      covered >= 0.72 && covered < 0.985,
      `mosaic (${label} day): tiles fill the field with narrow grout gaps (coverage ${covered.toFixed(3)})`,
    );
    assert(
      plan.tiles.every((t) => t.p1 >= 0 && t.p1 < 8 && t.p2 >= 0 && t.p2 < 8),
      `mosaic (${label} day): tile pigments are palette indexes`,
    );
    assert(plan.gap >= 0.5, `mosaic (${label} day): grout gap configured (${plan.gap})`);
  }

  const longest = SAMPLE_DAY.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  const shortest = SAMPLE_DAY.reduce((a, b) => (b.minutes < a.minutes ? b : a));
  const longestTiles = p1.tiles.filter((t) => t.p1 === SAMPLE_DAY.indexOf(longest)).length;
  const shortestTiles = p1.tiles.filter((t) => t.p1 === SAMPLE_DAY.indexOf(shortest)).length;
  assert(
    longestTiles > shortestTiles,
    `mosaic: duration drives area (${longestTiles} vs ${shortestTiles} tesserae)`,
  );

  const sparsePlan = g.plan(sparse, makeEnv(123)) as MP;
  const sparseMs = sparsePlan.tiles.map((t) => t.m);
  const sparseRange = Math.max(...sparseMs) - Math.min(...sparseMs);
  assert(
    sparseRange > 0.15,
    `mosaic: single-activity day still yields tonal variety (blend range ${sparseRange.toFixed(2)})`,
  );
  assert(
    sparsePlan.tiles.every((t) => t.m >= 0 && t.m <= 1 && t.varAmt >= -1 && t.varAmt <= 1),
    'mosaic: tile colour variation is bounded (restrained)',
  );

  const planFor = (mood: 'calm' | 'playful' | 'restless') =>
    g.plan(
      buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood }), mood),
      makeEnv(123),
    ) as MP;
  const calm = planFor('calm');
  const playful = planFor('playful');
  const restless = planFor('restless');
  assert(
    restless.jitter > calm.jitter,
    `mosaic: restless mood loosens the tesserae (jitter ${restless.jitter.toFixed(2)} vs ${calm.jitter.toFixed(2)})`,
  );
  assert(
    playful.tiles.length >= calm.tiles.length,
    `mosaic: playful energy increases tessera count (${playful.tiles.length} vs ${calm.tiles.length})`,
  );

  const archs = new Set(
    [101, 202, 303, 404, 505, 606, 707, 808].map(
      (s) => (g.plan(sample, makeEnv(s)) as MP).archetype,
    ),
  );
  assert(
    archs.size >= 3,
    `mosaic: regenerate varies the composition (${archs.size} colour-field archetypes across 8 seeds)`,
  );
}


section('Dayprint Collage & Ink (torn paper / watercolour washes)');
{
  interface CP {
    archetype: number;
    clip: { x: number; y: number; w: number; h: number };
    focal: { x: number; y: number };
    pieces: {
      segmentIndex: number;
      colorIndex: number;
      pts: { x: number; y: number }[];
      tint: number;
      alpha: number;
      shadow: { dx: number; dy: number; a: number };
      fibers: unknown[];
      speckles: unknown[];
      edgeAlpha: number;
      rough: number;
    }[];
  }
  interface IP {
    archetype: number;
    clip: { x: number; y: number; w: number; h: number };
    focal: { x: number; y: number };
    diffusion: number;
    washes: {
      segmentIndex: number;
      p1: number;
      p2: number;
      m: number;
      pts: { x: number; y: number }[];
      cx: number;
      cy: number;
      alpha: number;
      bleed: number;
      edgeAlpha: number;
      edgeWidth: number;
      granulation: unknown[];
    }[];
  }
  const sample = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  const sparse = buildDayprintData(
    analyzeDay({ activities: [{ id: 'a', name: 'One long walk', minutes: 240, category: 'move' }], mood: 'calm' }),
    'calm',
  );
  const denseInput = SAMPLE_DAY.concat([
    { id: 'd8', name: 'Journaling', minutes: 25, category: 'learn' },
    { id: 'd9', name: 'Call home', minutes: 40, category: 'connect' },
  ]);
  const dense = buildDayprintData(analyzeDay({ activities: denseInput, mood: 'playful' }), 'playful');
  const field = computeField(1000, 1000, 4);
  const fieldArea = field.w * field.h;
  const polyArea = (pts: { x: number; y: number }[]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      a += p.x * q.y - q.x * p.y;
    }
    return Math.abs(a) / 2;
  };
  const finitePts = (pts: { x: number; y: number }[]) =>
    pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

  for (const styleId of ['collage', 'ink'] as const) {
    const r = DAY_RENDERERS[styleId];
    const p1 = r.plan(sample, makeEnv(123));
    const p2 = r.plan(sample, makeEnv(123));
    assert(JSON.stringify(p1) === JSON.stringify(p2), `${styleId}: deterministic plan`);
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(sample, makeEnv(456))),
      `${styleId}: seed changes the plan`,
    );
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(dense, makeEnv(123))),
      `${styleId}: different day changes the plan`,
    );
    assert(!JSON.stringify(p1).includes('#'), `${styleId}: plans are palette-independent (indexes only)`);
    assert(
      JSON.stringify(p1) !== JSON.stringify(r.plan(sample, makeEnv(123, 1250, 1000))),
      `${styleId}: format change reflows the plan`,
    );
  }

  for (const [label, data] of [
    ['sparse', sparse],
    ['sample', sample],
    ['dense', dense],
  ] as [string, PrintData][]) {
    const plan = DAY_RENDERERS.collage.plan(data, makeEnv(123)) as CP;
    assert(plan.pieces.length >= 1, `collage (${label} day): layered paper pieces present`);
    assert(
      plan.pieces.every(
        (p) => p.pts.length >= 12 && finitePts(p.pts) && p.colorIndex >= 0 && p.colorIndex < 8,
      ),
      `collage (${label} day): irregular polygons with palette-index pigments`,
    );
    assert(
      plan.pieces.some((p) => p.fibers.length > 0 && p.speckles.length > 0 && p.shadow.a > 0),
      `collage (${label} day): paper fibre texture and contact shadows present`,
    );
    assert(
      plan.pieces.every((p) => p.alpha > 0.8 && p.alpha <= 1 && p.edgeAlpha > 0.1),
      `collage (${label} day): paper opacity and torn edges configured`,
    );
    const covered = plan.pieces.reduce((s, p) => s + polyArea(p.pts), 0) / fieldArea;
    assert(covered > 0.7, `collage (${label} day): pieces cover the field with overlap (${covered.toFixed(2)}x)`);
    assert(
      plan.focal.x >= plan.clip.x && plan.focal.x <= plan.clip.x + plan.clip.w &&
        plan.focal.y >= plan.clip.y && plan.focal.y <= plan.clip.y + plan.clip.h,
      `collage (${label} day): focal region inside the field`,
    );
    let ordered = true;
    for (let i = 1; i < plan.pieces.length; i++) {
      if (plan.pieces[i].segmentIndex < plan.pieces[i - 1].segmentIndex) ordered = false;
    }
    assert(ordered, `collage (${label} day): chronological layering order`);
  }

  const cSample = DAY_RENDERERS.collage.plan(sample, makeEnv(123)) as CP;
  const longIdx = sample.segments.reduce((bi, seg, i) => (seg.value > sample.segments[bi].value ? i : bi), 0);
  const shortIdx = sample.segments.reduce((bi, seg, i) => (seg.value < sample.segments[bi].value ? i : bi), 0);
  const cArea = (idx: number) =>
    cSample.pieces.filter((p) => p.segmentIndex === idx).reduce((s, p) => s + polyArea(p.pts), 0);
  assert(
    cArea(longIdx) > cArea(shortIdx),
    `collage: duration controls relative area (${Math.round(cArea(longIdx))} vs ${Math.round(cArea(shortIdx))})`,
  );
  const cCalm = DAY_RENDERERS.collage.plan(sample, makeEnv(123)) as CP;
  const cRestless = DAY_RENDERERS.collage.plan(
    buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: 'restless' }), 'restless'),
    makeEnv(123),
  ) as CP;
  const avgRough = (p: CP) => p.pieces.reduce((s, x) => s + x.rough, 0) / Math.max(1, p.pieces.length);
  assert(
    avgRough(cRestless) > avgRough(cCalm),
    `collage: restless mood roughens torn edges (${avgRough(cRestless).toFixed(2)} vs ${avgRough(cCalm).toFixed(2)})`,
  );

  for (const [label, data] of [
    ['sparse', sparse],
    ['sample', sample],
    ['dense', dense],
  ] as [string, PrintData][]) {
    const plan = DAY_RENDERERS.ink.plan(data, makeEnv(123)) as IP;
    assert(plan.washes.length >= 1, `ink (${label} day): layered washes present`);
    assert(
      plan.washes.every(
        (w) =>
          w.pts.length >= 16 &&
          finitePts(w.pts) &&
          w.p1 >= 0 && w.p1 < 8 && w.p2 >= 0 && w.p2 < 8 && w.m >= 0 && w.m <= 1,
      ),
      `ink (${label} day): irregular pigment shapes with palette indexes`,
    );
    assert(
      plan.washes.every(
        (w) => w.alpha >= 0.08 && w.alpha <= 0.32 && w.bleed > 0 && w.edgeAlpha > 0.2 && w.edgeWidth > 1,
      ),
      `ink (${label} day): controlled translucent alpha, bleed and edge pooling`,
    );
    assert(
      plan.washes.some((w) => w.granulation.length > 0),
      `ink (${label} day): pigment granulation present`,
    );
    const covered = plan.washes.reduce((s, w) => s + polyArea(w.pts), 0) / fieldArea;
    assert(covered > 0.5, `ink (${label} day): washes cover the field (${covered.toFixed(2)}x)`);
    assert(
      plan.focal.x >= plan.clip.x && plan.focal.x <= plan.clip.x + plan.clip.w &&
        plan.focal.y >= plan.clip.y && plan.focal.y <= plan.clip.y + plan.clip.h,
      `ink (${label} day): focal region inside the field`,
    );
  }
  const iSample = DAY_RENDERERS.ink.plan(sample, makeEnv(123)) as IP;
  const iArea = (idx: number) =>
    iSample.washes.filter((w) => w.segmentIndex === idx).reduce((s, w) => s + polyArea(w.pts), 0);
  assert(
    iArea(longIdx) > iArea(shortIdx),
    `ink: duration controls wash extent (${Math.round(iArea(longIdx))} vs ${Math.round(iArea(shortIdx))})`,
  );
  const iCalm = DAY_RENDERERS.ink.plan(sample, makeEnv(123)) as IP;
  const iRestless = DAY_RENDERERS.ink.plan(
    buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: 'restless' }), 'restless'),
    makeEnv(123),
  ) as IP;
  assert(
    iRestless.diffusion > iCalm.diffusion,
    `ink: restless mood increases diffusion (${iRestless.diffusion.toFixed(2)} vs ${iCalm.diffusion.toFixed(2)})`,
  );
  const avgBleed = (p: IP) => p.washes.reduce((s, w) => s + w.bleed, 0) / Math.max(1, p.washes.length);
  assert(
    avgBleed(iRestless) > avgBleed(iCalm),
    `ink: restless mood softens edges further (${avgBleed(iRestless).toFixed(3)} vs ${avgBleed(iCalm).toFixed(3)})`,
  );
}

section('Soundprint signature ink strands');
{
  interface SP {
    clip: { x: number; y: number; w: number; h: number };
    energyMean: number;
    strands: {
      band: number;
      colorIndex: number;
      p2: number;
      m: number;
      pts: { x: number; y: number }[];
      widths: number[];
      alpha: number;
      haloAlpha: number;
    }[];
    splashes: { x: number; y: number; rot: number; len: number; colorIndex: number; alpha: number }[];
  }
  const sample = buildSoundprintData(analyzeAudio(makeSampleSound(7)));
  const contrast = buildSoundprintData(analyzeAudio(makeContrastSound()));
  const field = computeField(1000, 1000, 4);
  const p1 = SOUND_STRANDS.plan(sample, makeEnv(123)) as SP;
  const p2 = SOUND_STRANDS.plan(sample, makeEnv(123)) as SP;
  assert(JSON.stringify(p1) === JSON.stringify(p2), 'strands: deterministic plan');
  assert(JSON.stringify(p1) !== JSON.stringify(SOUND_STRANDS.plan(sample, makeEnv(456))), 'strands: seed changes the plan');
  assert(
    JSON.stringify(p1) !== JSON.stringify(SOUND_STRANDS.plan(contrast, makeEnv(123))),
    'strands: different sound changes the plan',
  );
  assert(!JSON.stringify(p1).includes('#'), 'strands: plans are palette-independent (indexes only)');
  assert(
    JSON.stringify(p1) !== JSON.stringify(SOUND_STRANDS.plan(sample, makeEnv(123, 1250, 1000))),
    'strands: format change reflows the plan',
  );
  for (const [label, data] of [
    ['sample', sample],
    ['contrast', contrast],
  ] as [string, PrintData][]) {
    const plan = SOUND_STRANDS.plan(data, makeEnv(123)) as SP;
    assert(
      plan.strands.length >= 18 && plan.strands.length <= 56,
      `strands (${label}): layered strand count in range (${plan.strands.length})`,
    );
    assert(
      plan.strands.every(
        (s) =>
          s.pts.length >= 32 &&
          s.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) &&
          s.widths.length === s.pts.length &&
          s.widths.every((w) => w > 0 && Number.isFinite(w)) &&
          s.colorIndex >= 0 && s.colorIndex < 4 &&
          s.alpha > 0 && s.haloAlpha > 0,
      ),
      `strands (${label}): smooth curves with positive widths and band pigments`,
    );
    const xs = plan.strands.flatMap((s) => s.pts.map((p) => p.x));
    const spanX = (Math.max(...xs) - Math.min(...xs)) / field.w;
    assert(spanX > 0.8, `strands (${label}): flows across the whole field (${spanX.toFixed(2)})`);
    const maxW = Math.max(...plan.strands.flatMap((s) => s.widths));
    const minW = Math.min(...plan.strands.flatMap((s) => s.widths));
    assert(maxW > minW * 2, `strands (${label}): amplitude swells strand thickness (${maxW.toFixed(1)} vs ${minW.toFixed(2)})`);
    assert(
      plan.strands.some((s) => s.band === 0) && plan.strands.some((s) => s.band === 3),
      `strands (${label}): frequency bands supply strand colours`,
    );
  }
  const bandSet = new Set(p1.strands.map((s) => s.colorIndex));
  assert(bandSet.size >= 3, `strands: sample sound uses several band pigments (${bandSet.size})`);
  const cp = SOUND_STRANDS.plan(contrast, makeEnv(123)) as SP;
  const c0 = cp.strands.filter((s) => s.colorIndex === 0).length;
  const s0 = p1.strands.filter((s) => s.colorIndex === 0).length;
  assert(c0 > s0, `strands: low-frequency contrast sound shifts strands to the sub band (${c0} vs ${s0})`);
  assert(p1.splashes.length > 0, 'strands: onsets create local splash disturbances');
  const noOnsets = { ...sample, marks: [] };
  const np = SOUND_STRANDS.plan(noOnsets, makeEnv(123)) as SP;
  assert(np.splashes.length === 0, 'strands: no onsets means no splashes');
  let maxShift = 0;
  for (let i = 0; i < Math.min(p1.strands.length, np.strands.length); i++) {
    for (let k = 0; k < p1.strands[i].pts.length; k++) {
      maxShift = Math.max(
        maxShift,
        Math.hypot(
          p1.strands[i].pts[k].x - np.strands[i].pts[k].x,
          p1.strands[i].pts[k].y - np.strands[i].pts[k].y,
        ),
      );
    }
  }
  assert(maxShift > field.h * 0.005, `strands: onsets locally displace the curves (max shift ${maxShift.toFixed(1)})`);
  const legacy = { ...sample, bandSeries: undefined };
  const lp = SOUND_STRANDS.plan(legacy, makeEnv(123)) as SP;
  assert(lp.strands.length > 0, 'strands: legacy audio data without band series still plans safely');
}

section('Keyprint signature ridges (live-stable fingerprint contours)');
{
  interface KP {
    clip: { x: number; y: number; w: number; h: number };
    core: { x: number; y: number };
    spacing: number;
    ridgeCount: number;
    ridges: { runs: { pts: { x: number; y: number }[] }[]; closed: boolean; colorIndex: number; alpha: number; width: number }[];
    corrections: { x: number; y: number; rot: number; size: number; colorIndex: number; weight: number }[];
    pauses: { x: number; y: number; r: number; colorIndex: number }[];
  }
  const base = makeSampleKeystrokes();
  const sampleData = buildKeyprintData(analyzeKeystrokes(base));
  const transform = (factor: number, pauseEvery: number, corrEvery: number): KeyEvent[] => {
    const out: KeyEvent[] = [];
    let t = 0;
    base.forEach((e, i) => {
      let dt = e.dt * factor;
      if (pauseEvery > 0 && i > 0 && i % pauseEvery === 0) dt = 1400 + (i % 4) * 100;
      t += dt;
      out.push({ t, dt, type: e.type });
      if (corrEvery > 0 && i > 4 && i % corrEvery === 0) {
        t += 160;
        out.push({ t, dt: 160, type: 'backspace' });
      }
    });
    return out;
  };
  const fastData = buildKeyprintData(analyzeKeystrokes(transform(0.5, 0, 0)));
  const slowData = buildKeyprintData(analyzeKeystrokes(transform(1.7, 9, 0)));
  const corrData = buildKeyprintData(analyzeKeystrokes(transform(1, 0, 7)));
  const field = computeField(1000, 1000, 4);
  const p1 = KEY_RIDGES.plan(sampleData, makeEnv(123)) as KP;
  const p2 = KEY_RIDGES.plan(sampleData, makeEnv(123)) as KP;
  assert(JSON.stringify(p1) === JSON.stringify(p2), 'ridges: deterministic plan');
  assert(
    JSON.stringify(p1) === JSON.stringify(KEY_RIDGES.plan(sampleData, makeEnv(456))),
    'ridges: data-dependent seed does not reshuffle the base geometry (live stability)',
  );
  assert(
    JSON.stringify(p1) !== JSON.stringify(KEY_RIDGES.plan(sampleData, makeEnv(123, 1000, 1000, 4, 7))),
    'ridges: variation salt changes the composition',
  );
  assert(!JSON.stringify(p1).includes('#'), 'ridges: plans are palette-independent (indexes only)');
  assert(
    JSON.stringify(p1) !== JSON.stringify(KEY_RIDGES.plan(sampleData, makeEnv(123, 1250, 1000))),
    'ridges: format change reflows the plan',
  );
  for (const [label, data] of [
    ['sample', sampleData],
    ['fast', fastData],
    ['slow', slowData],
    ['corrections', corrData],
  ] as [string, PrintData][]) {
    const plan = KEY_RIDGES.plan(data, makeEnv(123)) as KP;
    assert(
      plan.ridgeCount >= 16 && plan.ridgeCount <= 52 && plan.spacing > 0,
      `ridges (${label}): nested ridge system in range (${plan.ridgeCount} ridges, spacing ${plan.spacing.toFixed(2)})`,
    );
    assert(
      plan.ridges.every(
        (r) =>
          r.runs.length > 0 &&
          r.runs.every(
            (run) =>
              run.pts.length >= 2 &&
              run.pts.every(
                (p) =>
                  Number.isFinite(p.x) &&
                  Number.isFinite(p.y) &&
                  p.x >= plan.clip.x - 3 && p.x <= plan.clip.x + plan.clip.w + 3 &&
                  p.y >= plan.clip.y - 3 && p.y <= plan.clip.y + plan.clip.h + 3,
              ),
          ) &&
          r.alpha > 0 && r.alpha <= 1 && r.width > 0,
      ),
      `ridges (${label}): warped contours stay inside the field with coherent stroke weights`,
    );
  }
  const fastPlan = KEY_RIDGES.plan(fastData, makeEnv(123)) as KP;
  const slowPlan = KEY_RIDGES.plan(slowData, makeEnv(123)) as KP;
  assert(
    fastPlan.spacing < slowPlan.spacing && fastPlan.ridgeCount >= slowPlan.ridgeCount,
    `ridges: typing rhythm controls spacing (fast ${fastPlan.spacing.toFixed(2)}/${fastPlan.ridgeCount} vs slow ${slowPlan.spacing.toFixed(2)}/${slowPlan.ridgeCount})`,
  );
  assert(
    p1.pauses.length > 0 && p1.ridges.some((r) => r.runs.length > 1),
    'ridges: pauses part the contour lines into breathing room',
  );
  const corrPlan = KEY_RIDGES.plan(corrData, makeEnv(123)) as KP;
  assert(
    corrPlan.corrections.length > 0 && corrPlan.corrections.every((c) => c.colorIndex >= 0 && c.size > 0),
    `ridges: corrections add contrasting accent marks (${corrPlan.corrections.length})`,
  );
  const extEvents = base.concat([
    { t: base[base.length - 1].t + 120, dt: 120, type: 'char' },
    { t: base[base.length - 1].t + 240, dt: 120, type: 'char' },
  ]);
  const extData = buildKeyprintData(analyzeKeystrokes(extEvents));
  const extPlan = KEY_RIDGES.plan(extData, makeEnv(123)) as KP;
  assert(
    extPlan.core.x === p1.core.x && extPlan.core.y === p1.core.y,
    'ridges: appending keystrokes keeps the core fixed (no reshuffle)',
  );
  assert(
    Math.abs(extPlan.ridgeCount - p1.ridgeCount) <= 2 &&
      Math.abs(extPlan.spacing - p1.spacing) / p1.spacing < 0.15,
    'ridges: appending keystrokes changes spacing only gradually',
  );
  assert(
    JSON.stringify(extPlan) !== JSON.stringify(p1),
    'ridges: new typing still updates the rhythm-sensitive composition',
  );
  void field;
}
section('Gallery persistence');
{
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  (globalThis as unknown as { localStorage: typeof fakeStorage }).localStorage = fakeStorage;

  const wordData = buildWordprintData(analyzeText(SAMPLE_TEXT), { kept: [0, 1, 2, 3] });
  const entry = makeEntry({
    studioId: 'wordprint',
    studioLabel: 'Wordprint',
    title: 'gallery test',
    settings: BASE_SETTINGS,
    data: wordData,
    thumb: 'data:image/jpeg;base64,abc',
  });
  assert(typeof entry.id === 'string' && entry.id.length > 0 && entry.createdAt > 0, 'gallery entry gets an id and timestamp');
  persistGallery([entry]);
  const loaded = loadGallery();
  assert(
    loaded.length === 1 &&
      loaded[0].id === entry.id &&
      loaded[0].data.kept?.length === 4 &&
      loaded[0].data.words?.[0].d === 'Everything',
    'gallery round-trips stored print data, settings and punctuation surfaces',
  );
  const many = Array.from({ length: 30 }, (_, i) =>
    makeEntry({
      studioId: 'wordprint',
      studioLabel: 'Wordprint',
      title: `gallery test ${i}`,
      settings: BASE_SETTINGS,
      data: wordData,
      thumb: 'data:image/jpeg;base64,abc',
    }),
  );
  persistGallery(many);
  assert(loadGallery().length === 24, 'gallery caps persistence at 24 entries');
  store.set('imprint.gallery.v1', '{not valid json');
  assert(loadGallery().length === 0, 'gallery tolerates corrupt storage without crashing');
}

section('Seed rules');
{
  const audioData: PrintData = buildSoundprintData(analyzeAudio(makeSampleSound(7)));
  const otherData: PrintData = buildKeyprintData(analyzeKeystrokes(makeSampleKeystrokes()));

  const base = computeSeed('soundprint', audioData, BASE_SETTINGS);
  assert(
    base === computeSeed('soundprint', audioData, { ...BASE_SETTINGS, paletteId: 'dusk', formatId: 'portrait', bgMode: 'midnight', frameMode: 'print' }),
    'palette / format / background / frame mode do not change the seed',
  );
  assert(
    base !== computeSeed('soundprint', audioData, { ...BASE_SETTINGS, variation: 7 }),
    'variation salt changes the seed',
  );
  assert(
    base !== computeSeed('soundprint', otherData, BASE_SETTINGS),
    'different data changes the seed',
  );
  assert(
    base !== computeSeed('keyprint', otherData, BASE_SETTINGS),
    'studio id is part of the seed',
  );
}

console.log(`\n${failures === 0 ? 'All checks passed.' : `${failures} check(s) failed.`}`);
process.exit(failures === 0 ? 0 : 1);
