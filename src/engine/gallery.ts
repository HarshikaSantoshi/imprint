import type { PrintData, RenderSettings, StudioId } from './types';

export interface GalleryEntry {
  id: string;
  studioId: StudioId;
  studioLabel: string;
  title: string;
  subtitle?: string;
  createdAt: number;
  settings: RenderSettings;
  data: PrintData;
  thumb: string;
}

const KEY = 'imprint.gallery.v1';
const MAX_ENTRIES = 24;

export function loadGallery(): GalleryEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is GalleryEntry =>
        e && typeof e.id === 'string' && e.data && e.settings && typeof e.thumb === 'string',
    );
  } catch {
    return [];
  }
}

export function persistGallery(entries: GalleryEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    /* storage full or unavailable — the gallery simply won't persist */
  }
}

export function makeEntry(
  base: Omit<GalleryEntry, 'id' | 'createdAt'>,
): GalleryEntry {
  return {
    ...base,
    id: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`,
    createdAt: Date.now(),
  };
}
