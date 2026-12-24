import * as fs from 'fs';
import * as path from 'path';
import { ShimCanvas, downsample, encodePNG, makeDocument } from './shim';
import { renderPrint } from '../src/engine/render';
import { analyzeDay, SAMPLE_DAY, type DayActivity, type MoodId } from '../src/engine/analyze/day';
import { buildDayprintData, buildKeyprintData, buildSoundprintData } from '../src/engine/analyze/printData';
import { analyzeAudio } from '../src/engine/analyze/audio';
import { makeContrastSound, makeSampleKeystrokes, makeSampleSound } from '../src/engine/analyze/samples';
import { analyzeKeystrokes, type KeyEvent } from '../src/engine/analyze/keystrokes';
import { effectivePalette, getPalette } from '../src/engine/palettes';
import type { BgMode, FormatId, PrintData, StyleId } from '../src/engine/types';

declare const process: { exit(code: number): never; cwd(): string };

const FONT: Record<string, string> = {
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#',
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.',
  H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.',
  J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  N: '#...#/##..#/#.#.#/#.#.#/#..##/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.',
  T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '####./....#/....#/.###./....#/....#/####.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '.###./#..../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../.#.../.#.../.#...',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/....#/.###.',
  ' ': '...../...../...../...../...../...../.....',
  '-': '...../...../...../#####/...../...../.....',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  '.': '...../...../...../...../...../.##../.##..',
  ':': '...../.##../.##../...../.##../.##../.....',
};

function drawLabel(
  target: Float32Array,
  W: number,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: [number, number, number],
): void {
  let cx = x;
  for (const chRaw of text.toUpperCase()) {
    const glyph = FONT[chRaw] ?? FONT[' '];
    const rows = glyph.split('/');
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        if (rows[r][c] !== '#') continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const px = cx + c * scale + dx;
            const py = y + r * scale + dy;
            const i = (py * W + px) * 4;
            target[i] = color[0];
            target[i + 1] = color[1];
            target[i + 2] = color[2];
            target[i + 3] = 1;
          }
        }
      }
    }
    cx += 6 * scale;
  }
}

const SPARSE: DayActivity[] = [
  { id: 's1', name: 'Morning walk', minutes: 240, category: 'move' },
];
const DENSE: DayActivity[] = SAMPLE_DAY.concat([
  { id: 'd8', name: 'Journaling', minutes: 25, category: 'learn' },
  { id: 'd9', name: 'Call home', minutes: 40, category: 'connect' },
]);

function keyVariant(kind: 'sample' | 'fast' | 'pausing' | 'corrections'): KeyEvent[] {
  const base = makeSampleKeystrokes();
  if (kind === 'sample') return base;
  const out: KeyEvent[] = [];
  let t = 0;
  base.forEach((e, i) => {
    let dt = e.dt;
    if (kind === 'fast') dt = Math.max(45, dt * 0.52);
    if (kind === 'pausing') dt = dt * 1.35;
    if (kind === 'pausing' && i > 0 && i % 13 === 0) dt = 1450 + (i % 5) * 120;
    t += dt;
    out.push({ t, dt, type: e.type });
    if (kind === 'corrections' && i > 4 && i % 11 === 0) {
      const bdt = 160;
      t += bdt;
      out.push({ t, dt: bdt, type: 'backspace' });
    }
  });
  return out;
}

interface Task {
  group: string;
  styleId: StyleId;
  studio: 'dayprint' | 'soundprint' | 'keyprint';
  paletteId: string;
  bg: BgMode;
  format: FormatId;
  variation: number;
  label: string;
  sub: string;
  data: () => PrintData;
}

const soundSample = () => buildSoundprintData(analyzeAudio(makeSampleSound(11)));
const soundContrast = () => buildSoundprintData(analyzeAudio(makeContrastSound()));

