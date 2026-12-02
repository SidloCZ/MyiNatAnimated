import { InatObservation } from '../types/inat';
import { TimelineSliceRange } from '../types/timeline';

const ISO_DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Sorts observations chronologically using the exact same timestamp ordering
 * rules as `timelineBuilder.ts`.
 */
export function sortObservationsForTimeline(
  observations: InatObservation[],
  sequenceType: 'observed' | 'created' = 'observed'
): InatObservation[] {
  return [...observations]
    .map((obs) => {
      let rawTime = obs.time_observed_at || obs.observed_on || obs.created_at;
      if (sequenceType === 'created') {
        rawTime = obs.created_at || rawTime;
      }
      const timeMs = new Date(rawTime).getTime() || 0;
      return { obs, timeMs };
    })
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((item) => item.obs);
}

/**
 * Extracts canonical `YYYY-MM-DD` ISO date string from an observation for
 * `'observed'` or `'created'` sequencing.
 */
export function getObservationIsoDate(
  obs: InatObservation,
  sequenceType: 'observed' | 'created' = 'observed'
): string {
  const candidates =
    sequenceType === 'created'
      ? [obs.created_at, obs.observed_on, obs.time_observed_at]
      : [obs.observed_on, obs.time_observed_at, obs.created_at];

  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const prefixMatch = raw.trim().match(ISO_DATE_PREFIX_RE);
    if (prefixMatch && isValidIsoDate(prefixMatch[1])) {
      return prefixMatch[1];
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }

  return '';
}

export interface DatasetDateBounds {
  minDate: string;
  maxDate: string;
  availableDates: Set<string>;
  countsByDate: Map<string, number>;
}

/**
 * Computes dataset min/max ISO dates, set of active dates, and per-day observation counts.
 */
export function computeDatasetDateBounds(
  sortedObs: InatObservation[],
  sequenceType: 'observed' | 'created' = 'observed'
): DatasetDateBounds {
  let minDate = '';
  let maxDate = '';
  const availableDates = new Set<string>();
  const countsByDate = new Map<string, number>();

  for (const obs of sortedObs) {
    const iso = getObservationIsoDate(obs, sequenceType);
    if (!iso) continue;

    availableDates.add(iso);
    countsByDate.set(iso, (countsByDate.get(iso) || 0) + 1);

    if (!minDate || iso < minDate) minDate = iso;
    if (!maxDate || iso > maxDate) maxDate = iso;
  }

  return {
    minDate,
    maxDate,
    availableDates,
    countsByDate,
  };
}

/**
 * Resolves inclusive slice indices `[startIndex, endIndex]` in `sortedObs` for `[fromIso, toIso]`.
 * Returns `null` if the range is invalid/empty or covers the entire dataset.
 */
export function sliceFromDateRange(
  sortedObs: InatObservation[],
  fromIso: string,
  toIso: string,
  sequenceType: 'observed' | 'created' = 'observed'
): TimelineSliceRange | null {
  if (sortedObs.length === 0) return null;

  const trimmedFrom = fromIso.trim();
  const trimmedTo = toIso.trim();
  if (!trimmedFrom && !trimmedTo) return null;

  if (trimmedFrom && !isValidIsoDate(trimmedFrom)) return null;
  if (trimmedTo && !isValidIsoDate(trimmedTo)) return null;
  if (trimmedFrom && trimmedTo && trimmedFrom > trimmedTo) return null;

  let startIndex = -1;
  let endIndex = -1;

  for (let i = 0; i < sortedObs.length; i++) {
    const iso = getObservationIsoDate(sortedObs[i], sequenceType);
    if (!iso) continue;
    if (trimmedFrom && iso < trimmedFrom) continue;
    if (trimmedTo && iso > trimmedTo) continue;

    if (startIndex === -1) startIndex = i;
    endIndex = i;
  }

  if (startIndex === -1 || endIndex === -1) return null;
  if (startIndex === 0 && endIndex === sortedObs.length - 1) return null;

  return { startIndex, endIndex };
}

/**
 * Converts normalized scrubber trim ratios `[startRatio, endRatio]` (`0..1`) into
 * inclusive slice indices, always enforcing `startIndex <= endIndex` (>= 1 observation).
 */
export function sliceFromTrimRatios(
  sortedObs: InatObservation[],
  startRatio: number,
  endRatio: number
): TimelineSliceRange {
  const n = sortedObs.length;
  if (n <= 1) {
    return { startIndex: 0, endIndex: 0 };
  }

  const maxIdx = n - 1;
  let rStart = Number.isFinite(startRatio) ? Math.max(0, Math.min(1, startRatio)) : 0;
  let rEnd = Number.isFinite(endRatio) ? Math.max(0, Math.min(1, endRatio)) : 1;

  if (rStart > rEnd) {
    const tmp = rStart;
    rStart = rEnd;
    rEnd = tmp;
  }

  let startIndex = Math.round(rStart * maxIdx);
  let endIndex = Math.round(rEnd * maxIdx);

  startIndex = Math.max(0, Math.min(maxIdx, startIndex));
  endIndex = Math.max(0, Math.min(maxIdx, endIndex));

  if (startIndex > endIndex) {
    endIndex = startIndex;
  }

  return { startIndex, endIndex };
}

/**
 * Converts an active slice range back into `[startRatio, endRatio]` (`0..1`).
 */
export function trimRatiosFromSlice(
  totalCount: number,
  slice: TimelineSliceRange | null
): { startRatio: number; endRatio: number } {
  if (!slice || totalCount <= 1) {
    return { startRatio: 0, endRatio: 1 };
  }

  const maxIdx = totalCount - 1;
  const startIndex = Math.max(0, Math.min(maxIdx, slice.startIndex));
  const endIndex = Math.max(startIndex, Math.min(maxIdx, slice.endIndex));

  return {
    startRatio: startIndex / maxIdx,
    endRatio: endIndex / maxIdx,
  };
}

/**
 * Extracts the inclusive `{ from, to }` ISO date bounds for a slice (or full dataset when `slice` is null).
 */
export function dateRangeFromSlice(
  sortedObs: InatObservation[],
  slice: TimelineSliceRange | null,
  sequenceType: 'observed' | 'created' = 'observed'
): { from: string; to: string } {
  if (sortedObs.length === 0) {
    return { from: '', to: '' };
  }

  const maxIdx = sortedObs.length - 1;
  const start = slice ? Math.max(0, Math.min(maxIdx, slice.startIndex)) : 0;
  const end = slice ? Math.max(start, Math.min(maxIdx, slice.endIndex)) : maxIdx;

  let from = '';
  for (let i = start; i <= end; i++) {
    const iso = getObservationIsoDate(sortedObs[i], sequenceType);
    if (iso) {
      from = iso;
      break;
    }
  }

  let to = '';
  for (let i = end; i >= start; i--) {
    const iso = getObservationIsoDate(sortedObs[i], sequenceType);
    if (iso) {
      to = iso;
      break;
    }
  }

  return { from, to };
}
