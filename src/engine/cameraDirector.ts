import { InatObservation } from '../types/inat';
import { CameraKeyframe, ObsEvent } from '../types/timeline';

export const SEQUENCE_MAX_TIME_GAP_HOURS = 2.0;
export const SEQUENCE_MAX_SPAN_KM = 2.5;
export const SEQUENCE_RESET_PAUSE_SEC = 0.5;
export const LOCAL_HOP_CENTER_KM = 0.4;
export const NON_SEQUENCE_ZOOM = 13.4;
export const SEQUENCE_TRANSITION_ZOOM_RATE = 1.6;
export const IN_SEQUENCE_CATCHUP_ZOOM_RATE = 0.8;

export interface CameraDirectorConfig {
  minZoom?: number;
  maxZoom?: number;
  sequenceBaseZoom?: number; // Base zoom level on local sequences (default 14.1)
  zoomInRate?: number; // Gradual zoom-in rate in levels/s when staying over a sequence (default 0.12)
  sequenceMaxSpanKm?: number; // Maximum spatial span (km) for a single sequence (default 2.5)
  arcFlyDistanceKm?: number; // Threshold distance for arc flights (default 6.5 km)
  viewportWidth?: number; // Map viewport width in CSS px (default 1280)
  viewportHeight?: number; // Map viewport height in CSS px (default 720)
  flightSpeedMultiplier?: number; // Speed multiplier for arc flights (default 1.0)
  flightZoomOffset?: number; // Shift peak flight altitude in zoom levels (-4.0 .. +3.0, default 0)
  sequenceType?: 'observed' | 'created'; // Timestamp source for sequence detection
}

export interface SequenceMembership {
  seqId: number;
  seqIndex: number;
  seqLength: number;
  timeContinuousFromPrev: boolean;
}

export interface WalkClusterInfo {
  isWalkCluster: boolean;
  count: number;
  spanKm: number;
  center: [number, number];
  recommendedZoom: number;
}

/**
 * Checks whether two consecutive observations are continuous in real-world time:
 * - <= maxGapHours when exact timestamps exist
 * - same calendar date (YYYY-MM-DD) when exact time_observed_at is missing in 'observed' mode
 * - true when neither date nor timestamp is present (synthetic test stubs)
 */
export function isWithinSequenceTimeWindow(
  prevObs: InatObservation | undefined,
  currObs: InatObservation | undefined,
  sequenceType: 'observed' | 'created' = 'observed',
  maxGapHours = SEQUENCE_MAX_TIME_GAP_HOURS
): boolean {
  if (!prevObs || !currObs) return true;

  const maxGapMs = maxGapHours * 3_600_000;

  if (sequenceType === 'created') {
    const t1 = prevObs.created_at ? Date.parse(prevObs.created_at) : Number.NaN;
    const t2 = currObs.created_at ? Date.parse(currObs.created_at) : Number.NaN;
    if (!Number.isNaN(t1) && !Number.isNaN(t2)) {
      return Math.abs(t2 - t1) <= maxGapMs;
    }
    return true;
  }

  const rawTime1 = prevObs.time_observed_at?.trim();
  const rawTime2 = currObs.time_observed_at?.trim();
  if (rawTime1 && rawTime2) {
    const t1 = Date.parse(rawTime1);
    const t2 = Date.parse(rawTime2);
    if (!Number.isNaN(t1) && !Number.isNaN(t2)) {
      return Math.abs(t2 - t1) <= maxGapMs;
    }
  }

  const d1 = (prevObs.observed_on || prevObs.time_observed_at || '').slice(0, 10);
  const d2 = (currObs.observed_on || currObs.time_observed_at || '').slice(0, 10);
  if (d1.length === 10 && d2.length === 10) {
    return d1 === d2;
  }

  return true;
}

/**
 * Groups consecutive observations into real field sequences constrained by
 * time continuity (<= maxGapHours) and spatial area (diagonal <= maxSpanKm, step < arcFlyDistanceKm).
 */
export function assignSequenceIds(
  items: { obs?: InatObservation; coordinates: [number, number] }[],
  sequenceType: 'observed' | 'created' = 'observed',
  maxSpanKm = SEQUENCE_MAX_SPAN_KM,
  maxGapHours = SEQUENCE_MAX_TIME_GAP_HOURS,
  arcFlyDistanceKm = 6.5
): SequenceMembership[] {
  if (items.length === 0) return [];

  const result: SequenceMembership[] = new Array(items.length);
  const seqCounts = new Map<number, number>();

  let currentSeqId = 0;
  let seqIndex = 0;
  let minLng = items[0].coordinates[0];
  let maxLng = items[0].coordinates[0];
  let minLat = items[0].coordinates[1];
  let maxLat = items[0].coordinates[1];

  result[0] = {
    seqId: 0,
    seqIndex: 0,
    seqLength: 1,
    timeContinuousFromPrev: true,
  };
  seqCounts.set(0, 1);

  for (let i = 1; i < items.length; i++) {
    const prevCoord = items[i - 1].coordinates;
    const coord = items[i].coordinates;
    const timeOk = isWithinSequenceTimeWindow(items[i - 1].obs, items[i].obs, sequenceType, maxGapHours);
    const distStep = calculateDistanceKm(prevCoord, coord);

    const testMinLng = Math.min(minLng, coord[0]);
    const testMaxLng = Math.max(maxLng, coord[0]);
    const testMinLat = Math.min(minLat, coord[1]);
    const testMaxLat = Math.max(maxLat, coord[1]);
    const testSpanKm = calculateDistanceKm([testMinLng, testMinLat], [testMaxLng, testMaxLat]);

    if (timeOk && distStep < arcFlyDistanceKm && testSpanKm <= maxSpanKm) {
      seqIndex++;
      minLng = testMinLng;
      maxLng = testMaxLng;
      minLat = testMinLat;
      maxLat = testMaxLat;
    } else {
      currentSeqId++;
      seqIndex = 0;
      minLng = coord[0];
      maxLng = coord[0];
      minLat = coord[1];
      maxLat = coord[1];
    }

    result[i] = {
      seqId: currentSeqId,
      seqIndex,
      seqLength: 1,
      timeContinuousFromPrev: timeOk,
    };
    seqCounts.set(currentSeqId, (seqCounts.get(currentSeqId) || 0) + 1);
  }

  for (let i = 0; i < result.length; i++) {
    result[i].seqLength = seqCounts.get(result[i].seqId) || 1;
  }

  return result;
}

/**
 * Detects a sequence of consecutive observations within maxSpanKm (default 4 km) and maxGapHours (default 2 h).
 */
