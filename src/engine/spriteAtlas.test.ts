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
});