const TASKS: Task[] = [
  {
    group: 'COLLAGE',
    styleId: 'collage',
    studio: 'dayprint',
    paletteId: 'terracotta',
    bg: 'paper',
    format: 'square',
    variation: 11,
    label: 'COLLAGE - CALM',
    sub: 'TERRACOTTA - SAMPLE - SQUARE - SEED 11',
    data: () => buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: 'calm' }), 'calm'),
  },
  {
    group: 'COLLAGE',
    styleId: 'collage',
    studio: 'dayprint',
    paletteId: 'ultramarine',
    bg: 'paper',
    format: 'portrait',
    variation: 222,
    label: 'COLLAGE - PLAYFUL',
    sub: 'ULTRAMARINE - DENSE - PORTRAIT - SEED 222',
    data: () => buildDayprintData(analyzeDay({ activities: DENSE, mood: 'playful' }), 'playful'),
  },
  {
    group: 'COLLAGE',
    styleId: 'collage',
    studio: 'dayprint',
    paletteId: 'botanical',
    bg: 'paper',
    format: 'landscape',
    variation: 333,
    label: 'COLLAGE - RESTLESS',
    sub: 'BOTANICAL - SPARSE - LANDSCAPE - SEED 333',
    data: () => buildDayprintData(analyzeDay({ activities: SPARSE, mood: 'restless' }), 'restless'),
  },
  {
    group: 'INK',
    styleId: 'ink',
    studio: 'dayprint',
    paletteId: 'haze',
    bg: 'paper',
    format: 'square',
    variation: 44,
    label: 'INK - CALM',
    sub: 'HAZE - SAMPLE - SQUARE - SEED 44',
    data: () => buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: 'calm' }), 'calm'),
  },
  {
    group: 'INK',
    styleId: 'ink',
    studio: 'dayprint',
    paletteId: 'citrus',
    bg: 'paper',
    format: 'portrait',
    variation: 555,
    label: 'INK - PLAYFUL',
    sub: 'CITRUS - DENSE - PORTRAIT - SEED 555',
    data: () => buildDayprintData(analyzeDay({ activities: DENSE, mood: 'playful' }), 'playful'),
  },
  {
    group: 'INK',
    styleId: 'ink',
    studio: 'dayprint',
    paletteId: 'dusk',
    bg: 'midnight',
    format: 'landscape',
    variation: 666,
    label: 'INK - RESTLESS',
    sub: 'DUSK MIDNIGHT - SPARSE - LANDSCAPE - SEED 666',
    data: () => buildDayprintData(analyzeDay({ activities: SPARSE, mood: 'restless' }), 'restless'),
  },
  {
    group: 'STRANDS',
    styleId: 'strands',
    studio: 'soundprint',
    paletteId: 'dusk',
    bg: 'paper',
    format: 'square',
    variation: 71,
    label: 'STRANDS - SAMPLE',
    sub: 'DUSK - SAMPLE SOUND - SQUARE - SEED 71',
    data: soundSample,
  },
  {
    group: 'STRANDS',
    styleId: 'strands',
    studio: 'soundprint',
    paletteId: 'terracotta',
    bg: 'paper',
    format: 'portrait',
    variation: 88,
    label: 'STRANDS - CONTRAST',
    sub: 'TERRACOTTA - CONTRAST SOUND - PORTRAIT - SEED 88',
    data: soundContrast,
  },
  {
    group: 'STRANDS',
    styleId: 'strands',
    studio: 'soundprint',
    paletteId: 'botanical',
    bg: 'midnight',
    format: 'landscape',
    variation: 99,
    label: 'STRANDS - MIDNIGHT',
    sub: 'BOTANICAL MIDNIGHT - SAMPLE SOUND - LANDSCAPE - SEED 99',
    data: soundSample,
  },
  {
    group: 'RIDGES',
    styleId: 'ridges',
    studio: 'keyprint',
    paletteId: 'riso',
    bg: 'paper',
    format: 'square',
    variation: 12,
    label: 'RIDGES - SAMPLE',
    sub: 'RISO WARM - SAMPLE TYPING - SQUARE - SEED 12',
    data: () => buildKeyprintData(analyzeKeystrokes(keyVariant('sample'))),
  },
  {
    group: 'RIDGES',
    styleId: 'ridges',
    studio: 'keyprint',
    paletteId: 'ultramarine',
    bg: 'paper',
    format: 'portrait',
    variation: 345,
    label: 'RIDGES - PAUSES',
    sub: 'ULTRAMARINE - SLOW PAUSING - PORTRAIT - SEED 345',
    data: () => buildKeyprintData(analyzeKeystrokes(keyVariant('pausing'))),
  },
  {
    group: 'RIDGES',
    styleId: 'ridges',
    studio: 'keyprint',
    paletteId: 'newsprint',
    bg: 'paper',
    format: 'landscape',
    variation: 678,
    label: 'RIDGES - CORRECTIONS',
    sub: 'NEWSPRINT - CORRECTIONS - LANDSCAPE - SEED 678',
    data: () => buildKeyprintData(analyzeKeystrokes(keyVariant('corrections'))),
  },
];

