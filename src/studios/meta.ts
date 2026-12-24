import type { StudioMeta } from '../components/EditorShell';
import type { StudioId, StyleId } from '../engine/types';
export interface StudioEntry extends StudioMeta {
  cardLine: string;
}

export const STUDIO_LIST: StudioEntry[] = [
  {
    id: 'dayprint',
    index: '01',
    name: 'Dayprint',
    tagline: 'A day, drawn from its hours.',
    blurb:
      'Add what your day was made of — activities, minutes, a mood. Duration, category and sequence shape the composition.',
    cardLine: 'Hours become a painting — poured colour fields, tesserae, torn paper or watercolour washes.',
  },
  {
    id: 'wordprint',
    index: '02',
    name: 'Wordprint',
    tagline: 'A text, set in its own weather.',
    blurb:
      'Paste something you wrote. Use Find a poem for three AI found-poem selections (sends this passage to Anthropic), strike words by hand in blackout poetry, or switch to expressive typography shaped by frequency, length and punctuation.',
    cardLine: 'Find a found poem with AI or strike words by hand — expressive typography too.',
  },
  {
    id: 'soundprint',
    index: '03',
    name: 'Soundprint',
    tagline: 'A sound, read as a landscape.',
    blurb:
      'Record with your microphone or upload an audio file. Frequency bands, amplitude and onsets are measured with the Web Audio API and become flowing ink strands.',
    cardLine: 'Record or upload audio. Bands colour the inks, amplitude swells the strands, onsets disturb the flow.',
  },
  {
    id: 'keyprint',
    index: '04',
    name: 'Keyprint',
    tagline: 'A rhythm, coiled into a print.',
    blurb:
      'Type into the box. Only timing, pauses and corrections inside that box are captured — never your text — and they become an organic fingerprint of ridges.',
    cardLine: 'Type a few lines. Rhythm spaces the ridges, pauses part them, corrections leave contrasting marks.',
  },
];

export const STUDIO_META: Record<StudioId, StudioEntry> = Object.fromEntries(
  STUDIO_LIST.map((s) => [s.id, s]),
) as Record<StudioId, StudioEntry>;

export const STYLE_BLURBS: Record<StudioId, Partial<Record<StyleId, string>>> = {
  dayprint: {
    fluid: 'Acrylic pour and ink marbling — the whole day as one cohesive flowing field of layered colour.',
    mosaic: 'Hand-set tesserae — a flowing pigment field built from irregular glass fragments with grout, bevel and shadow.',
    collage: 'Torn-paper collage — overlapping irregular paper shapes with fibre grain, contact shadows and a focal mass.',
    ink: 'Watercolour washes — translucent pigment blooms with soft bleeding edges, pooling and subtle granulation.',
    geometry: 'A Bauhaus mosaic — the day as overlapping shapes, patterns and stamps on a loose grid.',
    flow: 'Interlocking semicircles riding the day’s spine — tangent half-discs, not piled circles.',
    orbit: 'A geometric rosette — chronological petal rings around a core, dense where the day was long.',
  },
  wordprint: {
    geometry: 'A typographic poster — the focal word set large, repetition as layered echoes, the text set readable below.',
    flow: 'Words set on flowing curved lines, measured and collision-safe — frequency gives weight, sentences give color.',
    orbit: 'A typographic spiral — the text coiled from the focal word outward; sparse phrases become typographic rings.',
  },
  soundprint: {
    strands: 'Flowing layered ink strands — frequency bands colour the inks, amplitude swells their weight, onsets disturb the flow.',
    geometry: 'The legacy shared geometry style.',
    flow: 'The legacy shared flow style.',
    orbit: 'The legacy shared orbit style.',
  },
  keyprint: {
    ridges: 'Fingerprint-like ink contours — nested warped ridges spaced by your rhythm, parted by pauses and marked by corrections.',
    geometry: 'The legacy shared geometry style.',
    flow: 'The legacy shared flow style.',
    orbit: 'The legacy shared orbit style.',
  },
};

export const STYLE_OPTIONS: Record<StudioId, StyleId[]> = {
  dayprint: ['fluid', 'mosaic', 'collage', 'ink'],
  wordprint: ['geometry', 'flow', 'orbit'],
  soundprint: ['strands'],
  keyprint: ['ridges'],
};

export const STYLE_LABELS: Record<StudioId, Partial<Record<StyleId, string>>> = {
  dayprint: {
    fluid: 'Fluid',
    mosaic: 'Mosaic',
    collage: 'Collage',
    ink: 'Ink',
    geometry: 'Mosaic (legacy)',
    flow: 'Arcs (legacy)',
    orbit: 'Rosette (legacy)',
  },
  wordprint: {
    geometry: 'Poster',
    flow: 'Flowing lines',
    orbit: 'Spiral',
  },
  soundprint: {
    strands: 'Ink strands',
    geometry: 'Geometry (legacy)',
    flow: 'Flow (legacy)',
    orbit: 'Orbit (legacy)',
  },
  keyprint: {
    ridges: 'Ridges',
    geometry: 'Geometry (legacy)',
    flow: 'Flow (legacy)',
    orbit: 'Orbit (legacy)',
  },
};

export interface StudioProps {
  onBack: () => void;
  onGalleryOpen: () => void;
  onSave: (entry: import('../engine/gallery').GalleryEntry) => void;
}
