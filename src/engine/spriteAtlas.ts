import { SVG_ELEMENTS, TaxonVisual } from '../assets/icons/taxaIcons';
import { buildAppLogoSvg } from '../components/AppLogo';

export interface PreloadedSprites {
  taxa: Map<string, HTMLCanvasElement>;
  star: HTMLCanvasElement;
  comment: HTMLCanvasElement;
  photos: Map<number, HTMLImageElement>;
  logo?: HTMLCanvasElement;
}

export function renderRawSvgToCanvasAsync(
  svgMarkup: string,
  width: number,
  height: number
): Promise<HTMLCanvasElement> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({ width, height } as unknown as HTMLCanvasElement);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(canvas);
      return;
    }

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas);
    };
    img.onerror = () => {
      resolve(canvas);
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup);
  });
}

export function renderSvgToCanvasAsync(svgInner: string, fillColor: string, size = 64): Promise<HTMLCanvasElement> {
  const fullSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fillColor}">${svgInner}</svg>`;
  return renderRawSvgToCanvasAsync(fullSvg, size, size);
}

export interface LoadPhotoOptions {
  useProxyFallback?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  proxyMaxWidth?: number;
}

function createAbortError(): Error {
  const err = new Error('Photo load aborted');
  err.name = 'AbortError';
  return err;
}

function loadSingleImage(
  src: string,
  crossOrigin: 'anonymous' | null,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<HTMLImageElement> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      img.onload = null;
      img.onerror = null;
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        img.src = '';
      } catch {
        // Ignore mock Image setter errors
      }
      reject(createAbortError());
    };

    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }

    img.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (img.naturalWidth === 0) {
        reject(new Error('Image loaded with zero width'));
        return;
      }
      resolve(img);
    };

    img.onerror = (e) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(e instanceof Error ? e : new Error('Failed to load image'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    if (timeoutMs > 0) {
      timerId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          img.src = '';
        } catch {
          // Ignore mock Image setter errors
        }
        reject(new Error(`Image load timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }

    img.src = src;
  });
}

/**
 * Loads a photo with a multi-tier fallback, timeout protection, and AbortSignal cancellation:
 * 1. Direct load with crossOrigin = 'anonymous' (works for AWS S3 Open Data, Unsplash, Flickr, etc.)
 * 2. Optional CORS-enabled proxy via images.weserv.nl (when `useProxyFallback !== false`, needed for canvas export)
 * 3. Direct load without crossOrigin attribute (fast CDN load for live DOM/canvas display without proxy stalls)
 */
export async function loadPhotoWithFallback(
  url: string,
  options: LoadPhotoOptions = {}
): Promise<HTMLImageElement> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const useProxyFallback = options.useProxyFallback ?? true;
  const proxyMaxWidth = options.proxyMaxWidth ?? 800;
  const { signal } = options;

  if (signal?.aborted) {
    throw createAbortError();
  }

  // 1. Try direct with crossOrigin
  try {
    return await loadSingleImage(url, 'anonymous', timeoutMs, signal);
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
  }

  // 2. Try proxy with crossOrigin when needed for clean canvas export
  if (useProxyFallback) {
    const cleanUrl = url.replace(/^https?:\/\//, '');
    const proxyUrl = `https://images.weserv.nl/?url=${encodeURIComponent(cleanUrl)}&w=${proxyMaxWidth}`;
    try {
      return await loadSingleImage(proxyUrl, 'anonymous', timeoutMs, signal);
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw err;
      }
    }
  }

  // 3. Fallback to direct without crossOrigin attribute
  return loadSingleImage(url, null, timeoutMs, signal);
}

export async function preloadSprites(
  visuals: TaxonVisual[],
  photoUrls: { id: number; url: string }[],
  onProgress?: (progress: number) => void
): Promise<PreloadedSprites> {
  const taxaMap = new Map<string, HTMLCanvasElement>();

  // Render taxa icons asynchronously from official SVG vectors
  for (const v of visuals) {
    const canvas = await renderSvgToCanvasAsync(v.svgInner, v.color, 64);
    taxaMap.set(v.key, canvas);
  }

  // Render star, comment, and app logo icons
  const starCanvas = await renderSvgToCanvasAsync(SVG_ELEMENTS.star || '', '#ffb300', 64);
  const commentCanvas = await renderSvgToCanvasAsync(SVG_ELEMENTS.comment || '', '#00e5ff', 64);
  const logoCanvas = await renderRawSvgToCanvasAsync(buildAppLogoSvg('#74ac00', 128, 113), 128, 113);

  // Preload highlight photos with bounded worker pool (max 6 concurrent requests)
  const photoMap = new Map<number, HTMLImageElement>();
  let loaded = 0;
  const total = photoUrls.length;

  if (total === 0 && onProgress) {
    onProgress(1);
  }

  const MAX_CONCURRENCY = 6;
  const workerCount = Math.min(MAX_CONCURRENCY, total);
  let nextIndex = 0;

  async function photoWorker() {
    while (nextIndex < total) {
      const idx = nextIndex++;
      const { id, url } = photoUrls[idx];
      try {
        const img = await loadPhotoWithFallback(url);
        if (img) {
          photoMap.set(id, img);
        }
      } catch {
        // Gracefully ignore failed images
      } finally {
        loaded++;
        if (onProgress && total > 0) {
          onProgress(loaded / total);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => photoWorker()));

  return {
    taxa: taxaMap,
    star: starCanvas,
    comment: commentCanvas,
    photos: photoMap,
    logo: logoCanvas,
  };
}
