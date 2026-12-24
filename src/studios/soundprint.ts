import { makeRng } from '../core/rng'
import {
  ENERGY_BINS,
  clamp01,
  emptyFeatures,
  mean,
  stddev,
  type Features,
  type Marker,
} from '../core/signature'

// ── Soundprint ──────────────────────────────────────────────────────────────
// Captures ~8s of microphone audio through an AnalyserNode, averages the 128
// frequency bins and derives a 64-bin energy curve. Only derived numbers are
// kept; raw audio never leaves the AudioContext.

const GOLDEN = 0.6180339887

function markersFromPeaks(peaks: { bin: number; v: number }[]): Marker[] {
  return peaks.slice(0, 10).map(({ bin, v }) => ({
    x: bin / 127,
    y: (bin * GOLDEN) % 1,
    intensity: clamp01(v),
    cls: v > 0.66 ? 2 : v > 0.33 ? 1 : 0,
  }))
}

/** Hand-authored deterministic capture — lets visitors explore without a mic. */
export function sampleSoundFeatures(): Features {
  const rng = makeRng('soundprint-sample-v3')
  const peaks: [number, number, number][] = [
    [4, 0.85, 3.2],
    [11, 0.55, 2.6],
    [19, 0.78, 2.8],
    [30, 0.42, 3.5],
    [41, 0.62, 2.4],
    [50, 0.36, 4.0],
    [58, 0.48, 2.2],
  ]
  const energy: number[] = []
  for (let i = 0; i < ENERGY_BINS; i++) {
    let v = 0.07 + rng.next() * 0.06
    for (const [p, h, w] of peaks) v += h * Math.exp(-((i - p) ** 2) / (2 * w * w))
    energy.push(clamp01(v))
  }
  const markers = markersFromPeaks(
    peaks.map(([p, h]) => ({ bin: Math.round((p / ENERGY_BINS) * 127), v: h })),
  )
  const total = energy.reduce((a, b) => a + b, 0)
  const centroid = energy.reduce((a, v, i) => a + v * i, 0) / Math.max(1e-6, total) / 63
  return {
    energy,
    markers,
    tokens: [0, 1, 2, 3, 2, 1, 2, 1],
    spread: clamp01(0.3 + stddev(energy) * 2.2),
    tempo: clamp01(centroid * 1.6),
    grain: clamp01(0.22 + (Math.max(...energy) - Math.min(...energy)) * 0.5),
  }
}

export interface SoundCaptureOptions {
  durationMs?: number
  onLive?: (freq: Uint8Array, progress: number) => void
  signal?: AbortSignal
}

export class SoundCaptureError extends Error {
  kind: 'denied' | 'missing' | 'unsupported' | 'unknown'
  constructor(kind: SoundCaptureError['kind'], message: string) {
    super(message)
    this.kind = kind
  }
}

export async function captureSound(opts: SoundCaptureOptions = {}): Promise<Features> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new SoundCaptureError('unsupported', 'This browser does not expose microphone capture.')
  }

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (err) {
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new SoundCaptureError('denied', 'Microphone access was declined.')
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new SoundCaptureError('missing', 'No microphone was found on this device.')
    }
    throw new SoundCaptureError('unknown', 'The microphone could not be started.')
  }

  const AudioCtor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtor) {
    stream.getTracks().forEach((t) => t.stop())
    throw new SoundCaptureError('unsupported', 'Web Audio is not available in this browser.')
  }

  const audioCtx = new AudioCtor()
  const source = audioCtx.createMediaStreamSource(stream)
  const analyser = audioCtx.createAnalyser()
  analyser.fftSize = 256
  analyser.smoothingTimeConstant = 0.45
  source.connect(analyser)

  const binCount = analyser.frequencyBinCount // 128
  const freq = new Uint8Array(binCount)
  const wave = new Uint8Array(analyser.fftSize)
  const sums = new Float64Array(binCount)
  const peaks = new Float64Array(binCount)
  const rmsSeries: number[] = []
  let frames = 0

  const totalMs = Math.max(1500, opts.durationMs ?? 8000)
  const started = performance.now()

  try {
    await new Promise<void>((resolve, reject) => {
      let timer = 0
      const tick = () => {
        if (opts.signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'))
          return
        }
        const elapsed = performance.now() - started
        analyser.getByteFrequencyData(freq)
        for (let i = 0; i < binCount; i++) {
          const v = freq[i] / 255
          sums[i] += v
          if (v > peaks[i]) peaks[i] = v
        }
        analyser.getByteTimeDomainData(wave)
        let sq = 0
        for (let i = 0; i < wave.length; i++) {
          const d = (wave[i] - 128) / 128
          sq += d * d
        }
        rmsSeries.push(Math.sqrt(sq / wave.length))
        frames++
        opts.onLive?.(freq, Math.min(1, elapsed / totalMs))
        if (elapsed >= totalMs) resolve()
        else timer = window.setTimeout(tick, 33)
      }
      tick()
      // if aborted while waiting, the next tick rejects; force a prompt check
      opts.signal?.addEventListener('abort', () => {
        window.clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      })
    })
  } finally {
    try {
      source.disconnect()
    } catch {
      /* already disconnected */
    }
    stream.getTracks().forEach((t) => t.stop())
    void audioCtx.close().catch(() => undefined)
  }

  const avg = Array.from({ length: binCount }, (_, i) => sums[i] / Math.max(1, frames))
  const maxAvg = Math.max(0.08, ...avg)
  const energy: number[] = []
  for (let i = 0; i < ENERGY_BINS; i++) {
    const v = (avg[i * 2] * 0.6 + avg[i * 2 + 1] * 0.4) / maxAvg
    energy.push(clamp01(v))
  }

  const maxPeak = Math.max(0.08, ...Array.from(peaks))
  const order = Array.from({ length: binCount }, (_, i) => i).sort((a, b) => peaks[b] - peaks[a])
  const chosen: number[] = []
  for (const bin of order) {
    if (chosen.length >= 10) break
    if (chosen.every((c) => Math.abs(c - bin) >= 2)) chosen.push(bin)
  }
  const markers = markersFromPeaks(chosen.map((bin) => ({ bin, v: peaks[bin] / maxPeak })))

  const total = avg.reduce((a, b) => a + b, 0)
  const centroid = avg.reduce((a, v, i) => a + v * i, 0) / Math.max(1e-6, total) / (binCount - 1)
  const rmsMean = mean(rmsSeries)
  const spread = clamp01(0.25 + (stddev(rmsSeries) / (rmsMean + 0.02)) * 0.55)
  const tokens: number[] = []
  for (let g = 0; g < 8; g++) {
    const seg = energy.slice(g * 8, g * 8 + 8)
    tokens.push(Math.min(3, Math.floor(mean(seg) * 4)))
  }

  return {
    energy,
    markers,
    tokens,
    spread,
    tempo: clamp01(centroid * 1.5),
    grain: clamp01(0.2 + mean(Array.from(peaks)) * 0.8),
  }
}

export function emptySoundFeatures(): Features {
  return emptyFeatures()
}
