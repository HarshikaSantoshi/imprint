import { STUDIOS } from '../studios'
import { DEFAULT_SETTINGS } from '../core/render'
import MiniArtwork from '../components/MiniArtwork'

export default function Landing() {
  return (
    <div className="landing">
      <header className="topbar">
        <a className="wordmark" href="#/">
          Imprint
        </a>
        <nav className="topbar-nav">
          <a href="#studios">Studios</a>
          <a href="#/gallery">Gallery</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <p className="label">A generative art atelier · entirely in your browser</p>
          <h1 className="hero-title">
            The traces of your day,
            <br />
            pressed into prints.
          </h1>
          <p className="hero-lede">
            Sound, keystrokes, a date, a word — four studios read a small piece
            of your world and compose an artwork from it. Deterministic by
            design: the same moment and the same settings always yield the same
            print.
          </p>
          <div className="hero-actions">
            <a className="btn btn-solid" href="#studios">
              Enter a studio
            </a>
            <a className="btn" href="#/gallery">
              View local gallery
            </a>
          </div>
        </section>

        <section className="principles">
          <div>
            <span className="label">Deterministic</span>
            <p>
              Seeded composition. Identical input and settings reproduce the
              artwork exactly — a print you can come back to.
            </p>
          </div>
          <div>
            <span className="label">Local only</span>
            <p>
              No accounts, no uploads, no tracking. Your text, recordings and
              keystrokes never leave this page.
            </p>
          </div>
          <div>
            <span className="label">Three styles</span>
            <p>
              Geometry, Flow and Orbit — one input, three distinct visual
              languages, curated palettes and honest paper.
            </p>
          </div>
        </section>

        <section className="studios" id="studios">
          <div className="studios-head">
            <h2>Four studios</h2>
            <p>Each reads a different kind of input. Bring your own, or start from a sample.</p>
          </div>
          <div className="studio-grid">
            {STUDIOS.map((s) => (
              <a key={s.id} className="entrance" href={`#/studio/${s.id}`}>
                <MiniArtwork
                  features={s.sampleFeatures()}
                  settings={{ ...DEFAULT_SETTINGS, ...s.previewSettings }}
                  longEdge={680}
                />
                <div className="entrance-body">
                  <p className="label">
                    {s.index} · {s.medium}
                  </p>
                  <h3>{s.name}</h3>
                  <p className="entrance-tagline">{s.tagline}</p>
                  <p className="entrance-blurb">{s.blurb}</p>
                  <span className="entrance-cta">
                    {s.ready ? 'Enter studio →' : 'Opens after review →'}
                  </span>
                </div>
              </a>
            ))}
          </div>
        </section>
      </main>

      <footer className="footer">
        <span>Imprint · React, Vite, Canvas 2D — no tracking, no uploads, no accounts.</span>
        <a href="#/gallery">Local gallery</a>
      </footer>
    </div>
  )
}
