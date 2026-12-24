import { useCallback, useState } from 'react';
import Landing from './components/Landing';
import GalleryModal from './components/GalleryModal';
import { useGallery } from './components/useGallery';
import { useTheme } from './components/useTheme';
import { Icon } from './components/ui';
import Soundprint from './studios/soundprint/Soundprint';
import Keyprint from './studios/keyprint/Keyprint';
import Dayprint from './studios/dayprint/Dayprint';
import Wordprint from './studios/wordprint/Wordprint';
import type { StudioId } from './engine/types';

type View = 'home' | StudioId;

export default function App() {
  const [view, setView] = useState<View>('home');
  const [galleryOpen, setGalleryOpen] = useState(false);
  const gallery = useGallery();
  const { theme, toggle } = useTheme();

  const openStudio = useCallback((id: StudioId) => {
    setView(id);
    window.scrollTo({ top: 0 });
  }, []);

  const goHome = useCallback(() => {
    setView('home');
    window.scrollTo({ top: 0 });
  }, []);

  const openGallery = useCallback(() => setGalleryOpen(true), []);

  return (
    <div className="site">
      <header className={`site-header${view === 'home' ? ' site-header-overlay' : ''}`}>
        <button type="button" className="brand" onClick={goHome} aria-label="Imprint — home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="38" height="38">
              <rect width="40" height="40" rx="9" fill="var(--ink)" />
              <path
                d="M20 13a7 7 0 0 1 7 7"
                fill="none"
                stroke="var(--paper)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M20 17.5a2.5 2.5 0 0 1 2.5 2.5"
                fill="none"
                stroke="var(--paper)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M13.5 20a6.5 6.5 0 0 1 3-5.5"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <circle cx="20" cy="20" r="1.6" fill="var(--paper)" />
            </svg>
          </span>
          <span className="brand-text">
            <span className="brand-name">Imprint</span>
            <span className="tagline">Everything leaves a mark.</span>
          </span>
        </button>
        <nav className="site-nav" aria-label="Main">
          <button type="button" className="nav-btn" onClick={goHome}>
            Studios
          </button>
          <button type="button" className="nav-btn" onClick={openGallery}>
            <Icon name="gallery" size={14} /> Gallery
            {gallery.entries.length > 0 ? ` · ${gallery.entries.length}` : ''}
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-icon"
            onClick={toggle}
            aria-label={theme === 'dark' ? 'Switch to the Atelier (light)' : 'Switch to After Hours (dark)'}
            title={theme === 'dark' ? 'The Atelier' : 'After Hours'}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
          </button>
        </nav>
      </header>

      {view === 'home' && (
        <Landing onOpen={openStudio} galleryCount={gallery.entries.length} theme={theme} />
      )}
      {view === 'home' && <div className="landing-page-veil" aria-hidden="true" />}

      <div hidden={view !== 'dayprint'}>
        <Dayprint onBack={goHome} onGalleryOpen={openGallery} onSave={gallery.add} />
      </div>
      <div hidden={view !== 'wordprint'}>
        <Wordprint onBack={goHome} onGalleryOpen={openGallery} onSave={gallery.add} />
      </div>
      <div hidden={view !== 'soundprint'}>
        <Soundprint
          active={view === 'soundprint'}
          onBack={goHome}
          onGalleryOpen={openGallery}
          onSave={gallery.add}
        />
      </div>
      <div hidden={view !== 'keyprint'}>
        <Keyprint onBack={goHome} onGalleryOpen={openGallery} onSave={gallery.add} />
      </div>

      <footer className="site-footer">
        <span>Imprint — Everything leaves a mark.</span>
        <span>
          The Atelier &amp; After Hours · local by default · AI poem discovery via Anthropic when
          chosen · MIT license
        </span>
      </footer>

      {galleryOpen && (
        <GalleryModal
          entries={gallery.entries}
          onClose={() => setGalleryOpen(false)}
          onRemove={gallery.remove}
        />
      )}
    </div>
  );
}
