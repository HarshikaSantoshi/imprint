import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import ArtCanvas, { type ArtCanvasHandle } from './ArtCanvas';
import SettingsPanel from './SettingsPanel';
import { Icon } from './ui';
import { computeSeed } from '../engine/render';
import { seedHex } from '../engine/rng';
import { makeEntry } from '../engine/gallery';
import type { GalleryEntry } from '../engine/gallery';
import type { PrintData, RenderSettings, StudioId } from '../engine/types';
import { STYLE_BLURBS, STYLE_LABELS, STYLE_OPTIONS } from '../studios/meta';

export interface StudioMeta {
  id: StudioId;
  index: string;
  name: string;
  tagline: string;
  blurb: string;
}

interface Props {
  studio: StudioMeta;
  data: PrintData | null;
  settings: RenderSettings;
  onSettingsChange: (patch: Partial<RenderSettings>) => void;
  controls: ReactNode;
  waitingText: string;
  onBack: () => void;
  onGalleryOpen: () => void;
  onSaveToGallery: (entry: GalleryEntry) => void;
  onArtClick?: (x: number, y: number) => void;
}

export default function EditorShell({
  studio,
  data,
  settings,
  onSettingsChange,
  controls,
  waitingText,
  onBack,
  onGalleryOpen,
  onSaveToGallery,
  onArtClick,
}: Props) {
  const artRef = useRef<ArtCanvasHandle>(null);
  const [savedFlash, setSavedFlash] = useState(false);

  const edition = seedHex(computeSeed(studio.id, data, settings));

  const regenerate = () => {
    onSettingsChange({ variation: Math.floor(Math.random() * 1e9) });
  };

  const save = () => {
    if (!data) return;
    const thumb = artRef.current?.getThumb();
    if (!thumb) return;
    onSaveToGallery(
      makeEntry({
        studioId: studio.id,
        studioLabel: studio.name,
        title: data.subtitle ? `${data.title} · ${data.subtitle}` : data.title,
        settings,
        data,
        thumb,
      }),
    );
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };

  return (
    <div className="editor">
      <aside className="editor-panel">
        <button type="button" className="back-link" onClick={onBack}>
          <Icon name="back" size={14} /> All studios
        </button>
        <header className="studio-head">
          <div className="studio-index">{studio.index}</div>
          <div>
            <h2 className="studio-name">{studio.name}</h2>
            <p className="studio-tagline">{studio.tagline}</p>
          </div>
        </header>
        <p className="studio-blurb">{studio.blurb}</p>
        <div className="controls">{controls}</div>
        <SettingsPanel
          settings={settings}
          onChange={onSettingsChange}
          styleBlurbs={STYLE_BLURBS[studio.id]}
          styleIds={STYLE_OPTIONS[studio.id]}
          styleLabels={STYLE_LABELS[studio.id]}
        />
      </aside>

      <main className="editor-stage">
        <div className="stage-inner">
          <ArtCanvas
            ref={artRef}
            studio={studio.id}
            studioLabel={studio.name}
            data={data}
            settings={settings}
            waitingText={waitingText}
            onArtClick={onArtClick}
          />
          <div className="stage-bar">
            <span className="seed-chip" title="Deterministic seed — same input + settings + seed reproduces this print exactly">
              edition {edition}
            </span>
            <button type="button" className="btn" onClick={regenerate}>
              <Icon name="refresh" size={15} /> Regenerate
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!data}
              onClick={() => artRef.current?.exportPNG()}
            >
              <Icon name="download" size={15} /> Export PNG
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!data}
              onClick={save}
            >
              <Icon name="save" size={15} /> {savedFlash ? 'Saved' : 'Save to gallery'}
            </button>
            <button type="button" className="btn btn-ghost btn-icon" title="Gallery" onClick={onGalleryOpen}>
              <Icon name="gallery" size={15} />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
