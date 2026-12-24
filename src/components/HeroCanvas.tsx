import { useEffect, useRef, useState } from 'react';
import { mulberry32 } from '../engine/rng';
import { makeFbm } from '../engine/noise';
import { getPalette, mixHex, withAlpha } from '../engine/palettes';
import { applyGrain } from '../engine/render';
import { Icon } from './ui';
import type { Theme } from './useTheme';

interface Props {
  seed?: number;
  theme?: Theme;
}

interface Ripple {
  x: number;
  y: number;
  age: number;
}

interface Well {
  x: number;
  y: number;
  r: number;
  invR2: number;
  s: number;
}

const TAU = Math.PI * 2;
const EDGE_TABLE: number[][][] = [
  [],
  [[3, 0]],
  [[0, 1]],
  [[3, 1]],
  [[1, 2]],
  [[3, 0], [1, 2]],
  [[0, 2]],
  [[3, 2]],
  [[2, 3]],
  [[0, 2]],
  [[0, 1], [2, 3]],
  [[1, 2]],
  [[3, 1]],
  [[0, 1]],
  [[3, 0]],
  [],
];

export default function HeroCanvas({ seed = 1103, theme = 'dark' }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const [reduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  const userPausedRef = useRef(false);
  const autoPausedRef = useRef(false);
  const runningRef = useRef(false);
  const themeRef = useRef<Theme>(theme);
  themeRef.current = theme;
  const drawRef = useRef<(() => void) | null>(null);

  const syncRunning = () => {
    runningRef.current = !userPausedRef.current && !autoPausedRef.current;
  };

  useEffect(() => {
    userPausedRef.current = paused;
    syncRunning();
  }, [paused]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const darkPalette = getPalette('dusk');
    const lightPalette = getPalette('riso');
    const rng = mulberry32(seed);
    const warpField = makeFbm(seed + 17, 2);
    const baseField = makeFbm(seed, 3);

    const darkThreadColors = [
      mixHex(darkPalette.accents[1], '#FFE8AE', 0.42),
      mixHex(darkPalette.accents[0], darkPalette.accents[1], 0.55),
      mixHex(darkPalette.accents[4], '#72D9D1', 0.58),
      mixHex(darkPalette.accents[3], '#D1B5F6', 0.45),
      mixHex(darkPalette.accents[2], '#A6C3FF', 0.38),
      mixHex(darkPalette.accents[0], '#FFA08E', 0.32),
      mixHex(darkPalette.accents[4], '#A3D9A8', 0.3),
      mixHex(darkPalette.accents[1], '#FFF2C8', 0.62),
    ];
    const lightThreadColors = [
      '#B8751C',
      '#C44820',
      '#2F6A63',
      '#6A4C97',
      '#3C5C8E',
      '#B3475A',
      '#5F774A',
      '#8B5A2B',
    ];
    const colorCount = darkThreadColors.length;
    const colorPhase = Math.floor(rng() * colorCount);

    const wells: Well[] = [
      { x: 0.3, y: 0.34, r: 0.14, s: -0.42 },
      { x: 0.67, y: 0.62, r: 0.18, s: 0.48 },
      { x: 0.55, y: 0.33, r: 0.1, s: 0.32 },
      { x: 0.22, y: 0.72, r: 0.15, s: 0.36 },
      { x: 0.8, y: 0.26, r: 0.13, s: -0.32 },
      { x: 0.45, y: 0.8, r: 0.12, s: -0.34 },
      { x: 0.13, y: 0.14, r: 0.11, s: 0.3 },
      { x: 0.74, y: 0.82, r: 0.1, s: 0.28 },
    ].map((w) => ({
      x: Math.min(0.9, Math.max(0.1, w.x + (rng() - 0.5) * 0.06)),
      y: Math.min(0.9, Math.max(0.1, w.y + (rng() - 0.5) * 0.06)),
      r: w.r,
      invR2: 1 / (w.r * w.r),
      s: w.s,
    }));

    const hw = navigator.hardwareConcurrency || 8;
    let dprCap = hw <= 4 ? 1.25 : 1.5;
    let gridN = hw <= 4 ? 84 : 112;
    let levelCount = hw <= 4 ? 44 : 60;

    let W = 0;
    let H = 0;
    let viewSize = 1;
    let offsetX = 0;
    let offsetY = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    let values = new Float32Array((gridN + 1) * (gridN + 1));
    let levels = new Float32Array(levelCount);
    let levelColors = new Uint8Array(levelCount);
    let ripples: Ripple[] = [];
    const pointer = { x: 0, y: 0, speed: 0, active: false, lastX: 0, lastY: 0, lastT: 0 };
    let raf = 0;
    let lastT = 0;
    let simT = 0;
    let frameCount = 0;
    let adaptCount = 0;
    let frameAccum = 0;
    let visible = true;

    const ensureGrid = () => {
      const size = (gridN + 1) * (gridN + 1);
      if (values.length !== size) values = new Float32Array(size);
      if (levels.length !== levelCount) {
        levels = new Float32Array(levelCount);
        levelColors = new Uint8Array(levelCount);
      }
    };

    const resize = () => {
      const cssW = Math.max(80, wrap.clientWidth);
      const cssH = Math.max(80, wrap.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      W = cssW;
      H = cssH;
      viewSize = Math.max(W, H);
      offsetX = (W - viewSize) / 2;
      offsetY = (H - viewSize) / 2;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    };

    const scalarAt = (
      nx: number,
      ny: number,
      t: number,
      pnx: number,
      pny: number,
      pointerRadius: number,
      rippleList: { nx: number; ny: number; age: number; strength: number }[],
    ): number => {
      let sx = nx;
      let sy = ny;

      if (pointer.active) {
        const dx = sx - pnx;
        const dy = sy - pny;
        const d = Math.hypot(dx, dy);
        if (d > 0.0001 && d < pointerRadius) {
          const fall = 1 - d / pointerRadius;
          const speed = Math.min(1, pointer.speed / 1000);
          const angle = fall * (0.12 + speed * 0.42);
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          const rx = dx * c - dy * s;
          const ry = dx * s + dy * c;
          const push = fall * (0.006 + speed * 0.018);
          sx = pnx + rx + (dx / d) * push;
          sy = pny + ry + (dy / d) * push;
        }
      }

      for (const r of rippleList) {
        const dx = sx - r.nx;
        const dy = sy - r.ny;
        const d = Math.hypot(dx, dy);
        if (d < 0.0001) continue;
        const band = Math.abs(d - (0.06 + r.age * 0.34));
        if (band < 0.09) {
          const amp = r.strength * (1 - band / 0.09) * 0.032;
          sx += (dx / d) * amp;
          sy += (dy / d) * amp;
        }
      }

      const driftAngle = Math.sin(t * 0.018) * 0.09;
      const ca = Math.cos(driftAngle);
      const sa = Math.sin(driftAngle);
      const ox = sx - 0.5;
      const oy = sy - 0.5;
      const gx = 0.5 + ox * ca - oy * sa + Math.sin(t * 0.017) * 0.028;
      const gy = 0.5 + ox * sa + oy * ca + Math.cos(t * 0.013) * 0.028;

      const wx = warpField(gx * 2.1 + 2.7 + t * 0.012, gy * 2.1 - 1.1 - t * 0.009) - 0.5;
      const wy = warpField(gx * 2.1 - 4.2 + t * 0.008, gy * 2.1 + 3.6 + t * 0.011) - 0.5;
      const px = gx + wx * 0.42;
      const py = gy + wy * 0.42;

      let v = baseField(px * 1.65 + 1.8 + t * 0.007, py * 1.65 - 2.4 - t * 0.006) * 0.95 + 0.05;
      for (const w of wells) {
        const dx = px - w.x;
        const dy = py - w.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 9 / w.invR2) v += w.s * Math.exp(-d2 * w.invR2);
      }
      v += 0.08 * Math.sin((px * 3.1 + py * 2.3) * TAU + t * 0.021);
      return v;
    };

    const sampleField = (t: number): { min: number; max: number } => {
      ensureGrid();
      const pnx = (pointer.x - offsetX) / Math.max(1, viewSize);
      const pny = (pointer.y - offsetY) / Math.max(1, viewSize);
      const pointerRadius = 170 / Math.max(1, viewSize);
      const activeRipples = ripples
        .filter((r) => r.age < 1.7)
        .map((r) => ({
          nx: (r.x - offsetX) / Math.max(1, viewSize),
          ny: (r.y - offsetY) / Math.max(1, viewSize),
          age: r.age,
          strength: Math.max(0, 1 - r.age / 1.7),
        }));

      let min = Infinity;
      let max = -Infinity;
      const stride = gridN + 1;
      for (let gy = 0; gy <= gridN; gy++) {
        const py = (gy / gridN) * H;
        const ny = (py - offsetY) / Math.max(1, viewSize);
        for (let gx = 0; gx <= gridN; gx++) {
          const px = (gx / gridN) * W;
          const nx = (px - offsetX) / Math.max(1, viewSize);
          const v = scalarAt(nx, ny, t, pnx, pny, pointerRadius, activeRipples);
          values[gy * stride + gx] = v;
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      return { min, max };
    };

    const lowerBound = (arr: Float32Array, target: number): number => {
      let lo = 0;
      let hi = arr.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };

    const edgePoint = (
      edge: number,
      level: number,
      v0: number,
      v1: number,
      v2: number,
      v3: number,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ): [number, number] => {
      const mix = (a: number, b: number) => {
        const denom = b - a;
        const t = Math.abs(denom) > 1e-9 ? (level - a) / denom : 0.5;
        return Math.max(0, Math.min(1, t));
      };
      if (edge === 0) return [x0 + mix(v0, v1) * (x1 - x0), y0];
      if (edge === 1) return [x1, y0 + mix(v1, v2) * (y1 - y0)];
      if (edge === 2) return [x0 + mix(v3, v2) * (x1 - x0), y1];
      return [x0, y0 + mix(v0, v3) * (y1 - y0)];
    };

    const drawField = (t: number) => {
      const { min, max } = sampleField(t);
      const span = max - min;
      const isDark = themeRef.current === 'dark';
      const palette = isDark ? darkPalette : lightPalette;
      const threadColors = isDark ? darkThreadColors : lightThreadColors;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);
      if (isDark) {
        ctx.fillStyle = 'rgba(4, 4, 8, 0.74)';
        ctx.fillRect(0, 0, W, H);
      }

      const grad = ctx.createRadialGradient(
        W / 2,
        H / 2,
        Math.min(W, H) * 0.2,
        W / 2,
        H / 2,
        Math.max(W, H) * 0.72,
      );
      if (isDark) {
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(3,3,6,0.68)');
      } else {
        grad.addColorStop(0, 'rgba(255,250,240,0.26)');
        grad.addColorStop(1, 'rgba(190,160,120,0.16)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      if (span > 1e-6) {
        const margin = span * 0.012;
        const step = (span - margin * 2) / Math.max(1, levelCount - 1);
        for (let i = 0; i < levelCount; i++) {
          levels[i] = min + margin + i * step;
          levelColors[i] = Math.floor((i * 2.618 + colorPhase) % colorCount);
        }

        const paths: Path2D[] = Array.from({ length: colorCount * 2 }, () => new Path2D());
        const stride = gridN + 1;
        const cellW = W / gridN;
        const cellH = H / gridN;

        for (let gy = 0; gy < gridN; gy++) {
          const y0 = gy * cellH;
          const y1 = y0 + cellH;
          for (let gx = 0; gx < gridN; gx++) {
            const idx = gy * stride + gx;
            const v0 = values[idx];
            const v1 = values[idx + 1];
            const v2 = values[idx + stride + 1];
            const v3 = values[idx + stride];
            const cellMin = Math.min(v0, v1, v2, v3);
            const cellMax = Math.max(v0, v1, v2, v3);
            if (cellMax - cellMin < 1e-6) continue;
            const x0 = gx * cellW;
            const x1 = x0 + cellW;
            for (let li = lowerBound(levels, cellMin); li < levelCount && levels[li] <= cellMax; li++) {
              const level = levels[li];
              const bits =
                (v0 >= level ? 1 : 0) |
                (v1 >= level ? 2 : 0) |
                (v2 >= level ? 4 : 0) |
                (v3 >= level ? 8 : 0);
              const pairs = EDGE_TABLE[bits];
              if (!pairs || pairs.length === 0) continue;
              const color = levelColors[li];
              const path = paths[color + (li % 11 === 0 ? colorCount : 0)];
              for (const [ea, eb] of pairs) {
                const a = edgePoint(ea, level, v0, v1, v2, v3, x0, y0, x1, y1);
                const b = edgePoint(eb, level, v0, v1, v2, v3, x0, y0, x1, y1);
                path.moveTo(a[0], a[1]);
                path.lineTo(b[0], b[1]);
              }
            }
          }
        }

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let c = 0; c < colorCount; c++) {
          ctx.strokeStyle = withAlpha(threadColors[c], 0.78);
          ctx.lineWidth = 0.72;
          ctx.stroke(paths[c]);
          ctx.strokeStyle = withAlpha(threadColors[c], 0.92);
          ctx.lineWidth = 0.95;
          ctx.stroke(paths[c + colorCount]);
        }
        if (isDark) {
          ctx.globalCompositeOperation = 'lighter';
          for (let c = 0; c < colorCount; c++) {
            ctx.strokeStyle = withAlpha(threadColors[c], 0.075);
            ctx.lineWidth = 1.25;
            ctx.stroke(paths[c]);
            ctx.stroke(paths[c + colorCount]);
          }
          ctx.globalCompositeOperation = 'source-over';
        }
      }

      const rippleBoost = isDark ? 1 : 1.2;
      for (const r of ripples) {
        const life = 1.7;
        if (r.age > life) continue;
        const fade = 1 - r.age / life;
        const rad = 12 + r.age * 150;
        ctx.strokeStyle = withAlpha(threadColors[0], 0.34 * fade * rippleBoost);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(threadColors[2], 0.22 * fade * rippleBoost);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad * 0.62, 0, TAU);
        ctx.stroke();
      }

      applyGrain(ctx, canvas.width, canvas.height, seed, isDark ? 0.45 : 0.32);
    };

    drawRef.current = () => drawField(simT);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!runningRef.current) {
        lastT = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      simT += dt;

      for (const r of ripples) r.age += dt;
      ripples = ripples.filter((r) => r.age <= 1.7);

      frameAccumulate(dt);
      drawField(simT);
    };

    const frameAccumulate = (dt: number) => {
      frameAccum += dt;
      frameCount += 1;
      if (frameCount >= 120 && adaptCount < 3) {
        const avgFps = frameCount / frameAccum;
        if (avgFps < 36) {
          gridN = Math.max(64, Math.floor(gridN * 0.84));
          levelCount = Math.max(36, Math.floor(levelCount * 0.86));
          adaptCount += 1;
          if (adaptCount >= 2) {
            dprCap = Math.min(dprCap, 1.35);
            resize();
          }
        }
        frameCount = 0;
        frameAccum = 0;
      }
    };

    const renderStatic = () => {
      simT = 8;
      drawField(simT);
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      const y = ((e.clientY - rect.top) / rect.height) * H;
      const now = performance.now();
      if (pointer.active) {
        const dt = Math.max(8, now - pointer.lastT) / 1000;
        const v = Math.hypot(x - pointer.lastX, y - pointer.lastY) / dt;
        pointer.speed = pointer.speed * 0.72 + Math.min(1400, v) * 0.28;
      }
      pointer.x = x;
      pointer.y = y;
      pointer.lastX = x;
      pointer.lastY = y;
      pointer.lastT = now;
      pointer.active = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      const y = ((e.clientY - rect.top) / rect.height) * H;
      ripples.push({ x, y, age: 0 });
      if (ripples.length > 8) ripples = ripples.slice(-8);
      if (reduced) {
        drawField(simT);
      }
    };

    const onPointerLeave = () => {
      pointer.active = false;
      pointer.speed = 0;
    };

    resize();

    if (reduced) {
      renderStatic();
    } else {
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointerleave', onPointerLeave);
      canvas.addEventListener('pointercancel', onPointerLeave);
      autoPausedRef.current = document.hidden || !visible;
      syncRunning();
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(() => {
      resize();
      if (reduced) renderStatic();
      else if (!runningRef.current) drawField(simT);
    });
    ro.observe(wrap);

    const io = new IntersectionObserver((entries) => {
      visible = entries.some((en) => en.isIntersecting);
      autoPausedRef.current = !visible;
      syncRunning();
    });
    io.observe(wrap);

    const onVisibility = () => {
      autoPausedRef.current = document.hidden || !visible;
      syncRunning();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      runningRef.current = false;
      drawRef.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointercancel', onPointerLeave);
    };
  }, [seed, reduced]);

  useEffect(() => {
    drawRef.current?.();
  }, [theme]);

  const saveArtwork = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'imprint-topographic-field.png';
    a.click();
  };

  return (
    <>
      <div className="hero-art">
        <div className="hero-frame" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            className="art-canvas"
            aria-label="Live generative artwork — dense topographic contours woven from fine multicolored threads"
            role="img"
          />
        </div>
      </div>
      <div className="hero-controls">
        {!reduced && (
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? 'Resume animation' : 'Pause animation'}
            title={paused ? 'Resume' : 'Pause'}
          >
            <Icon name={paused ? 'play' : 'pause'} size={15} />
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={saveArtwork}
          aria-label="Save current artwork as PNG"
          title="Save artwork"
        >
          <Icon name="download" size={15} />
        </button>
        <span className="hero-caption">
          Live generative art — a seeded topographic contour field woven from fine multicolored
          threads. Move across it to bend the contours, click to ripple, pause or save this moment.
        </span>
      </div>
    </>
  );
}
