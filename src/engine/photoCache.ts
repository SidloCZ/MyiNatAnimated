import { ObsEvent } from '../types/timeline';
import { SplitPhotoQuality, SplitPhotoScope } from '../types/export';
import { getObservationPhotoUrl } from '../services/inatApi';
import { loadPhotoWithFallback } from './spriteAtlas';

export interface PhotoCacheOptions {
  maxEntries?: number;
  initialPhotos?: Map<number, HTMLImageElement>;
}

/**
 * Resolves the active observation event for the split-screen photo panel at time `t`.
 * - `'highlights'`: returns the latest highlight event with `ev.t <= t` (or `null` before first highlight).
 * - `'all'`: returns the most recent event with `ev.t <= t` that has a photo URL at `quality`.
 */
export function getActiveSplitPhotoEvent(
  events: ObsEvent[],
  t: number,
  scope: SplitPhotoScope,
  quality: SplitPhotoQuality = 'medium'
): ObsEvent | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.t > t) continue;

    if (scope === 'highlights') {
      if (ev.isHighlight) return ev;
    } else {
      if (getObservationPhotoUrl(ev.observation, quality)) {
        return ev;
      }
    }
  }
  return null;
}

/**
 * Quality-aware safe LRU capacity cap so decoded high-resolution photos do not exhaust
 * Chromium/Opera renderer bitmap memory during split-screen preloading or long exports.
 */
export function getSafeMaxEntriesForQuality(quality: SplitPhotoQuality = 'medium'): number {
  switch (quality) {
    case 'original':
      return 40;
    case 'large':
      return 100;
    case 'medium':
      return 450;
    case 'small':
      return 800;
  }
}

/**
 * Bounded LRU photo cache keyed by `${obsId}:${quality}` with deduplicated
 * in-flight loading and sliding window prefetching.
 */
export class PhotoCacheManager {
  private maxEntries: number;
  private readonly cache = new Map<string, HTMLImageElement>();
  private readonly inFlight = new Map<string, Promise<HTMLImageElement | null>>();

  constructor(options: PhotoCacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 180);
    if (options.initialPhotos) {
      options.initialPhotos.forEach((img, obsId) => {
        this.set(obsId, img, 'medium');
      });
    }
  }

  setMaxEntries(nextMax: number): void {
    this.maxEntries = Math.max(1, Math.round(nextMax));
    while (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      } else {
        break;
      }
    }
  }

  private makeKey(obsId: number, quality: SplitPhotoQuality = 'medium'): string {
    return `${obsId}:${quality}`;
  }

  getCached(obsId: number, quality: SplitPhotoQuality = 'medium'): HTMLImageElement | undefined {
    const key = this.makeKey(obsId, quality);
    const existing = this.cache.get(key);
    if (existing !== undefined) {
      // Refresh LRU recency
      this.cache.delete(key);
      this.cache.set(key, existing);
    }
    return existing;
  }

  has(obsId: number, quality: SplitPhotoQuality = 'medium'): boolean {
    return this.cache.has(this.makeKey(obsId, quality));
  }

  set(obsId: number, img: HTMLImageElement, quality: SplitPhotoQuality = 'medium'): void {
    const key = this.makeKey(obsId, quality);
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    this.cache.set(key, img);

    while (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      } else {
        break;
      }
    }
  }

  /**
   * Deduplicated in-flight load using loadPhotoWithFallback(url), keyed by `${obsId}:${quality}`.
   * Resolves null on error or missing URL.
   */
  ensurePhotoLoaded(
    obsId: number,
    url: string | undefined,
    quality: SplitPhotoQuality = 'medium'
  ): Promise<HTMLImageElement | null> {
    const cached = this.getCached(obsId, quality);
    if (cached) {
      return Promise.resolve(cached);
    }
    if (!url) {
      return Promise.resolve(null);
    }

    const key = this.makeKey(obsId, quality);
    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const loadPromise = loadPhotoWithFallback(url)
      .then((img) => {
        this.set(obsId, img, quality);
        return img;
      })
      .catch(() => null)
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, loadPromise);
    return loadPromise;
  }

  /**
   * Prefetches up to `lookAhead` (default 10) upcoming photo-bearing events after `currentIndex`
   * at the given quality.
   */
  prefetchWindow(
    events: ObsEvent[],
    currentIndex: number,
    lookAhead = 10,
    quality: SplitPhotoQuality = 'medium'
  ): void {
    if (lookAhead <= 0 || events.length === 0) return;

    let scheduled = 0;
    const startIdx = Math.max(0, currentIndex + 1);
    for (let i = startIdx; i < events.length && scheduled < lookAhead; i++) {
      const ev = events[i];
      const url = getObservationPhotoUrl(ev.observation, quality);
      if (!url) continue;

      scheduled++;
      if (!this.has(ev.id, quality)) {
        void this.ensurePhotoLoaded(ev.id, url, quality);
      }
    }
  }

  /**
   * Counts unique photo-bearing observation events and how many are not yet cached at `quality`.
   */
  countPhotoEvents(
    events: ObsEvent[],
    quality: SplitPhotoQuality = 'medium'
  ): { total: number; uncached: number } {
    const seenIds = new Set<number>();
    let total = 0;
    let uncached = 0;

    for (const ev of events) {
      if (seenIds.has(ev.id)) continue;
      const url = getObservationPhotoUrl(ev.observation, quality);
      if (!url) continue;
      seenIds.add(ev.id);
      total++;
      if (!this.has(ev.id, quality)) {
        uncached++;
      }
    }

    return { total, uncached };
  }

  /**
   * Preloads all unique photo-bearing events in `events` at `quality` with bounded concurrency.
   */
  async preloadAll(
    events: ObsEvent[],
    quality: SplitPhotoQuality = 'medium',
    options?: {
      concurrency?: number;
      onProgress?: (loaded: number, total: number) => void;
      shouldCancel?: () => boolean;
    }
  ): Promise<{ loaded: number; total: number; cancelled: boolean }> {
    const seenIds = new Set<number>();
    const targets: { id: number; url: string }[] = [];

    for (const ev of events) {
      if (seenIds.has(ev.id)) continue;
      const url = getObservationPhotoUrl(ev.observation, quality);
      if (!url) continue;
      seenIds.add(ev.id);
      targets.push({ id: ev.id, url });
    }

    const total = targets.length;
    if (total === 0) {
      options?.onProgress?.(0, 0);
      return { loaded: 0, total: 0, cancelled: false };
    }

    // Expand LRU capacity up to the safe quality cap so preloaded photos fit cleanly in renderer RAM
    const safeCap = getSafeMaxEntriesForQuality(quality);
    const desiredCap = Math.min(safeCap, Math.max(this.maxEntries, total + 20));
    this.setMaxEntries(desiredCap);

    let loaded = 0;
    let nextIdx = 0;
    let cancelled = false;
    const concurrency = Math.max(1, Math.min(options?.concurrency ?? 6, total));

    options?.onProgress?.(0, total);

    const worker = async () => {
      while (nextIdx < total) {
        if (options?.shouldCancel?.()) {
          cancelled = true;
          return;
        }
        const idx = nextIdx++;
        const item = targets[idx];
        await this.ensurePhotoLoaded(item.id, item.url, quality);
        loaded++;
        options?.onProgress?.(loaded, total);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return { loaded, total, cancelled };
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }
}
