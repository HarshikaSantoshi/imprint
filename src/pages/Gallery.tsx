import { useState, type CSSProperties } from 'react'
import { listRecipes, deleteRecipe, stageRecipeForOpen, type Recipe } from '../core/recipe'
import { getStudio } from '../studios'
import { getFormat } from '../core/formats'

export default function Gallery() {
  const [recipes, setRecipes] = useState<Recipe[]>(() => listRecipes())

  const remove = (id: string) => {
    deleteRecipe(id)
    setRecipes(listRecipes())
  }

  const open = (r: Recipe) => {
    stageRecipeForOpen(r)
    window.location.hash = `#/studio/${r.studioId}`
  }

  return (
    <div className="gallery">
      <header className="topbar">
        <a className="wordmark" href="#/">
          Imprint
        </a>
        <span className="topbar-sep" aria-hidden="true" />
        <span className="label topbar-context">Local gallery</span>
        <nav className="topbar-nav">
          <a href="#/">Atelier</a>
        </nav>
      </header>

      <main className="page">
        <h1 className="page-title">Local gallery</h1>
        <p className="gallery-note">
          Saved artworks live only in this browser, stored as recipes — each one
          re-renders exactly as it was made.
        </p>
        {recipes.length === 0 ? (
          <div className="gallery-empty">
            <p>Nothing saved yet.</p>
            <a className="btn" href="#/">
              Make your first print
            </a>
          </div>
        ) : (
          <div className="gallery-grid">
            {recipes.map((r) => {
              const fmt = getFormat(r.settings.formatId)
              const ratioStyle = { '--thumb-ratio': `${fmt.w} / ${fmt.h}` } as CSSProperties
              return (
              <figure key={r.id} className="gallery-item" style={ratioStyle}>
                {r.thumb ? (
                  <img src={r.thumb} alt={r.label} loading="lazy" />
                ) : (
                  <div className="gallery-item-empty" aria-hidden="true" />
                )}
                <figcaption>
                  <span className="label">{new Date(r.createdAt).toLocaleDateString()}</span>
                  <p className="gallery-item-label">{r.label}</p>
                  <p className="label">
                    {getStudio(r.studioId)?.name ?? 'Studio'} · {r.settings.formatId}
                  </p>
                  <div className="gallery-item-actions">
                    <button type="button" className="btn btn-small" onClick={() => open(r)}>
                      Open
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => remove(r.id)}>
                      Remove
                    </button>
                  </div>
                </figcaption>
              </figure>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
