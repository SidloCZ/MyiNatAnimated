import { ObsEvent } from '../types/timeline';

export interface HitTestResult {
  event: ObsEvent;
  distancePx: number;
}

const NEAR_TIE_EPSILON_PX = 2;

/**
 * Finds the best matching dropped observation (ev.t <= currentTime) near a screen click point.
 * Picks the closest candidate within `hitRadiusPx`, breaking near-ties (<= 2 px from closest)
 * in favor of highlight events, then later `ev.t`, then smaller exact distance.
 */
export function findObservationAtPoint(
  events: ObsEvent[],
  currentTime: number,
  clickX: number,
  clickY: number,
  project: (coord: [number, number]) => { x: number; y: number },
  hitRadiusPx = 14
): HitTestResult | null {
  if (
    !Number.isFinite(currentTime) ||
    !Number.isFinite(clickX) ||
    !Number.isFinite(clickY) ||
    !Number.isFinite(hitRadiusPx) ||
    hitRadiusPx < 0 ||
    events.length === 0
  ) {
    return null;
  }

  const candidates: HitTestResult[] = [];
  let minDistancePx = Infinity;

  for (const ev of events) {
    if (!Number.isFinite(ev.t) || ev.t > currentTime) continue;

    const pt = project(ev.coordinates);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;

    const distancePx = Math.hypot(pt.x - clickX, pt.y - clickY);
    if (!Number.isFinite(distancePx) || distancePx > hitRadiusPx) continue;

    candidates.push({ event: ev, distancePx });
    if (distancePx < minDistancePx) {
      minDistancePx = distancePx;
    }
  }

  if (candidates.length === 0) return null;

  let best: HitTestResult | null = null;
  for (const candidate of candidates) {
    if (candidate.distancePx > minDistancePx + NEAR_TIE_EPSILON_PX) continue;
    if (!best) {
      best = candidate;
      continue;
    }
    if (candidate.event.isHighlight !== best.event.isHighlight) {
      if (candidate.event.isHighlight) {
        best = candidate;
      }
      continue;
    }
    if (candidate.event.t !== best.event.t) {
      if (candidate.event.t > best.event.t) {
        best = candidate;
      }
      continue;
    }
    if (candidate.distancePx < best.distancePx) {
      best = candidate;
    }
  }

  return best;
}
