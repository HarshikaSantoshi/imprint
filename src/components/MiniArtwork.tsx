import { useEffect, useRef } from 'react'
import { renderArtwork, type ArtSettings } from '../core/render'
import { getFormat } from '../core/formats'
import type { Features } from '../core/signature'

interface Props {
  features: Features
  settings: ArtSettings
  longEdge?: number
  className?: string
}

export default function MiniArtwork({ features, settings, longEdge = 720, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const format = getFormat(settings.formatId)
  const ratio = format.w / format.h
  const w = ratio >= 1 ? longEdge : Math.round(longEdge * ratio)
  const h = ratio >= 1 ? Math.round(longEdge / ratio) : longEdge

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    renderArtwork(ctx, w, h, features, settings)
  }, [features, settings, w, h])

  return (
    <canvas
      ref={canvasRef}
      className={className ? `mini-canvas ${className}` : 'mini-canvas'}
      style={{ aspectRatio: `${ratio}` }}
      aria-hidden="true"
    />
  )
}
