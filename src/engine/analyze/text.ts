import { clamp01 } from '../rng';
import { resampleSeries } from '../styles/common';
import type { MarkEvent, Segment, WordToken } from '../types';

export interface PunctKind {
  id: string;
  label: string;
  chars: string;
}

export const PUNCT_KINDS: PunctKind[] = [
  { id: 'comma', label: 'Commas', chars: ',' },
  { id: 'period', label: 'Periods', chars: '.' },
  { id: 'exclaim', label: 'Exclamations', chars: '!' },
  { id: 'question', label: 'Questions', chars: '?' },
  { id: 'semicolon', label: 'Semicolons', chars: ';' },
  { id: 'colon', label: 'Colons', chars: ':' },
  { id: 'quote', label: 'Quotes', chars: '"“”\'‘’' },
  { id: 'dash', label: 'Dashes', chars: '—–' },
  { id: 'ellipsis', label: 'Ellipses', chars: '…' },
  { id: 'paren', label: 'Parentheses', chars: '()' },
];

export interface TextFeatures {
  words: number;
  unique: number;
  sentences: number;
  repeated: number;
  avgLength: number;
  heroWord: { word: string; count: number } | null;
  tokens: WordToken[];
  lengthSeries: number[];
  repeatSeries: number[];
  segments: Segment[];
  marks: MarkEvent[];
  punctCounts: { id: string; label: string; count: number }[];
  scalar: { energy: number; variation: number };
}

export const SAMPLE_TEXT =
  'Everything leaves a mark. The cup ring on the desk, the crease in the letter, the pause before you answer. ' +
  'We think we pass through days unnoticed, but the days pass through us. Light leaves warmth. ' +
  'Words leave weight — even silence leaves a shape behind. What did today leave?';

export const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'is',
  'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'as', 'by', 'from', 'that', 'this',
  'these', 'those', 'i', 'you', 'he', 'she', 'we', 'they', 'them', 'his', 'her', 'their',
  'our', 'my', 'your', 'me', 'him', 'us', 'so', 'if', 'then', 'than', 'too', 'very', 'just',
  'not', 'no', 'nor', 'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would', 'can',
  'could', 'should', 'shall', 'may', 'might', 'must', 'am', 'what', 'which', 'who', 'whom',
  'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other',
  'some', 'such', 'only', 'own', 'same', 's', 't', 'don', 'now', 'up', 'out', 'about', 'into',
  'over', 'after', 'before', 'again', 'there',
]);

export function chooseFocalWord(tokens: { t: string; c: number }[]): string | null {
  let best: { t: string; c: number } | null = null;
  for (const pass of [0, 1]) {
    for (const tok of tokens) {
      if (pass === 0 && STOP_WORDS.has(tok.t.toLowerCase())) continue;
      if (
        !best ||
        tok.c > best.c ||
        (tok.c === best.c && tok.t.length > best.t.length)
      ) {
        best = tok;
      }
    }
    if (best) return best.t;
  }
  return null;
}

