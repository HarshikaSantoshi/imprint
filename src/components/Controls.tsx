import { STYLES, type ArtSettings, type StyleId } from '../core/render'
import { PALETTES, BACKGROUNDS } from '../core/palettes'
import { FORMATS } from '../core/formats'

interface Props {
  settings: ArtSettings
  onChange: (patch: Partial<ArtSettings>) => void
  onRegenerate: () => void
}

function Slider({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (v: number) => void
}) {
  return (
    <label className="slider">
      <span className="slider-head">
        <span className="label">{label}</span>
        <span className="slider-val">{Math.round(value * 100)}</span>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  )
}

export default function Controls({ settings, onChange, onRegenerate }: Props) {
  const styleNote = STYLES.find((s) => s.id === settings.style)?.note ?? ''
  return (
    <div className="controls">
      <div className="control-group">
        <span className="label">Rendering style</span>
        <div className="seg" role="group" aria-label="Rendering style">
          {STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={settings.style === s.id ? 'seg-btn active' : 'seg-btn'}
              onClick={() => onChange({ style: s.id as StyleId })}
            >
              {s.name}
            </button>
          ))}
        </div>
        <p className="control-note">{styleNote}</p>
      </div>

      <div className="control-group">
        <span className="label">Palette</span>
        <div className="swatches">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.name}
              aria-label={p.name}
              className={settings.paletteId === p.id ? 'swatch active' : 'swatch'}
              onClick={() => onChange({ paletteId: p.id })}
            >
              {p.colors.map((c) => (
                <i key={c} style={{ background: c }} />
              ))}
            </button>
          ))}
        </div>
        <p className="control-note">
          {PALETTES.find((p) => p.id === settings.paletteId)?.name}
        </p>
      </div>

      <div className="control-group">
        <span className="label">Paper</span>
        <div className="papers">
          {BACKGROUNDS.map((b) => (
            <button
              key={b.id}
              type="button"
              title={b.name}
              aria-label={b.name}
              className={settings.backgroundId === b.id ? 'paper-chip active' : 'paper-chip'}
              onClick={() => onChange({ backgroundId: b.id })}
            >
              <i style={{ background: b.color }} />
              <span>{b.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="control-group">
        <span className="label">Format</span>
        <div className="seg" role="group" aria-label="Format">
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={settings.formatId === f.id ? 'seg-btn active' : 'seg-btn'}
              onClick={() => onChange({ formatId: f.id })}
            >
              {f.name}
            </button>
          ))}
        </div>
      </div>

      <div className="control-group sliders">
        <Slider label="Density" value={settings.density} onChange={(v) => onChange({ density: v })} />
        <Slider label="Scale" value={settings.scale} onChange={(v) => onChange({ scale: v })} />
        <Slider label="Rotation" value={settings.rotation} onChange={(v) => onChange({ rotation: v })} />
      </div>

      <div className="control-group seed-row">
        <div>
          <span className="label">Variation</span>
          <input
            className="seed-input"
            type="number"
            min={1}
            max={99999}
            value={settings.variationSeed}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10)
              if (!Number.isNaN(v)) onChange({ variationSeed: Math.max(1, Math.min(99999, v)) })
            }}
            aria-label="Variation seed"
          />
        </div>
        <button type="button" className="btn" onClick={onRegenerate}>
          Regenerate
        </button>
      </div>
    </div>
  )
}
