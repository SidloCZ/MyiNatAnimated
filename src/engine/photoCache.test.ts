import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PhotoCacheManager,
  getActiveSplitPhotoEvent,
  getSafeMaxEntriesForQuality,
} from './photoCache';
import { ObsEvent } from '../types/timeline';

function makeEvent(id: number, t: number, isHighlight: boolean, photoUrl?: string): ObsEvent {
  return {
    id,
    t,
    coordinates: [14.4, 50.08],
    iconicTaxon: 'Insecta',
    color: '#ef4444',
    favesCount: 0,
    commentsCount: 0,
    isHighlight,
    observation: {
      id,
      uuid: `uuid-${id}`,
      observed_on: '2026-06-01',
      created_at: '2026-06-01T12:00:00Z',
      geojson: { type: 'Point', coordinates: [14.4, 50.08] },
      faves_count: 0,
      comments_count: 0,
      identifications_count: 1,
      quality_grade: 'research',
      photos: photoUrl ? [{ id: id * 10, url: photoUrl }] : [],
      taxon: {
        id: 100 + id,
        name: 'Formica rufa',
        rank: 'species',
        iconic_taxon_name: 'Insecta',
      },
    },
  };
}

describe('photoCache', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('keys cache by ${obsId}:${quality} and seeds initialPhotos under medium', () => {
    const mediumImg = { width: 500, height: 400, naturalWidth: 500, naturalHeight: 400 } as HTMLImageElement;
    const largeImg = { width: 1024, height: 800, naturalWidth: 1024, naturalHeight: 800 } as HTMLImageElement;
    const initial = new Map<number, HTMLImageElement>([[42, mediumImg]]);

    const cache = new PhotoCacheManager({ initialPhotos: initial });
    expect(cache.has(42, 'medium')).toBe(true);
    expect(cache.getCached(42, 'medium')).toBe(mediumImg);
    expect(cache.has(42, 'large')).toBe(false);
    expect(cache.getCached(42, 'large')).toBeUndefined();

    cache.set(42, largeImg, 'large');
    expect(cache.getCached(42, 'medium')).toBe(mediumImg);
    expect(cache.getCached(42, 'large')).toBe(largeImg);
  });

  it('evicts least-recently-used entries when exceeding maxEntries', () => {
    const cache = new PhotoCacheManager({ maxEntries: 2 });
    const img1 = { width: 1 } as HTMLImageElement;
    const img2 = { width: 2 } as HTMLImageElement;
    const img3 = { width: 3 } as HTMLImageElement;

    cache.set(1, img1, 'medium');
    cache.set(2, img2, 'medium');
    // Touch 1 so 2 becomes least recently used
    expect(cache.getCached(1, 'medium')).toBe(img1);

    cache.set(3, img3, 'medium');
    expect(cache.has(1, 'medium')).toBe(true);
    expect(cache.has(2, 'medium')).toBe(false);
    expect(cache.has(3, 'medium')).toBe(true);
  });

  it('deduplicates concurrent in-flight loads per ${obsId}:${quality} and prefetches lookAhead window', async () => {
    const originalImage = globalThis.Image;
    let loadCount = 0;

    try {
      // @ts-expect-error Mocking Image for Node test environment
      globalThis.Image = class {
        crossOrigin = '';
        src = '';
        naturalWidth = 400;
        naturalHeight = 300;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        constructor() {
          loadCount++;
          setTimeout(() => {
            if (this.onload) this.onload();
          }, 10);
        }
      };

      const cache = new PhotoCacheManager();
      const url = 'https://static.inaturalist.org/photos/1/square.jpg';

      // Trigger two simultaneous loads for the same obsId + quality
      const [resA, resB] = await Promise.all([
        cache.ensurePhotoLoaded(1, url, 'large'),
        cache.ensurePhotoLoaded(1, url, 'large'),
      ]);
      expect(resA).toBeTruthy();
      expect(resA).toBe(resB);
      expect(loadCount).toBe(1);

      // Prefetch lookAhead window of 2 photo-bearing events
      const events = [
        makeEvent(10, 1, false, 'https://static.inaturalist.org/photos/10/square.jpg'),
        makeEvent(11, 2, false), // no photo -> skipped in lookAhead count
        makeEvent(12, 3, false, 'https://static.inaturalist.org/photos/12/square.jpg'),
        makeEvent(13, 4, false, 'https://static.inaturalist.org/photos/13/square.jpg'),
        makeEvent(14, 5, false, 'https://static.inaturalist.org/photos/14/square.jpg'),
      ];

      cache.prefetchWindow(events, 0, 2, 'medium');
      await new Promise((r) => setTimeout(r, 30));

      expect(cache.has(12, 'medium')).toBe(true);
      expect(cache.has(13, 'medium')).toBe(true);
      expect(cache.has(14, 'medium')).toBe(false);
    } finally {
      globalThis.Image = originalImage;
    }
  });

  it('resolves active split photo event for highlights and all scopes', () => {
    const events = [
      makeEvent(1, 1.0, false, 'https://static.inaturalist.org/photos/1/square.jpg'),
      makeEvent(2, 2.0, true, 'https://static.inaturalist.org/photos/2/square.jpg'),
      makeEvent(3, 3.0, false), // no photo
      makeEvent(4, 4.0, false, 'https://static.inaturalist.org/photos/4/square.jpg'),
    ];

    expect(getActiveSplitPhotoEvent(events, 0.5, 'highlights', 'medium')).toBeNull();
    expect(getActiveSplitPhotoEvent(events, 1.5, 'highlights', 'medium')).toBeNull();
    expect(getActiveSplitPhotoEvent(events, 2.5, 'highlights', 'medium')?.id).toBe(2);
    expect(getActiveSplitPhotoEvent(events, 4.5, 'highlights', 'medium')?.id).toBe(2);

    expect(getActiveSplitPhotoEvent(events, 1.5, 'all', 'medium')?.id).toBe(1);
    expect(getActiveSplitPhotoEvent(events, 3.5, 'all', 'medium')?.id).toBe(2);
    expect(getActiveSplitPhotoEvent(events, 4.5, 'all', 'medium')?.id).toBe(4);
  });

  it('counts unique photo events and supports preloadAll with expanded LRU capacity and cancellation', async () => {
    const originalImage = globalThis.Image;
    try {
      // @ts-expect-error Mocking Image for Node test environment
      globalThis.Image = class {
        crossOrigin = '';
        src = '';
        naturalWidth = 400;
        naturalHeight = 300;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        constructor() {
          setTimeout(() => {
            if (this.onload) this.onload();
          }, 5);
        }
      };

      const cache = new PhotoCacheManager({ maxEntries: 2 });
      const events = [
        makeEvent(101, 1, false, 'https://static.inaturalist.org/photos/101/square.jpg'),
        makeEvent(102, 2, false),
        makeEvent(103, 3, false, 'https://static.inaturalist.org/photos/103/square.jpg'),
        makeEvent(104, 4, true, 'https://static.inaturalist.org/photos/104/square.jpg'),
      ];

      expect(cache.countPhotoEvents(events, 'medium')).toEqual({ total: 3, uncached: 3 });

      const progressCalls: [number, number][] = [];
      const res = await cache.preloadAll(events, 'medium', {
        concurrency: 2,
        onProgress: (loaded, total) => progressCalls.push([loaded, total]),
      });

      expect(res).toEqual({ loaded: 3, total: 3, cancelled: false });
      expect(progressCalls[0]).toEqual([0, 3]);
      expect(progressCalls[progressCalls.length - 1]).toEqual([3, 3]);
      expect(cache.countPhotoEvents(events, 'medium')).toEqual({ total: 3, uncached: 0 });

      // Test cancellation on fresh quality
      let cancelFlag = false;
      const cancelRes = await cache.preloadAll(events, 'large', {
        concurrency: 1,
        onProgress: (loaded) => {
          if (loaded >= 1) cancelFlag = true;
        },
        shouldCancel: () => cancelFlag,
      });
      expect(cancelRes.cancelled).toBe(true);
      expect(cancelRes.loaded).toBeLessThan(3);

      expect(getSafeMaxEntriesForQuality('original')).toBeLessThan(getSafeMaxEntriesForQuality('large'));
      expect(getSafeMaxEntriesForQuality('large')).toBeLessThan(getSafeMaxEntriesForQuality('medium'));
      expect(getSafeMaxEntriesForQuality('medium')).toBeLessThan(getSafeMaxEntriesForQuality('small'));
    } finally {
      globalThis.Image = originalImage;
    }
  });
});
