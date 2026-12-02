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
 * Bounded LRU photo cache keyed by `${obsId}:${quality}` with deduplicated
 * in-flight loading and sliding window prefetching.
 */
export class PhotoCacheManager {
  private readonly maxEntries: number;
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

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }
}
