import { describe, it, expect } from 'vitest';
import { InatObservation } from '../types/inat';
import {
  sortObservationsForTimeline,
  getObservationIsoDate,
  computeDatasetDateBounds,
  sliceFromDateRange,
  sliceFromTrimRatios,
  trimRatiosFromSlice,
  dateRangeFromSlice,
} from './timelineSlice';

function makeObs(
  id: number,
  observedOn: string,
  createdAt = '2024-10-01T12:00:00Z',
  timeObservedAt?: string
): InatObservation {
  return {
    id,
    uuid: `uuid-${id}`,
    observed_on: observedOn,
    time_observed_at: timeObservedAt,
    created_at: createdAt,
    geojson: { type: 'Point', coordinates: [15.0 + id * 0.01, 50.0] },
    faves_count: 0,
    comments_count: 0,
    identifications_count: 1,
    quality_grade: 'research',
    photos: [],
  };
}

describe('timelineSlice helpers', () => {
  const sampleObs: InatObservation[] = [
    makeObs(1, '2024-05-01', '2024-06-05T10:00:00Z'),
    makeObs(2, '2024-05-05', '2024-06-01T10:00:00Z'),
    makeObs(3, '2024-05-05', '2024-06-02T10:00:00Z'),
    makeObs(4, '2024-05-10', '2024-06-03T10:00:00Z'),
    makeObs(5, '2024-05-20', '2024-06-04T10:00:00Z'),
  ];

  it('extracts ISO date accurately for observed and created sequence types', () => {
    const obs = makeObs(10, '2024-05-03', '2024-07-15T23:30:00Z', '2024-05-03T22:45:00+02:00');
    expect(getObservationIsoDate(obs, 'observed')).toBe('2024-05-03');
    expect(getObservationIsoDate(obs, 'created')).toBe('2024-07-15');
  });

  it('computes dataset min/max bounds, availableDates, and countsByDate', () => {
    const bounds = computeDatasetDateBounds(sampleObs, 'observed');
    expect(bounds.minDate).toBe('2024-05-01');
    expect(bounds.maxDate).toBe('2024-05-20');
    expect(Array.from(bounds.availableDates)).toEqual([
      '2024-05-01',
      '2024-05-05',
      '2024-05-10',
      '2024-05-20',
    ]);
    expect(bounds.countsByDate.get('2024-05-05')).toBe(2);
    expect(bounds.countsByDate.get('2024-05-10')).toBe(1);

    const emptyBounds = computeDatasetDateBounds([], 'observed');
    expect(emptyBounds.minDate).toBe('');
    expect(emptyBounds.maxDate).toBe('');
    expect(emptyBounds.availableDates.size).toBe(0);
    expect(emptyBounds.countsByDate.size).toBe(0);
  });

  it('resolves sliceFromDateRange to null when covering full dataset or invalid/empty, and exact/nearest bounds otherwise', () => {
    // Full dataset range -> null
    expect(sliceFromDateRange(sampleObs, '2024-05-01', '2024-05-20', 'observed')).toBeNull();
    expect(sliceFromDateRange(sampleObs, '2024-01-01', '2024-12-31', 'observed')).toBeNull();
    expect(sliceFromDateRange(sampleObs, '', '', 'observed')).toBeNull();

    // Invalid or inverted range -> null
    expect(sliceFromDateRange(sampleObs, '2024-05-15', '2024-05-05', 'observed')).toBeNull();
    expect(sliceFromDateRange(sampleObs, 'not-a-date', '2024-05-10', 'observed')).toBeNull();

    // Empty window with no observations -> null
    expect(sliceFromDateRange(sampleObs, '2024-05-02', '2024-05-04', 'observed')).toBeNull();

    // Subset matching exact day (with multiple obs)
    expect(sliceFromDateRange(sampleObs, '2024-05-05', '2024-05-05', 'observed')).toEqual({
      startIndex: 1,
      endIndex: 2,
    });

    // Nearest inclusive bounds inside requested window
    expect(sliceFromDateRange(sampleObs, '2024-05-02', '2024-05-15', 'observed')).toEqual({
      startIndex: 1,
      endIndex: 3,
    });

    // Open-ended upper or lower bound
    expect(sliceFromDateRange(sampleObs, '2024-05-10', '', 'observed')).toEqual({
      startIndex: 3,
      endIndex: 4,
    });
  });

  it('maps between trim ratios and slice indices symmetrically and enforces at least 1 observation', () => {
    const slice = sliceFromTrimRatios(sampleObs, 0.25, 0.75);
    expect(slice).toEqual({ startIndex: 1, endIndex: 3 });

    const ratios = trimRatiosFromSlice(sampleObs.length, slice);
    expect(ratios.startRatio).toBeCloseTo(0.25, 5);
    expect(ratios.endRatio).toBeCloseTo(0.75, 5);

    // Inverted or equal ratios still guarantee startIndex <= endIndex (>= 1 obs)
    const single = sliceFromTrimRatios(sampleObs, 0.5, 0.5);
    expect(single.startIndex).toBeLessThanOrEqual(single.endIndex);
    expect(single).toEqual({ startIndex: 2, endIndex: 2 });

    const inverted = sliceFromTrimRatios(sampleObs, 0.75, 0.25);
    expect(inverted).toEqual({ startIndex: 1, endIndex: 3 });

    // Single-observation dataset
    expect(sliceFromTrimRatios([sampleObs[0]], 0.2, 0.8)).toEqual({
      startIndex: 0,
      endIndex: 0,
    });
    expect(trimRatiosFromSlice(1, { startIndex: 0, endIndex: 0 })).toEqual({
      startRatio: 0,
      endRatio: 1,
    });
    expect(trimRatiosFromSlice(sampleObs.length, null)).toEqual({
      startRatio: 0,
      endRatio: 1,
    });
  });

  it('extracts inclusive date bounds from slice and sorts chronologically by sequenceType', () => {
    const sortedByCreated = sortObservationsForTimeline(sampleObs, 'created');
    expect(sortedByCreated.map((o) => o.id)).toEqual([2, 3, 4, 5, 1]);

    expect(dateRangeFromSlice(sampleObs, { startIndex: 1, endIndex: 3 }, 'observed')).toEqual({
      from: '2024-05-05',
      to: '2024-05-10',
    });

    expect(dateRangeFromSlice(sortedByCreated, { startIndex: 0, endIndex: 2 }, 'created')).toEqual({
      from: '2024-06-01',
      to: '2024-06-03',
    });

    expect(dateRangeFromSlice(sampleObs, null, 'observed')).toEqual({
      from: '2024-05-01',
      to: '2024-05-20',
    });
  });
});
