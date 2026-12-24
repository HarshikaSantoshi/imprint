import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  computeSeed,
  exportFilename,
  exportPNG,
  renderPrint,
  renderThumb,
} from '../engine/render';
import { FORMATS } from '../engine/formats';
import type { PrintData, RenderSettings, StudioId } from '../engine/types';

export interface ArtCanvasHandle {
  exportPNG: () => void;
  getThumb: () => string;
}

interface Props {
  studio: StudioId;
  studioLabel: string;
  data: PrintData | null;
  settings: RenderSettings;
  waitingText?: string;
  onArtClick?: (x: number, y: number) => void;
}

const ArtCanvas = forwardRef<ArtCanvasHandle, Props>(function ArtCanvas(
  { studio, studioLabel, data, settings, waitingText, onArtClick },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fontsTick, setFontsTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts) {
      Promise.all([
        fonts.load('600 52px "Fraunces"'),
        fonts.load('italic 600 52px "Fraunces"'),
        fonts.load('500 12px "JetBrains Mono"'),
      ])
        .catch(() => undefined)
        .then(() => {
          if (alive) setFontsTick((t) => t + 1);
        });
    }
    return () => {
      alive = false;
    };
  }, []);

  const target = useMemo(
    () => ({ studio, data, settings, studioLabel, waitingText }),
    [studio, data, settings, studioLabel, waitingText],
  );
  const targetRef = useRef(target);
  targetRef.current = target;

  const draw = useCallback(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const cssW = wrap.clientWidth;
    if (cssW <= 0) return;
    const fmt = FORMATS[settings.formatId];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderPrint(
      canvas,
      Math.round(cssW * dpr),
      Math.round((cssW * fmt.h * dpr) / fmt.w),
      targetRef.current,
    );
  }, [settings.formatId]);

  useEffect(() => {
    draw();
  }, [draw, fontsTick, target]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [draw, fontsTick]);

  const seed = useMemo(() => computeSeed(studio, data, settings), [studio, data, settings]);

  useImperativeHandle(
    ref,
    () => ({
      exportPNG: () =>
        exportPNG(targetRef.current, exportFilename(studio, seed)),
      getThumb: () => renderThumb(targetRef.current, 640, 'image/jpeg', 0.9),
    }),
    [studio, seed],
  );

  const fmt = FORMATS[settings.formatId];

  return (
    <div ref={wrapRef} className="art-wrap">
      <canvas
        ref={canvasRef}
        className="art-canvas"
        style={{ aspectRatio: `${fmt.w} / ${fmt.h}` }}
        onClick={(e) => {
          if (!onArtClick) return;
          const rect = e.currentTarget.getBoundingClientRect();
          onArtClick(
            ((e.clientX - rect.left) / rect.width) * fmt.w,
            ((e.clientY - rect.top) / rect.height) * fmt.h,
          );
        }}
      />
    </div>
  );
});

export default ArtCanvas;
