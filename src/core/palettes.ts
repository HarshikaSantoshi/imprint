// Curated palettes — warm, earthy, atelier directions. No neon, no purple.

export interface Palette {
  id: string
  name: string
  /** ordered light → dark; band energy maps onto this index range */
  colors: string[]
  /** deep accent used for hairlines, markers and frame */
  ink: string
}

export const PALETTES: Palette[] = [
  {
    id: 'terracotta',
    name: 'Terracotta',
    colors: ['#E8A87C', '#D98E5F', '#C97B5A', '#B3542B', '#7A3B2E', '#3B2A22'],
    ink: '#3B2A22',
  },
  {
    id: 'olive',
    name: 'Olive Grove',
    colors: ['#C9C5A5', '#A8B079', '#8A9A5B', '#5B6B3F', '#3E4A2B', '#232B19'],
    ink: '#232B19',
  },
  {
    id: 'sepia',
    name: 'Ink & Sepia',
    colors: ['#D9CFC0', '#C2B3A0', '#A6937F', '#6B5D4F', '#3D362C', '#221E19'],
    ink: '#221E19',
  },
  {
    id: 'ochre',
    name: 'Ochre Field',
    colors: ['#E9D3A0', '#DDBB72', '#C99A3C', '#A87A28', '#6E5122', '#8C4A2B'],
    ink: '#3A2E1C',
  },
  {
    id: 'duskblue',
    name: 'Slate Dusk',
    colors: ['#C4CDD9', '#9FB2C6', '#7391AF', '#51688A', '#36486B', '#232F4A'],
    ink: '#20263A',
  },
  {
    id: 'madder',
    name: 'Madder Rose',
    colors: ['#E7CFC4', '#D9AE9E', '#C4877A', '#A85F57', '#7C3B3F', '#4A2A31'],
    ink: '#40242B',
  },
]

export interface Background {
  id: string
  name: string
  color: string
  /** text-friendly ink for UI hints drawn on the artwork frame */
  ink: string
}

export const BACKGROUNDS: Background[] = [
  { id: 'paper', name: 'Warm Paper', color: '#F2EBDD', ink: '#4A4237' },
  { id: 'cream', name: 'Cream', color: '#EDE2C9', ink: '#4A4237' },
  { id: 'mist', name: 'Stone Mist', color: '#DED8CB', ink: '#3E382E' },
  { id: 'inkpaper', name: 'Soft Charcoal', color: '#26231E', ink: '#CFC5B4' },
]

export function getPalette(id: string): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0]
}

export function getBackground(id: string): Background {
  return BACKGROUNDS.find((b) => b.id === id) ?? BACKGROUNDS[0]
}
