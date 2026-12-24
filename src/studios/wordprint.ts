import { makeRng } from '../core/rng'
import { ENERGY_BINS, clamp01, emptyFeatures, type Features, type Marker } from '../core/signature'

// ── Wordprint (phase 2 UI; extractor already deterministic) ─────────────────
// Letter values (a=1..z=26) and letter shapes (round / tall / deep) drive the
// energy curve and markers; vowels set tempo, word structure sets spread.

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u'])
const ROUND = new Set(['o', 'c', 'e', 's', 'q', 'b', 'd', 'g', 'p', 'r', 'a'])
const ASCEND = new Set(['b', 'd', 'f', 'h', 'k', 'l', 't'])
const DESCEND = new Set(['g', 'j', 'p', 'q', 'y'])

export function letterClass(ch: string): number {
  if (VOWELS.has(ch)) return 0
  if (ASCEND.has(ch)) return 2
  if (DESCEND.has(ch)) return 3
  if (ROUND.has(ch)) return 1
  return 4
}

export function wordprintFeatures(text: string): Features {
  const letters = text.toLowerCase().replace(/[^a-z]/g, '')
  if (!letters) return emptyFeatures()

  const rng = makeRng(`wordprint|${text.toLowerCase()}`)
  const valueOf = (ch: string) => ch.charCodeAt(0) - 96

  const energy: number[] = []
  for (let i = 0; i < ENERGY_BINS; i++) {
    const ch = letters[i % letters.length]
    const base = 0.18 + (valueOf(ch) / 26) * 0.55
    const ripple = 0.18 * Math.abs(Math.sin((i / ENERGY_BINS) * Math.PI * letters.length))
    energy.push(clamp01(base + ripple * 0.6 + rng.next() * 0.12))
  }

  const markers: Marker[] = letters.slice(0, 40).split('').map((ch, i) => ({
    x: letters.length === 1 ? 0.5 : i / (letters.length - 1),
    y: ASCEND.has(ch) ? 0.22 : DESCEND.has(ch) ? 0.78 : ROUND.has(ch) ? 0.4 : 0.56,
    intensity: clamp01(0.3 + valueOf(ch) / 34),
    cls: letterClass(ch),
  }))

  const vowels = letters.split('').filter((c) => VOWELS.has(c)).length
  const words = text.trim().split(/\s+/).filter(Boolean)
  const unique = new Set(letters).size

  return {
    energy,
    markers,
    tokens: letters.slice(-32).split('').map(letterClass),
    spread: clamp01(0.2 + Math.min(1, words.length / 6) * 0.6),
    tempo: clamp01(0.25 + (vowels / letters.length) * 0.9),
    grain: clamp01(0.2 + (unique / 26) * 0.6),
  }
}

export const WORD_SAMPLE_TEXT = 'imprint'

export function sampleWordFeatures(): Features {
  return wordprintFeatures(WORD_SAMPLE_TEXT)
}