export function detectWalkCluster(
  events: ObsEvent[],
  startIndex = 0,
  maxSpanKm = SEQUENCE_MAX_SPAN_KM,
  minCount = 6,
  maxGapHours = SEQUENCE_MAX_TIME_GAP_HOURS,
  sequenceType: 'observed' | 'created' = 'observed'
): WalkClusterInfo {
  if (events.length === 0 || startIndex >= events.length) {
    return {
      isWalkCluster: false,
      count: 0,
      spanKm: 0,
      center: [15.47, 49.81],
      recommendedZoom: 10.5,
    };
  }

  const firstCoord = events[startIndex].coordinates;
  let minLng = firstCoord[0];
  let maxLng = firstCoord[0];
  let minLat = firstCoord[1];
  let maxLat = firstCoord[1];

  let clusterCount = 1;

  for (let i = startIndex + 1; i < events.length; i++) {
    if (!isWithinSequenceTimeWindow(events[i - 1].observation, events[i].observation, sequenceType, maxGapHours)) {
      break;
    }

    const coord = events[i].coordinates;
    const testMinLng = Math.min(minLng, coord[0]);
    const testMaxLng = Math.max(maxLng, coord[0]);
    const testMinLat = Math.min(minLat, coord[1]);
    const testMaxLat = Math.max(maxLat, coord[1]);

    const diagonalKm = calculateDistanceKm([testMinLng, testMinLat], [testMaxLng, testMaxLat]);

    if (diagonalKm <= maxSpanKm) {
      minLng = testMinLng;
      maxLng = testMaxLng;
      minLat = testMinLat;
      maxLat = testMaxLat;
      clusterCount++;
    } else {
      break;
    }
  }

  const isWalkCluster = clusterCount >= minCount;
  const spanKm = calculateDistanceKm([minLng, minLat], [maxLng, maxLat]);
  const center: [number, number] = [(minLng + maxLng) / 2, (minLat + maxLat) / 2];

  let recommendedZoom = 10.5;
  if (isWalkCluster) {
    if (spanKm <= 1.5) {
      recommendedZoom = 14.8;
    } else if (spanKm <= 3.0) {
      recommendedZoom = 14.4;
    } else if (spanKm <= 5.0) {
      recommendedZoom = 13.8;
    } else {
      recommendedZoom = 13.0;
    }
  }

  return {
    isWalkCluster,
    count: clusterCount,
    spanKm,
    center,
    recommendedZoom,
  };
}

export function getEffectiveLocalHopKm(effectiveZoom: number): number {
  const extraZoom = Math.min(3.5, Math.max(0, effectiveZoom - 14.1));
  if (extraZoom <= 0) return LOCAL_HOP_CENTER_KM;
  return Math.round(LOCAL_HOP_CENTER_KM * Math.pow(2, -0.55 * extraZoom) * 1000) / 1000;
}

export function calculateLocalPanDuration(
  distKm: number,
  effectiveZoom = 14.1,
  speedMultiplier = 1.0,
  viewportWidth = 1280,
  flightZoomOffset = 0
): number {
  const hopKm = getEffectiveLocalHopKm(effectiveZoom);
  if (distKm < hopKm || distKm >= 6.5) return 0;

  let baseSec: number;
  if (distKm < LOCAL_HOP_CENTER_KM) {
    const frac = (distKm - hopKm) / Math.max(0.01, LOCAL_HOP_CENTER_KM - hopKm);
    baseSec = 0.22 + frac * (0.36 - 0.22);
  } else if (distKm < 1.5) {
    baseSec = 0.36 + (distKm - LOCAL_HOP_CENTER_KM) * 0.35;
  } else {
    baseSec = 0.745 + (distKm - 1.5) * 0.17;
  }

  const extraZoom = Math.min(8.5, Math.max(0, effectiveZoom - 14.1));
  const zoomScale = extraZoom > 0 ? Math.pow(2, 0.60 * extraZoom) : 1.0;
  const scaledPanSec = baseSec * zoomScale;

  // Ensure enough duration for the viewport-proportional zoom-out arc without maxSmoothDip clamping
  const safeOffset = Math.max(-4, Math.min(3, flightZoomOffset));
  const refViewportDip = computeViewportProportionalDip(distKm, effectiveZoom, 50, viewportWidth, 2.5);
  const adjustedViewportDip = refViewportDip > 0 ? Math.max(0, refViewportDip - safeOffset) : 0;
  const minDipSec = adjustedViewportDip >= 0.15 ? (adjustedViewportDip * 3.75) / 3.35 : 0;
  const effectiveBaseSec = Math.max(scaledPanSec, minDipSec);

  const safeMult = Math.max(0.4, speedMultiplier);
  return Math.round((effectiveBaseSec / safeMult) * 100) / 100;
}

export function calculateFlightDuration(
  distKm: number,
  speedMultiplier = 1.0,
  sequenceEndpointZoom = 14.1,
  sequenceEndpointCount = 0,
  flightZoomOffset = 0
): number {
  if (distKm < 6.5) return 0;

  let baseSec: number;
  if (distKm <= 40) {
    // 6.5-40 km: Calm regional transfer (2.1s to 2.9s)
    baseSec = 2.1 + 0.8 * ((distKm - 6.5) / 33.5);
  } else if (distKm <= 100) {
    // 40-100 km: Medium transfer (2.9s to 4.4s)
    baseSec = 2.9 + 1.5 * ((distKm - 40) / 60);
  } else if (distKm <= 250) {
    // 100-250 km: Cross-region flight (4.4s to 7.2s)
    baseSec = 4.4 + 2.8 * ((distKm - 100) / 150);
  } else if (distKm <= 1000) {
    // 250-1000 km: National to continental flight (7.2s to 8.2s)
    baseSec = 7.2 + 1.0 * ((distKm - 250) / 750);
  } else {
    // 1000+ km: Intercontinental flight (8.2s to 9.4s)
    baseSec = 8.2 + 1.2 * Math.min(1.0, Math.log10(distKm / 1000));
  }

  if (sequenceEndpointCount > 0) {
    const extraZoom = Math.min(8.5, Math.max(0, sequenceEndpointZoom - 14.1));
    const zoomFlightExtraSec =
      sequenceEndpointCount >= 2 ? extraZoom * 0.65 : extraZoom * 0.40;
    baseSec += zoomFlightExtraSec;
  }

  // Ensure regional/medium flights always have enough baseline time to execute proportional zoom-out
  const safeOffset = Math.max(-4, Math.min(3, flightZoomOffset));
  const refZoomForDip =
    sequenceEndpointCount > 0 ? sequenceEndpointZoom : NON_SEQUENCE_ZOOM;
  const refDip = calculateProgressiveZoomDip(
    distKm,
    Math.min(NON_SEQUENCE_ZOOM, refZoomForDip),
    2.5
  );
  const adjustedRefDip = Math.max(0, refDip - safeOffset);
  const minDipSec = (adjustedRefDip * 3.75) / 3.45;
  baseSec = Math.max(baseSec, minDipSec);

  const safeMult = Math.max(0.25, speedMultiplier);
  const scaled = baseSec / safeMult;
  return Math.max(0.6, Math.round(scaled * 100) / 100);
}

