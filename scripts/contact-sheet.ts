import * as fs from 'fs';
import * as path from 'path';
import { ShimCanvas, downsample, encodePNG, makeDocument } from './shim';
import { renderPrint } from '../src/engine/render';
import { analyzeDay, SAMPLE_DAY, type DayActivity, type MoodId } from '../src/engine/analyze/day';
import { buildDayprintData } from '../src/engine/analyze/printData';
import type { BgMode, FormatId, StyleId } from '../src/engine/types';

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
  '4': "...#./..##./.#.#./#..#./#####/...#./...#.",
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

interface Config {
  style: StyleId;
  mood: MoodId;
  bg: BgMode;
  format: FormatId;
  input: 'sample' | 'sparse' | 'dense';
  variation: number;
}

const SPARSE: DayActivity[] = [
  { id: 's1', name: 'Morning walk', minutes: 240, category: 'move' },
];
const DENSE: DayActivity[] = SAMPLE_DAY.concat([
  { id: 'd8', name: 'Journaling', minutes: 25, category: 'learn' },
  { id: 'd9', name: 'Call home', minutes: 40, category: 'connect' },
]);

const STYLE_NAMES: Record<string, string> = {
  fluid: 'FLUID',
  mosaic: 'MOSAIC',
  flow: 'ARCS',
  orbit: 'ROSETTE',
};

function buildConfigs(): Config[] {
  const styles: StyleId[] = ['fluid', 'mosaic', 'flow', 'orbit'];
  const base: Omit<Config, 'style'>[] = [
    { mood: 'calm', bg: 'paper', format: 'square', input: 'sample', variation: 11 },
    { mood: 'playful', bg: 'paper', format: 'portrait', input: 'sample', variation: 222 },
    { mood: 'restless', bg: 'midnight', format: 'landscape', input: 'sample', variation: 333 },
    { mood: 'calm', bg: 'paper', format: 'square', input: 'sparse', variation: 444 },
    { mood: 'playful', bg: 'midnight', format: 'square', input: 'dense', variation: 555 },
    { mood: 'restless', bg: 'paper', format: 'portrait', input: 'dense', variation: 666 },
  ];
  const configs: Config[] = [];
  for (const style of styles) {
    for (const b of base) configs.push({ style, ...b });
  }
  return configs;
}

function dataFor(cfg: Config) {
  const activities = cfg.input === 'sparse' ? SPARSE : cfg.input === 'dense' ? DENSE : SAMPLE_DAY;
  return buildDayprintData(analyzeDay({ activities, mood: cfg.mood }), cfg.mood);
}

const TERRA_BG_LUMA = (() => {
  const num = parseInt('F2E5D8', 16);
  return (
    (0.2126 * ((num >> 16) & 255) + 0.7152 * ((num >> 8) & 255) + 0.0722 * (num & 255)) / 255
  );
})();

