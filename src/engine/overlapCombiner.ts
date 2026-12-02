import { InatObservation } from '../types/inat';
import { calculateDistanceKm, computePortraitZoomOffset } from './cameraDirector';

export interface CombinedObservationGroup {
  representative: InatObservation;
  allObservations: InatObservation[];
  combinedCount: number;
  combinedObsIds: number[];
}

export interface OverlapCombineOptions {
  sequenceBaseZoom: number;
  viewportWidth?: number;
  viewportHeight?: number;
  selectedHighlightIds?: Set<number>;
  overlapRadiusPx?: number; // default 18 px
}

const DEFAULT_FALLBACK_COORDS: [number, number] = [15.47, 49.81];

/**
 * Computes the spatial distance threshold in kilometers corresponding to
 * `overlapRadiusPx` pixels at the given MapLibre zoom level and latitude.
 * Uses MapLibre 512px tile ground resolution at zoom 0 on equator (~78.2715 km/px).
 */
export function computeOverlapThresholdKm(
  effectiveZoom: number,
  latitudeDeg: number,
  overlapRadiusPx = 18
): number {
  const latRad = (latitudeDeg * Math.PI) / 180;
  const kmPerPx = (78.2715 * Math.max(0.15, Math.cos(latRad))) / Math.pow(2, effectiveZoom);
  return Math.max(0, overlapRadiusPx) * kmPerPx;
}

/**
 * Combines spatially overlapping observations at the current effective zoom level.
 * Preserves all user-selected highlights: highlights are never skipped, and when an
 * incoming highlight overlaps a non-highlight group, the highlight promotes to
 * `group.representative`. If an incoming highlight overlaps an already-highlight group,
 * it is emitted as its own group so no highlight is ever dropped.
 */
export function combineOverlappingObservations(
  sortedObservations: InatObservation[],
  options: OverlapCombineOptions
): CombinedObservationGroup[] {
  const {
    sequenceBaseZoom,
    viewportWidth = 1280,
    viewportHeight = 720,
    selectedHighlightIds = new Set<number>(),
    overlapRadiusPx = 18,
  } = options;

  if (sortedObservations.length === 0) {
    return [];
  }

  const portraitOffset = computePortraitZoomOffset(viewportWidth, viewportHeight);
  const effectiveZoom = sequenceBaseZoom + portraitOffset;

  const groups: CombinedObservationGroup[] = [];

  for (const obs of sortedObservations) {
    const coords = obs.geojson?.coordinates;
    const isHighlight = selectedHighlightIds.has(obs.id);

    if (!coords || coords.length < 2) {
      groups.push({
        representative: obs,
        allObservations: [obs],
        combinedCount: 1,
        combinedObsIds: [obs.id],
      });
      continue;
    }

    let matchedGroup: CombinedObservationGroup | null = null;
    let matchedDistance = Infinity;

    for (const group of groups) {
      const repCoords = group.representative.geojson?.coordinates || DEFAULT_FALLBACK_COORDS;
      if (!group.representative.geojson?.coordinates) continue;

      const repIsHighlight = selectedHighlightIds.has(group.representative.id);
      // Never merge two distinct selected highlights into one group
      if (isHighlight && repIsHighlight) {
        continue;
      }

      const thresholdKm = computeOverlapThresholdKm(effectiveZoom, repCoords[1], overlapRadiusPx);
      const distKm = calculateDistanceKm(repCoords, coords);

      if (distKm <= thresholdKm && distKm < matchedDistance) {
        matchedGroup = group;
        matchedDistance = distKm;
      }
    }

    if (matchedGroup) {
      matchedGroup.allObservations.push(obs);
      matchedGroup.combinedObsIds.push(obs.id);
      matchedGroup.combinedCount += 1;

      if (isHighlight && !selectedHighlightIds.has(matchedGroup.representative.id)) {
        matchedGroup.representative = obs;
      }
    } else {
      groups.push({
        representative: obs,
        allObservations: [obs],
        combinedCount: 1,
        combinedObsIds: [obs.id],
      });
    }
  }

  return groups;
}
