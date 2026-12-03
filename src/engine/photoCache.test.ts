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

      expect(res).toEqual({
        loaded: 3,
        failed: 0,
        total: 3,
        totalDatasetPhotos: 3,
        capped: false,
        cancelled: false,
      });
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

  it('caps preloadAll at getSafeMaxEntriesForQuality without evicting early timeline photos', async () => {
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
          }, 1);
        }
      };

      const cap = getSafeMaxEntriesForQuality('original');
      const events = Array.from({ length: cap + 15 }, (_, i) =>
        makeEvent(i + 1, i + 1, false, `https://static.inaturalist.org/photos/${i + 1}/square.jpg`)
      );

      const cache = new PhotoCacheManager({ maxEntries: 10 });
      const res = await cache.preloadAll(events, 'original', {
        concurrency: 6,
        startIndex: 0,
        requireCors: false,
      });

      expect(res).toEqual({
        loaded: cap,
        failed: 0,
        total: cap,
        totalDatasetPhotos: cap + 15,
        capped: true,
        cancelled: false,
      });
      expect(cache.has(events[0].id, 'original')).toBe(true);
      expect(cache.has(events[cap - 1].id, 'original')).toBe(true);
      expect(cache.has(events[cap].id, 'original')).toBe(false);
    } finally {
      globalThis.Image = originalImage;
    }
  });

  it('tracks loaded vs failed counts accurately in preloadAll', async () => {
    const originalImage = globalThis.Image;
    try {
      // @ts-expect-error Mocking Image for Node test environment
      globalThis.Image = class {
        crossOrigin = '';
        private _src = '';
        naturalWidth = 400;
        naturalHeight = 300;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        set src(val: string) {
          this._src = val;
          setTimeout(() => {
            if (this._src.includes('/202/')) {
              if (this.onerror) this.onerror();
            } else if (this.onload) {
              this.onload();
            }
          }, 2);
        }
        get src() {
          return this._src;
        }
      };

      const cache = new PhotoCacheManager();
      const events = [
        makeEvent(201, 1, false, 'https://static.inaturalist.org/photos/201/square.jpg'),
        makeEvent(202, 2, false, 'https://static.inaturalist.org/photos/202/square.jpg'),
        makeEvent(203, 3, false, 'https://static.inaturalist.org/photos/203/square.jpg'),
      ];

      const res = await cache.preloadAll(events, 'medium', { concurrency: 2, requireCors: false });
      expect(res.loaded).toBe(2);
      expect(res.failed).toBe(1);
      expect(res.total).toBe(3);
      expect(cache.has(201, 'medium')).toBe(true);
      expect(cache.has(202, 'medium')).toBe(false);
      expect(cache.has(203, 'medium')).toBe(true);
    } finally {
      globalThis.Image = originalImage;
    }
  });

  it('upgrades non-CORS cached images when requireCors is true and respects prefetch maxConcurrent', async () => {
    const originalImage = globalThis.Image;
    const requestedUrls: { url: string; crossOrigin: string }[] = [];

    try {
      // @ts-expect-error Mocking Image for Node test environment
      globalThis.Image = class {
        crossOrigin = '';
        private _src = '';
        naturalWidth = 400;
        naturalHeight = 300;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        set src(val: string) {
          this._src = val;
          requestedUrls.push({ url: val, crossOrigin: this.crossOrigin });
          setTimeout(() => {
            // Simulate direct CORS failure on static.inaturalist.org, proxy & non-CORS succeed
            if (this.crossOrigin === 'anonymous' && !val.includes('images.weserv.nl')) {
              if (this.onerror) this.onerror();
            } else if (this.onload) {
              this.onload();
            }
          }, 10);
        }
        get src() {
          return this._src;
        }
      };

      const cache = new PhotoCacheManager();
      const imgUrl = 'https://static.inaturalist.org/photos/301/square.jpg';

      // Live preload (requireCors: false) should skip weserv proxy and cache direct image
      const liveImg = await cache.ensurePhotoLoaded(301, imgUrl, 'medium', { requireCors: false });
      expect(liveImg).toBeTruthy();
      expect(liveImg?.crossOrigin).toBe('');
      expect(requestedUrls.some((r) => r.url.includes('images.weserv.nl'))).toBe(false);

      // Export load (requireCors: true) should upgrade via proxy
      const corsImg = await cache.ensurePhotoLoaded(301, imgUrl, 'medium', { requireCors: true });
      expect(corsImg).toBeTruthy();
      expect(corsImg?.crossOrigin).toBe('anonymous');
      expect(requestedUrls.some((r) => r.url.includes('images.weserv.nl'))).toBe(true);

      // prefetchWindow respects maxConcurrent
      requestedUrls.length = 0;
      const events = Array.from({ length: 6 }, (_, i) =>
        makeEvent(400 + i, i + 1, false, `https://static.inaturalist.org/photos/${400 + i}/square.jpg`)
      );
      cache.prefetchWindow(events, 0, 5, 'medium', 2);
      // Only 2 events should be scheduled concurrently
      expect(requestedUrls.length).toBe(2);
      await new Promise((r) => setTimeout(r, 35));
    } finally {
      globalThis.Image = originalImage;
    }
  });
});
