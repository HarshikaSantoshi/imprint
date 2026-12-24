import { accentAt, withAlpha } from '../palettes';
import { FONT_SERIF } from '../frame';
import { clamp, hashString, mulberry32 } from '../rng';
import { clearBlend, setLayerBlend, type DrawEnv, type PlanEnv, type StyleDef } from '../styles/common';
import { chooseFocalWord } from '../analyze/text';
import { wordSurface } from '../wordprintPoem';
import type { FieldRect, PrintData, WordToken } from '../types';

function estWidth(text: string, size: number, weight: number): number {
  return text.length * size * (weight >= 650 ? 0.56 : 0.5);
}

function makeMeasure(env: PlanEnv) {
  return (text: string, size: number, weight: number, italic: boolean): number => {
    if (env.measure) {
      return env.measure(text, `${italic ? 'italic ' : ''}${weight} ${size}px ${FONT_SERIF}`);
    }
    return estWidth(text, size, weight);
  };
}

export function resolveFocal(data: PrintData): { idx: number; token: WordToken } | null {
  const words = data.words ?? [];
  if (words.length === 0) return null;
  if (data.focal) {
    const fl = data.focal.toLowerCase();
    const idx = words.findIndex((w) => w.t.toLowerCase() === fl);
    if (idx >= 0) return { idx, token: words[idx] };
  }
  const t = chooseFocalWord(words);
  if (!t) return null;
  const tl = t.toLowerCase();
  const idx = words.findIndex((w) => w.t.toLowerCase() === tl);
  return idx >= 0 ? { idx, token: words[idx] } : null;
}

function glyphForLegend(label: string): string | null {
  const key = label.split(' ')[0].toLowerCase();
  const map: Record<string, string> = {
    commas: ',',
    periods: '.',
    exclamations: '!',
    questions: '?',
    semicolons: ';',
    colons: ':',
    quotes: '“',
    dashes: '—',
    ellipses: '…',
    parentheses: '(',
  };
  return map[key] ?? null;
}

function fitSize(
  text: string,
  maxWidth: number,
  maxHeight: number,
  weight: number,
  italic: boolean,
  measure: (t: string, s: number, w: number, i: boolean) => number,
): number {
  const at100 = measure(text, 100, weight, italic);
  if (at100 <= 0) return maxHeight;
  const byWidth = (100 * maxWidth) / at100;
  return clamp(byWidth, 12, maxHeight);
}

function clampToField(
  p: { x: number; y: number },
  size: number,
  field: FieldRect,
): { x: number; y: number } {
  return {
    x: clamp(p.x, field.x + size * 0.42, field.x + field.w - size * 0.42),
    y: clamp(p.y, field.y + size * 0.42, field.y + field.h - size * 0.42),
  };
}

interface PosterItem {
  text: string;
  x: number;
  y: number;
  size: number;
  rot: number;
  weight: number;
  italic: boolean;
  colorIdx: number;
  alpha: number;
  layer: number;
  multiply?: boolean;
}

interface PosterPlan {
  items: PosterItem[];
  glyphs: { ch: string; x: number; y: number; size: number; rot: number; colorIdx: number }[];
}

