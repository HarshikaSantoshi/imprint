import { MARGIN } from './formats';
import { withAlpha, accentAt } from './palettes';
import type { FieldRect, LegendItem, Palette } from './types';
import { drawMotif } from './motifs';

export const FONT_SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
export const FONT_SANS = '"Inter", system-ui, -apple-system, sans-serif';
export const FONT_MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace';

export interface FrameInput {
  studioLabel: string;
  title: string;
  subtitle?: string;
  captions: string[];
  legend: LegendItem[];
  edition: string;
}

export function computeField(W: number, H: number, legendCount: number): FieldRect {
  const perRow = Math.max(2, Math.floor((W - 2 * MARGIN) / 175));
  const rows = legendCount > 0 ? Math.min(3, Math.ceil(legendCount / perRow)) : 0;
  const bottomReserve = 118 + (rows > 0 ? 24 + rows * 22 : 0);
  const top = 214;
  return { x: MARGIN, y: top, w: W - 2 * MARGIN, h: H - top - bottomReserve };
}

export function drawTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: 'left' | 'right' | 'center' = 'left',
): void {
  const chars = [...text];
  let total = 0;
  for (const ch of chars) total += ctx.measureText(ch).width;
  total += tracking * Math.max(0, chars.length - 1);
  let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of chars) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + tracking;
  }
  ctx.textAlign = prevAlign;
}

export function fitSerif(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  base: number,
  weight = 600,
  italic = true,
): number {
  ctx.font = `${italic ? 'italic ' : ''}${weight} 100px ${FONT_SERIF}`;
  const measured = ctx.measureText(text).width;
  if (measured <= 0) return base;
  const scaled = (100 * maxWidth) / measured;
  return Math.max(24, Math.min(base, scaled));
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  input: FrameInput,
  palette: Palette,
  W: number,
  H: number,
): void {
  const ink = palette.ink;

  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 11px ${FONT_MONO}`;
  ctx.fillStyle = withAlpha(ink, 0.82);
  drawTracked(ctx, `IMPRINT — ${input.studioLabel}`, MARGIN, 80, 2.6);
  ctx.fillStyle = withAlpha(ink, 0.55);
  drawTracked(ctx, `EDITION ${input.edition}`, W - MARGIN, 80, 2.6, 'right');

  const titleSize = fitSerif(ctx, input.title, (W - 2 * MARGIN) * 0.86, 56);
  ctx.font = `italic 600 ${titleSize}px ${FONT_SERIF}`;
  ctx.fillStyle = withAlpha(ink, 0.96);
  ctx.textAlign = 'left';
  ctx.fillText(input.title, MARGIN, 78 + 76);

  if (input.subtitle) {
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillStyle = withAlpha(ink, 0.6);
    drawTracked(ctx, input.subtitle, MARGIN, 186, 1.4);
  }

  ctx.strokeStyle = withAlpha(ink, 0.28);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(MARGIN, H - 92);
  ctx.lineTo(W - MARGIN, H - 92);
  ctx.stroke();

  ctx.font = `500 10.5px ${FONT_MONO}`;
  ctx.fillStyle = withAlpha(ink, 0.62);
  if (input.captions.length > 0) {
    drawTracked(ctx, input.captions.join('  ·  '), MARGIN, H - 64, 1.1);
  }
  drawTracked(ctx, `${palette.name.toUpperCase()} PRINT`, W - MARGIN, H - 64, 1.1, 'right');

  if (input.legend.length > 0) {
    ctx.font = `500 10px ${FONT_MONO}`;
    const items = input.legend.slice(0, 12);
    const maxW = W - 2 * MARGIN;
    const rows: LegendItem[][] = [];
    let row: LegendItem[] = [];
    let rowW = 0;
    for (const item of items) {
      const w = ctx.measureText(item.label).width + 34;
      if (rowW + w > maxW && row.length > 0) {
        rows.push(row);
        row = [];
        rowW = 0;
      }
      row.push(item);
      rowW += w;
    }
    if (row.length > 0) rows.push(row);
    const rowH = 22;
    const baseY = H - 122 - (rows.length - 1) * rowH;
    rows.forEach((r, ri) => {
      const y = baseY + ri * rowH;
      let cx = MARGIN;
      for (const item of r) {
        drawMotif(
          ctx,
          item.motif ?? 'dot',
          cx + 8,
          y - 3.5,
          7.5,
          0,
          accentAt(palette, item.colorIndex),
          0.95,
        );
        ctx.fillStyle = withAlpha(ink, 0.68);
        ctx.textAlign = 'left';
        ctx.fillText(item.label, cx + 24, y);
        cx += ctx.measureText(item.label).width + 34;
      }
    });
  }
}
