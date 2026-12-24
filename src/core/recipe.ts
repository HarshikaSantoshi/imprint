import type { Features } from './signature'
import type { ArtSettings } from './render'

// Local gallery — recipes (not pixels) are stored in localStorage so every
// saved artwork can be re-rendered deterministically.

export interface Recipe {
  id: string
  studioId: string
  createdAt: number
  label: string
  features: Features
  settings: ArtSettings
  thumb: string // small JPEG dataURL
}

const KEY = 'imprint.gallery.v1'
const MAX_ITEMS = 40
const OPEN_KEY = 'imprint.open-recipe'

export function listRecipes(): Recipe[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((r): r is Recipe => !!r && typeof r === 'object' && 'features' in r && 'settings' in r)
  } catch {
    return []
  }
}

export function saveRecipe(recipe: Recipe): void {
  const all = [recipe, ...listRecipes()].slice(0, MAX_ITEMS)
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // storage full — drop thumbs and try once more
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify(all.slice(0, 12).map((r) => ({ ...r, thumb: '' }))),
      )
    } catch {
      /* give up quietly */
    }
  }
}

export function deleteRecipe(id: string): void {
  localStorage.setItem(KEY, JSON.stringify(listRecipes().filter((r) => r.id !== id)))
}

/** Hand a recipe to the editor across the hash-route navigation. */
export function stageRecipeForOpen(recipe: Recipe): void {
  sessionStorage.setItem(OPEN_KEY, JSON.stringify(recipe))
}

export function takeStagedRecipe(): Recipe | null {
  try {
    const raw = sessionStorage.getItem(OPEN_KEY)
    if (!raw) return null
    sessionStorage.removeItem(OPEN_KEY)
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && 'features' in parsed) return parsed as Recipe
    return null
  } catch {
    return null
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