function cornerLuma(img: { w: number; h: number; rgba: Float32Array }): number {
  const patches: [number, number][] = [
    [6, 6],
    [img.w - 14, 6],
    [6, img.h - 14],
    [img.w - 14, img.h - 14],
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

const FORMAT_RATIO: Record<FormatId, number> = {
  square: 1,
  portrait: 0.8,
  landscape: 1.25,
};

function main(): void {
  (globalThis as Record<string, unknown>).document = makeDocument();

  const outDir = path.join(process.cwd(), 'review');
  fs.mkdirSync(outDir, { recursive: true });

  const configs = buildConfigs();
  const CELL = 252;
  const LABEL_H = 24;
  const GAP = 16;
  const MARGIN = 28;
  const HEADER = 64;
  const COLS = 6;
  const ROWS = 4;
  const sheetW = MARGIN * 2 + COLS * CELL + (COLS - 1) * GAP;
  const rowH = CELL + LABEL_H + 12;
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
  drawLabel(sheet, sheetW, 'IMPRINT - DAYPRINT VISUAL VERIFICATION - 24 RENDERS, PRODUCTION RENDERER', MARGIN, 22, 2, INK);

  const failures: string[] = [];
  const notes: string[] = [];

  configs.forEach((cfg, idx) => {
    const data = dataFor(cfg);
    const ratio = FORMAT_RATIO[cfg.format];
    let dw: number;
    let dh: number;
    if (cfg.format === 'portrait') {
      dw = Math.round(CELL * 0.8);
      dh = CELL;
    } else if (cfg.format === 'landscape') {
      dw = CELL;
      dh = Math.round(CELL / 1.25);
    } else {
      dw = CELL;
      dh = CELL;
    }
    const SS = 2;
    const canvas = new ShimCanvas();
    renderPrint(
      canvas as unknown as HTMLCanvasElement,
      dw * SS,
      dh * SS,
      {
        studio: 'dayprint',
        data,
        settings: {
          styleId: cfg.style,
          paletteId: 'terracotta',
          formatId: cfg.format,
          bgMode: cfg.bg,
          frameMode: 'art',
          density: 1,
          ink: 1,
          variation: cfg.variation,
        },
        studioLabel: 'DAYPRINT',
      },
    );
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
        const edge =
          x === -1 || y === -1 || x === dw || y === dh
            ? [0.75, 0.72, 0.66]
            : null;
        if (!edge) continue;
        const px = artX + x;
        const py = artY + y;
        if (px < 0 || py < 0 || px >= sheetW || py >= sheetH) continue;
        const i = (py * sheetW + px) * 4;
        sheet[i] = edge[0];
        sheet[i + 1] = edge[1];
        sheet[i + 2] = edge[2];
      }
    }
    const label = `${STYLE_NAMES[cfg.style]} - ${cfg.mood.toUpperCase()}`;
    const sub = `SEED ${cfg.variation} - ${cfg.bg === 'midnight' ? 'MIDNIGHT' : 'LIGHT'} - ${cfg.input.toUpperCase()}`;
    drawLabel(sheet, sheetW, label, cellX, cellY + CELL + 2, 2, INK);
    drawLabel(sheet, sheetW, sub, cellX, cellY + CELL + 14, 2, [0.45, 0.42, 0.38]);

    const corners = cornerLuma(img);
    if (cfg.bg === 'midnight') {
      if (corners >= 0.34) {
        failures.push(
          `${STYLE_NAMES[cfg.style]}/${cfg.mood}/midnight: corners not dark (luma ${corners.toFixed(2)})`,
        );
      } else {
        notes.push(
          `${STYLE_NAMES[cfg.style]}/${cfg.mood}/midnight: dark ground retained (corner luma ${corners.toFixed(2)})`,
        );
      }
    } else if (Math.abs(corners - TERRA_BG_LUMA) > 0.16) {
      failures.push(
        `${STYLE_NAMES[cfg.style]}/${cfg.mood}/light: corners deviate from paper ground (luma ${corners.toFixed(2)})`,
      );
    }
    const variance = centerVariance(img);
    if (variance < 0.025) {
      failures.push(
        `${STYLE_NAMES[cfg.style]}/${cfg.mood}/${cfg.bg}: center appears flat (std ${variance.toFixed(3)})`,
      );
    }
  });

  const sheetPng = encodePNG(sheetW, sheetH, sheet);
  const sheetPath = path.join(outDir, 'dayprint-contact-sheet.png');
  fs.writeFileSync(sheetPath, sheetPng);

  const exportCanvas = new ShimCanvas();
  const exportData = dataFor({ style: 'fluid', mood: 'calm', bg: 'paper', format: 'square', input: 'sample', variation: 777 });
  renderPrint(exportCanvas as unknown as HTMLCanvasElement, 2400, 2400, {
    studio: 'dayprint',
    data: exportData,
    settings: {
      styleId: 'fluid',
      paletteId: 'terracotta',
      formatId: 'square',
      bgMode: 'paper',
      frameMode: 'art',
      density: 1,
      ink: 1,
      variation: 777,
    },
    studioLabel: 'DAYPRINT',
  });
  if (exportCanvas.width !== 2400 || exportCanvas.height !== 2400) {
    failures.push(`2400px export has wrong dimensions: ${exportCanvas.width}x${exportCanvas.height}`);
  }
  const exportPath = path.join(outDir, 'dayprint-export-2400.png');
  fs.writeFileSync(exportPath, encodePNG(2400, 2400, exportCanvas.buf));

  const small = new ShimCanvas();
  renderPrint(small as unknown as HTMLCanvasElement, 600, 600, {
    studio: 'dayprint',
    data: exportData,
    settings: {
      styleId: 'fluid',
      paletteId: 'terracotta',
      formatId: 'square',
      bgMode: 'paper',
      frameMode: 'art',
      density: 1,
      ink: 1,
      variation: 777,
    },
    studioLabel: 'DAYPRINT',
  });
  const smallImg = downsample(small, 150, 150);
  const bigImg = downsample(exportCanvas, 150, 150);
  let diff = 0;
  for (let i = 0; i < 150 * 150 * 4; i += 4) {
    diff +=
      Math.abs(smallImg.rgba[i] - bigImg.rgba[i]) +
      Math.abs(smallImg.rgba[i + 1] - bigImg.rgba[i + 1]) +
      Math.abs(smallImg.rgba[i + 2] - bigImg.rgba[i + 2]);
  }
  diff /= 150 * 150 * 3;
  if (diff > 0.08) {
    failures.push(`preview/export consistency: mean channel diff ${diff.toFixed(4)} exceeds tolerance`);
  }
  notes.push(`preview/export consistency: mean channel diff ${diff.toFixed(4)} (600px vs 2400px, same seed)`);

  console.log('=== Dayprint visual verification (software rasterizer, production renderer) ===');
  console.log(`Contact sheet : ${sheetPath}`);
  console.log(`2400px export : ${exportPath}`);
  console.log(`Renders       : ${configs.length} artworks (6 per style), ${sheetW}x${sheetH} sheet`);
  for (const n of notes) console.log(`  ok   ${n}`);
  if (failures.length > 0) {
    console.log('FAILURES:');
    for (const f of failures) console.log(`  FAIL ${f}`);
    process.exit(1);
  }
  console.log('All pixel-level checks passed.');
  console.log(
    'NOTE: rendered in Node via a Canvas2D software rasterizer (scripts/shim.ts) running the production renderPrint pipeline; no browser was available, so browser-specific anti-aliasing/dithering could not be visually inspected.',
  );
  process.exit(0);
}

main();
