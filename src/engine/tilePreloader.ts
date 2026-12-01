import maplibregl from 'maplibre-gl';
import { CameraKeyframe } from '../types/timeline';
import { interpolateCamera } from './cameraDirector';
import { lngLatToMercator } from './projectionClip';

export interface WarmupOptions {
  onProgress?: (progress: number) => void;
  shouldCancel?: () => boolean;
  samples?: number;
  timeoutPerStepMs?: number;
}

/**
 * Reliably waits for MapLibre to settle and render all tiles in the current viewport.
 */
export function waitForMapIdle(map: maplibregl.Map, timeoutMs = 1200): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;

    const cleanup = () => {
      if (!done) {
        done = true;
        map.off('idle', onIdle);
        if (timer !== null) clearTimeout(timer);
        if (rafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(rafId);
        }
        resolve();
      }
    };

    const onIdle = () => cleanup();
    timer = setTimeout(cleanup, timeoutMs);
    map.once('idle', onIdle);

    // Wait at least one paint frame before trusting areTilesLoaded(), then resolve early if ready
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        setTimeout(() => {
          if (!done && map.loaded() && map.areTilesLoaded()) {
            cleanup();
          }
        }, 45);
      });
    }
  });
}

/**
 * Reliably waits for a MapLibre style to fully load, with fallbacks for in-memory specs and timeouts.
 */
export function waitForStyleLoad(map: maplibregl.Map, timeoutMs = 3500): Promise<void> {
  if (map.isStyleLoaded()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let resolved = false;

    const cleanup = () => {
      if (!resolved) {
        resolved = true;
        map.off('style.load', onStyleLoad);
        map.off('styledata', onStyleData);
        map.off('error', onError);
        clearTimeout(timer);
        resolve();
      }
    };

    const onStyleLoad = () => cleanup();
    const onStyleData = () => {
      if (map.isStyleLoaded()) {
        cleanup();
      }
    };
    const onError = () => cleanup();

    const timer = setTimeout(cleanup, timeoutMs);

    map.once('style.load', onStyleLoad);
    map.on('styledata', onStyleData);
    map.once('error', onError);
  });
}

/**
 * Extracts deduplicated spatial viewpoints covering the start, flight peaks/descents,
 * arrival clusters, and local camera keyframes.
 */
export function collectWarmupViewpoints(
  keyframes: CameraKeyframe[],
  maxSamples = 28
): CameraKeyframe[] {
  if (keyframes.length === 0) return [];

  const candidates: CameraKeyframe[] = [keyframes[0]];

  for (const kf of keyframes) {
    if (kf.flight && kf.flight.duration > 0) {
      for (const u of [0.25, 0.5, 0.8, 1.0]) {
        candidates.push(interpolateCamera(keyframes, kf.t + u * kf.flight.duration));
      }
    } else {
      candidates.push(kf);
    }
  }

  const seenBuckets = new Set<string>();
  const unique: CameraKeyframe[] = [];

  for (const vp of candidates) {
    const zBucket = Math.round(vp.zoom);
    const [mx, my] = lngLatToMercator(vp.center);
    const scale = Math.pow(2, Math.max(0, zBucket - 1));
    const bucketKey = `${zBucket}:${Math.floor(mx * scale)}:${Math.floor(my * scale)}`;
    if (!seenBuckets.has(bucketKey)) {
      seenBuckets.add(bucketKey);
      unique.push(vp);
    }
  }

  if (unique.length <= maxSamples) {
    return unique;
  }

  // Uniformly thin while preserving first and last viewpoints
  const thinned: CameraKeyframe[] = [];
  for (let i = 0; i < maxSamples; i++) {
    const idx = Math.round((i / (maxSamples - 1)) * (unique.length - 1));
    thinned.push(unique[idx]);
  }
  return thinned;
}

/**
 * Pre-warms map tiles directly on an active MapLibre instance along the camera trajectory.
 */
export async function warmupMapTiles(
  map: maplibregl.Map,
  keyframes: CameraKeyframe[],
  options?: WarmupOptions
): Promise<void> {
  if (!map || keyframes.length === 0) {
    options?.onProgress?.(1);
    return;
  }

  const maxSamples = options?.samples ?? 28;
  const sampledKeyframes = collectWarmupViewpoints(keyframes, maxSamples);

  const total = sampledKeyframes.length;
  const timeoutMs = options?.timeoutPerStepMs ?? 750;

  for (let i = 0; i < total; i++) {
    if (options?.shouldCancel?.()) {
      break;
    }

    const kf = sampledKeyframes[i];
    map.jumpTo({
      center: kf.center,
      zoom: kf.zoom,
      pitch: kf.pitch,
      bearing: kf.bearing,
    });
    map.triggerRepaint();

    await waitForMapIdle(map, timeoutMs);

    if (options?.onProgress) {
      options.onProgress((i + 1) / total);
    }
  }

  // Restore camera to initial keyframe position
  const initial = keyframes[0];
  map.jumpTo({
    center: initial.center,
    zoom: initial.zoom,
    pitch: initial.pitch,
    bearing: initial.bearing,
  });
  map.triggerRepaint();

  await waitForMapIdle(map, 800);
}

/**
 * Legacy offscreen helper kept for backward compatibility.
 */
export async function preloadMapTiles(
  keyframes: CameraKeyframe[],
  mapStyle: string | maplibregl.StyleSpecification,
  onProgress?: (progress: number) => void
): Promise<void> {
  if (keyframes.length === 0) {
    if (onProgress) onProgress(1);
    return;
  }

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '-9999px';
  container.style.width = '1280px';
  container.style.height = '720px';
  container.style.visibility = 'hidden';
  document.body.appendChild(container);

  let map: maplibregl.Map | null = null;

  try {
    const initial = keyframes[0];
    map = new maplibregl.Map({
      container,
      style: mapStyle,
      center: initial.center,
      zoom: initial.zoom,
      pitch: initial.pitch,
      bearing: initial.bearing,
      interactive: false,
      attributionControl: false,
      maxTileCacheSize: 4500,
      renderWorldCopies: false,
    });

    await new Promise<void>((resolve) => {
      if (map!.loaded()) {
        resolve();
      } else {
        map!.once('load', () => resolve());
        setTimeout(resolve, 3000);
      }
    });

    await warmupMapTiles(map, keyframes, { onProgress });
  } catch (err) {
    console.warn('Failed to preload map tiles:', err);
  } finally {
    if (map) {
      map.remove();
    }
    if (container.parentElement) {
      container.parentElement.removeChild(container);
    }
  }
}
