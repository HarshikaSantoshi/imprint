import { STUDIO_LIST } from '../studios/meta';
import HeroCanvas from './HeroCanvas';
import StudioPreview from './StudioPreview';
import ErrorBoundary from './ErrorBoundary';
import { Icon } from './ui';
import type { StudioId } from '../engine/types';
import type { Theme } from './useTheme';

interface Props {
  onOpen: (id: StudioId) => void;
  galleryCount: number;
  theme: Theme;
}

export default function Landing({ onOpen, galleryCount, theme }: Props) {
  const scrollToStudios = () => {
    document.getElementById('studios')?.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  return (
    <div className="landing">
      <section className="hero">
        <ErrorBoundary
          label="The living artwork could not start — the page continues without it."
          retry
        >
          <HeroCanvas theme={theme} />
        </ErrorBoundary>
        <div className="hero-shade" aria-hidden="true" />
        <div className="hero-inner">
          <div className="hero-copy">
            <p className="kicker">A GENERATIVE ART ATELIER</p>
            <h1 className="hero-title">
              Everything leaves a <em>mark.</em>
            </h1>
            <p className="lede">
              Imprint is a small atelier for the data of being human. A day's hours, a sentence, a
              recording, a typing rhythm — each is measured and turned into a print you can keep.
              The artwork is computed from your real input, right here in your browser. The one
              exception is optional AI poem discovery in Wordprint, which sends that passage to
              Anthropic only when you choose “Find a poem”.
            </p>
            <div className="principles">
              <span className="principle principle-accent">Not an AI image generator</span>
              <span className="principle">Local by default</span>
              <span className="principle">AI poem discovery is opt-in</span>
            </div>
            <div className="hero-cta">
              <button type="button" className="btn btn-lg" onClick={scrollToStudios}>
                Explore the studios <Icon name="arrow" size={15} />
              </button>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => onOpen('soundprint')}>
                Start with a sample sound
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="studios" id="studios">
        <div className="section-head">
          <h2>Four studios, one engine</h2>
          <span className="section-note">
            {galleryCount > 0
              ? `${galleryCount} print${galleryCount === 1 ? '' : 's'} in your gallery`
              : 'Every exhibit starts from a sample'}
          </span>
        </div>
        <div className="studio-grid">
          {STUDIO_LIST.map((s, i) => (
            <button key={s.id} type="button" className="studio-card" onClick={() => onOpen(s.id)}>
              <ErrorBoundary label="Exhibit preview unavailable.">
                <StudioPreview studio={s.id} label={s.name} initial={i % 3} />
              </ErrorBoundary>
              <div className="card-body">
                <div className="card-top">
                  <span className="card-index">{s.index}</span>
                  <span className="card-cta">
                    Open studio <Icon name="arrow" size={13} />
                  </span>
                </div>
                <h3 className="card-name">{s.name}</h3>
                <p className="card-tagline">{s.tagline}</p>
                <p className="card-line">{s.cardLine}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="engine-strip" aria-label="Shared engine">
        <div>
          <span className="strip-label">Styles</span>
          <span className="strip-value">Fluid · Mosaic · Collage · Ink · Ink strands · Ridges</span>
        </div>
        <div>
          <span className="strip-label">Modes</span>
          <span className="strip-value">Artwork first, editorial print optional</span>
        </div>
        <div>
          <span className="strip-label">Inks</span>
          <span className="strip-value">Nine curated palettes, three grounds</span>
        </div>
        <div>
          <span className="strip-label">Export</span>
          <span className="strip-value">2400 px PNG, no watermark</span>
        </div>
      </section>
    </div>
  );
}
