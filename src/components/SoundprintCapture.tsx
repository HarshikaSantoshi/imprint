import { useEffect, useRef, useState } from 'react'
import {
  captureSound,
  sampleSoundFeatures,
  SoundCaptureError,
} from '../studios/soundprint'
import type { Features } from '../core/signature'

interface Props {
  onFeatures: (f: Features | null) => void
}

export default function SoundprintCapture({ onFeatures }: Props) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortRef.current?.abort(), [])

  const drawLive = (freq: Uint8Array) => {
    const canvas = liveRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const W = canvas.width
    const H = canvas.height
    ctx.fillStyle = '#F3EDE0'
    ctx.fillRect(0, 0, W, H)
    const bars = 96
    const bw = W / bars
    for (let i = 0; i < bars; i++) {
      const v = freq[Math.floor((i * freq.length) / bars)] / 255
      const bh = Math.max(1, v * H * 0.88)
      ctx.fillStyle = `rgba(35,32,27,${0.25 + v * 0.75})`
      ctx.fillRect(i * bw + bw * 0.25, H - bh, bw * 0.5, bh)
    }
  }

  const start = async () => {
    setError(null)
    setListening(true)
    setProgress(0)
    const ac = new AbortController()
    abortRef.current = ac
    try {
      const features = await captureSound({
        durationMs: 8000,
        signal: ac.signal,
        onLive: (freq, p) => {
          drawLive(freq)
          setProgress(p)
        },
      })
      onFeatures(features)
      setListening(false)
    } catch (err) {
      setListening(false)
      if (err instanceof DOMException && err.name === 'AbortError') return
      const msg =
        err instanceof SoundCaptureError
          ? err.message
          : 'The microphone could not be started.'
      setError(msg)
    } finally {
      abortRef.current = null
    }
  }

  return (
    <div className="capture-panel">
      <p className="capture-blurb">
        Give the studio eight seconds of your world — a hum, a voice, a street.
        The frequency shape of that moment is pressed into the composition.
      </p>
      {listening ? (
        <div className="live-box">
          <canvas ref={liveRef} width={560} height={96} className="live-canvas" />
          <div className="live-meta">
            <span className="label">Listening · {((1 - progress) * 8).toFixed(1)}s left</span>
            <button type="button" className="btn btn-small" onClick={() => abortRef.current?.abort()}>
              Stop
            </button>
          </div>
          <div className="live-progress">
            <i style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      ) : (
        <div className="capture-actions">
          <button type="button" className="btn btn-solid" onClick={start}>
            Record 8 seconds
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setError(null)
              onFeatures(sampleSoundFeatures())
            }}
          >
            Use sample
          </button>
        </div>
      )}
      {error && (
        <p className="capture-error" role="alert">
          {error} You can still explore the studio with the sample input.
        </p>
      )}
      <p className="capture-note">
        Nothing is recorded and nothing is uploaded — only averaged frequency
        numbers are kept, and they never leave this page.
      </p>
    </div>
  )
}
