import { describe, it, expect } from 'vitest';
import {
  CameraViewParams,
  clipSegmentToCameraFrustum,
  isCoordInCameraFrustum,
  lngLatToMercator,
} from './projectionClip';

const GIBRALTAR: [number, number] = [-5.3536, 36.1408];
const LONDON: [number, number] = [-0.1276, 51.5072];

/**
 * Simplified perspective projection mirroring MapLibre's homogeneous division
 * for pitched cameras (`w = D + v * sin(pitch)`).
 */
function simulateHomogeneousProject(coord: [number, number], view: CameraViewParams) {
  const centerMerc = lngLatToMercator(view.center);
  const pointMerc = lngLatToMercator(coord);
  const worldSize = 512 * Math.pow(2, view.zoom);
  const b = (view.bearing * Math.PI) / 180;
  const p = (view.pitch * Math.PI) / 180;

  const dx = (pointMerc[0] - centerMerc[0]) * worldSize;
  const dy = (pointMerc[1] - centerMerc[1]) * worldSize;

  const u = dx * Math.cos(b) + dy * Math.sin(b);
  const v = dx * Math.sin(b) - dy * Math.cos(b);

  const D = 1.5 * view.height;
  const w = D + v * Math.sin(p);
  const screenX = view.width / 2 + u * (D / w);
  const screenY = view.height / 2 - (v * Math.cos(p)) * (D / w);

  return { screenX, screenY, w };
}

describe('projectionClip', () => {
  it('prevents SW-to-NE line flip when zoomed on London with Gibraltar behind pitched camera', () => {
    const londonZoomedView: CameraViewParams = {
      center: LONDON,
      zoom: 13,
      pitch: 25,
      bearing: 0,
      width: 1280,
      height: 720,
    };

    // Confirm raw unclipped Gibraltar falls behind the camera plane (w < 0),
    // flipping its projected X coordinate to the East (> center) instead of West (< center).
    const rawGibraltarProj = simulateHomogeneousProject(GIBRALTAR, londonZoomedView);
    expect(rawGibraltarProj.w).toBeLessThan(0);
    expect(rawGibraltarProj.screenX).toBeGreaterThan(londonZoomedView.width / 2);

    const clipped = clipSegmentToCameraFrustum(GIBRALTAR, LONDON, londonZoomedView);
    expect(clipped).not.toBeNull();
    const [clippedStart, clippedEnd] = clipped!;

    // Endpoint at London must remain intact
    expect(clippedEnd[0]).toBeCloseTo(LONDON[0], 6);
    expect(clippedEnd[1]).toBeCloseTo(LONDON[1], 6);

    // Clipped start must lie strictly South-West of London and in front of camera plane (w > 0)
    expect(clippedStart[0]).toBeLessThan(LONDON[0]);
    expect(clippedStart[1]).toBeLessThan(LONDON[1]);

    const clippedStartProj = simulateHomogeneousProject(clippedStart, londonZoomedView);
    expect(clippedStartProj.w).toBeGreaterThan(0);
    expect(clippedStartProj.screenX).toBeLessThan(londonZoomedView.width / 2);
    expect(clippedStartProj.screenY).toBeGreaterThan(londonZoomedView.height / 2);

    // Exact Mercator line collinearity / slope must be preserved
    const mGib = lngLatToMercator(GIBRALTAR);
    const mLon = lngLatToMercator(LONDON);
    const mClip = lngLatToMercator(clippedStart);

    const origSlope = (mLon[1] - mGib[1]) / (mLon[0] - mGib[0]);
    const clippedSlope = (mLon[1] - mClip[1]) / (mLon[0] - mClip[0]);
    expect(clippedSlope).toBeCloseTo(origSlope, 6);
  });

  it('handles steep pitch and rotated bearings while preserving segment direction', () => {
    const bearings = [0, 90, 180, 245];
    for (const bearing of bearings) {
      const view: CameraViewParams = {
        center: LONDON,
        zoom: 14,
        pitch: 60,
        bearing,
        width: 1080,
        height: 1920,
      };

      const clipped = clipSegmentToCameraFrustum(GIBRALTAR, LONDON, view);
      expect(clipped).not.toBeNull();
      const [clippedStart] = clipped!;

      const projStart = simulateHomogeneousProject(clippedStart, view);
      expect(projStart.w).toBeGreaterThan(0);

      const mGib = lngLatToMercator(GIBRALTAR);
      const mLon = lngLatToMercator(LONDON);
      const mClip = lngLatToMercator(clippedStart);
      const origSlope = (mLon[1] - mGib[1]) / (mLon[0] - mGib[0]);
      const clippedSlope = (mLon[1] - mClip[1]) / (mLon[0] - mClip[0]);
      expect(clippedSlope).toBeCloseTo(origSlope, 5);
    }
  });

  it('returns null for segments completely behind the pitched camera', () => {
    const view: CameraViewParams = {
      center: LONDON,
      zoom: 13,
      pitch: 30,
      bearing: 0,
      width: 1280,
      height: 720,
    };

    const madrid: [number, number] = [-3.7038, 40.4168];
    const clipped = clipSegmentToCameraFrustum(GIBRALTAR, madrid, view);
    expect(clipped).toBeNull();
  });

  it('filters behind-camera points with isCoordInCameraFrustum', () => {
    const view: CameraViewParams = {
      center: LONDON,
      zoom: 13,
      pitch: 25,
      bearing: 0,
      width: 1280,
      height: 720,
    };

    expect(isCoordInCameraFrustum(LONDON, view)).toBe(true);
    expect(isCoordInCameraFrustum(GIBRALTAR, view)).toBe(false);
  });
});
