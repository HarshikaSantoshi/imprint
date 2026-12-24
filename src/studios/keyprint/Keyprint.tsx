import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import EditorShell from '../../components/EditorShell';
import { SectionLabel, StatTile } from '../../components/ui';
import { analyzeKeystrokes, type KeyEvent, type KeyEventType } from '../../engine/analyze/keystrokes';
import { makeSampleKeystrokes, SAMPLE_TYPING_TEXT } from '../../engine/analyze/samples';
import { buildKeyprintData } from '../../engine/analyze/printData';
import type { RenderSettings } from '../../engine/types';
import { STUDIO_META, type StudioProps } from '../meta';

const MAX_EVENTS = 3000;

export default function Keyprint({ onBack, onGalleryOpen, onSave }: StudioProps) {
  const meta = STUDIO_META.keyprint;
  const [settings, setSettings] = useState<RenderSettings>({
    styleId: 'ridges',
    paletteId: 'riso',
    formatId: 'square',
    bgMode: 'paper',
    frameMode: 'art',
    density: 1,
    ink: 1,
    variation: 0,
  });
  const [text, setText] = useState('');
  const [events, setEvents] = useState<KeyEvent[]>([]);
  const lastTRef = useRef<number | null>(null);
  const t0Ref = useRef<number | null>(null);

  const features = useMemo(() => analyzeKeystrokes(events), [events]);
  const data = useMemo(
    () => (events.length > 0 ? buildKeyprintData(features) : null),
    [events, features],
  );

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let type: KeyEventType | null = null;
    if (k === 'Backspace') type = 'backspace';
    else if (k === 'Enter') type = 'enter';
    else if (k === ' ') type = 'space';
    else if (k.length === 1) type = 'char';
    if (!type) return;
    const now = performance.now();
    if (t0Ref.current === null) t0Ref.current = now;
    const t = now - t0Ref.current;
    const dt = lastTRef.current === null ? 0 : Math.max(0, now - lastTRef.current);
    lastTRef.current = now;
    setEvents((prev) => (prev.length >= MAX_EVENTS ? prev : [...prev, { t, dt, type }]));
  };

  const reset = () => {
    setEvents([]);
    setText('');
    lastTRef.current = null;
    t0Ref.current = null;
  };

  const loadSample = () => {
    const sample = makeSampleKeystrokes();
    setEvents(sample);
    setText(SAMPLE_TYPING_TEXT);
    lastTRef.current = null;
    t0Ref.current = null;
  };

  const st = features.stats;
  const controls = (
    <>
      <SectionLabel>Your typing</SectionLabel>
      <textarea
        className="type-area"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        rows={5}
        spellCheck={false}
        placeholder={'Type anything — try: ' + SAMPLE_TYPING_TEXT}
        aria-label="Typing area — only keystrokes in this box are captured"
      />
      <div className="source-row">
        <button type="button" className="btn btn-ghost" onClick={loadSample}>
          Load sample typing
        </button>
        <button type="button" className="btn btn-ghost" onClick={reset} disabled={events.length === 0}>
          Reset
        </button>
      </div>
      <p className="hint">
        Only keystrokes inside this box are measured — never anywhere else on the page. Pasted text
        leaves no rhythm, so type it out.
      </p>

      {events.length > 0 && (
        <div className="feature-block">
          <SectionLabel>Measured</SectionLabel>
          <div className="stat-grid">
            <StatTile value={st.keys} label="Keystrokes" />
            <StatTile value={st.wpm > 0 ? st.wpm : '—'} label="WPM" />
            <StatTile value={st.pauses} label="Pauses" />
            <StatTile value={st.corrections} label="Corrections" />
            <StatTile
              value={events.length > 3 ? `${Math.round(st.steadiness * 100)}%` : '—'}
              label="Steadiness"
            />
          </div>
        </div>
      )}
    </>
  );

  return (
    <EditorShell
      studio={meta}
      data={data}
      settings={settings}
      onSettingsChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
      controls={controls}
      waitingText="Start typing — every keystroke leaves a mark"
      onBack={onBack}
      onGalleryOpen={onGalleryOpen}
      onSaveToGallery={onSave}
    />
  );
}
