export type StudioId = 'soundprint' | 'keyprint' | 'dayprint' | 'wordprint';
export type CoreStyleId = 'geometry' | 'flow' | 'orbit';
export type StyleId = CoreStyleId | 'fluid' | 'mosaic' | 'collage' | 'ink' | 'strands' | 'ridges';
export type FormatId = 'square' | 'portrait' | 'landscape';
export type BgMode = 'paper' | 'tint' | 'midnight';
export type FrameMode = 'art' | 'print';

export type MotifId =
  | 'dot'
  | 'tick'
  | 'sweep'
  | 'triangle'
  | 'square'
  | 'rings'
  | 'wave'
  | 'diamond'
  | 'spark'
  | 'petal';

export type MarkKind = 'onset' | 'pause' | 'correction' | 'punct' | 'beat' | 'start';

export interface FeatureVector {
  id: string;
  label: string;
  series: number[];
}

export interface Segment {
  label: string;
  value: number;
  colorIndex: number;
  motif: MotifId;
  note?: string;
}

export interface MarkEvent {
  position: number;
  weight: number;
  kind: MarkKind;
  label?: string;
}

export interface LegendItem {
  colorIndex: number;
  label: string;
  motif?: MotifId;
}

export interface WordToken {
  t: string;
  c: number;
  s: number;
  d?: string;
}

export interface PrintData {
  studio: StudioId;
  title: string;
  subtitle?: string;
  coreLabel?: string;
  captions: string[];
  vectors: FeatureVector[];
  segments: Segment[];
  marks: MarkEvent[];
  legend: LegendItem[];
  scalar: {
    energy: number;
    variation: number;
  };
  words?: WordToken[];
  kept?: number[];
  focal?: string;
  bandSeries?: number[][];
}

export interface RenderSettings {
  styleId: StyleId;
  paletteId: string;
  formatId: FormatId;
  bgMode: BgMode;
  frameMode: FrameMode;
  density: number;
  ink: number;
  variation: number;
}

export interface Palette {
  id: string;
  name: string;
  bg: string;
  ink: string;
  accents: string[];
  dark: boolean;
}

export interface FieldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
