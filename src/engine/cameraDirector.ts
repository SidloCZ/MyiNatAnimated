import { CameraKeyframe, ObsEvent } from '../types/timeline';

export interface CameraDirectorConfig {
  minZoom?: number;
  maxZoom?: number;
  sequenceBaseZoom?: number; // Base zoom level on local sequences (default 14.6)
  zoomInRate?: number; // Gradual zoom-in rate in levels/s when staying over a sequence (default 0.22)
  arcFlyDistanceKm?: number; // Threshold distance for arc flights (default 12.0 km)
  viewportWidth?: number; // Map viewport width in CSS px (default 1280)
  viewportHeight?: number; // Map viewport height in CSS px (default 720)
  flightSpeedMultiplier?: number; // Speed multiplier for arc flights (default 1.0)
}

export interface WalkClusterInfo {
  isWalkCluster: boolean;
  count: number;
  spanKm: number;
  center: [number, number];
  recommendedZoom: number;
}

/**
 * Detects a sequence of consecutive observations within maxSpanKm (default 5 km).
 */
export function detectWalkCluster(
  events: ObsEvent[],
  startIndex = 0,
  maxSpanKm = 5.0,
  minCount = 8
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

export function calculateFlightDuration(distKm: number, speedMultiplier = 1.0): number {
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

  const safeMult = Math.max(0.25, speedMultiplier);
  const scaled = baseSec / safeMult;
  return Math.max(0.6, Math.round(scaled * 100) / 100);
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
    // Gentle dip for 6.5-40 km regional transfers so camera stays calm
    dip = 0.4 + 0.7 * ((distKm - 6.5) / 33.5);
  } else if (distKm <= 100) {
    dip = 1.1 + 1.3 * ((distKm - 40) / 60);
  } else if (distKm <= 200) {
    dip = 2.4 + 3.4 * ((distKm - 100) / 100);
  } else if (distKm <= 800) {
    dip = Math.max(5.8 + 1.2 * ((distKm - 200) / 600), midBaseZoom - 6.1);
  } else {
    dip = Math.max(
      7.0 + 1.2 * Math.min(1.0, Math.log10(distKm / 800)),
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
  const zx = Math.log2((safeW * safeRatio * 78.2715 * cosLat) / Math.max(0.07, spanWidthKm));
  const zy = Math.log2(
    (safeH * safeRatio * 78.2715 * cosLat * cosPitch) / Math.max(0.07, spanHeightKm)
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

export function generateCameraKeyframes(
  events: ObsEvent[],
  totalDuration: number,
  config: CameraDirectorConfig = {}
): CameraKeyframe[] {
  const {
    minZoom = 2.5,
    sequenceBaseZoom = 14.1,
    maxZoom = Math.min(16.8, sequenceBaseZoom + 1.15),
    zoomInRate = 0.12,
    arcFlyDistanceKm = 6.5,
    viewportWidth = 1280,
    viewportHeight = 720,
  } = config;

  if (events.length === 0) {
    return [
      { t: 0, center: [15.47, 49.81], zoom: 7, pitch: 0, bearing: 0 },
      { t: totalDuration, center: [15.47, 49.81], zoom: 7, pitch: 0, bearing: 0 },
    ];
  }

  const portraitOffset = computePortraitZoomOffset(viewportWidth, viewportHeight);
  const baseSeqZoom = Math.max(minZoom, sequenceBaseZoom + portraitOffset);
  const ceilingSeqZoom = Math.max(baseSeqZoom, Math.min(17.5, maxZoom + portraitOffset));

  const keyframes: CameraKeyframe[] = [];

  // Initial framing: scattered start point uses regional 10.5, sequence glides smoothly from start
  const startsWithJump =
    events.length > 1 &&
    calculateDistanceKm(events[0].coordinates, events[1].coordinates) >= arcFlyDistanceKm;

  let initialCenter: [number, number];
  let initialZoom: number;

  if (startsWithJump) {
    initialCenter = [events[0].coordinates[0], events[0].coordinates[1]];
    initialZoom = Math.max(minZoom, Math.min(baseSeqZoom, 10.5 + portraitOffset));
  } else {
    const openingCoords: [number, number][] = [events[0].coordinates];
    for (let j = 1; j < Math.min(events.length, 4); j++) {
      if (calculateDistanceKm(events[0].coordinates, events[j].coordinates) < 4.0) {
        openingCoords.push(events[j].coordinates);
      } else {
        break;
      }
    }

    if (openingCoords.length > 1 && calculateDistanceKm(events[0].coordinates, openingCoords[1]) < 2.0) {
      initialCenter = [
        events[0].coordinates[0] * 0.7 + openingCoords[1][0] * 0.3,
        events[0].coordinates[1] * 0.7 + openingCoords[1][1] * 0.3,
      ];
    } else {
      initialCenter = [events[0].coordinates[0], events[0].coordinates[1]];
    }

    const openingSpanZoom = computeLocalSpanComfortZoom(
      openingCoords,
      initialCenter[1],
      viewportWidth,
      viewportHeight,
      minZoom,
      baseSeqZoom
    );
    const walkInfo = detectWalkCluster(events, 0, 5.0, 8);
    initialZoom = walkInfo.isWalkCluster
      ? Math.min(openingSpanZoom, Math.max(minZoom, Math.min(baseSeqZoom, walkInfo.recommendedZoom + portraitOffset)))
      : openingSpanZoom;

    initialCenter = clampCenterToKeepCoordVisible(
      initialCenter,
      initialZoom,
      events[0].coordinates,
      viewportWidth,
      viewportHeight,
      20,
      0.72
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

  // Rolling trailing point buffer for continuous gliding centroid motion
  const recentPoints: { coord: [number, number]; t: number }[] = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const prevEv = i > 0 ? events[i - 1] : null;
    const distToPrev = prevEv ? calculateDistanceKm(prevEv.coordinates, ev.coordinates) : 0;

    if (prevEv && distToPrev >= arcFlyDistanceKm) {
      // Long-distance transition (>= 12 km): continuous arc flight landing directly at ev.t
      const flightDuration = Math.max(0.5, ev.t - prevEv.t);
      const flightStart = Math.max(lastKeyframeTime + 0.01, ev.t - flightDuration);

      const startCenter: [number, number] = [currentCenter[0], currentCenter[1]];
      const startZoom = currentZoom;

      // Blend target slightly toward immediate next point if in same locality (< 2 km)
      let targetCenter: [number, number] = [ev.coordinates[0], ev.coordinates[1]];
      const arrivalCoords: [number, number][] = [ev.coordinates];
      for (let j = i + 1; j < Math.min(events.length, i + 4); j++) {
        if (calculateDistanceKm(ev.coordinates, events[j].coordinates) < 3.5) {
          arrivalCoords.push(events[j].coordinates);
        } else {
          break;
        }
      }
      if (arrivalCoords.length > 1 && calculateDistanceKm(ev.coordinates, arrivalCoords[1]) < 1.8) {
        targetCenter = [
          ev.coordinates[0] * 0.78 + arrivalCoords[1][0] * 0.22,
          ev.coordinates[1] * 0.78 + arrivalCoords[1][1] * 0.22,
        ];
      }

      // Arrive at a relaxed base zoom so subsequent points in the area gradually zoom in!
      const arrivalComfort = computeLocalSpanComfortZoom(
        arrivalCoords,
        targetCenter[1],
        viewportWidth,
        viewportHeight,
        minZoom,
        Math.max(minZoom, baseSeqZoom - 0.3)
      );
      const targetZoom = arrivalCoords.length === 1
        ? Math.max(minZoom, Math.min(baseSeqZoom - 0.5, 13.4 + portraitOffset))
        : arrivalComfort;

      targetCenter = clampCenterToKeepCoordVisible(
        targetCenter,
        targetZoom,
        ev.coordinates,
        viewportWidth,
        viewportHeight,
        22,
        0.72
      );

      const midBaseZoom = (startZoom + targetZoom) / 2;
      const rawDip = calculateProgressiveZoomDip(distToPrev, midBaseZoom, minZoom);
      // Cap zoomDip so max 50 ms frame step stays strictly < 0.19 zoom levels
      const maxSmoothDip = Math.max(
        0.2,
        (3.75 * flightDuration - 0.85 * Math.abs(targetZoom - startZoom)) / 3.08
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
      recentPoints.length = 0;
      recentPoints.push({ coord: ev.coordinates, t: ev.t });
    } else {
      // Intra-sequence tracking: continuous gliding weighted centroid + gradual zoom-in

      // If starting an intra-city pan (>= 1.5 km), ensure a departure keyframe at prevEv.t
      if (prevEv && distToPrev >= 1.5 && prevEv.t > lastKeyframeTime + 0.02) {
        keyframes.push({
          t: prevEv.t,
          center: [currentCenter[0], currentCenter[1]],
          zoom: currentZoom,
          pitch: 22,
          bearing: 0,
        });
        lastKeyframeTime = prevEv.t;
      }

      // Reset older points if shifting > 2.0 km to another neighborhood in the same city
      if (distToPrev > 2.0) {
        recentPoints.length = 0;
      }
      recentPoints.push({ coord: ev.coordinates, t: ev.t });
      if (recentPoints.length > 6) {
        recentPoints.shift();
      }

      const timeDelta = prevEv ? Math.max(0.01, ev.t - prevEv.t) : 0.5;

      // Exponentially weighted trailing centroid + subtle look-ahead toward next point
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

      const nextEv = i + 1 < events.length ? events[i + 1] : null;
      if (nextEv && calculateDistanceKm(ev.coordinates, nextEv.coordinates) < 2.5) {
        const lookAheadWeight = 0.25;
        sumLng += nextEv.coordinates[0] * lookAheadWeight;
        sumLat += nextEv.coordinates[1] * lookAheadWeight;
        weightSum += lookAheadWeight;
      }

      const desiredCenter: [number, number] = [sumLng / weightSum, sumLat / weightSum];

      // Compute local comfort zoom over current + immediate recent points within 2.0 km
      const localCoords: [number, number][] = [ev.coordinates];
      for (let p = Math.max(0, recentPoints.length - 3); p < recentPoints.length - 1; p++) {
        if (calculateDistanceKm(recentPoints[p].coord, ev.coordinates) < 2.0) {
          localCoords.push(recentPoints[p].coord);
        }
      }
      const comfortZoom = computeLocalSpanComfortZoom(
        localCoords,
        desiredCenter[1],
        viewportWidth,
        viewportHeight,
        minZoom,
        ceilingSeqZoom
      );

      if (distToPrev >= 1.8) {
        // Gentle, slight dip during a multi-km intra-city pan without breaking glide
        currentZoom = Math.max(minZoom, Math.min(comfortZoom, currentZoom - 0.35));
      } else if (comfortZoom >= currentZoom) {
        // Gradual zoom-in while staying over a tight sequence!
        currentZoom = Math.min(comfortZoom, currentZoom + zoomInRate * timeDelta);
      } else {
        // Calm, gradual zoom-out when points spread across a wider path
        currentZoom = Math.max(comfortZoom, currentZoom - 1.15 * timeDelta);
      }

      currentCenter = clampCenterToKeepCoordVisible(
        desiredCenter,
        currentZoom,
        ev.coordinates,
        viewportWidth,
        viewportHeight,
        22,
        0.74
      );

      const shouldEmit =
        ev.t - lastKeyframeTime >= 0.28 ||
        distToPrev >= 1.5 ||
        ev.isHighlight ||
        i === events.length - 1;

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

  // 1. Arc Flight mode: closed-form smootherstep + parabolic bell-curve
  if (k1.flight && k1.flight.duration > 0) {
    const rawU = (t - k1.t) / k1.flight.duration;
    const u = Math.max(0, Math.min(1, rawU));

    const s = u * u * u * (u * (u * 6 - 15) + 10);

    const startCenter = k1.center;
    const targetCenter = k1.flight.targetCenter;
    const lng = startCenter[0] + (targetCenter[0] - startCenter[0]) * s;
    const lat = startCenter[1] + (targetCenter[1] - startCenter[1]) * s;

    const bell = Math.pow(4 * u * (1 - u), 2);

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
      v1Lng = ((k2.center[0] - keyframes[idx - 1].center[0]) / dtPrev) * centerTension;
      v1Lat = ((k2.center[1] - keyframes[idx - 1].center[1]) / dtPrev) * centerTension;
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
      v2Lng = ((keyframes[idx + 2].center[0] - k1.center[0]) / dtNext) * centerTension;
      v2Lat = ((keyframes[idx + 2].center[1] - k1.center[1]) / dtNext) * centerTension;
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
