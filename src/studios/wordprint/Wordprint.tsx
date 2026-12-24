import { useEffect, useMemo, useRef, useState } from 'react';
import EditorShell from '../../components/EditorShell';
import { SectionLabel, Segmented, StatTile } from '../../components/ui';
import { analyzeText, SAMPLE_TEXT } from '../../engine/analyze/text';
import { buildWordprintData } from '../../engine/analyze/printData';
import { artField } from '../../engine/render';
import { computeField, FONT_SERIF } from '../../engine/frame';
import { FORMATS } from '../../engine/formats';
import { layoutBlackout } from '../../engine/studios/wordprint';
import {
  AI_POEM_LIMITS,
  AI_POEM_MODEL_LABEL,
  indexedWordsCharCount,
  indexedWordsFromTokens,
  wordSurface,
  type FoundPoem,
  type FoundPoemResponse,
} from '../../engine/wordprintPoem';
import type { RenderSettings } from '../../engine/types';
import { STUDIO_META, type StudioProps } from '../meta';

type Mode = 'composition' | 'blackout';

let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string, font: string): number {
  if (!measureCtx) {
    measureCtx = document.createElement('canvas').getContext('2d');
  }
  if (!measureCtx) return text.length * 10;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

function poemFromIndices(indices: number[], tokens: { t: string; d?: string }[]): string {
  return indices
    .filter((i) => i >= 0 && i < tokens.length)
    .map((i) => wordSurface(tokens[i]))
    .join(' ');
}

export default function Wordprint({ onBack, onGalleryOpen, onSave }: StudioProps) {
  const meta = STUDIO_META.wordprint;
  const [settings, setSettings] = useState<RenderSettings>({
    styleId: 'flow',
    paletteId: 'haze',
    formatId: 'square',
    bgMode: 'paper',
    frameMode: 'art',
    density: 1,
    ink: 1,
    variation: 0,
  });
  const [text, setText] = useState(SAMPLE_TEXT);
  const [mode, setMode] = useState<Mode>('blackout');
  const [kept, setKept] = useState<number[]>(() =>
    analyzeText(SAMPLE_TEXT).tokens.slice(0, 400).map((_, i) => i),
  );
  const [copied, setCopied] = useState(false);
  const [focal, setFocal] = useState('');
  const [foundPoems, setFoundPoems] = useState<FoundPoem[] | null>(null);
  const [activePoem, setActivePoem] = useState<number | null>(null);
  const [finding, setFinding] = useState(false);
  const [poemError, setPoemError] = useState('');
  const [poemNotice, setPoemNotice] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const features = useMemo(() => analyzeText(text), [text]);

  const focalCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: { t: string; c: number }[] = [];
    for (const tok of features.tokens) {
      const lw = tok.t.toLowerCase();
      if (seen.has(lw)) continue;
      seen.add(lw);
      list.push({ t: tok.t, c: tok.c });
    }
    list.sort((a, b) => b.c - a.c || b.t.length - a.t.length);
    return list.slice(0, 14);
  }, [features.tokens]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setFoundPoems(null);
    setActivePoem(null);
    setPoemError('');
    setPoemNotice('');
    setFinding(false);
    setKept(features.tokens.slice(0, AI_POEM_LIMITS.maxWords).map((_, i) => i));
  }, [text, features.tokens]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const aiWords = useMemo(() => indexedWordsFromTokens(features.tokens), [features.tokens]);
  const aiChars = useMemo(() => indexedWordsCharCount(aiWords), [aiWords]);
  const aiLimitError = useMemo(() => {
    if (features.words === 0) return '';
    if (features.words < AI_POEM_LIMITS.minWords) {
      return `Add at least ${AI_POEM_LIMITS.minWords} words to find a poem with AI.`;
    }
    if (features.words > AI_POEM_LIMITS.maxWords) {
      return `AI poem discovery supports up to ${AI_POEM_LIMITS.maxWords} words. Shorten this passage (${features.words} words now) or keep editing manually.`;
    }
    if (aiChars > AI_POEM_LIMITS.maxChars) {
      return `AI poem discovery supports up to ${AI_POEM_LIMITS.maxChars.toLocaleString()} characters. Shorten this passage (${aiChars.toLocaleString()} now) or keep editing manually.`;
    }
    return '';
  }, [features.words, aiChars]);

  const data = useMemo(
    () =>
      features.words > 0
        ? buildWordprintData(
            features,
            mode === 'blackout'
              ? { kept }
              : focal
                ? { focal }
                : undefined,
          )
        : null,
    [features, mode, kept, focal],
  );

  const poem = useMemo(
    () =>
      mode === 'blackout' && data?.words
        ? kept
            .filter((i) => i >= 0 && i < data.words!.length)
            .map((i) => wordSurface(data.words![i]))
            .join(' ')
        : '',
    [mode, kept, data],
  );

  const toggleWord = (idx: number) => {
    const next = kept.includes(idx)
      ? kept.filter((i) => i !== idx)
      : [...kept, idx].sort((a, b) => a - b);
    setKept(next);
    if (foundPoems && activePoem !== null && data?.words) {
      setFoundPoems(
        foundPoems.map((item, i) =>
          i === activePoem
            ? { indices: next, text: poemFromIndices(next, data.words ?? []) }
            : item,
        ),
      );
    }
  };

  const onArtClick = (x: number, y: number) => {
    if (mode !== 'blackout' || !data?.words) return;
    const fmt = FORMATS[settings.formatId];
    const field =
      settings.frameMode === 'print'
        ? computeField(fmt.w, fmt.h, data.legend.length)
        : artField(fmt.w, fmt.h);
    const layout = layoutBlackout(data.words, field, (t, fs) =>
      measureText(t, `500 ${fs}px ${FONT_SERIF}`),
    );
    const fs = layout.fontSize;
    let hit = layout.boxes.find(
      (b) => x >= b.x - 5 && x <= b.x + b.w + 5 && y >= b.y - fs * 0.86 && y <= b.y + fs * 0.3,
    );
    if (!hit) {
      let bestDist = 26;
      for (const b of layout.boxes) {
        const d = Math.hypot(x - (b.x + b.w / 2), y - (b.y - fs * 0.3));
        if (d < bestDist) {
          bestDist = d;
          hit = b;
        }
      }
    }
    if (!hit) return;
    toggleWord(hit.idx);
  };

  const findPoem = async () => {
    if (finding || features.words === 0) return;
    if (aiLimitError) {
      setPoemError(aiLimitError);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setFinding(true);
    setPoemError('');
    setPoemNotice('');
    try {
      const response = await fetch('/api/wordprint-poem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ words: aiWords }),
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => null)) as
        | FoundPoemResponse
        | { error?: { message?: string } }
        | null;
      if (!response.ok) {
        const message =
          payload &&
          typeof payload === 'object' &&
          'error' in payload &&
          payload.error &&
          typeof payload.error === 'object' &&
          'message' in payload.error &&
          typeof payload.error.message === 'string'
            ? payload.error.message
            : 'AI poem discovery failed. Please try again.';
        throw new Error(message);
      }
      if (!payload || !('poems' in payload) || !Array.isArray(payload.poems)) {
        throw new Error('AI poem discovery returned an unexpected response.');
      }
      const poems = payload.poems;
      if (poems.length !== AI_POEM_LIMITS.poems) {
        throw new Error('AI poem discovery did not return three poems.');
      }
      setFoundPoems(poems);
      setActivePoem(0);
      setKept([...poems[0].indices].sort((a, b) => a - b));
      setPoemNotice(
        `Three found poems from ${AI_POEM_MODEL_LABEL}. Switch below, then click any word to refine.`,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setPoemError(
        error instanceof Error
          ? error.message
          : 'AI poem discovery failed. Please try again.',
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setFinding(false);
      }
    }
  };

  const selectPoem = (index: number) => {
    const selected = foundPoems?.[index];
    if (!selected) return;
    setActivePoem(index);
    setKept([...selected.indices].sort((a, b) => a - b));
    setPoemNotice('');
  };

  const manualReset = (next: number[]) => {
    setKept(next);
    setActivePoem(null);
  };

  const copyPoem = async () => {
    if (!poem) return;
    try {
      await navigator.clipboard.writeText(poem);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const hero = features.heroWord;

  const controls = (
    <>
      <SectionLabel>Your text</SectionLabel>
      <textarea
        className="type-area type-area-tall"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={9}
        spellCheck={false}
        placeholder="Paste or write something meaningful — a paragraph you wrote, a letter, a page of a journal."
        aria-label="Text to set as artwork"
      />
      <div className="source-row">
        <button type="button" className="btn btn-ghost" onClick={() => setText(SAMPLE_TEXT)}>
          Load sample text
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setText('')} disabled={!text}>
          Clear
        </button>
      </div>

      <SectionLabel>Mode</SectionLabel>
      <Segmented<Mode>
        options={[
          { value: 'blackout', label: 'Blackout poetry', title: 'Found poetry — AI discovery or strike words by hand' },
          { value: 'composition', label: 'Typography', title: 'Expressive typography from your words' },
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === 'composition' ? (
        <>
          <p className="hint">
            Word frequency sets prominence, length sets arrangement, punctuation becomes decorative
            marks, sentences group the color. Nothing is sent anywhere.
          </p>
          {focalCandidates.length > 1 && (
            <label className="focal-row">
              <span className="section-label-inline">Focal word</span>
              <select
                className="activity-cat focal-select"
                value={focal}
                onChange={(e) => setFocal(e.target.value)}
                aria-label="Focal word"
              >
                <option value="">Automatic</option>
                {focalCandidates.map((c) => (
                  <option key={c.t} value={c.t}>
                    {c.t}
                    {c.c > 1 ? ` ×${c.c}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      ) : (
        <>
          <p className="hint">
            Blackout poetry: click words on the artwork to keep or strike them. Kept words stay in
            place as your found poem; the rest become ink.
          </p>

          <div className="poem-ai">
            <button
              type="button"
              className="btn btn-record poem-find-btn"
              onClick={findPoem}
              disabled={finding || features.words === 0 || !!aiLimitError}
            >
              {finding ? 'Finding three poems…' : 'Find a poem'}
            </button>
            <p className="hint poem-privacy">
              <strong>AI poem discovery sends this passage to Anthropic</strong> through this site&apos;s
              server endpoint to find three found-poem selections. Manual editing and all other
              studios stay local. Limit: {AI_POEM_LIMITS.maxWords} words /{' '}
              {AI_POEM_LIMITS.maxChars.toLocaleString()} characters.
            </p>
            {aiLimitError && (
              <p className="hint poem-limit" role="status">
                {aiLimitError}
              </p>
            )}
            {finding && (
              <p className="processing-note" role="status">
                {AI_POEM_MODEL_LABEL} is reading your passage and looking for three found poems…
              </p>
            )}
            {poemError && (
              <div className="error-note" role="alert">
                {poemError}
              </div>
            )}
            {poemNotice && (
              <p className="hint poem-notice" role="status">
                {poemNotice}
              </p>
            )}
          </div>

          <div className="source-row">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                manualReset(features.tokens.slice(0, AI_POEM_LIMITS.maxWords).map((_, i) => i))
              }
              disabled={!data?.words || kept.length === data.words.length}
            >
              Keep all words
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => manualReset([])}
              disabled={kept.length === 0}
            >
              Strike all
            </button>
          </div>

          {foundPoems && foundPoems.length > 0 && (
            <div className="poem-box poem-results">
              <div className="poem-tabs" role="tablist" aria-label="Found poems">
                {foundPoems.map((item, i) => (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={activePoem === i}
                    className={`poem-tab ${activePoem === i ? 'active' : ''}`}
                    onClick={() => selectPoem(i)}
                  >
                    Poem {i + 1}
                  </button>
                ))}
              </div>
              <div className="poem-text" role="tabpanel">
                “{poem}”
              </div>
              <div className="source-row">
                <button type="button" className="btn btn-ghost" onClick={copyPoem} disabled={!poem}>
                  {copied ? 'Copied' : 'Copy poem'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setFoundPoems(null);
                    setActivePoem(null);
                    setPoemNotice('');
                  }}
                >
                  Back to manual
                </button>
              </div>
            </div>
          )}

          {!foundPoems && poem && data?.words && kept.length > 0 && kept.length < data.words.length && (
            <div className="poem-box">
              <div className="poem-text">“{poem}”</div>
              <div className="source-row">
                <button type="button" className="btn btn-ghost" onClick={copyPoem}>
                  {copied ? 'Copied' : 'Copy poem'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {features.words > 0 && (
        <div className="feature-block">
          <SectionLabel>Measured</SectionLabel>
          <div className="stat-grid">
            <StatTile value={features.words} label="Words" />
            <StatTile value={features.unique} label="Unique" />
            <StatTile value={features.sentences} label="Sentences" />
            <StatTile value={features.repeated} label="Repeated" />
            <StatTile value={features.avgLength.toFixed(1)} label="Avg letters" />
          </div>
          {hero && (
            <p className="source-note">
              Focal word: “{hero.word}”
              {hero.count > 1 ? ` ×${hero.count}` : ' — every word appears once'}
            </p>
          )}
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
      waitingText="Write or paste a few sentences to leave their print"
      onBack={onBack}
      onGalleryOpen={onGalleryOpen}
      onSaveToGallery={onSave}
      onArtClick={mode === 'blackout' ? onArtClick : undefined}
    />
  );
}
