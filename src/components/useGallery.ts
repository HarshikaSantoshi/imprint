import { useCallback, useState } from 'react';
import { loadGallery, persistGallery, type GalleryEntry } from '../engine/gallery';

export function useGallery() {
  const [entries, setEntries] = useState<GalleryEntry[]>(() => loadGallery());

  const add = useCallback((entry: GalleryEntry) => {
    setEntries((prev) => {
      const next = [entry, ...prev].slice(0, 24);
      persistGallery(next);
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setEntries((prev) => {
      const next = prev.filter((e) => e.id !== id);
      persistGallery(next);
      return next;
    });
  }, []);

  return { entries, add, remove };
}

export type GalleryApi = ReturnType<typeof useGallery>;
