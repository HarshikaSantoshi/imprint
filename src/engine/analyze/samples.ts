import { mulberry32 } from '../rng';
import type { AudioBufferLike } from './audio';
import type { KeyEvent } from './keystrokes';

class SynthBuffer implements AudioBufferLike {
  sampleRate: number;
  length: number;
  duration: number;
  numberOfChannels = 1;
  private data: Float32Array;

  constructor(sampleRate: number, data: Float32Array) {
    this.sampleRate = sampleRate;
    this.data = data;
    this.length = data.length;
    this.duration = data.length / sampleRate;
  }

  getChannelData(): Float32Array {
    return this.data;
  }
}

export function makeSampleSound(seed = 7): AudioBufferLike {
  const sr = 44100;
  const dur = 14.5;
  const n = Math.floor(sr * dur);
  const data = new Float32Array(n);
  const rng = mulberry32(seed);

  const sections = [
    { root: 110, pattern: [0, 0, 7, 5], bright: 0.15, bpm: 0, melody: false },
    { root: 147, pattern: [0, 3, 7, 10], bright: 0.55, bpm: 84, melody: true },
    { root: 98, pattern: [0, 0, 5, 3], bright: 0.3, bpm: 63, melody: false },
    { root: 131, pattern: [0, 7, 12, 7], bright: 0.9, bpm: 120, melody: true },
  ];
  const secDur = dur / sections.length;

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s];
    const secStart = Math.floor(s * secDur * sr);
    const secEnd = Math.floor((s + 1) * secDur * sr);
    const chordDur = secDur / sec.pattern.length;
    const harmonics = Math.max(2, Math.round(2 + sec.bright * 6));

    for (let i = secStart; i < secEnd && i < n; i++) {
      const t = (i - secStart) / sr;
      const chordIdx = Math.min(sec.pattern.length - 1, Math.floor(t / chordDur));
      const semis = sec.pattern[chordIdx];
      const local = t - chordIdx * chordDur;
      const env = Math.min(1, local / 0.08) * Math.exp(-local * 1.5);
      let v = 0;
      for (let h = 1; h <= harmonics; h++) {
        const freq = sec.root * Math.pow(2, semis / 12) * h;
        v += (Math.sin(2 * Math.PI * freq * t) / Math.pow(h, 1.3)) * (h === 1 ? 0.28 : 0.15);
      }
      if (sec.melody) {
        const noteDur = chordDur / 2;
        const noteIdx = Math.floor(t / noteDur);
        const noteLocal = t - noteIdx * noteDur;
        const noteSemis = sec.pattern[(noteIdx * 2 + chordIdx) % sec.pattern.length] + 12;
        const mFreq = sec.root * 4 * Math.pow(2, noteSemis / 12);
        const mEnv = Math.min(1, noteLocal / 0.015) * Math.exp(-noteLocal * 5.5);
        v += (Math.sin(2 * Math.PI * mFreq * t) + 0.35 * Math.sin(4 * Math.PI * mFreq * t)) * 0.17 * mEnv;
      }
      if (sec.bpm > 0) {
        const beat = (sec.bpm / 60) * t;
        const beatPhase = beat - Math.floor(beat);
        const thump = Math.sin(2 * Math.PI * 58 * (beatPhase * 0.35)) * Math.exp(-beatPhase * 9) * 0.45;
        v += thump * (Math.floor(beat) % 2 === 0 ? 1 : 0.55);
        if (sec.bright > 0.6) {
          const shimmer =
            Math.sin(2 * Math.PI * 2400 * t + Math.sin(t * 3)) * 0.035 * env * (0.6 + 0.4 * Math.sin(2 * Math.PI * 6 * t));
          v += shimmer;
        }
      }
      const globalT = i / sr;
      const fade = Math.min(1, globalT / 0.4, (dur - globalT) / 0.6);
      data[i] = Math.tanh(v * 1.15) * 0.82 * fade * (0.85 + rng() * 0.001);
    }
  }

  return new SynthBuffer(sr, data);
}

export function makeContrastSound(): AudioBufferLike {
  const sr = 44100;
  const dur = 12;
  const n = Math.floor(sr * dur);
  const data = new Float32Array(n);
  const cut = Math.floor(n * 0.55);
  for (let i = 0; i < cut; i++) {
    const t = i / sr;
    data[i] = Math.sin(2 * Math.PI * 220 * t) * 0.3 * Math.min(1, t / 0.05);
  }
  return new SynthBuffer(sr, data);
}

export const SAMPLE_TYPING_TEXT = 'the quiet hours hold the day together';

export function makeSampleKeystrokes(): KeyEvent[] {
  const rng = mulberry32(23);
  const text = SAMPLE_TYPING_TEXT;
  const events: KeyEvent[] = [];
  let t = 0;
  const longPauseSpots = new Set(['hours'.length, 'hours '.length + 'hold the '.length]);
  let backspacesLeft = 3;
  let typed = 0;

  const push = (dt: number, type: KeyEvent['type']) => {
    t += dt;
    events.push({ t, dt, type });
  };

  for (const ch of text) {
    let dt = 95 + rng() * 90;
    if (rng() < 0.07) dt = 650 + rng() * 900;
    if (longPauseSpots.has(typed)) dt = 1250 + rng() * 600;
    push(dt, ch === ' ' ? 'space' : 'char');
    typed++;
    if (backspacesLeft > 0 && rng() < 0.06 && events.length > 6) {
      push(140 + rng() * 80, 'backspace');
      backspacesLeft--;
    }
  }
  push(380 + rng() * 200, 'enter');
  return events;
}

export function makeFastSteadyKeystrokes(): KeyEvent[] {
  const events: KeyEvent[] = [];
  let t = 0;
  const text = 'a steady quick rhythm makes an even print';
  for (const ch of text) {
    const dt = 88 + (Math.random() - 0.5) * 6;
    t += dt;
    events.push({ t, dt, type: ch === ' ' ? 'space' : 'char' });
  }
  return events;
}

export function makeSlowPausingKeystrokes(): KeyEvent[] {
  const events: KeyEvent[] = [];
  let t = 0;
  const text = 'a slow rhythm';
  let i = 0;
  for (const ch of text) {
    const dt = 320 + (i % 3) * 240 + Math.random() * 80;
    t += dt;
    events.push({ t, dt, type: ch === ' ' ? 'space' : 'char' });
    i++;
    if (i % 4 === 0) {
      const pdt = 1400 + Math.random() * 900;
      t += pdt;
      events.push({ t, dt: pdt, type: 'char' });
    }
  }
  return events;
}
