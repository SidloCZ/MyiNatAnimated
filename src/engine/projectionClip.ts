/**
 * Geometric clipping helpers in Web Mercator space for MapLibre GL JS overlays.
 *
 * When a pitched MapLibre camera (pitch > 0) zooms closely into a destination,
 * distant earlier coordinates behind the camera's perspective plane yield
 * homogeneous w <= 0 inside `map.project()`, flipping screen coordinates by 180 degrees.
 * Clipping segments and filtering points in camera-aligned Mercator coordinates
 * before calling `map.project()` keeps every projected coordinate strictly in front
 * of the camera (w > 0) while preserving the exact Mercator trajectory bearing.
 */

export interface CameraViewParams {
  center: [number, number]; // [lng, lat]
  zoom: number;
  pitch: number; // degrees (0..85)
  bearing: number; // degrees clockwise from North
  width: number; // viewport CSS/logical width in px
  height: number; // viewport CSS/logical height in px
}

const MAX_MERCATOR_LAT = 85.05112878;
const TILE_SIZE = 512;

interface FrustumFrame {
  centerMerc: [number, number];
  worldSize: number;
  cosB: number;
  sinB: number;
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
}

export function lngLatToMercator(coord: [number, number]): [number, number] {
  const lng = coord[0];
  const lat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, coord[1]));
  const mx = (lng + 180) / 360;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const my = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return [mx, my];
}

export function mercatorToLngLat(merc: [number, number]): [number, number] {
  const lng = merc[0] * 360 - 180;
  const n = Math.PI - 2 * Math.PI * merc[1];
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}

function buildFrustumFrame(view: CameraViewParams): FrustumFrame {
  const centerMerc = lngLatToMercator(view.center);
  const worldSize = TILE_SIZE * Math.pow(2, view.zoom);
  const b = (view.bearing * Math.PI) / 180;
  const p = (Math.max(0, Math.min(85, view.pitch)) * Math.PI) / 180;

  const cosB = Math.cos(b);
  const sinB = Math.sin(b);

  const safeW = Math.max(1, view.width);
  const safeH = Math.max(1, view.height);
  const maxDim = Math.max(safeW, safeH);

  // MapLibre default FOV (~36.87 deg) gives cameraToCenterDistance = 1.5 * height.
  const cameraToCenterDistance = 1.5 * safeH;
  const sinP = Math.sin(p);
  const nearByPlane = sinP > 0.001 ? -(0.80 * cameraToCenterDistance) / sinP : -maxDim * 6;

  return {
    centerMerc,
    worldSize,
    cosB,
    sinB,
    uMin: -maxDim * 6,
    uMax: maxDim * 6,
    vMin: Math.max(-maxDim * 6, nearByPlane),
    vMax: maxDim * 6,
  };
}

function coordToCameraUV(coord: [number, number], frame: FrustumFrame): [number, number] {
  const [mx, my] = lngLatToMercator(coord);
  const dx = (mx - frame.centerMerc[0]) * frame.worldSize;
  const dy = (my - frame.centerMerc[1]) * frame.worldSize;
  const u = dx * frame.cosB + dy * frame.sinB;
  const v = dx * frame.sinB - dy * frame.cosB;
  return [u, v];
}

function cameraUVToCoord(u: number, v: number, frame: FrustumFrame): [number, number] {
  const dx = u * frame.cosB + v * frame.sinB;
  const dy = u * frame.sinB - v * frame.cosB;
  const mx = frame.centerMerc[0] + dx / frame.worldSize;
  const my = frame.centerMerc[1] + dy / frame.worldSize;
  return mercatorToLngLat([mx, my]);
}

/**
 * Clips a segment [c1, c2] in [lng, lat] against the camera's safe front frustum box.
 * Returns null if the entire segment lies outside the frustum or behind the camera plane.
 */
export function clipSegmentToCameraFrustum(
  c1: [number, number],
  c2: [number, number],
  view: CameraViewParams
): [[number, number], [number, number]] | null {
  const frame = buildFrustumFrame(view);
  const [u1, v1] = coordToCameraUV(c1, frame);
  const [u2, v2] = coordToCameraUV(c2, frame);

  const du = u2 - u1;
  const dv = v2 - v1;

  let t0 = 0;
  let t1 = 1;

  const checks: [number, number][] = [
    [-du, u1 - frame.uMin],
    [du, frame.uMax - u1],
    [-dv, v1 - frame.vMin],
    [dv, frame.vMax - v1],
  ];

  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  if (t0 > t1) return null;

  const out1: [number, number] =
    t0 === 0 ? c1 : cameraUVToCoord(u1 + t0 * du, v1 + t0 * dv, frame);
  const out2: [number, number] =
    t1 === 1 ? c2 : cameraUVToCoord(u1 + t1 * du, v1 + t1 * dv, frame);

  return [out1, out2];
}

/**
 * Returns true when a coordinate lies strictly in front of the camera's near plane
 * and within the expanded safe frustum box.
 */
export function isCoordInCameraFrustum(coord: [number, number], view: CameraViewParams): boolean {
  const frame = buildFrustumFrame(view);
  const [u, v] = coordToCameraUV(coord, frame);
  return u >= frame.uMin && u <= frame.uMax && v >= frame.vMin && v <= frame.vMax;
}
