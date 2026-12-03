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
      return 60;
    case 'large':
      return 250;
    case 'medium':
      return 1000;
    case 'small':
      return 1500;
  }
}

export interface EnsurePhotoOptions {
  requireCors?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface PreloadAllResult {
  loaded: number;
  failed: number;
  total: number;
  totalDatasetPhotos: number;
  capped: boolean;
  cancelled: boolean;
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

  private isCorsSafe(img: HTMLImageElement): boolean {
    return img.crossOrigin === 'anonymous';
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
   * Resolves null on error, abort, or missing URL.
   */
  ensurePhotoLoaded(
    obsId: number,
    url: string | undefined,
    quality: SplitPhotoQuality = 'medium',
    options: EnsurePhotoOptions = {}
  ): Promise<HTMLImageElement | null> {
    const requireCors = Boolean(options.requireCors);
    const cached = this.getCached(obsId, quality);
    if (cached && (!requireCors || this.isCorsSafe(cached))) {
      return Promise.resolve(cached);
    }
    if (!url || options.signal?.aborted) {
      return Promise.resolve(null);
    }

    const corsKey = `${obsId}:${quality}:cors`;
    const anyKey = `${obsId}:${quality}:any`;
    const pending = requireCors
      ? this.inFlight.get(corsKey)
      : this.inFlight.get(corsKey) || this.inFlight.get(anyKey);
    if (pending) {
      return pending;
    }

    const inFlightKey = requireCors ? corsKey : anyKey;
    const loadPromise = loadPhotoWithFallback(url, {
      useProxyFallback: requireCors,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
    })
      .then((img) => {
        const current = this.cache.get(this.makeKey(obsId, quality));
        if (requireCors || !current || !this.isCorsSafe(current)) {
          this.set(obsId, img, quality);
        }
        return img;
      })
      .catch(() => null)
      .finally(() => {
        this.inFlight.delete(inFlightKey);
      });

    this.inFlight.set(inFlightKey, loadPromise);
    return loadPromise;
  }

  /**
   * Prefetches up to `lookAhead` (default 10) upcoming photo-bearing events after `currentIndex`
   * at the given quality while capping active in-flight connections.
   */
  prefetchWindow(
    events: ObsEvent[],
    currentIndex: number,
    lookAhead = 10,
    quality: SplitPhotoQuality = 'medium',
    maxConcurrent = 6
  ): void {
    if (lookAhead <= 0 || maxConcurrent <= 0 || events.length === 0) return;

    let scheduled = 0;
    const startIdx = Math.max(0, currentIndex + 1);
    for (let i = startIdx; i < events.length && scheduled < lookAhead; i++) {
      if (this.inFlight.size >= maxConcurrent) break;

      const ev = events[i];
      const url = getObservationPhotoUrl(ev.observation, quality);
      if (!url) continue;

      scheduled++;
      if (!this.has(ev.id, quality)) {
        void this.ensurePhotoLoaded(ev.id, url, quality, { requireCors: false });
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
   * Preloads unique photo-bearing events in `events` at `quality` starting from `startIndex`
   * (wrapping around while respecting the quality-aware safe LRU capacity cap).
   */
  async preloadAll(
    events: ObsEvent[],
    quality: SplitPhotoQuality = 'medium',
    options?: {
      concurrency?: number;
      startIndex?: number;
      requireCors?: boolean;
      timeoutMs?: number;
      signal?: AbortSignal;
      onProgress?: (
        completed: number,
        total: number,
        detail?: { loaded: number; failed: number }
      ) => void;
      shouldCancel?: () => boolean;
    }
  ): Promise<PreloadAllResult> {
    const seenIds = new Set<number>();
    const allTargets: { id: number; url: string }[] = [];

    if (events.length > 0) {
      const startIndex = Math.max(0, Math.min(events.length - 1, options?.startIndex ?? 0));
      for (let i = startIndex; i < events.length; i++) {
        const ev = events[i];
        if (seenIds.has(ev.id)) continue;
        const url = getObservationPhotoUrl(ev.observation, quality);
        if (!url) continue;
        seenIds.add(ev.id);
        allTargets.push({ id: ev.id, url });
      }
      for (let i = 0; i < startIndex; i++) {
        const ev = events[i];
        if (seenIds.has(ev.id)) continue;
        const url = getObservationPhotoUrl(ev.observation, quality);
        if (!url) continue;
        seenIds.add(ev.id);
        allTargets.push({ id: ev.id, url });
      }
    }

    const totalDatasetPhotos = allTargets.length;
    if (totalDatasetPhotos === 0) {
      options?.onProgress?.(0, 0, { loaded: 0, failed: 0 });
      return {
        loaded: 0,
        failed: 0,
        total: 0,
        totalDatasetPhotos: 0,
        capped: false,
        cancelled: false,
      };
    }

    const safeCap = getSafeMaxEntriesForQuality(quality);
    const capped = totalDatasetPhotos > safeCap;
    const preloadTargets = capped ? allTargets.slice(0, safeCap) : allTargets;
    const total = preloadTargets.length;

    // Expand LRU capacity up to the safe quality cap so preloaded photos are never evicted mid-preload
    const desiredCap = Math.min(safeCap, Math.max(this.maxEntries, total + 20));
    this.setMaxEntries(desiredCap);

    const requireCors = Boolean(options?.requireCors);
    let loaded = 0;
    let failed = 0;
    let nextIdx = 0;
    let cancelled = false;
    const concurrency = Math.max(1, Math.min(options?.concurrency ?? 6, total));

    options?.onProgress?.(0, total, { loaded: 0, failed: 0 });

    const worker = async () => {
      while (nextIdx < total) {
        if (options?.shouldCancel?.() || options?.signal?.aborted) {
          cancelled = true;
          return;
        }
        const idx = nextIdx++;
        const item = preloadTargets[idx];

        const existing = this.getCached(item.id, quality);
        if (existing && (!requireCors || this.isCorsSafe(existing))) {
          loaded++;
          options?.onProgress?.(loaded + failed, total, { loaded, failed });
          continue;
        }

        const img = await this.ensurePhotoLoaded(item.id, item.url, quality, {
          requireCors,
          timeoutMs: options?.timeoutMs,
          signal: options?.signal,
        });

        if (options?.shouldCancel?.() || options?.signal?.aborted) {
          if (img) loaded++;
          cancelled = true;
          options?.onProgress?.(loaded + failed, total, { loaded, failed });
          return;
        }

        if (img) {
          loaded++;
        } else {
          failed++;
        }
        options?.onProgress?.(loaded + failed, total, { loaded, failed });
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return {
      loaded,
      failed,
      total,
      totalDatasetPhotos,
      capped,
      cancelled,
    };
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }
}
