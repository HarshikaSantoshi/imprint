import type { FormatId } from './types';

export interface FormatSpec {
  id: FormatId;
  label: string;
  w: number;
  h: number;
}

export const FORMATS: Record<FormatId, FormatSpec> = {
  square: { id: 'square', label: 'Square', w: 1000, h: 1000 },
  portrait: { id: 'portrait', label: 'Portrait', w: 1000, h: 1250 },
  landscape: { id: 'landscape', label: 'Landscape', w: 1250, h: 1000 },
};

export const FORMAT_ORDER: FormatId[] = ['square', 'portrait', 'landscape'];

export const MARGIN = 64;
export const EXPORT_LONG_EDGE = 2400;
