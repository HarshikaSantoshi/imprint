import type { BgMode, Palette } from './types';

const RAW: Palette[] = [
  {
    id: 'riso',
    name: 'Riso Warm',
    bg: '#F5EEE2',
    ink: '#211C16',
    accents: ['#D9481F', '#E8A33D', '#33635C', '#7B8F6A', '#B5485D'],
    dark: false,
  },
  {
    id: 'terracotta',
    name: 'Terracotta',
    bg: '#F2E5D8',
    ink: '#2C1D12',
    accents: ['#B7502F', '#D97E3B', '#5E8B85', '#8C5A3E', '#DDB89A'],
    dark: false,
  },
  {
    id: 'botanical',
    name: 'Botanical',
    bg: '#F0EFE2',
    ink: '#1B2A1E',
    accents: ['#3E6B4F', '#7C9A62', '#C99A4B', '#A6472F', '#D9C28F'],
    dark: false,
  },
  {
    id: 'ultramarine',
    name: 'Ultramarine',
    bg: '#F1EEE7',
    ink: '#131622',
    accents: ['#2C4E9B', '#D96A3B', '#C9A24B', '#5B4B8A', '#7FA8C9'],
    dark: false,
  },
  {
    id: 'newsprint',
    name: 'Newsprint',
    bg: '#EFECE3',
    ink: '#17150F',
    accents: ['#BF3B2B', '#1E7E74', '#D9A62E', '#39537A', '#8A877D'],
    dark: false,
  },
  {
    id: 'citrus',
    name: 'Citrus Grove',
    bg: '#FBF3E2',
    ink: '#211D16',
    accents: ['#DB8A1F', '#2E8C7E', '#B3392F', '#D9C25A', '#2A4A66'],
    dark: false,
  },
  {
    id: 'haze',
    name: 'Haze',
    bg: '#F1ECF0',
    ink: '#241D28',
    accents: ['#8A6AB0', '#C98B9F', '#C9A96B', '#6B7B99', '#A9A3C2'],
    dark: false,
  },
  {
    id: 'dusk',
    name: 'Dusk',
    bg: '#191722',
    ink: '#EFE8DC',
    accents: ['#E06A5A', '#D9A13B', '#7C8FD9', '#A87FC9', '#5FA98C'],
    dark: true,
  },
  {
    id: 'mono',
    name: 'Carbon',
    bg: '#F4F1EA',
    ink: '#141311',
    accents: ['#141311', '#4A4741', '#77736B', '#A5A198', '#CFCCC3'],
    dark: false,
  },
];

export const PALETTE_ORDER: string[] = RAW.map((p) => p.id);

export const PALETTES: Record<string, Palette> = Object.fromEntries(RAW.map((p) => [p.id, p]));

export function getPalette(id: string): Palette {
  return PALETTES[id] ?? PALETTES.riso;
}

export function accentAt(palette: Palette, index: number): string {
  const n = palette.accents.length;
  const i = ((Math.round(index) % n) + n) % n;
  return palette.accents[i];
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    const m = hex.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (m) return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    return [0, 0, 0];
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const k = Math.max(0, Math.min(1, t));
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const bl = Math.round(b1 + (b2 - b1) * k);
  return `#${toHex(r)}${toHex(g)}${toHex(bl)}`;
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function effectivePalette(palette: Palette, bgMode: BgMode): Palette {
  if (bgMode === 'midnight') {
    return { ...palette, bg: '#131210', ink: '#EDE7DA', dark: true };
  }
  return palette;
}
