export interface Format {
  id: string
  name: string
  /** full export resolution */
  w: number
  h: number
}

export const FORMATS: Format[] = [
  { id: 'square', name: 'Square', w: 2048, h: 2048 },
  { id: 'portrait', name: 'Portrait', w: 1536, h: 2048 },
  { id: 'landscape', name: 'Landscape', w: 2048, h: 1536 },
]

export function getFormat(id: string): Format {
  return FORMATS.find((f) => f.id === id) ?? FORMATS[0]
}
