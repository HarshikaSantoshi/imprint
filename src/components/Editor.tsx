import { useEffect, useState } from 'react'
import { getStudio } from '../studios'
import {
  DEFAULT_SETTINGS,
  STYLES,
  exportPng,
  makeThumbDataUrl,
  type ArtSettings,
} from '../core/render'
import { getPalette } from '../core/palettes'
import { downloadBlob, saveRecipe, takeStagedRecipe, type Recipe } from '../core/recipe'
import type { Features } from '../core/signature'
import ArtworkPreview from './ArtworkPreview'
import Controls from './Controls'
import SoundprintCapture from './SoundprintCapture'
import KeyprintCapture from './KeyprintCapture'

interface Props {
  studioId: string
}

export default function Editor({ studioId }: Props) {
  const meta = getStudio(studioId)
  const [features, setFeatures] = useState<Features | null>(null)
  const [settings, setSettings] = useState<ArtSettings>(DEFAULT_SETTINGS)
  const [flash, setFlash] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!meta) return
    const staged = takeStagedRecipe()
    if (staged && staged.studioId === meta.id) {
      setSettings({ ...DEFAULT_SETTINGS, ...staged.settings })
      setFeatures(staged.features)
    } else {
      setSettings({ ...DEFAULT_SETTINGS, ...meta.previewSettings, variationSeed: 1 })
      setFeatures(meta.ready ? null : meta.sampleFeatures())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studioId])

  if (!meta) {
    return (
      <main className="page narrow">
        <h1 className="page-title">Studio not found</h1>
        <p>
          <a href="#/">Return to the atelier</a>
          {' · '}
          <a href="#/gallery">Visit the gallery</a>
        </p>
      </main>
    )
  }

  const flashFor = (msg: string) => {
    setFlash(msg)
    window.setTimeout(() => setFlash(null), 2800)
  }

  const onChange = (patch: Partial<ArtSettings>) => setSettings((s) => ({ ...s, ...patch }))

  const regenerate = () =>
    onChange({ variationSeed: Math.floor(Math.random() * 99999) + 1 })

  const handleExport = async () => {
    if (!features || busy) return
    setBusy(true)
    try {
      const blob = await exportPng(features, settings)
      downloadBlob(blob, `imprint-${meta.id}-v${settings.variationSeed}.png`)
      flashFor('PNG exported — full resolution, no watermarks.')
    } catch {
      flashFor('Export failed in this browser.')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = () => {
    if (!features) return
    const styleName = STYLES.find((s) => s.id === settings.style)?.name ?? ''
    const recipe: Recipe = {
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      studioId: meta.id,
      createdAt: Date.now(),
      label: `${meta.name} · ${styleName} · v${settings.variationSeed}`,
      features,
      settings,
      thumb: makeThumbDataUrl(features, settings),
    }
    saveRecipe(recipe)
    flashFor('Saved to your local gallery.')
  }

  const paletteName = getPalette(settings.paletteId).name
  const styleName = STYLES.find((s) => s.id === settings.style)?.name ?? ''

  return (
    <div className="editor">
      <header className="topbar">
        <a className="wordmark" href="#/">
          Imprint
        </a>
        <span className="topbar-sep" aria-hidden="true" />
        <span className="label topbar-context">
          {meta.index} · {meta.name}
        </span>
        <nav className="topbar-nav">
          <a href="#/">Atelier</a>
          <a href="#/gallery">Gallery</a>
        </nav>
      </header>

      <main className="editor-grid">
        <aside className="editor-side">
          <div className="studio-head">
            <h1>{meta.name}</h1>
            <p className="studio-tagline">{meta.tagline}</p>
            <p className="label studio-medium">{meta.medium}</p>
          </div>

          {meta.id === 'soundprint' && <SoundprintCapture onFeatures={setFeatures} />}
          {meta.id === 'keyprint' && <KeyprintCapture onFeatures={setFeatures} />}
          {!meta.ready && (
            <div className="capture-panel">
              <p className="capture-blurb">
                {meta.name} opens next, once the Soundprint and Keyprint
                prototypes have been reviewed. Below is its sample artwork,
                rendered with the shared engine.
              </p>
              <div className="capture-actions">
                <button type="button" className="btn" onClick={() => setFeatures(meta.sampleFeatures())}>
                  Reload sample artwork
                </button>
              </div>
              <p className="capture-note">{meta.inputNote}</p>
            </div>
          )}

          <Controls settings={settings} onChange={onChange} onRegenerate={regenerate} />
        </aside>

        <section className="editor-stage">
          <ArtworkPreview
            features={features}
            settings={settings}
            emptyHint={`Your ${meta.name.toLowerCase()} will appear here — record, type, or load a sample to begin.`}
          />
          <div className="stage-actions">
            <button
              type="button"
              className="btn btn-solid"
              onClick={handleExport}
              disabled={!features || busy}
            >
              {busy ? 'Exporting…' : 'Export PNG'}
            </button>
            <button type="button" className="btn" onClick={handleSave} disabled={!features}>
              Save to gallery
            </button>
            {flash && (
              <span className="flash" role="status">
                {flash}
              </span>
            )}
          </div>
          <p className="label stage-meta">
            {styleName} · {paletteName} · {settings.formatId} · variation {settings.variationSeed}
          </p>
        </section>
      </main>
    </div>
  )
}
