import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadPhotoWithFallback, preloadSprites } from './spriteAtlas';

describe('spriteAtlas photo loading', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('handles image loading gracefully without throwing', async () => {
    // In Node / jsdom environment, Image can be mocked
    const originalImage = globalThis.Image;
    try {
      let callCount = 0;
      // @ts-expect-error Mocking Image constructor for test
      globalThis.Image = class {
        crossOrigin = '';
        src = '';
        naturalWidth = 200;
        naturalHeight = 200;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        constructor() {
          callCount++;
          setTimeout(() => {
            if (this.onload) this.onload();
          }, 5);
        }
      };

      const img = await loadPhotoWithFallback('https://static.inaturalist.org/photos/123/medium.jpg');
      expect(img).toBeDefined();
      expect(callCount).toBeGreaterThan(0);
    } finally {
      globalThis.Image = originalImage;
    }
  });

  it('preloadSprites completes progress even when photo list is empty', async () => {
    let progressVal = 0;
    const sprites = await preloadSprites([], [], (p) => {
      progressVal = p;
    });

    expect(sprites.photos.size).toBe(0);
    expect(progressVal).toBe(1);
  });

  it('caps preloadSprites concurrent photo loads to at most 8 simultaneous requests', async () => {
    const originalImage = globalThis.Image;
    let activeLoads = 0;
    let maxActiveLoads = 0;

    try {
      // @ts-expect-error Mocking Image constructor for concurrency check
      globalThis.Image = class {
        crossOrigin = '';
        src = '';
        naturalWidth = 200;
        naturalHeight = 200;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        constructor() {
          activeLoads++;
          maxActiveLoads = Math.max(maxActiveLoads, activeLoads);
          setTimeout(() => {
            activeLoads--;
            if (this.onload) this.onload();
          }, 12);
        }
      };

      const photoUrls = Array.from({ length: 20 }, (_, i) => ({
        id: i + 1,
        url: `https://static.inaturalist.org/photos/${i + 1}/medium.jpg`,
      }));

      let finalProgress = 0;
      const sprites = await preloadSprites([], photoUrls, (p) => {
        finalProgress = p;
      });

      expect(sprites.photos.size).toBe(20);
      expect(finalProgress).toBe(1);
      expect(maxActiveLoads).toBeGreaterThan(1);
      expect(maxActiveLoads).toBeLessThanOrEqual(8);
    } finally {
      globalThis.Image = originalImage;
    }
  });

  it('skips proxy fallback when useProxyFallback is false', async () => {
    const originalImage = globalThis.Image;
    const attempts: { src: string; crossOrigin: string }[] = [];

    try {
      // @ts-expect-error Mocking Image constructor for proxy bypass check
      globalThis.Image = class {
        crossOrigin = '';
        private _src = '';
        naturalWidth = 200;
        naturalHeight = 200;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        set src(val: string) {
          this._src = val;
          attempts.push({ src: val, crossOrigin: this.crossOrigin });
          setTimeout(() => {
            if (this.crossOrigin === 'anonymous') {
              if (this.onerror) this.onerror();
            } else if (this.onload) {
              this.onload();
            }
          }, 5);
        }
        get src() {
          return this._src;
        }
      };

      const url = 'https://static.inaturalist.org/photos/555/medium.jpg';
      const img = await loadPhotoWithFallback(url, { useProxyFallback: false });
      expect(img).toBeDefined();
      expect(attempts.some((a) => a.src.includes('images.weserv.nl'))).toBe(false);
      expect(attempts.length).toBe(2);
    } finally {
      globalThis.Image = originalImage;
    }
  });

  it('rejects hanging images on timeoutMs and aborts via AbortSignal', async () => {
    const originalImage = globalThis.Image;
    try {
      // @ts-expect-error Mocking stalled Image constructor
      globalThis.Image = class {
        crossOrigin = '';
        src = '';
        naturalWidth = 200;
        naturalHeight = 200;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
      };

      await expect(
        loadPhotoWithFallback('https://static.inaturalist.org/photos/777/medium.jpg', {
          useProxyFallback: false,
          timeoutMs: 25,
        })
      ).rejects.toThrow(/timed out/i);

      const controller = new AbortController();
      const abortPromise = loadPhotoWithFallback(
        'https://static.inaturalist.org/photos/778/medium.jpg',
        {
          useProxyFallback: false,
          timeoutMs: 5000,
          signal: controller.signal,
        }
      );
      controller.abort();
      await expect(abortPromise).rejects.toThrow(/aborted/i);
    } finally {
      globalThis.Image = originalImage;
    }
  });
});