/**
 * Viewport-relative zoom-out dip so hops/flights spanning > 65% of the viewport width
 * pull out proportionally regardless of current zoom level (5..23).
 */
export function computeViewportProportionalDip(
  distKm: number,
  midBaseZoom: number,
  latDeg: number,
  viewportWidth: number,
  minZoom = 2.5
): number {
  const cosLat = Math.max(0.15, Math.cos((latDeg * Math.PI) / 180));
  const viewportWidthKm = Math.max(
    0.01,
    viewportWidth * ((78.2715 * cosLat) / Math.pow(2, midBaseZoom))
  );
  const hopViewports = distKm / viewportWidthKm;
  if (hopViewports <= 0.65) return 0;

  const idealDip = Math.log2(hopViewports / 0.65);
  const maxAllowedDip = Math.max(0.15, midBaseZoom - minZoom);
  return Math.min(idealDip, maxAllowedDip);
}

/**
 * Progressive zoom dip during arc flights based on distance.
 */
export function calculateProgressiveZoomDip(
  distKm: number,
  midBaseZoom: number,
  minZoom = 2.5
): number {
  if (distKm < 6.5) return 0;

  let dip: number;
  if (distKm <= 40) {
    // Proportional overview for 6.5-40 km regional transfers (reduces high-zoom tile thrashing)
    dip = 1.6 + 1.8 * ((distKm - 6.5) / 33.5);
  } else if (distKm <= 100) {
    dip = 3.4 + 1.6 * ((distKm - 40) / 60);
  } else if (distKm <= 200) {
    dip = 5.0 + 1.4 * ((distKm - 100) / 100);
  } else if (distKm <= 800) {
    dip = Math.max(6.4 + 1.1 * ((distKm - 200) / 600), midBaseZoom - 6.1);
  } else {
    dip = Math.max(
      7.5 + 1.0 * Math.min(1.0, Math.log10(distKm / 800)),
      midBaseZoom - 4.5
    );
  }

  const maxAllowedDip = Math.max(0.2, midBaseZoom - minZoom);
  return Math.min(dip, maxAllowedDip);
}

