import { useEffect, useRef, useState } from 'react'
import { renderArtwork, type ArtSettings } from '../core/render'
import { getFormat } from '../core/formats'
import type { Features } from '../core/signature'

interface Props {
  features: Features | null
  settings: ArtSettings
  emptyHint?: string
}

export default function ArtworkPreview({ features, settings, emptyHint }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [stage, setStage] = useState({ w: 0, h: 0 })

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      setStage({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const format = getFormat(settings.formatId)
  const ratio = format.w / format.h
  let fitW = stage.w
  let fitH = fitW / ratio
  if (fitH > stage.h) {
    fitH = stage.h
    fitW = fitH * ratio
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !features || fitW < 2 || fitH < 2) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pw = Math.max(2, Math.round(fitW * dpr))
    const ph = Math.max(2, Math.round(fitH * dpr))
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    renderArtwork(ctx, pw, ph, features, settings)
  }, [features, settings, fitW, fitH])

  return (
    <div className="preview-stage" ref={stageRef}>
      {features ? (
        <canvas
          ref={canvasRef}
          className="preview-canvas"
          style={{ width: fitW, height: fitH }}
          aria-label="Live artwork preview"
        />
      ) : (
        <div
          className="preview-empty"
          style={{ width: Math.min(stage.w || 560, 560), aspectRatio: `${ratio}` }}
        >
          <p className="preview-empty-mark">◌</p>
          <p>{emptyHint ?? 'Capture an input to begin.'}</p>
          <p className="preview-empty-sub">or load the sample in the panel</p>
        </div>
      )}
    </div>
  )
}
