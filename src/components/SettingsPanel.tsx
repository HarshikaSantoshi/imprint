import { FORMAT_ORDER, FORMATS } from '../engine/formats';
import { PALETTE_ORDER, getPalette } from '../engine/palettes';
import { STYLE_META, STYLE_ORDER } from '../engine/styles';
import type { BgMode, FormatId, FrameMode, RenderSettings, StyleId } from '../engine/types';
import { SectionLabel, Segmented, Slider } from './ui';

interface Props {
  settings: RenderSettings;
  onChange: (patch: Partial<RenderSettings>) => void;
  styleBlurbs?: Partial<Record<StyleId, string>>;
  styleIds?: StyleId[];
  styleLabels?: Partial<Record<StyleId, string>>;
}

const BG_OPTIONS: { value: BgMode; label: string }[] = [
  { value: 'paper', label: 'Paper' },
  { value: 'tint', label: 'Tinted' },
  { value: 'midnight', label: 'Midnight' },
];

const FRAME_OPTIONS: { value: FrameMode; label: string; title: string }[] = [
  { value: 'art', label: 'Artwork', title: 'Pure composition, no editorial text' },
  { value: 'print', label: 'Editorial print', title: 'Title, statistics, legend and edition number' },
];

export default function SettingsPanel({ settings, onChange, styleBlurbs, styleIds, styleLabels }: Props) {
  return (
    <div className="settings">
      <div className="settings-block">
        <SectionLabel>Presentation</SectionLabel>
        <Segmented<FrameMode>
          options={FRAME_OPTIONS}
          value={settings.frameMode}
          onChange={(frameMode) => onChange({ frameMode })}
        />
        <p className="hint">Artwork by default — a clean composition. Editorial print adds the title, stats and legend.</p>
      </div>

      <div className="settings-block">
        <SectionLabel>Style</SectionLabel>
        <div className="style-list" role="radiogroup" aria-label="Rendering style">
          {(styleIds ?? STYLE_ORDER).map((id: StyleId) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.styleId === id}
              className={`style-option ${settings.styleId === id ? 'active' : ''}`}
              onClick={() => onChange({ styleId: id })}
            >
              <span className="style-radio" aria-hidden="true" />
              <span className="style-text">
                <span className="style-name">{styleLabels?.[id] ?? STYLE_META[id].label}</span>
                <span className="style-blurb">{styleBlurbs?.[id] ?? STYLE_META[id].blurb}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-block">
          <SectionLabel>Format</SectionLabel>
          <Segmented<FormatId>
            options={FORMAT_ORDER.map((f) => ({
              value: f,
              title: `${FORMATS[f].w} × ${FORMATS[f].h}`,
              label: (
                <span className="format-opt">
                  <span className={`format-glyph format-${f}`} aria-hidden="true" />
                  {FORMATS[f].label}
                </span>
              ),
            }))}
            value={settings.formatId}
            onChange={(formatId) => onChange({ formatId })}
          />
        </div>
        <div className="settings-block">
          <SectionLabel>Background</SectionLabel>
          <Segmented<BgMode>
            options={BG_OPTIONS}
            value={settings.bgMode}
            onChange={(bgMode) => onChange({ bgMode })}
          />
        </div>
      </div>

      <div className="settings-block">
        <SectionLabel>Palette</SectionLabel>
        <div className="palette-grid" role="radiogroup" aria-label="Palette">
          {PALETTE_ORDER.map((id) => {
            const p = getPalette(id);
            const active = settings.paletteId === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                title={p.name}
                className={`palette-chip ${active ? 'active' : ''}`}
                onClick={() => onChange({ paletteId: id })}
              >
                <span className="palette-dots" aria-hidden="true">
                  <span className="palette-bg" style={{ background: p.bg }} />
                  <span className="palette-acc" style={{ background: p.accents[0] }} />
                  <span className="palette-acc" style={{ background: p.accents[1] }} />
                  <span className="palette-acc" style={{ background: p.accents[2] }} />
                </span>
                <span className="palette-name">{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-block">
        <SectionLabel>Composition</SectionLabel>
        <Slider
          label="Density"
          value={settings.density}
          min={0.55}
          max={1.5}
          step={0.05}
          onChange={(density) => onChange({ density })}
        />
        <Slider
          label="Ink weight"
          value={settings.ink}
          min={0.55}
          max={1.45}
          step={0.05}
          onChange={(ink) => onChange({ ink })}
        />
      </div>
    </div>
  );
}