// Haversine distance in km between two [lng, lat] points
export function calculateDistanceKm(coord1: [number, number], coord2: [number, number]): number {
  const [lng1, lat1] = coord1;
  const [lng2, lat2] = coord2;
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Only relaxes base zoom on portrait (tall/narrow) screens so landscape screens
 * keep full detail while mobile 9:16 views avoid clipping lateral trails.
 */
export function computePortraitZoomOffset(viewportWidth: number, viewportHeight: number): number {
  const safeW = Math.max(200, viewportWidth);
  const safeH = Math.max(200, viewportHeight);
  if (safeW >= safeH) return 0;
  return Math.max(-1.3, Math.min(0, Math.log2(safeW / 600)));
}

/**
 * Computes an appropriate zoom level so a box of [spanWidthKm x spanHeightKm]
 * fits comfortably within the inner 68% of the given viewport dimensions.
 */
export function computeViewportFitZoom(
  spanWidthKm: number,
  spanHeightKm: number,
  latDeg: number,
  viewportWidth: number,
  viewportHeight: number,
  pitchDeg: number,
  minZoom: number,
  maxZoom: number
): number {
  const safeW = Math.max(200, viewportWidth);
  const safeH = Math.max(200, viewportHeight);

  const cosLat = Math.max(0.15, Math.cos((latDeg * Math.PI) / 180));
  const cosPitch = Math.max(0.5, Math.cos((pitchDeg * Math.PI) / 180));
  const safeRatio = 0.68;

  // MapLibre 512px tile ground resolution at zoom 0 on equator is ~78.2715 km/px
  const zx = Math.log2((safeW * safeRatio * 78.2715 * cosLat) / Math.max(0.002, spanWidthKm));
  const zy = Math.log2(
    (safeH * safeRatio * 78.2715 * cosLat * cosPitch) / Math.max(0.002, spanHeightKm)
  );

  return Math.max(minZoom, Math.min(maxZoom, Math.min(zx, zy)));
}

/**
 * Clamps camera center so that `coord` stays inside the inner `safeBoxRatio`
 * of the viewport at the given zoom and pitch.
 */
export function clampCenterToKeepCoordVisible(
  center: [number, number],
  zoom: number,
  coord: [number, number],
  viewportWidth: number,
  viewportHeight: number,
  pitchDeg: number,
  safeBoxRatio = 0.76
): [number, number] {
  const cosLat = Math.max(0.15, Math.cos((center[1] * Math.PI) / 180));
  const cosPitch = Math.max(0.5, Math.cos((pitchDeg * Math.PI) / 180));
  const kmPerPx = (78.2715 * cosLat) / Math.pow(2, zoom);

  const halfWidthKm = Math.max(200, viewportWidth) * 0.5 * safeBoxRatio * kmPerPx;
  const halfHeightKm = Math.max(200, viewportHeight) * 0.5 * safeBoxRatio * kmPerPx * cosPitch;

  const maxDLng = halfWidthKm / (111.32 * cosLat);
  const maxDLat = halfHeightKm / 110.574;

  const clampedLng = Math.max(coord[0] - maxDLng, Math.min(coord[0] + maxDLng, center[0]));
  const clampedLat = Math.max(coord[1] - maxDLat, Math.min(coord[1] + maxDLat, center[1]));
  return [clampedLng, clampedLat];
}

function computeLocalSpanComfortZoom(
  coordsList: [number, number][],
  centerLat: number,
  viewportWidth: number,
  viewportHeight: number,
  minZoom: number,
  maxZoom: number
): number {
  if (coordsList.length <= 1) return maxZoom;

  let minLng = coordsList[0][0];
  let maxLng = coordsList[0][0];
  let minLat = coordsList[0][1];
  let maxLat = coordsList[0][1];

  for (let i = 1; i < coordsList.length; i++) {
    minLng = Math.min(minLng, coordsList[i][0]);
    maxLng = Math.max(maxLng, coordsList[i][0]);
    minLat = Math.min(minLat, coordsList[i][1]);
    maxLat = Math.max(maxLat, coordsList[i][1]);
  }

  const midLng = (minLng + maxLng) / 2;
  const spanW = calculateDistanceKm([minLng, centerLat], [maxLng, centerLat]);
  const spanH = calculateDistanceKm([midLng, minLat], [midLng, maxLat]);

  return computeViewportFitZoom(
    spanW,
    spanH,
    centerLat,
    viewportWidth,
    viewportHeight,
    22,
    minZoom,
    maxZoom
  );
}

function computeGlidingTargetAndCoords(
  recentPoints: { coord: [number, number]; t: number }[],
  ev: ObsEvent,
  nextSameSeqEv: ObsEvent | null,
  localHopKm = LOCAL_HOP_CENTER_KM
): { desiredCenter: [number, number]; localCoords: [number, number][] } {
  let weightSum = 0;
  let sumLng = 0;
  let sumLat = 0;
  const lastIdx = recentPoints.length - 1;
  for (let p = 0; p < recentPoints.length; p++) {
    const ageSteps = lastIdx - p;
    const distFromCurrentKm = calculateDistanceKm(recentPoints[p].coord, ev.coordinates);
    const weight = Math.pow(0.62, ageSteps) * Math.exp(-distFromCurrentKm / 1.5);
    sumLng += recentPoints[p].coord[0] * weight;
    sumLat += recentPoints[p].coord[1] * weight;
    weightSum += weight;
  }

  if (nextSameSeqEv && calculateDistanceKm(ev.coordinates, nextSameSeqEv.coordinates) < localHopKm) {
    const lookAheadWeight = 0.20;
    sumLng += nextSameSeqEv.coordinates[0] * lookAheadWeight;
    sumLat += nextSameSeqEv.coordinates[1] * lookAheadWeight;
    weightSum += lookAheadWeight;
  }

  const desiredCenter: [number, number] = [sumLng / weightSum, sumLat / weightSum];
  const localCoords: [number, number][] = [ev.coordinates];
  for (let p = Math.max(0, recentPoints.length - 3); p < recentPoints.length - 1; p++) {
    if (calculateDistanceKm(recentPoints[p].coord, ev.coordinates) < 2.0) {
      localCoords.push(recentPoints[p].coord);
    }
  }

  return { desiredCenter, localCoords };
}

function collectSameSeqLookAhead(
  events: ObsEvent[],
  seqMeta: SequenceMembership[],
  startIdx: number,
  maxAhead = 3,
  maxDistKm?: number
): [number, number][] {
  const coords: [number, number][] = [events[startIdx].coordinates];
  const seqId = seqMeta[startIdx].seqId;
  for (let j = startIdx + 1; j < Math.min(events.length, startIdx + 1 + maxAhead); j++) {
    if (seqMeta[j].seqId !== seqId) break;
    if (typeof maxDistKm === 'number' && calculateDistanceKm(events[startIdx].coordinates, events[j].coordinates) >= maxDistKm) {
      break;
    }
    coords.push(events[j].coordinates);
  }
  return coords;
}

function stepZoomToward(
  current: number,
  target: number,
  ratePerSec: number,
  dt: number
): number {
  const diff = target - current;
  const maxStep = ratePerSec * dt;
  return Math.abs(diff) <= maxStep ? target : current + Math.sign(diff) * maxStep;
}

function advanceSequenceZoom(
  currentZoom: number,
  comfortZoom: number,
  baseSeqZoom: number,
  hasReachedBase: boolean,
  zoomInRate: number,
  dt: number
): { zoom: number; reachedBase: boolean } {
  const entryTarget = Math.min(comfortZoom, baseSeqZoom);
  if (currentZoom < entryTarget) {
    const zoom = stepZoomToward(currentZoom, entryTarget, IN_SEQUENCE_CATCHUP_ZOOM_RATE, dt);
    return {
      zoom,
      reachedBase: hasReachedBase || Math.abs(zoom - baseSeqZoom) < 0.02,
    };
  }
  if (!hasReachedBase && currentZoom > entryTarget) {
    const zoom = stepZoomToward(currentZoom, entryTarget, IN_SEQUENCE_CATCHUP_ZOOM_RATE, dt);
    return {
      zoom,
      reachedBase: zoom <= entryTarget + 0.001,
    };
  }
  const zoom =
    comfortZoom >= currentZoom
      ? Math.min(comfortZoom, currentZoom + zoomInRate * dt)
      : Math.max(comfortZoom, currentZoom - 1.15 * dt);
  return { zoom, reachedBase: true };
}

function computeLocalHopZoomDip(
  distKm: number,
  startZoom: number,
  targetZoom: number,
  latDeg: number,
  viewportWidth: number,
  hopDuration: number,
  minZoom: number,
  flightZoomOffset = 0
): number {
  if (hopDuration < 0.45) return 0;

  const midBaseZoom = (startZoom + targetZoom) / 2;
  const baseIdealDip = computeViewportProportionalDip(
    distKm,
    midBaseZoom,
    latDeg,
    viewportWidth,
    minZoom
  );
  if (baseIdealDip <= 0) return 0;

  const safeOffset = Math.max(-4, Math.min(3, flightZoomOffset));
  const idealDip = Math.max(0, baseIdealDip - safeOffset);
  if (idealDip < 0.15) return 0;

  const maxAllowedDip = Math.max(0.15, midBaseZoom - minZoom);
  const maxSmoothDip = Math.max(
    0.05,
    (3.70 * hopDuration - 1.75 * Math.abs(targetZoom - startZoom)) / 3.41
  );
  const dip = Math.min(idealDip, maxAllowedDip, maxSmoothDip);
  return dip >= 0.15 ? dip : 0;
}

function emitLocalHopKeyframes(
  keyframes: CameraKeyframe[],
  prevEv: ObsEvent | null,
  ev: ObsEvent,
  distToPrev: number,
  startCenter: [number, number],
  startZoom: number,
  targetCenter: [number, number],
  targetZoom: number,
  prevWasHopOrFlight: boolean,
  lastKeyframeTime: number,
  viewportWidth: number,
  minZoom: number,
  flightZoomOffset = 0
): { lastKeyframeTime: number; skipNormalEmit: boolean } {
  const rawHopDuration = prevEv ? Math.max(0.05, ev.t - prevEv.t) : 0.5;
  const settleSec =
    prevWasHopOrFlight && prevEv && rawHopDuration >= 1.0
      ? Math.min(0.25, rawHopDuration * 0.14)
      : 0;
  const departureTime = prevEv
    ? Math.max(lastKeyframeTime + 0.01, prevEv.t + settleSec)
    : lastKeyframeTime + 0.01;
  const activeHopDuration = Math.max(0.05, ev.t - departureTime);
  const hopZoomDip = computeLocalHopZoomDip(
    distToPrev,
    startZoom,
    targetZoom,
    targetCenter[1],
    viewportWidth,
    activeHopDuration,
    minZoom,
    flightZoomOffset
  );

  if (hopZoomDip > 0) {
    keyframes.push({
      t: departureTime,
      center: startCenter,
      zoom: startZoom,
      pitch: 22,
      bearing: 0,
      flight: {
        duration: activeHopDuration,
        targetCenter,
        targetZoom,
        zoomDip: hopZoomDip,
        targetPitch: ev.isHighlight ? 26 : 22,
      },
    });
    keyframes.push({
      t: ev.t,
      center: targetCenter,
      zoom: targetZoom,
      pitch: ev.isHighlight ? 26 : 22,
      bearing: 0,
    });
    return { lastKeyframeTime: ev.t, skipNormalEmit: true };
  }

  if (settleSec > 0 && departureTime > lastKeyframeTime + 0.01 && departureTime < ev.t - 0.01) {
    keyframes.push({
      t: departureTime,
      center: startCenter,
      zoom: startZoom,
      pitch: 22,
      bearing: 0,
    });
    return { lastKeyframeTime: departureTime, skipNormalEmit: false };
  }

  return { lastKeyframeTime, skipNormalEmit: false };
}

function computeCenteredArrivalTarget(
  coord: [number, number],
  nextCoords: [number, number][]
): [number, number] {
  if (nextCoords.length > 1 && calculateDistanceKm(coord, nextCoords[1]) < 0.5) {
    return [
      coord[0] * 0.85 + nextCoords[1][0] * 0.15,
      coord[1] * 0.85 + nextCoords[1][1] * 0.15,
    ];
  }
  return [coord[0], coord[1]];
}

export function generateCameraKeyframes(
  events: ObsEvent[],
  totalDuration: number,
  config: CameraDirectorConfig = {}
): CameraKeyframe[] {
  const {
    minZoom = 2.5,
    sequenceBaseZoom = 14.1,
    maxZoom = Math.min(23.5, sequenceBaseZoom + 1.15),
    zoomInRate = 0.12,
    sequenceMaxSpanKm = SEQUENCE_MAX_SPAN_KM,
    arcFlyDistanceKm = 6.5,
    flightZoomOffset = 0,
    viewportWidth = 1280,
    viewportHeight = 720,
    sequenceType = 'observed',
  } = config;
  const safeFlightZoomOffset = Math.max(-4, Math.min(3, flightZoomOffset));

  if (events.length === 0) {
    return [
      { t: 0, center: [15.47, 49.81], zoom: 7, pitch: 0, bearing: 0 },
      { t: totalDuration, center: [15.47, 49.81], zoom: 7, pitch: 0, bearing: 0 },
    ];
  }

  const seqMeta = assignSequenceIds(
    events.map((e) => ({ obs: e.observation, coordinates: e.coordinates })),
    sequenceType,
    sequenceMaxSpanKm,
    SEQUENCE_MAX_TIME_GAP_HOURS,
    arcFlyDistanceKm
  );

  const portraitOffset = computePortraitZoomOffset(viewportWidth, viewportHeight);
  const nonSeqZoom = Math.max(minZoom, NON_SEQUENCE_ZOOM + portraitOffset);
  const baseSeqZoom = Math.max(minZoom, sequenceBaseZoom + portraitOffset);
  const ceilingSeqZoom = Math.max(baseSeqZoom, Math.min(24.0, maxZoom + portraitOffset));
  const seqHopKm = getEffectiveLocalHopKm(baseSeqZoom);

  const keyframes: CameraKeyframe[] = [];

  // Initial framing: scattered/isolated start stays at calm regional zoom; sequence glides from start
  const startsWithJump =
    events.length > 1 &&
    calculateDistanceKm(events[0].coordinates, events[1].coordinates) >= arcFlyDistanceKm;
  const isStartSequence = seqMeta[0].seqLength >= 2;

  let initialCenter: [number, number];
  let initialZoom: number;

  if (startsWithJump) {
    initialCenter = [events[0].coordinates[0], events[0].coordinates[1]];
    initialZoom = Math.max(minZoom, 10.5 + portraitOffset);
  } else if (!isStartSequence) {
    initialCenter = [events[0].coordinates[0], events[0].coordinates[1]];
    initialZoom = nonSeqZoom;
  } else {
    const openingCoords = collectSameSeqLookAhead(events, seqMeta, 0, 3, 0.8);
    initialCenter = computeCenteredArrivalTarget(events[0].coordinates, openingCoords);

    initialZoom = computeLocalSpanComfortZoom(
      openingCoords,
      initialCenter[1],
      viewportWidth,
      viewportHeight,
      minZoom,
      baseSeqZoom
    );

    initialCenter = clampCenterToKeepCoordVisible(
      initialCenter,
      initialZoom,
      events[0].coordinates,
      viewportWidth,
      viewportHeight,
      20,
      0.40
    );
  }

  keyframes.push({
    t: 0,
    center: [initialCenter[0], initialCenter[1]],
    zoom: initialZoom,
    pitch: 20,
    bearing: 0,
  });

  let currentCenter: [number, number] = [initialCenter[0], initialCenter[1]];
  let currentZoom = initialZoom;
  let lastKeyframeTime = 0;
  let hasReachedSeqBaseZoom = isStartSequence && Math.abs(initialZoom - baseSeqZoom) < 0.05;
  let prevWasHopOrFlight = false;

  // Rolling trailing point buffer for continuous gliding centroid motion
  const recentPoints: { coord: [number, number]; t: number }[] = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const prevEv = i > 0 ? events[i - 1] : null;
    const distToPrev = prevEv ? calculateDistanceKm(prevEv.coordinates, ev.coordinates) : 0;

    if (prevEv && distToPrev >= arcFlyDistanceKm) {
      // Long-distance transition (>= arcFlyDistanceKm): continuous arc flight with optional stopover settle hold
      const rawDuration = Math.max(0.5, ev.t - prevEv.t);
      const settleSec =
        prevWasHopOrFlight && rawDuration >= 1.2
          ? Math.min(0.25, rawDuration * 0.12)
          : 0;
      if (settleSec > 0 && prevEv.t > lastKeyframeTime + 0.02) {
        keyframes.push({
          t: prevEv.t,
          center: [currentCenter[0], currentCenter[1]],
          zoom: currentZoom,
          pitch: 22,
          bearing: 0,
        });
        lastKeyframeTime = prevEv.t;
      }

      const flightStart = Math.max(lastKeyframeTime + 0.01, prevEv.t + settleSec);
      const flightDuration = Math.max(0.5, ev.t - flightStart);

      const startCenter: [number, number] = [currentCenter[0], currentCenter[1]];
      const startZoom = currentZoom;

      // Blend target slightly toward immediate next point in same sequence if very close (< 0.5 km)
      const arrivesAtSequence = seqMeta[i].seqLength >= 2;
      const arrivalCoords = collectSameSeqLookAhead(events, seqMeta, i, 3, 0.8);
      let targetCenter = computeCenteredArrivalTarget(ev.coordinates, arrivalCoords);

      // Sequence flights swoop dynamically to sequenceBaseZoom before point 1; isolated flights land at nonSeqZoom
      const rawTargetZoom = arrivesAtSequence
        ? computeLocalSpanComfortZoom(
            arrivalCoords,
            targetCenter[1],
            viewportWidth,
            viewportHeight,
            minZoom,
            baseSeqZoom
          )
        : nonSeqZoom;
      // Guard extreme flight speeds (e.g., 2.5x) so baseZoom smootherstep slope stays < 3.75 lvls/s
      const maxFlightDelta = 1.95 * flightDuration;
      const targetZoom =
        Math.abs(rawTargetZoom - startZoom) <= maxFlightDelta
          ? rawTargetZoom
          : startZoom + Math.sign(rawTargetZoom - startZoom) * maxFlightDelta;

      targetCenter = clampCenterToKeepCoordVisible(
        targetCenter,
        targetZoom,
        ev.coordinates,
        viewportWidth,
        viewportHeight,
        22,
        0.40
      );

      const midBaseZoom = (startZoom + targetZoom) / 2;
      const flightRefZoom = Math.min(nonSeqZoom, midBaseZoom);
      const refDip = calculateProgressiveZoomDip(distToPrev, flightRefZoom, minZoom);
      const midLat = (startCenter[1] + targetCenter[1]) / 2;
      const viewportDip = computeViewportProportionalDip(
        distToPrev,
        midBaseZoom,
        midLat,
        viewportWidth,
        minZoom
      );
      const baseDesiredMidZoom = Math.max(
        minZoom,
        Math.min(flightRefZoom - refDip, midBaseZoom - viewportDip)
      );
      const desiredMidZoom = Math.max(
        minZoom,
        Math.min(midBaseZoom, baseDesiredMidZoom + safeFlightZoomOffset)
      );
      const rawDip = Math.max(0, midBaseZoom - desiredMidZoom);
      // Cap zoomDip so Zoom-First RAMP=0.44 + smootherstep slope stays < 3.70 lvls/s (< 0.19 per 50 ms)
      const maxSmoothDip = Math.max(
        0.05,
        (3.70 * flightDuration - 1.56 * Math.abs(targetZoom - startZoom)) / 3.41
      );
      const zoomDip = Math.min(rawDip, maxSmoothDip);

      keyframes.push({
        t: flightStart,
        center: startCenter,
        zoom: startZoom,
        pitch: 20,
        bearing: 0,
        flight: {
          duration: flightDuration,
          targetCenter,
          targetZoom,
          zoomDip,
          targetPitch: 22,
        },
      });

      keyframes.push({
        t: ev.t,
        center: targetCenter,
        zoom: targetZoom,
        pitch: ev.isHighlight ? 25 : 22,
        bearing: 0,
      });

      currentCenter = targetCenter;
      currentZoom = targetZoom;
      lastKeyframeTime = ev.t;
      hasReachedSeqBaseZoom =
        arrivesAtSequence && Math.abs(targetZoom - baseSeqZoom) < 0.05;
      prevWasHopOrFlight = true;
      recentPoints.length = 0;
      recentPoints.push({ coord: ev.coordinates, t: ev.t });
    } else {
      // Intra-locality handling: sequence reset on time break / area limit, or continuous gliding within active sequence
      const meta = seqMeta[i];
      const isSequence = meta.seqLength >= 2;
      const localHopKm = isSequence ? seqHopKm : LOCAL_HOP_CENTER_KM;
      const isSeqResetByTime = i > 0 && !meta.timeContinuousFromPrev;
      const isSeqResetByArea = i > 0 && meta.timeContinuousFromPrev && meta.seqIndex === 0;
      const timeDelta = prevEv ? Math.max(0.01, ev.t - prevEv.t) : 0.5;
      const nextSameSeqEv = i + 1 < events.length && seqMeta[i + 1].seqId === meta.seqId ? events[i + 1] : null;
      let shouldForceEmit = false;
      let skipNormalEmit = false;

      if (isSeqResetByTime) {
        if (prevEv && prevEv.t > lastKeyframeTime + 0.02) {
          keyframes.push({
            t: prevEv.t,
            center: [currentCenter[0], currentCenter[1]],
            zoom: currentZoom,
            pitch: 22,
            bearing: 0,
          });
          lastKeyframeTime = prevEv.t;
        }

        recentPoints.length = 0;
        recentPoints.push({ coord: ev.coordinates, t: ev.t });

        const openingCoords = collectSameSeqLookAhead(events, seqMeta, i, 3, 0.8);
        const desiredCenter = computeCenteredArrivalTarget(ev.coordinates, openingCoords);

        const targetResetZoom = isSequence
          ? computeLocalSpanComfortZoom(
              openingCoords,
              desiredCenter[1],
              viewportWidth,
              viewportHeight,
              minZoom,
              baseSeqZoom
            )
          : nonSeqZoom;

        currentZoom = stepZoomToward(
          currentZoom,
          targetResetZoom,
          SEQUENCE_TRANSITION_ZOOM_RATE,
          timeDelta
        );
        hasReachedSeqBaseZoom = isSequence && Math.abs(currentZoom - baseSeqZoom) < 0.05;

        currentCenter = clampCenterToKeepCoordVisible(
          desiredCenter,
          currentZoom,
          ev.coordinates,
          viewportWidth,
          viewportHeight,
          22,
          0.40
        );
        shouldForceEmit = true;
        prevWasHopOrFlight = false;
      } else if (isSeqResetByArea && distToPrev >= localHopKm) {
        if (prevEv && prevEv.t > lastKeyframeTime + 0.02) {
          keyframes.push({
            t: prevEv.t,
            center: [currentCenter[0], currentCenter[1]],
            zoom: currentZoom,
            pitch: 22,
            bearing: 0,
          });
          lastKeyframeTime = prevEv.t;
        }

        const startCenter: [number, number] = [currentCenter[0], currentCenter[1]];
        const startZoom = currentZoom;

        recentPoints.length = 0;
        recentPoints.push({ coord: ev.coordinates, t: ev.t });

        const openingCoords = collectSameSeqLookAhead(events, seqMeta, i, 3, 0.8);
        const desiredCenter = computeCenteredArrivalTarget(ev.coordinates, openingCoords);

        const targetResetZoom = isSequence
          ? computeLocalSpanComfortZoom(
              openingCoords,
              desiredCenter[1],
              viewportWidth,
              viewportHeight,
              minZoom,
              baseSeqZoom
            )
          : nonSeqZoom;

        const targetZoom = stepZoomToward(
          startZoom,
          targetResetZoom,
          SEQUENCE_TRANSITION_ZOOM_RATE,
          timeDelta
        );
        hasReachedSeqBaseZoom = isSequence && Math.abs(targetZoom - baseSeqZoom) < 0.05;

        const targetCenter = clampCenterToKeepCoordVisible(
          desiredCenter,
          targetZoom,
          ev.coordinates,
          viewportWidth,
          viewportHeight,
          22,
          0.40
        );

        const hopResult = emitLocalHopKeyframes(
          keyframes,
          prevEv,
          ev,
          distToPrev,
          startCenter,
          startZoom,
          targetCenter,
          targetZoom,
          prevWasHopOrFlight,
          lastKeyframeTime,
          viewportWidth,
          minZoom,
          safeFlightZoomOffset
        );
        lastKeyframeTime = hopResult.lastKeyframeTime;
        skipNormalEmit = hopResult.skipNormalEmit;
        currentZoom = targetZoom;
        currentCenter = targetCenter;
        shouldForceEmit = !skipNormalEmit;
        prevWasHopOrFlight = true;
      } else if (!isSeqResetByArea && distToPrev >= localHopKm) {
        // Local hop (>= localHopKm) within same sequence: emit departure keyframe, clear stale centroid, center over new drop
        if (prevEv && prevEv.t > lastKeyframeTime + 0.02) {
          keyframes.push({
            t: prevEv.t,
            center: [currentCenter[0], currentCenter[1]],
            zoom: currentZoom,
            pitch: 22,
            bearing: 0,
          });
          lastKeyframeTime = prevEv.t;
        }

        const startCenter: [number, number] = [currentCenter[0], currentCenter[1]];
        const startZoom = currentZoom;

        recentPoints.length = 0;
        recentPoints.push({ coord: ev.coordinates, t: ev.t });

        const desiredCenter: [number, number] =
          nextSameSeqEv && calculateDistanceKm(ev.coordinates, nextSameSeqEv.coordinates) < localHopKm
            ? [
                ev.coordinates[0] * 0.85 + nextSameSeqEv.coordinates[0] * 0.15,
                ev.coordinates[1] * 0.85 + nextSameSeqEv.coordinates[1] * 0.15,
              ]
            : [ev.coordinates[0], ev.coordinates[1]];

        const seqCeiling = isSequence ? ceilingSeqZoom : nonSeqZoom;
        const comfortZoom = computeLocalSpanComfortZoom(
          [ev.coordinates],
          desiredCenter[1],
          viewportWidth,
          viewportHeight,
          minZoom,
          seqCeiling
        );

        let targetZoom = startZoom;
        if (!isSequence) {
          targetZoom = stepZoomToward(
            startZoom,
            nonSeqZoom,
            SEQUENCE_TRANSITION_ZOOM_RATE,
            timeDelta
          );
          hasReachedSeqBaseZoom = false;
        } else if (distToPrev >= 1.8) {
          targetZoom = Math.max(
            minZoom,
            Math.min(
              comfortZoom,
              startZoom - Math.min(0.35, SEQUENCE_TRANSITION_ZOOM_RATE * timeDelta)
            )
          );
        } else {
          const nextZoom = advanceSequenceZoom(
            startZoom,
            comfortZoom,
            baseSeqZoom,
            hasReachedSeqBaseZoom,
            zoomInRate,
            timeDelta
          );
          targetZoom = nextZoom.zoom;
          hasReachedSeqBaseZoom = nextZoom.reachedBase;
        }

        const targetCenter = clampCenterToKeepCoordVisible(
          desiredCenter,
          targetZoom,
          ev.coordinates,
          viewportWidth,
          viewportHeight,
          22,
          0.40
        );

        const hopResult = emitLocalHopKeyframes(
          keyframes,
          prevEv,
          ev,
          distToPrev,
          startCenter,
          startZoom,
          targetCenter,
          targetZoom,
          prevWasHopOrFlight,
          lastKeyframeTime,
          viewportWidth,
          minZoom,
          safeFlightZoomOffset
        );
        lastKeyframeTime = hopResult.lastKeyframeTime;
        skipNormalEmit = hopResult.skipNormalEmit;
        currentZoom = targetZoom;
        currentCenter = targetCenter;
        shouldForceEmit = !skipNormalEmit;
        prevWasHopOrFlight = true;
      } else {
        recentPoints.push({ coord: ev.coordinates, t: ev.t });
        if (recentPoints.length > 6) {
          recentPoints.shift();
        }

        const { desiredCenter, localCoords } = computeGlidingTargetAndCoords(
          recentPoints,
          ev,
          nextSameSeqEv,
          localHopKm
        );

        const seqCeiling = !isSequence
          ? nonSeqZoom
          : isSeqResetByArea
            ? baseSeqZoom
            : ceilingSeqZoom;
        const comfortZoom = computeLocalSpanComfortZoom(
          localCoords,
          desiredCenter[1],
          viewportWidth,
          viewportHeight,
          minZoom,
          seqCeiling
        );

        if (!isSequence) {
          if (i > 0) {
            currentZoom = stepZoomToward(
              currentZoom,
              nonSeqZoom,
              SEQUENCE_TRANSITION_ZOOM_RATE,
              timeDelta
            );
          }
          hasReachedSeqBaseZoom = false;
        } else if (isSeqResetByArea) {
          const targetAreaZoom = Math.min(comfortZoom, baseSeqZoom);
          if (currentZoom > targetAreaZoom) {
            currentZoom = Math.max(targetAreaZoom, currentZoom - 0.6 * timeDelta);
          } else {
            currentZoom = stepZoomToward(
              currentZoom,
              targetAreaZoom,
              SEQUENCE_TRANSITION_ZOOM_RATE,
              timeDelta
            );
          }
          hasReachedSeqBaseZoom = Math.abs(currentZoom - baseSeqZoom) < 0.05;
        } else if (meta.seqIndex > 0) {
          const nextZoom = advanceSequenceZoom(
            currentZoom,
            comfortZoom,
            baseSeqZoom,
            hasReachedSeqBaseZoom,
            zoomInRate,
            timeDelta
          );
          currentZoom = nextZoom.zoom;
          hasReachedSeqBaseZoom = nextZoom.reachedBase;
        }

        currentCenter = clampCenterToKeepCoordVisible(
          desiredCenter,
          currentZoom,
          ev.coordinates,
          viewportWidth,
          viewportHeight,
          22,
          0.40
        );
        prevWasHopOrFlight = false;
      }

      const shouldEmit =
        !skipNormalEmit &&
        (shouldForceEmit ||
          ev.t - lastKeyframeTime >= 0.28 ||
          distToPrev >= localHopKm ||
          ev.isHighlight ||
          i === events.length - 1);

      if (shouldEmit && ev.t > lastKeyframeTime + 0.005) {
        keyframes.push({
          t: ev.t,
          center: [currentCenter[0], currentCenter[1]],
          zoom: currentZoom,
          pitch: ev.isHighlight ? 26 : 22,
          bearing: 0,
        });
        lastKeyframeTime = ev.t;
      }
    }
  }

  // Outro hold
  keyframes.push({
    t: Math.max(totalDuration + 0.5, lastKeyframeTime + 0.5),
    center: currentCenter,
    zoom: currentZoom,
    pitch: 20,
    bearing: 0,
  });

  return keyframes;
}