function parseHexLuma(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const num = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function groundLuma(bg: BgMode, paletteId: string): number {
  const p = effectivePalette(getPalette(paletteId), bg);
  const [r, g, b] = parseHexLuma(p.bg);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function isDarkGround(bg: BgMode, paletteId: string): boolean {
  return effectivePalette(getPalette(paletteId), bg).dark;
}

function cornerLuma(img: { w: number; h: number; rgba: Float32Array }): number {
  const patches: [number, number][] = [
    [5, 5],
    [img.w - 13, 5],
    [5, img.h - 13],
    [img.w - 13, img.h - 13],
  ];
  let sum = 0;
  let n = 0;
  for (const [px, py] of patches) {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const i = ((py + y) * img.w + (px + x)) * 4;
        if (img.rgba[i + 3] < 0.5) continue;
        sum += 0.2126 * img.rgba[i] + 0.7152 * img.rgba[i + 1] + 0.0722 * img.rgba[i + 2];
        n++;
      }
    }
  }
  return n > 0 ? sum / n : 1;
}

function centerVariance(img: { w: number; h: number; rgba: Float32Array }): number {
  const vals: number[] = [];
  const x0 = Math.floor(img.w * 0.25);
  const x1 = Math.floor(img.w * 0.75);
  const y0 = Math.floor(img.h * 0.25);
  const y1 = Math.floor(img.h * 0.75);
  for (let y = y0; y < y1; y += 3) {
    for (let x = x0; x < x1; x += 3) {
      const i = (y * img.w + x) * 4;
      vals.push(0.2126 * img.rgba[i] + 0.7152 * img.rgba[i + 1] + 0.0722 * img.rgba[i + 2]);
    }
  }
  const mean = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
  const varr = vals.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, vals.length);
  return Math.sqrt(varr);
}

function inkFraction(
  img: { w: number; h: number; rgba: Float32Array },
  bg: BgMode,
  paletteId: string,
): number {
  const p = effectivePalette(getPalette(paletteId), bg);
  const [gr, gg, gb] = parseHexLuma(p.bg);
  let diff = 0;
  let total = 0;
  for (let y = 4; y < img.h - 4; y += 3) {
    for (let x = 4; x < img.w - 4; x += 3) {
      const i = (y * img.w + x) * 4;
      const d =
        Math.abs(img.rgba[i] - gr) + Math.abs(img.rgba[i + 1] - gg) + Math.abs(img.rgba[i + 2] - gb);
      if (d > 0.1) diff++;
      total++;
    }
  }
  return diff / Math.max(1, total);
}

