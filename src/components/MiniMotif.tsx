import { useEffect, useRef } from 'react';
import { drawMotif } from '../engine/motifs';
import { accentAt, getPalette } from '../engine/palettes';
import type { MotifId } from '../engine/types';

interface Props {
  motif: MotifId;
  colorIndex: number;
  paletteId: string;
  size?: number;
}

export default function MiniMotif({ motif, colorIndex, paletteId, size = 18 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const palette = getPalette(paletteId);
    drawMotif(ctx, motif, size / 2, size / 2, size * 0.34, 0, accentAt(palette, colorIndex), 0.95);
  }, [motif, colorIndex, paletteId, size]);

  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}