export function planPoster(data: PrintData, env: PlanEnv): PosterPlan {
  const { field, rng } = env;
  const measure = makeMeasure(env);
  const words = (data.words ?? []).slice(0, 120);
  if (words.length === 0) return { items: [], glyphs: [] };
  const focal = resolveFocal(data);
  const items: PosterItem[] = [];
  const single = words.length === 1;
  const sparse = words.length <= 12;

  if (focal) {
    const heroSize = fitSize(focal.token.t, field.w * 0.74, Math.min(field.h * 0.2, 170), 800, true, measure);
    const pos = clampToField(
      {
        x: field.x + field.w / 2,
        y: single ? field.y + field.h / 2 : field.y + field.h * 0.3,
      },
      heroSize,
      field,
    );
    items.push({
      text: focal.token.t,
      x: pos.x,
      y: pos.y,
      size: heroSize,
      rot: (rng() - 0.5) * 0.05,
      weight: 800,
      italic: true,
      colorIdx: -1,
      alpha: 0.96,
      layer: 3,
    });
    const echoCount = single ? 4 : Math.min(focal.token.c - 1, 3);
    for (let k = 1; k <= echoCount; k++) {
      items.push({
        text: focal.token.t,
        x: pos.x + heroSize * 0.13 * k,
        y: pos.y + heroSize * 0.15 * k,
        size: heroSize * (single ? 0.92 : 0.7),
        rot: (rng() - 0.5) * 0.05,
        weight: 800,
        italic: true,
        colorIdx: 0,
        alpha: 0.26 - k * 0.05,
        layer: 1,
        multiply: true,
      });
    }
  }

  if (sparse && !single) {
    const phrase = words.map((w) => w.t).join(' ');
    let phraseSize = clamp(field.w * 0.07, 18, 56);
    let lines: string[] = [];
    for (let attempt = 0; attempt < 10; attempt++) {
      lines = wrapText(phrase, field.w * 0.8, phraseSize, 450, false, measure);
      if (lines.length <= 3 || phraseSize <= 15) break;
      phraseSize -= 2;
    }
    const lh = phraseSize * 1.55;
    const startY = field.y + field.h * 0.52;
    lines.slice(0, 4).forEach((line, li) => {
      const lw = measure(line, phraseSize, 450, false);
      let x = field.x + field.w / 2 - lw / 2;
      for (const word of line.split(' ')) {
        const ww = measure(word, phraseSize, 450, false);
        items.push({
          text: word,
          x: clamp(x + ww / 2, field.x + ww / 2, field.x + field.w - ww / 2),
          y: startY + li * lh,
          size: phraseSize,
          rot: 0,
          weight: 450,
          italic: false,
          colorIdx: -1,
          alpha: 0.88,
          layer: 4,
        });
        x += ww + measure(' ', phraseSize, 450, false);
      }
    });
  } else {
    const repeatedSeen = new Set<string>();
    const repeated: WordToken[] = [];
    for (const w of words) {
      const lw = w.t.toLowerCase();
      if (w.c > 1 && lw !== focal?.token.t.toLowerCase() && !repeatedSeen.has(lw)) {
        repeatedSeen.add(lw);
        repeated.push(w);
      }
    }
    repeated.sort((a, b) => b.c - a.c || b.t.length - a.t.length);
    const maxC = Math.max(1, ...repeated.map((r) => r.c));
    repeated.slice(0, 4).forEach((w, i) => {
      const size = clamp(field.w * (0.022 + 0.03 * (w.c / maxC)), 15, 58);
      const y = field.y + field.h * (0.14 + i * 0.15);
      const pos = clampToField({ x: field.x + field.w * 0.07, y }, size * 1.4, field);
      items.push({
        text: w.t,
        x: pos.x,
        y: pos.y,
        size,
        rot: -Math.PI / 2,
        weight: 700,
        italic: rng() < 0.4,
        colorIdx: i % 5,
        alpha: 0.92,
        layer: 2,
      });
    });

    const blockTokens = words.slice(0, 60);
    const phrase =
      blockTokens.map((w) => w.t).join(' ') + (words.length > 60 ? ' …' : '');
    let blockSize = 14;
    let lines: string[] = [];
    for (let attempt = 0; attempt < 8; attempt++) {
      lines = wrapText(phrase, field.w * 0.6, blockSize, 400, false, measure);
      if (lines.length * blockSize * 1.55 <= field.h * 0.3 || blockSize <= 10) break;
      blockSize -= 1;
    }
    lines = lines.slice(0, Math.floor((field.h * 0.3) / (blockSize * 1.55)));
    const lh = blockSize * 1.55;
    const startY = field.y + field.h * 0.94 - (lines.length - 1) * lh;
    lines.forEach((line, li) => {
      let x = field.x + field.w * 0.36;
      for (const word of line.split(' ')) {
        const ww = measure(word, blockSize, 400, false);
        items.push({
          text: word,
          x: clamp(x + ww / 2, field.x + ww / 2, field.x + field.w - ww / 2),
          y: startY + li * lh,
          size: blockSize,
          rot: 0,
          weight: 400,
          italic: false,
          colorIdx: -1,
          alpha: 0.8,
          layer: 4,
        });
        x += ww + measure(' ', blockSize, 400, false);
      }
    });
  }

  const glyphs: PosterPlan['glyphs'] = [];
  const legends = data.legend.slice(0, 2);
  const corners = [
    { x: field.x + field.w * 0.9, y: field.y + field.h * 0.1 },
    { x: field.x + field.w * 0.92, y: field.y + field.h * 0.58 },
  ];
  legends.forEach((l, i) => {
    const ch = glyphForLegend(l.label);
    if (!ch) return;
    glyphs.push({
      ch,
      x: corners[i % corners.length].x,
      y: corners[i % corners.length].y,
      size: field.w * (0.13 + rng() * 0.08),
      rot: (rng() - 0.5) * 0.2,
      colorIdx: (i + 2) % 5,
    });
  });

  return { items, glyphs };
}

