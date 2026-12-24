import { useRef, useState } from 'react';
import ArtCanvas, { type ArtCanvasHandle } from './ArtCanvas';
import { Icon } from './ui';
import type { GalleryEntry } from '../engine/gallery';

interface Props {
  entries: GalleryEntry[];
  onClose: () => void;
  onRemove: (id: string) => void;
}

function timeAgo(ts: number): string {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

export default function GalleryModal({ entries, onClose, onRemove }: Props) {
  const [selected, setSelected] = useState<GalleryEntry | null>(null);
  const artRef = useRef<ArtCanvasHandle>(null);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Local gallery">
        <div className="modal-head">
          <div>
            <h3 className="modal-title">Gallery</h3>
            <p className="modal-sub">
              Saved on this device only — {entries.length} of 24
            </p>
          </div>
          <div className="modal-actions">
            {selected && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => artRef.current?.exportPNG()}
                >
                  <Icon name="download" size={15} /> Export PNG
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-danger"
                  onClick={() => {
                    onRemove(selected.id);
                    setSelected(null);
                  }}
                >
                  Delete
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>
                  <Icon name="back" size={14} /> All prints
                </button>
              </>
            )}
            <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close gallery">
              <Icon name="close" size={15} />
            </button>
          </div>
        </div>

        {selected ? (
          <div className="modal-detail">
            <ArtCanvas
              ref={artRef}
              studio={selected.studioId}
              studioLabel={selected.studioLabel}
              data={selected.data}
              settings={selected.settings}
            />
            <p className="modal-caption">
              {selected.title} · saved {timeAgo(selected.createdAt)} · edition re-rendered from
              stored data
            </p>
          </div>
        ) : entries.length === 0 ? (
          <div className="modal-empty">
            <p className="modal-empty-line">No prints saved yet.</p>
            <p className="modal-empty-sub">
              Finish a print in any studio and choose “Save to gallery”. Prints are stored in this
              browser only.
            </p>
          </div>
        ) : (
          <div className="modal-grid">
            {entries.map((e) => (
              <button key={e.id} type="button" className="gallery-card" onClick={() => setSelected(e)}>
                <img src={e.thumb} alt={e.title} />
                <div className="gallery-card-meta">
                  <span className="gallery-card-studio">{e.studioLabel}</span>
                  <span className="gallery-card-title">{e.title}</span>
                  <span className="gallery-card-time">{timeAgo(e.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