export function analyzeText(raw: string, points = 256): TextFeatures {
  const text = raw.replace(/\s+/g, ' ').trim();
  const tokens: WordToken[] = [];
  const counts = new Map<string, number>();
  const punctTotals = new Map<string, number>();
  const punctPositions: { id: string; pos: number }[] = [];
  const sentenceCounts: number[] = [];

  const parts = text.split(/([.!?…]+)/);
  const wordChunk = /(?:[^\s\p{L}\p{N}''’-]+)?[\p{L}\p{N}][\p{L}\p{N}''’-]*(?:[^\s\p{L}\p{N}''’-]+)?|[^\s]+/gu;
  const wordCore = /[\p{L}\p{N}][\p{L}\p{N}''’-]*/u;
  let sentenceIdx = 0;
  let charIdx = 0;
  const textLen = Math.max(1, text.length);
  let lastToken: WordToken | null = null;
  let pendingPunct = '';

  for (const part of parts) {
    if (!part) continue;
    if (/^[.!?…]+$/.test(part)) {
      if (lastToken) lastToken.d = `${lastToken.d ?? lastToken.t}${part}`;
      for (const ch of part) {
        const kind = PUNCT_KINDS.find((k) => k.chars.includes(ch));
        if (kind) {
          punctTotals.set(kind.id, (punctTotals.get(kind.id) ?? 0) + 1);
          punctPositions.push({ id: kind.id, pos: charIdx / textLen });
        }
        charIdx += 1;
      }
      sentenceIdx += 1;
    } else {
      let partWords = 0;
      for (const match of part.matchAll(wordChunk)) {
        const chunk = match[0];
        const core = chunk.match(wordCore);
        if (!core) {
          if (lastToken) lastToken.d = `${lastToken.d ?? lastToken.t}${chunk}`;
          else pendingPunct += chunk;
          continue;
        }
        const w = core[0];
        const lw = w.toLowerCase();
        counts.set(lw, (counts.get(lw) ?? 0) + 1);
        const tok: WordToken = {
          t: w,
          c: 0,
          s: sentenceIdx,
          d: `${pendingPunct}${chunk}`,
        };
        pendingPunct = '';
        tokens.push(tok);
        lastToken = tok;
        partWords += 1;
      }
      if (partWords > 0) {
        sentenceCounts[sentenceIdx] = (sentenceCounts[sentenceIdx] ?? 0) + partWords;
      }
      charIdx += part.length;
    }
  }

  for (const tok of tokens) tok.c = counts.get(tok.t.toLowerCase()) ?? 1;

  const maxLen = tokens.reduce((m, t) => Math.max(m, t.t.length), 0) || 1;
  const lengthRaw = tokens.map((t) => clamp01(t.t.length / maxLen));
  const repeatRaw = tokens.map((t) => clamp01(t.c / 4));

  const focalText = chooseFocalWord(tokens);
  let hero: { word: string; count: number } | null = null;
  if (focalText) {
    hero = { word: focalText, count: counts.get(focalText.toLowerCase()) ?? 1 };
  }
  if (hero && hero.count < 2) {
    const longest = tokens.reduce((a, b) => (b.t.length > a.t.length ? b : a), tokens[0]);
    hero = longest ? { word: longest.t, count: 1 } : null;
  }

  const totalPunct = [...punctTotals.values()].reduce((s, n) => s + n, 0);
  const marks: MarkEvent[] = punctPositionsToMarks(punctPositions, punctTotals, totalPunct);

  const sentenceParts = sentenceCounts.filter((n) => n > 0);
  const sentences = Math.max(sentenceParts.length, text.length > 0 && tokens.length > 0 ? 1 : 0);
  const segments: Segment[] = sentenceParts.slice(0, 8).map((n, i) => ({
    label: `Sentence ${i + 1}`,
    value: n,
    colorIndex: i % 5,
    motif: 'dot',
  }));
  if (sentenceParts.length > 8) {
    const rest = sentenceParts.slice(8).reduce((s, n) => s + n, 0);
    if (rest > 0 && segments.length > 0) {
      segments[segments.length - 1] = {
        ...segments[segments.length - 1],
        value: segments[segments.length - 1].value + rest,
      };
    }
  }

  const punctCounts = PUNCT_KINDS.filter((k) => (punctTotals.get(k.id) ?? 0) > 0)
    .map((k) => ({ id: k.id, label: k.label, count: punctTotals.get(k.id) ?? 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const unique = counts.size;
  const repeated = [...counts.values()].filter((c) => c > 1).length;
  const avgLength = tokens.length
    ? tokens.reduce((s, t) => s + t.t.length, 0) / tokens.length
    : 0;
  const meanSent = sentenceParts.length
    ? sentenceParts.reduce((s, n) => s + n, 0) / sentenceParts.length
    : 0;
  const sentStd = sentenceParts.length
    ? Math.sqrt(
        sentenceParts.reduce((s, n) => s + (n - meanSent) * (n - meanSent), 0) / sentenceParts.length,
      )
    : 0;
  const sentCv = meanSent > 0 ? sentStd / meanSent : 0;

  return {
    words: tokens.length,
    unique,
    sentences,
    repeated,
    avgLength,
    heroWord: hero,
    tokens,
    lengthSeries: resampleSeries(tokens.length ? lengthRaw : [0.4], points),
    repeatSeries: resampleSeries(tokens.length ? repeatRaw : [0.2], points),
    segments,
    marks,
    punctCounts,
    scalar: {
      energy: clamp01(0.25 + (avgLength / 10) * 0.6 + (repeated / Math.max(1, unique)) * 0.4),
      variation: clamp01(sentCv / 1.2),
    },
  };
}

function punctPositionsToMarks(
  positions: { id: string; pos: number }[],
  totals: Map<string, number>,
  total: number,
): MarkEvent[] {
  const marks: MarkEvent[] = [];
  if (total <= 0) return marks;
  const labelOf = (id: string) => PUNCT_KINDS.find((k) => k.id === id)?.label ?? 'Punctuation';
  for (const p of positions.slice(0, 90)) {
    const share = (totals.get(p.id) ?? 1) / Math.max(1, total);
    marks.push({
      position: p.pos,
      weight: clamp01(0.3 + Math.sqrt(share)),
      kind: 'punct',
      label: labelOf(p.id),
    });
  }
  return marks;
}