function clampMonotoneTangent(
  v1: number,
  v2: number,
  rawSlope: number,
  dt: number
): number {
  const secant = (v2 - v1) / dt;
  if (Math.abs(secant) < 1e-9) return 0;
  if (rawSlope * secant <= 0) return 0;
  const maxMag = 2.0 * Math.abs(secant);
  return Math.sign(rawSlope) * Math.min(Math.abs(rawSlope), maxMag);
}

// Interpolate camera parameters for any arbitrary time t
export function interpolateCamera(keyframes: CameraKeyframe[], t: number): CameraKeyframe {
  if (keyframes.length === 0) {
    return { t, center: [15.47, 49.81], zoom: 7, pitch: 0, bearing: 0 };
  }
  if (t <= keyframes[0].t) {
    return keyframes[0];
  }
  if (t >= keyframes[keyframes.length - 1].t) {
    return keyframes[keyframes.length - 1];
  }

  let idx = 0;
  while (idx < keyframes.length - 1 && keyframes[idx + 1].t <= t) {
    idx++;
  }

  const k1 = keyframes[idx];
  const k2 = keyframes[idx + 1];

  // 1. Arc Flight mode: Zoom-First, Cruise-High, Zoom-In
  if (k1.flight && k1.flight.duration > 0) {
    const rawU = (t - k1.t) / k1.flight.duration;
    const u = Math.max(0, Math.min(1, rawU));

    const smootherstep = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
    const smoothstep = (x: number) => x * x * (3 - 2 * x);

    const s = smootherstep(u);

    const PAN_LEAD = 0.10;
    const uPan = Math.max(0, Math.min(1, (u - PAN_LEAD) / (1 - 2 * PAN_LEAD)));
    const sPos = smootherstep(uPan);

    const startCenter = k1.center;
    const targetCenter = k1.flight.targetCenter;
    const lng = startCenter[0] + (targetCenter[0] - startCenter[0]) * sPos;
    const lat = startCenter[1] + (targetCenter[1] - startCenter[1]) * sPos;

    const RAMP = 0.44;
    const rise = u < RAMP ? smoothstep(u / RAMP) : 1;
    const fall = u > 1 - RAMP ? smoothstep((1 - u) / RAMP) : 1;
    const bell = rise * fall;

    const startZoom = k1.zoom;
    const targetZoom = k1.flight.targetZoom;
    const baseZoom = startZoom + (targetZoom - startZoom) * s;
    const zoom = Math.max(2.0, baseZoom - k1.flight.zoomDip * bell);

    const startPitch = k1.pitch;
    const targetPitch = k1.flight.targetPitch;
    const pitchDip = Math.min(10, k1.flight.zoomDip * 2.0);
    const pitch = Math.max(0, startPitch + (targetPitch - startPitch) * s - pitchDip * bell);

    return {
      t,
      center: [lng, lat],
      zoom,
      pitch,
      bearing: 0,
    };
  }

  // 2. Local Tracking mode: fluid C1 Catmull-Rom center + safe monotone zoom/pitch
  const h = k2.t - k1.t;
  if (h <= 0.0001) {
    return k1;
  }
  const u = (t - k1.t) / h;

  const centerTension = 0.72;
  let v1Lng = 0,
    v1Lat = 0,
    v1Zoom = 0,
    v1Pitch = 0;
  if (idx > 0 && !keyframes[idx - 1].flight && h >= 0.04) {
    const dtPrev = k2.t - keyframes[idx - 1].t;
    if (dtPrev > 0.04) {
      v1Lng = clampMonotoneTangent(
        k1.center[0],
        k2.center[0],
        ((k2.center[0] - keyframes[idx - 1].center[0]) / dtPrev) * centerTension,
        h
      );
      v1Lat = clampMonotoneTangent(
        k1.center[1],
        k2.center[1],
        ((k2.center[1] - keyframes[idx - 1].center[1]) / dtPrev) * centerTension,
        h
      );
      v1Zoom = clampMonotoneTangent(
        k1.zoom,
        k2.zoom,
        (k2.zoom - keyframes[idx - 1].zoom) / dtPrev,
        h
      );
      v1Pitch = clampMonotoneTangent(
        k1.pitch,
        k2.pitch,
        (k2.pitch - keyframes[idx - 1].pitch) / dtPrev,
        h
      );
    }
  }

  let v2Lng = 0,
    v2Lat = 0,
    v2Zoom = 0,
    v2Pitch = 0;
  if (idx + 2 < keyframes.length && !k2.flight && h >= 0.04) {
    const dtNext = keyframes[idx + 2].t - k1.t;
    if (dtNext > 0.04) {
      v2Lng = clampMonotoneTangent(
        k1.center[0],
        k2.center[0],
        ((keyframes[idx + 2].center[0] - k1.center[0]) / dtNext) * centerTension,
        h
      );
      v2Lat = clampMonotoneTangent(
        k1.center[1],
        k2.center[1],
        ((keyframes[idx + 2].center[1] - k1.center[1]) / dtNext) * centerTension,
        h
      );
      v2Zoom = clampMonotoneTangent(
        k1.zoom,
        k2.zoom,
        (keyframes[idx + 2].zoom - k1.zoom) / dtNext,
        h
      );
      v2Pitch = clampMonotoneTangent(
        k1.pitch,
        k2.pitch,
        (keyframes[idx + 2].pitch - k1.pitch) / dtNext,
        h
      );
    }
  }

  const h00 = (1 + 2 * u) * (1 - u) * (1 - u);
  const h10 = u * (1 - u) * (1 - u);
  const h01 = u * u * (3 - 2 * u);
  const h11 = u * u * (u - 1);

  const lng = h00 * k1.center[0] + h10 * h * v1Lng + h01 * k2.center[0] + h11 * h * v2Lng;
  const lat = h00 * k1.center[1] + h10 * h * v1Lat + h01 * k2.center[1] + h11 * h * v2Lat;
  const zoom = h00 * k1.zoom + h10 * h * v1Zoom + h01 * k2.zoom + h11 * h * v2Zoom;
  const pitch = h00 * k1.pitch + h10 * h * v1Pitch + h01 * k2.pitch + h11 * h * v2Pitch;

  return {
    t,
    center: [lng, lat],
    zoom,
    pitch,
    bearing: 0,
  };
}
