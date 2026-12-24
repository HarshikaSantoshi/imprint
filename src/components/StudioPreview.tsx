import { useEffect, useMemo, useRef, useState } from 'react';
import { renderThumb } from '../engine/render';
import { analyzeAudio } from '../engine/analyze/audio';
import { makeSampleKeystrokes, makeSampleSound } from '../engine/analyze/samples';
import { analyzeKeystrokes } from '../engine/analyze/keystrokes';
import {
  buildDayprintData,
  buildKeyprintData,
  buildSoundprintData,
  buildWordprintData,
} from '../engine/analyze/printData';
import { analyzeDay, SAMPLE_DAY } from '../engine/analyze/day';
import { analyzeText, SAMPLE_TEXT } from '../engine/analyze/text';
import { clamp } from '../engine/rng';
import type { PrintData, RenderSettings, StudioId } from '../engine/types';

const PREVIEW_SETTINGS: Record<StudioId, Omit<RenderSettings, 'variation' | 'formatId'>> = {
  dayprint: { styleId: 'mosaic', paletteId: 'citrus', bgMode: 'paper', frameMode: 'art', density: 1, ink: 1 },
  wordprint: { styleId: 'flow', paletteId: 'haze', bgMode: 'paper', frameMode: 'art', density: 1, ink: 1 },
  soundprint: { styleId: 'strands', paletteId: 'dusk', bgMode: 'paper', frameMode: 'art', density: 1, ink: 1 },
  keyprint: { styleId: 'ridges', paletteId: 'riso', bgMode: 'paper', frameMode: 'art', density: 1, ink: 1 },
};

const dataCache = new Map<StudioId, PrintData>();

function sampleDataFor(id: StudioId): PrintData {
  const cached = dataCache.get(id);
  if (cached) return cached;
  let data: PrintData;
  switch (id) {
    case 'soundprint':
      data = buildSoundprintData(analyzeAudio(makeSampleSound(11)));
      break;
    case 'keyprint':
      data = buildKeyprintData(analyzeKeystrokes(makeSampleKeystrokes()));
      break;
    case 'dayprint':
      data = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: 'playful' }), 'playful');
      break;
    case 'wordprint':
    default:
      data = buildWordprintData(analyzeText(SAMPLE_TEXT));
      break;
  }
  dataCache.set(id, data);
  return data;
}

interface Props {
  studio: StudioId;
  label: string;
  initial?: number;
}

export default function StudioPreview({ studio, label, initial = 0 }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const [active, setActive] = useState(initial % 3);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const compute = () => {
      const cssW = el.clientWidth;
      if (cssW <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.round(clamp(cssW * dpr, 480, 1400));
      setSize((prev) => (prev === 0 || Math.abs(px - prev) > prev * 0.15 ? px : prev));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const variants = useMemo(() => {
    if (size < 100) return null;
    return [0, 1, 2].map((v) =>
      renderThumb(
        {
          studio,
          data: sampleDataFor(studio),
          settings: { ...PREVIEW_SETTINGS[studio], formatId: 'square', variation: v * 7919 + 13 },
          studioLabel: label,
        },
        size,
        'image/png',
      ),
    );
  }, [studio, label, size]);

  const stop = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const start = () => {
    stop();
    timerRef.current = window.setInterval(() => setActive((a) => (a + 1) % 3), 1300);
  };

  useEffect(() => stop, []);

  return (
    <div
      ref={wrapRef}
      className="card-preview"
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={start}
      onBlur={stop}
    >
      {variants ? (
        variants.map((src, i) => (
          <img
            key={i}
            src={src}
            alt=""
            className={i === active % 3 ? 'active' : ''}
            loading="lazy"
            draggable={false}
          />
        ))
      ) : null}
    </div>
  );
}
