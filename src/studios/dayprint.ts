import { makeRng } from '../core/rng'
import { ENERGY_BINS, clamp01, emptyFeatures, type Features, type Marker } from '../core/signature'

// ── Dayprint (phase 2 UI; extractor already deterministic) ──────────────────
// A date becomes calendar arithmetic: day-of-year, weekday, month and the
// digits of the date shape the energy curve; markers follow digit positions.

export function dayprintFeatures(dateISO: string, note = ''): Features {
  const date = new Date(`${dateISO}T12:00:00`)
  if (Number.isNaN(date.getTime())) return emptyFeatures()

  const dayOfYear = Math.floor((date.getTime() - new Date(date.getFullYear(), 0, 0).getTime()) / 86400000)
  const weekday = date.getDay() // 0 Sun .. 6 Sat
  const month = date.getMonth() + 1
  const day = date.getDate()
  const digits = `${date.getFullYear()}${month}${day}`.replace(/\D/g, '').split('').map(Number)

  const rng = makeRng(`dayprint|${dateISO}|${note.trim().toLowerCase()}`)
  const energy: number[] = []
  for (let i = 0; i < ENERGY_BINS; i++) {
    const wave =
      0.3 +
      0.32 * Math.abs(Math.sin((i / ENERGY_BINS) * Math.PI * (1 + month * 0.45) + dayOfYear * 0.09)) +
      0.18 * Math.abs(Math.sin(i * (0.13 + weekday * 0.021)))
    energy.push(clamp01(wave * 0.82 + rng.next() * 0.22))
  }

  const markers: Marker[] = digits.slice(0, 12).map((d, i) => ({
    x: clamp01((d * 0.09 + i * 0.083) % 1),
    y: clamp01(0.2 + d * 0.08),
    intensity: clamp01(0.35 + d / 12),
    cls: i % 4,
  }))

  return {
    energy,
    markers,
    tokens: digits.slice(-16).map((d) => d % 5),
    spread: clamp01(0.3 + (day / 31) * 0.45),
    tempo: clamp01(0.2 + weekday / 8.4),
    grain: clamp01(0.25 + (day % 7) / 14),
  }
}

export function sampleDayFeatures(): Features {
  return dayprintFeatures('2026-12-23', 'solstice')
}
