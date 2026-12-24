import { makeRng } from '../core/rng'
import {
  ENERGY_BINS,
  clamp01,
  emptyFeatures,
  median,
  resample,
  type Features,
  type Marker,
} from '../core/signature'

// ── Keyprint ────────────────────────────────────────────────────────────────
// Records (key, code, timestamp) per keystroke on the typing surface.
// The rhythm (inter-key deltas) becomes the energy curve; each key's physical
// QWERTY position becomes a marker. Nothing is transmitted or persisted.

export interface KeyEvent {
  key: string
  code: string
  t: number
}

const ROWS: { keys: string; offset: number; row: number }[] = [
  { keys: '`1234567890-=', offset: 0, row: 0 },
  { keys: 'qwertyuiop[]', offset: 0.3, row: 1 },
  { keys: "asdfghjkl;'", offset: 0.6, row: 2 },
  { keys: 'zxcvbnm,./', offset: 1.0, row: 3 },
]

export function keyPosition(key: string, code: string): { x: number; y: number } {
  if (key === ' ') return { x: 0.5, y: 0.94 }
  if (key === 'Enter') return { x: 0.9, y: 0.94 }
  if (key === 'Backspace') return { x: 0.95, y: 0.08 }
  if (key === 'Tab') return { x: 0.1, y: 0.08 }
  const k = key.length === 1 ? key.toLowerCase() : ''
  if (k) {
    for (const r of ROWS) {
      const c = r.keys.indexOf(k)
      if (c >= 0) return { x: clamp01((r.offset + c) / 12.6), y: 0.14 + r.row * 0.19 }
    }
  }
  let h = 0
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) >>> 0
  return { x: (h % 100) / 100, y: ((h >> 7) % 100) / 100 }
}

export function keyClass(key: string): number {
  if (key === ' ') return 2
  if (/^[a-z]$/i.test(key)) return 0
  if (/^[0-9]$/.test(key)) return 1
  if (key.length === 1) return 3
  return 4
}

const clampDelta = (dt: number) => Math.min(1600, Math.max(35, dt))

export function keystrokesToFeatures(events: KeyEvent[]): Features | null {
  if (events.length === 0) return null

  const deltas: number[] = []
  for (let i = 1; i < events.length; i++) {
    deltas.push(clampDelta(events[i].t - events[i - 1].t))
  }

  let energy: number[]
  if (deltas.length === 0) {
    energy = new Array(ENERGY_BINS).fill(0.35)
  } else {
    const rs = resample(
      deltas.map((d) => d / 1600),
      ENERGY_BINS,
    )
    const mx = Math.max(0.12, ...rs)
    energy = rs.map((v) => clamp01(v / mx))
  }

  const step = Math.max(1, Math.ceil(events.length / 110))
  const markers: Marker[] = []
  for (let i = 0; i < events.length; i += step) {
    const ev = events[i]
    const pos = keyPosition(ev.key, ev.code)
    const dt = i > 0 ? clampDelta(events[i].t - events[i - 1].t) : 220
    markers.push({
      x: pos.x,
      y: pos.y,
      intensity: clamp01(0.3 + (1 - dt / 1600) * 0.7),
      cls: keyClass(ev.key),
    })
  }

  const tokens = events.slice(-256).map((e) => keyClass(e.key))

  const med = median(deltas.length ? deltas : [240])
  const tempo = clamp01(1 - (med - 40) / 700)

  let distSum = 0
  let distN = 0
  for (let i = 1; i < events.length; i++) {
    const a = keyPosition(events[i - 1].key, events[i - 1].code)
    const b = keyPosition(events[i].key, events[i].code)
    distSum += Math.hypot(b.x - a.x, b.y - a.y)
    distN++
  }
  const spread = clamp01(0.18 + (distN ? distSum / distN : 0.3) * 1.6)

  const oddCount = tokens.filter((c) => c === 1 || c === 3).length
  const grain = clamp01(0.18 + (tokens.length ? oddCount / tokens.length : 0) * 0.9)

  return { energy, markers, tokens, spread, tempo, grain }
}

export const KEY_SAMPLE_TEXT = 'the quiet ink remembers every key'

/** Deterministic synthetic typing session for the sample input. */
export function sampleKeyEvents(): KeyEvent[] {
  const rng = makeRng('keyprint-sample-v4')
  const events: KeyEvent[] = []
  let t = 1000
  let prev = ''
  for (const ch of KEY_SAMPLE_TEXT) {
    let dt = 78 + rng.next() * 95
    if (prev === ' ' || ch === ' ') dt += 140 + rng.next() * 120
    if (/[,.;:!?]/.test(ch)) dt += 130
    if (rng.chance(0.12)) dt += 180 + rng.next() * 200
    t += dt
    events.push({ key: ch, code: ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`, t })
    prev = ch
  }
  return events
}

export function sampleKeyFeatures(): Features {
  return keystrokesToFeatures(sampleKeyEvents()) ?? emptyFeatures()
}
