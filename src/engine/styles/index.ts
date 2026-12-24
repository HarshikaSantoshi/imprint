import type { CoreStyleId, StyleId } from '../types';
import type { StyleDef } from './common';
import geometry from './geometry';
import flow from './flow';
import orbit from './orbit';

export const STYLES: Record<CoreStyleId, StyleDef> = {
  geometry: geometry as StyleDef,
  flow: flow as StyleDef,
  orbit: orbit as StyleDef,
};

export const STYLE_ORDER: CoreStyleId[] = ['geometry', 'flow', 'orbit'];

export const STYLE_META: Record<StyleId, { label: string; blurb: string }> = {
  geometry: { label: 'Mosaic (legacy)', blurb: geometry.blurb },
  flow: { label: flow.label, blurb: flow.blurb },
  orbit: { label: orbit.label, blurb: orbit.blurb },
  fluid: {
    label: 'Fluid',
    blurb: 'Acrylic pour and ink marbling — one flowing field of layered colour.',
  },
  mosaic: {
    label: 'Mosaic',
    blurb: 'Hand-set tesserae over a flowing pigment field.',
  },
  collage: {
    label: 'Collage',
    blurb: 'Torn-paper collage — layered irregular paper shapes with fibre grain and contact shadows.',
  },
  ink: {
    label: 'Ink',
    blurb: 'Watercolour washes — translucent pigment blooms with soft bleeding edges and granulation.',
  },
  strands: {
    label: 'Ink strands',
    blurb: 'Flowing layered ink strands coloured by frequency band, thickened by amplitude and disturbed by onsets.',
  },
  ridges: {
    label: 'Ridges',
    blurb: 'Fingerprint-like ink contours spaced by typing rhythm, parted by pauses and marked by corrections.',
  },
};