function wrapText(
  text: string,
  maxWidth: number,
  size: number,
  weight: number,
  italic: boolean,
  measure: (t: string, s: number, w: number, i: boolean) => number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (measure(candidate, size, weight, italic) > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = candidate;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function drawPoster(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as PosterPlan;
  const { palette, midnight } = env;

  for (const g of plan.glyphs) {
    const color = accentAt(palette, g.colorIdx);
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.rot);
    ctx.font = `700 ${g.size}px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setLayerBlend(ctx, midnight);
    ctx.fillStyle = withAlpha(color, 0.12);
    ctx.fillText(g.ch, 0, 0);
    clearBlend(ctx);
    ctx.restore();
  }

  for (const layer of [1, 2, 3, 4]) {
    for (const it of plan.items.filter((i) => i.layer === layer)) {
      const color = it.colorIdx < 0 ? palette.ink : accentAt(palette, it.colorIdx);
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.rotate(it.rot);
      ctx.font = `${it.italic ? 'italic ' : ''}${it.weight} ${it.size}px ${FONT_SERIF}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (it.multiply) {
        setLayerBlend(ctx, midnight);
        ctx.fillStyle = withAlpha(color, it.alpha);
        ctx.fillText(it.text, 0, 0);
        clearBlend(ctx);
      } else {
        ctx.fillStyle = withAlpha(color, it.alpha);
        ctx.fillText(it.text, 0, 0);
      }
      ctx.restore();
    }
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

interface FlowWord {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
  rot: number;
  weight: number;
  colorIdx: number;
  italic: boolean;
}

interface FlowTextPlan {
  words: FlowWord[];
  hero: FlowWord | null;
  heroEchoes: { text: string; dx: number; dy: number; alpha: number }[];
  staff: { x: number; y: number }[];
}

export function planFlowText(data: PrintData, env: PlanEnv): FlowTextPlan {
  const { field, rng } = env;
  const measure = makeMeasure(env);
  const variation = clamp(data.scalar.variation, 0, 1);
  const words = (data.words ?? []).slice(0, 100);
  if (words.length === 0) {
    return { words: [], hero: null, heroEchoes: [], staff: [] };
  }
  const focal = resolveFocal(data);
  const maxC = words.reduce((m, w) => Math.max(m, w.c), 1);
  const sparse = words.length <= 10;
  const single = words.length === 1;

  const heroArea = !sparse && focal ? field.h * 0.24 : 0;
  const availH = field.h * 0.94 - heroArea;
  const maxLines = sparse ? 3 : 6;

  let fontSize = single
    ? fitSize(words[0].t, field.w * 0.72, Math.min(field.h * 0.34, 200), 500, false, measure)
    : sparse
      ? clamp(field.h * 0.13, 26, 80)
      : clamp(field.h * 0.05, 13, 30);

  interface Line {
    items: FlowWord[];
    phase: number;
    amp: number;
    y0: number;
  }
  let lines: Line[] = [];
  let lineH = 0;

  for (let attempt = 0; attempt < 14; attempt++) {
    const amp = field.h * 0.03 * (0.5 + variation) + fontSize * 0.04;
    lineH = fontSize * 1.85 + amp * 1.7;
    lines = [];
    let cur: FlowWord[] = [];
    let x = field.x + 14;
    const gapBase = Math.max(6, fontSize * 0.42);
    for (const [wi, w] of words.entries()) {
      const isFocal = focal && wi === focal.idx;
      let size =
        fontSize *
        (0.8 + 0.5 * (w.c / maxC)) *
        clamp(8 / w.t.length, 0.68, 1.15);
      if (isFocal) size = Math.min(fontSize * 1.45, field.h * 0.16);
      let weight = w.c > 1 || isFocal ? 700 : 450;
      const italic = isFocal ? true : w.c > 1 && rng() < 0.4;
      let ww = measure(w.t, size, weight, italic);
      const rightLimit = field.x + field.w - 14 - size * 0.5;
      if (x + ww > rightLimit && cur.length > 0) {
        lines.push({ items: cur, phase: 0, amp, y0: 0 });
        cur = [];
        x = field.x + 14;
        if (lines.length >= maxLines) break;
      }
      if (x + ww > rightLimit && cur.length === 0) {
        const avail = rightLimit - x;
        if (avail > 60 && ww > 0) {
          size = Math.max(8, size * (avail / ww));
          weight = w.c > 1 || isFocal ? 700 : 450;
          ww = measure(w.t, size, weight, italic);
        }
      }
      cur.push({
        text: w.t,
        x: x + ww / 2,
        y: 0,
        w: ww,
        size,
        rot: 0,
        weight,
        colorIdx: isFocal ? -1 : w.c > 1 ? w.s % 5 : -1,
        italic,
      });
      x += ww + gapBase;
    }
    if (cur.length > 0 && lines.length < maxLines) {
      lines.push({ items: cur, phase: 0, amp, y0: 0 });
    }
    if (lines.length * lineH <= availH || fontSize <= 10) break;
    fontSize *= 0.9;
  }

  const startY = field.y + 10 + heroArea + Math.max(0, (availH - lines.length * lineH) / 2);
  lines.forEach((line, li) => {
    line.y0 = startY + li * lineH + lineH * 0.5;
    line.phase = rng() * Math.PI * 2;
    const curveY = (x: number) =>
      line.y0 + Math.sin(((x - field.x) / field.w) * Math.PI * 2.2 + line.phase) * line.amp;
    const slope = (x: number) => (curveY(x + 8) - curveY(x - 8)) / 16;
    for (const it of line.items) {
      it.y = clamp(curveY(it.x), field.y + it.size * 0.6, field.y + field.h - it.size * 0.6);
      it.rot = Math.atan(slope(it.x));
    }
  });

  const flatWords = lines.flatMap((l) => l.items);
  if (single && flatWords.length === 1) {
    flatWords[0].x = field.x + field.w / 2;
  }

  let hero: FlowWord | null = null;
  const heroEchoes: FlowTextPlan['heroEchoes'] = [];
  if (!sparse && focal) {
    const heroSize = fitSize(focal.token.t, field.w * 0.5, Math.min(field.h * 0.13, 110), 800, true, measure);
    hero = {
      text: focal.token.t,
      x: field.x + field.w / 2,
      y: field.y + heroSize * 0.62 + 8,
      w: measure(focal.token.t, heroSize, 800, true),
      size: heroSize,
      rot: (rng() - 0.5) * 0.05,
      weight: 800,
      colorIdx: -1,
      italic: true,
    };
    const echoes = Math.min(focal.token.c - 1, 4);
    for (let k = 1; k <= echoes; k++) {
      heroEchoes.push({
        text: focal.token.t,
        dx: heroSize * 0.12 * k,
        dy: heroSize * 0.16 * k,
        alpha: 0.3 - k * 0.06,
      });
    }
  } else if (single && focal) {
    const echoes = Math.min(focal.token.c - 1, 3);
    for (let k = 1; k <= echoes; k++) {
      heroEchoes.push({
        text: focal.token.t,
        dx: fontSize * 0.14 * k,
        dy: fontSize * 0.18 * k,
        alpha: 0.28 - k * 0.07,
      });
    }
  }

  const staff: FlowTextPlan['staff'] = data.marks.slice(0, 40).map((m) => ({
    x: field.x + 8 + clamp(m.position, 0, 1) * (field.w - 16),
    y: field.y + field.h - 8,
  }));

  return { words: flatWords, hero, heroEchoes, staff };
}

export function drawFlowText(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as FlowTextPlan;
  const { palette, midnight } = env;

  for (const w of plan.words) {
    const color = w.colorIdx < 0 ? palette.ink : accentAt(palette, w.colorIdx);
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(w.rot);
    ctx.font = `${w.italic ? 'italic ' : ''}${w.weight} ${w.size}px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = withAlpha(color, w.colorIdx < 0 ? 0.86 : 0.92);
    ctx.fillText(w.text, 0, 0);
    ctx.restore();
  }

  if (plan.hero) {
    const h = plan.hero;
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(h.rot);
    ctx.font = `italic 800 ${h.size}px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const e of plan.heroEchoes) {
      setLayerBlend(ctx, midnight);
      ctx.fillStyle = withAlpha(accentAt(palette, 0), e.alpha);
      ctx.fillText(e.text, e.dx, e.dy);
      clearBlend(ctx);
    }
    ctx.fillStyle = withAlpha(palette.ink, 0.96);
    ctx.fillText(h.text, 0, 0);
    ctx.restore();
  }

  ctx.fillStyle = withAlpha(accentAt(palette, 3), 0.8);
  for (const s of plan.staff) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-2, -2, 4, 4);
    ctx.restore();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

interface SpiralWord {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
  rot: number;
  weight: number;
  colorIdx: number;
  italic: boolean;
}

interface SpiralPlan {
  cx: number;
  cy: number;
  R: number;
  mode: 'rings' | 'spiral';
  words: SpiralWord[];
  hero: SpiralWord | null;
  hairlines: number[];
  ticks: { x: number; y: number; rot: number }[];
}

export function planSpiral(data: PrintData, env: PlanEnv): SpiralPlan {
  const { field, rng } = env;
  const measure = makeMeasure(env);
  const allWords = data.words ?? [];
  const words = allWords.slice(0, 110);
  const cx = field.x + field.w / 2 + (rng() - 0.5) * field.w * 0.04;
  const cy = field.y + field.h / 2 + (rng() - 0.5) * field.h * 0.04;
  const R = Math.min(field.w, field.h) / 2 - 18;
  if (words.length === 0) {
    return { cx, cy, R, mode: 'rings', words: [], hero: null, hairlines: [], ticks: [] };
  }
  const focal = resolveFocal(data);
  const maxC = words.reduce((m, w) => Math.max(m, w.c), 1);

  let hero: SpiralWord | null = null;
  if (focal) {
    const heroSize = fitSize(focal.token.t, R * 0.62, Math.min(R * 0.24, 120), 800, true, measure);
    hero = {
      text: focal.token.t,
      x: cx,
      y: cy,
      w: measure(focal.token.t, heroSize, 800, true),
      size: heroSize,
      rot: 0,
      weight: 800,
      colorIdx: -1,
      italic: true,
    };
  }

  const hairlines: number[] = [];
  const spiralWords: SpiralWord[] = [];

  if (words.length <= 12) {
    const phrase = words.map((w) => w.t).join(' ');
    const ringCount = clamp(1 + Math.floor((words.length - 1) / 4), 1, 3);
    const radii =
      ringCount === 1
        ? [R * 0.72]
        : ringCount === 2
          ? [R * 0.52, R * 0.88]
          : [R * 0.44, R * 0.66, R * 0.9];
    radii.forEach((r, j) => {
      hairlines.push(r - R * 0.05);
      let ringSize = clamp(R * 0.07, 15, 40);
      const circumference = 2 * Math.PI * r;
      let phraseLen = measure(phrase, ringSize, 450, false) + ringSize * 1.2;
      if (phraseLen > circumference) {
        ringSize = Math.max(11, ringSize * (circumference / phraseLen));
        phraseLen = measure(phrase, ringSize, 450, false) + ringSize * 1.2;
      }
      const repeats = clamp(Math.floor(circumference / phraseLen), 1, 3);
      let theta = rng() * Math.PI * 2 + j * 1.9;
      for (let rep = 0; rep < repeats; rep++) {
        for (const w of words) {
          const ww = measure(w.t, ringSize, 450, false);
          const adv = (ww + ringSize * 0.52) / r;
          const mid = theta + adv / 2;
          spiralWords.push({
            text: w.t,
            x: cx + Math.cos(mid) * r,
            y: cy + Math.sin(mid) * r,
            w: ww,
            size: ringSize,
            rot: mid + Math.PI / 2,
            weight: 450,
            colorIdx: j % 2 === 1 ? 1 : -1,
            italic: false,
          });
          theta += adv;
        }
        theta += (ringSize * 1.4) / r;
      }
    });
    return { cx, cy, R, mode: 'rings', words: spiralWords, hero, hairlines, ticks: [] };
  }

  const turns = clamp(2.2 + words.length / 45, 2.5, 4);
  const totalTheta = turns * Math.PI * 2;
  const rAt = (theta: number) => R * 0.26 + (R * 0.7) * (theta / totalTheta);
  let theta = -Math.PI / 2 + rng() * 0.4;
  words.forEach((w, wi) => {
    if (theta > totalTheta) return;
    const isFocal = focal && wi === focal.idx;
    let size =
      clamp(R * 0.05 * (0.75 + 0.5 * (w.c / maxC)) * clamp(7 / w.t.length, 0.62, 1.2), 10, R * 0.072);
    if (isFocal) size = Math.min(size * 1.35, R * 0.095);
    const weight = w.c > 1 || isFocal ? 700 : 450;
    const italic = isFocal ? true : rng() < 0.22;
    const r = rAt(theta);
    let ww = measure(w.t, size, weight, italic);
    let adv = (ww + size * 0.45) / r;
    if (adv > 0.5) {
      size = Math.max(8, size * (0.5 / adv));
      ww = measure(w.t, size, weight, italic);
      adv = (ww + size * 0.45) / r;
    }
    const mid = theta + adv / 2;
    spiralWords.push({
      text: w.t,
      x: cx + Math.cos(mid) * r,
      y: cy + Math.sin(mid) * r,
      w: ww,
      size,
      rot: mid + Math.PI / 2,
      weight,
      colorIdx: isFocal ? -1 : w.c > 1 ? w.s % 5 : -1,
      italic,
    });
    theta += adv + 0.025;
  });
  hairlines.push(R);

  const ticks: SpiralPlan['ticks'] = data.marks.slice(0, 24).map((m) => {
    const k = Math.floor(clamp(m.position, 0, 0.999) * words.length);
    const approxTheta = (k / words.length) * totalTheta;
    const r = rAt(approxTheta) + 14;
    const ang = -Math.PI / 2 + approxTheta;
    return {
      x: cx + Math.cos(ang) * r,
      y: cy + Math.sin(ang) * r,
      rot: ang,
    };
  });

  return { cx, cy, R, mode: 'spiral', words: spiralWords, hero, hairlines, ticks };
}

export function drawSpiral(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as SpiralPlan;
  const { palette, midnight, params } = env;

  ctx.strokeStyle = withAlpha(palette.ink, 0.1);
  ctx.lineWidth = 1;
  for (const r of plan.hairlines) {
    ctx.beginPath();
    ctx.arc(plan.cx, plan.cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const w of plan.words) {
    const color = w.colorIdx < 0 ? palette.ink : accentAt(palette, w.colorIdx);
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(w.rot);
    ctx.font = `${w.italic ? 'italic ' : ''}${w.weight} ${w.size}px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = withAlpha(color, w.colorIdx < 0 ? 0.85 : 0.92);
    ctx.fillText(w.text, 0, 0);
    ctx.restore();
  }

  if (plan.hero) {
    const h = plan.hero;
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(h.rot);
    ctx.font = `italic 800 ${h.size}px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setLayerBlend(ctx, midnight);
    ctx.fillStyle = withAlpha(accentAt(palette, 0), 0.28);
    ctx.fillText(h.text, h.size * 0.03, h.size * 0.04);
    clearBlend(ctx);
    ctx.fillStyle = withAlpha(palette.ink, 0.96);
    ctx.fillText(h.text, 0, 0);
    ctx.restore();
  }

  ctx.strokeStyle = withAlpha(accentAt(palette, 3), 0.8);
  ctx.lineWidth = 2.2 * params.ink;
  ctx.lineCap = 'round';
  for (const t of plan.ticks) {
    ctx.beginPath();
    ctx.moveTo(t.x + Math.cos(t.rot) * 4, t.y + Math.sin(t.rot) * 4);
    ctx.lineTo(t.x + Math.cos(t.rot) * 11, t.y + Math.sin(t.rot) * 11);
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export interface BlackoutBox {
  idx: number;
  text: string;
  x: number;
  y: number;
  w: number;
  line: number;
}

export interface BlackoutLayout {
  boxes: BlackoutBox[];
  fontSize: number;
  lineHeight: number;
}

export function layoutBlackout(
  words: WordToken[],
  field: FieldRect,
  measure: (text: string, fontSize: number) => number,
): BlackoutLayout {
  const list = words;
  if (list.length === 0) return { boxes: [], fontSize: 15, lineHeight: 24 };
  const pad = Math.max(10, Math.min(field.w, field.h) * 0.028);
  const availW = field.w - pad * 2;
  const availH = field.h - pad * 2;
  const maxFs = Math.floor(Math.max(48, Math.min(field.h * 0.22, 180)));
  for (let fs = maxFs; fs >= 5; fs--) {
    const lh = fs * 1.42;
    const layout = wrapBlackout(list, field, fs, measure, lh, pad, availW);
    const totalH = (layout.lines - 1) * lh + fs * 1.12;
    if (layout.maxWidth <= availW + 0.5 && totalH <= availH) {
      return justifyBlackout(layout, availW, availH);
    }
  }
  return { boxes: [], fontSize: 5, lineHeight: 7 };
}

function wrapBlackout(
  words: WordToken[],
  field: FieldRect,
  fs: number,
  measure: (text: string, fontSize: number) => number,
  lh: number,
  pad: number,
  availW: number,
): { boxes: BlackoutBox[]; lines: number; fs: number; lh: number; maxWidth: number } {
  const boxes: BlackoutBox[] = [];
  const spaceW = measure(' ', fs);
  const startX = field.x + pad;
  let x = startX;
  let line = 0;
  let lineFirst = 0;
  let maxWidth = 0;
  words.forEach((w, i) => {
    const text = wordSurface(w);
    const ww = measure(text, fs);
    if (x + ww > startX + availW && i > lineFirst) {
      line += 1;
      x = startX;
      lineFirst = i;
    }
    boxes.push({
      idx: i,
      text,
      x,
      y: field.y + pad + line * lh + fs * 0.82,
      w: ww,
      line,
    });
    const lineEnd = x + ww;
    maxWidth = Math.max(maxWidth, lineEnd - startX);
    x = lineEnd + spaceW;
  });
  return { boxes, lines: line + 1, fs, lh, maxWidth };
}

function justifyBlackout(
  layout: { boxes: BlackoutBox[]; lines: number; fs: number; lh: number },
  availW: number,
  availH: number,
): BlackoutLayout {
  const { boxes, fs, lh, lines } = layout;
  const totalH = (lines - 1) * lh + fs * 1.12;
  const offsetY = Math.max(0, (availH - totalH) / 2);
  if (offsetY > 0) {
    for (const b of boxes) b.y += offsetY;
  }
  for (let li = 0; li < lines; li++) {
    const inLine = boxes.filter((b) => b.line === li);
    if (inLine.length < 2 || li === lines - 1) continue;
    const first = inLine[0];
    const last = inLine[inLine.length - 1];
    const natural = last.x + last.w - first.x;
    const extra = availW - natural;
    if (extra <= 0) continue;
    const gaps = inLine.length - 1;
    const per = Math.min(extra / gaps, fs * 1.3);
    let shift = 0;
    for (let k = 1; k < inLine.length; k++) {
      shift += per;
      inLine[k].x += shift;
    }
  }
  return { boxes, fontSize: fs, lineHeight: lh };
}

type Treatment = 'bar' | 'brush' | 'hatch';

interface BlackoutPlan {
  boxes: BlackoutBox[];
  fontSize: number;
  lineHeight: number;
  keptSet: number[];
  treatments: Treatment[];
  underlineWobble: number[][];
}

export function planBlackout(data: PrintData, env: PlanEnv): BlackoutPlan {
  const words = data.words ?? [];
  const field = env.field;
  const keptSet = data.kept ?? [];
  const measure =
    env.measure ??
    ((text: string, font: string) => {
      const px = font.match(/(\d+(?:\.\d+)?)px/);
      return text.length * (px ? parseFloat(px[1]) : 24) * 0.5;
    });
  const layout = layoutBlackout(words, field, (t, fs) => measure(t, `500 ${fs}px ${FONT_SERIF}`));

  const stableSeed =
    (hashString(JSON.stringify(words.slice(0, 60))) ^ Math.imul(env.params.variation + 1, 2654435761)) >>> 0;
  const rng = mulberry32(stableSeed);
  const treatments: Treatment[] = words.map(() => {
    const r = rng();
    return r < 0.62 ? 'bar' : r < 0.84 ? 'brush' : 'hatch';
  });
  const underlineWobble: number[][] = words.map(() => [
    (rng() - 0.5) * 8,
    (rng() - 0.5) * 6,
    (rng() - 0.5) * 8,
  ]);

  return {
    boxes: layout.boxes,
    fontSize: layout.fontSize,
    lineHeight: layout.lineHeight,
    keptSet,
    treatments,
    underlineWobble,
  };
}

export function drawBlackout(ctx: CanvasRenderingContext2D, rawPlan: object, env: DrawEnv): void {
  const plan = rawPlan as BlackoutPlan;
  const { palette, params } = env;
  const ink = palette.ink;
  const fs = plan.fontSize;
  const kept = new Set(plan.keptSet);

  ctx.font = `500 ${fs}px ${FONT_SERIF}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = withAlpha(ink, 0.82);
  for (const b of plan.boxes) {
    ctx.fillText(b.text, b.x, b.y);
  }

  for (const b of plan.boxes) {
    if (kept.has(b.idx)) continue;
    const treatment = plan.treatments[b.idx % plan.treatments.length] ?? 'bar';
    const bx = b.x - 5;
    const bw = b.w + 10;
    const by = b.y - fs * 0.78;
    const bh = fs * 1.02;
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((b.idx * 37) % 11 - 5) * 0.002);
    ctx.translate(-cx, -cy);
    if (treatment === 'bar') {
      ctx.fillStyle = withAlpha(ink, 0.97);
      roundRect(ctx, bx, by, bw, bh, bh * 0.3);
      ctx.fill();
    } else if (treatment === 'brush') {
      ctx.fillStyle = withAlpha(ink, 0.96);
      roundRect(ctx, bx, by, bw, bh, bh * 0.48);
      ctx.fill();
      ctx.fillStyle = withAlpha(ink, 0.85);
      roundRect(ctx, bx - 3, by + bh * 0.18, bw * 0.4, bh * 0.72, bh * 0.36);
      ctx.fill();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.clip();
      ctx.strokeStyle = withAlpha(ink, 0.9);
      ctx.lineWidth = 2.6 * params.ink;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const o = bx + (i * bw) / 5 - bh;
        ctx.moveTo(o, by + bh + 2);
        ctx.lineTo(o + bh, by - 2);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  for (const b of plan.boxes) {
    if (!kept.has(b.idx)) continue;
    const wob = plan.underlineWobble[b.idx % plan.underlineWobble.length] ?? [0, 0, 0];
    const color = accentAt(palette, b.idx % 5);
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y);
    ctx.rotate(0.004);
    ctx.translate(-(b.x + b.w / 2), -b.y);
    ctx.strokeStyle = withAlpha(color, 0.85);
    ctx.lineWidth = 2.6 * params.ink;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(b.x - 4, b.y + fs * 0.3 + wob[0] * 0.3);
    ctx.quadraticCurveTo(
      b.x + b.w / 2,
      b.y + fs * 0.3 + wob[1] * 0.4,
      b.x + b.w + 4,
      b.y + fs * 0.3 + wob[2] * 0.3,
    );
    ctx.stroke();
    ctx.restore();

    ctx.font = `500 ${fs}px ${FONT_SERIF}`;
    ctx.fillStyle = withAlpha(ink, 0.95);
    ctx.fillText(b.text, b.x + 0.7, b.y);
    ctx.fillText(b.text, b.x, b.y);
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export const WORD_GEOMETRY: StyleDef = {
  id: 'wordprint-geometry',
  label: 'Poster',
  blurb: 'A typographic poster — the focal word set large, repetition as layered echoes, the text set readable below.',
  plan: planPoster,
  draw: drawPoster,
};

export const WORD_FLOW: StyleDef = {
  id: 'wordprint-flow',
  label: 'Flowing lines',
  blurb: 'Words set on flowing curved lines, measured and collision-safe — frequency gives weight, sentences give color.',
  plan: planFlowText,
  draw: drawFlowText,
};

export const WORD_ORBIT: StyleDef = {
  id: 'wordprint-orbit',
  label: 'Spiral',
  blurb: 'A typographic spiral — the text coiled from the focal word outward; sparse phrases become typographic rings.',
  plan: planSpiral,
  draw: drawSpiral,
};

export const WORD_BLACKOUT: StyleDef = {
  id: 'wordprint-blackout',
  label: 'Blackout',
  blurb: 'Blackout poetry — keep words, strike the rest into ink.',
  plan: planBlackout,
  draw: drawBlackout,
};

export const WORD_RENDERERS: Record<string, StyleDef> = {
  geometry: WORD_GEOMETRY,
  flow: WORD_FLOW,
  orbit: WORD_ORBIT,
};