function main(): void {
  (globalThis as Record<string, unknown>).document = makeDocument();
  const outDir = path.join(process.cwd(), 'review');
  fs.mkdirSync(outDir, { recursive: true });

  const CELL = 330;
  const LABEL_H = 34;
  const GAP = 24;
  const MARGIN = 28;
  const HEADER = 64;
  const COLS = 3;
  const ROWS = 4;
  const sheetW = MARGIN * 2 + COLS * CELL + (COLS - 1) * GAP;
  const rowH = CELL + LABEL_H + 14;
  const sheetH = HEADER + ROWS * rowH + MARGIN;
  const sheet = new Float32Array(sheetW * sheetH * 4);
  const PAPER: [number, number, number] = [0.949, 0.933, 0.902];
  const INK: [number, number, number] = [0.114, 0.102, 0.086];
  for (let i = 0; i < sheet.length; i += 4) {
    sheet[i] = PAPER[0];
    sheet[i + 1] = PAPER[1];
    sheet[i + 2] = PAPER[2];
    sheet[i + 3] = 1;
  }
  drawLabel(
    sheet,
    sheetW,
    'IMPRINT - NEW MEDIUMS - COLLAGE / INK / STRANDS / RIDGES - 12 PRODUCTION RENDERS',
    MARGIN,
    22,
    2,
    INK,
  );

  const failures: string[] = [];
  const notes: string[] = [];

  TASKS.forEach((task, idx) => {
    const data = task.data();
    let dw: number;
    let dh: number;
    if (task.format === 'portrait') {
      dw = Math.round(CELL * 0.8);
      dh = CELL;
    } else if (task.format === 'landscape') {
      dw = CELL;
      dh = Math.round(CELL / 1.25);
    } else {
      dw = CELL;
      dh = CELL;
    }
    const SS = 2;
    const canvas = new ShimCanvas();
    renderPrint(canvas as unknown as HTMLCanvasElement, dw * SS, dh * SS, {
      studio: task.studio,
      data,
      settings: {
        styleId: task.styleId,
        paletteId: task.paletteId,
        formatId: task.format,
        bgMode: task.bg,
        frameMode: 'art',
        density: 1,
        ink: 1,
        variation: task.variation,
      },
      studioLabel: task.group,
    });
    const img = downsample(canvas, dw, dh);

    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    const cellX = MARGIN + col * (CELL + GAP);
    const cellY = HEADER + row * rowH;
    const artX = cellX + Math.floor((CELL - dw) / 2);
    const artY = cellY + Math.floor((CELL - dh) / 2);
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const si = (y * img.w + x) * 4;
        const a = img.rgba[si + 3];
        const di = ((artY + y) * sheetW + (artX + x)) * 4;
        sheet[di] = img.rgba[si] * a + PAPER[0] * (1 - a);
        sheet[di + 1] = img.rgba[si + 1] * a + PAPER[1] * (1 - a);
        sheet[di + 2] = img.rgba[si + 2] * a + PAPER[2] * (1 - a);
        sheet[di + 3] = 1;
      }
    }
    for (let y = -1; y <= dh; y++) {
      for (let x = -1; x <= dw; x++) {
        const edge = x === -1 || y === -1 || x === dw || y === dh;
        if (!edge) continue;
        const px = artX + x;
        const py = artY + y;
        if (px < 0 || py < 0 || px >= sheetW || py >= sheetH) continue;
        const i = (py * sheetW + px) * 4;
        sheet[i] = 0.75;
        sheet[i + 1] = 0.72;
        sheet[i + 2] = 0.66;
      }
    }
    drawLabel(sheet, sheetW, task.label, cellX, cellY + CELL + 7, 2, INK);
    drawLabel(sheet, sheetW, task.sub, cellX, cellY + CELL + 23, 1, [0.45, 0.42, 0.38]);

    const corners = cornerLuma(img);
    const expected = groundLuma(task.bg, task.paletteId);
    if (Math.abs(corners - expected) > 0.12) {
      failures.push(`${task.label}: ground at corners off (luma ${corners.toFixed(2)}, expected ${expected.toFixed(2)})`);
    }
    if (isDarkGround(task.bg, task.paletteId) && corners >= 0.34) {
      failures.push(`${task.label}: dark ground not dark (corner luma ${corners.toFixed(2)})`);
    }
    const variance = centerVariance(img);
    if (variance < 0.022) {
      failures.push(`${task.label}: centre appears flat (std ${variance.toFixed(3)})`);
    }
    const ink = inkFraction(img, task.bg, task.paletteId);
    if (ink < 0.04 || ink > 0.98) {
      failures.push(`${task.label}: ink coverage out of range (${(ink * 100).toFixed(1)}%)`);
    } else {
      notes.push(
        `${task.label}: corner luma ${corners.toFixed(2)}, centre std ${variance.toFixed(2)}, ink ${(ink * 100).toFixed(0)}%`,
      );
    }
  });

  const sheetPath = path.join(outDir, 'studios-contact-sheet.png');
  fs.writeFileSync(sheetPath, encodePNG(sheetW, sheetH, sheet));

  console.log('=== New mediums visual verification (software rasterizer, production renderer) ===');
  console.log(`Contact sheet : ${sheetPath}`);
  console.log(`Renders       : ${TASKS.length} artworks (${sheetW}x${sheetH} sheet)`);
  for (const n of notes) console.log(`  ok   ${n}`);
  if (failures.length > 0) {
    console.log('FAILURES:');
    for (const f of failures) console.log(`  FAIL ${f}`);
    process.exit(1);
  }
  console.log('All pixel-level checks passed.');
  console.log(
    'NOTE: rendered in Node via the Canvas2D software rasterizer (scripts/shim.ts) running the production renderPrint pipeline; no browser was available, so browser anti-aliasing/compositing could not be inspected directly.',
  );
  process.exit(0);
}

main();
