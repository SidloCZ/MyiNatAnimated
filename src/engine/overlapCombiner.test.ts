import { describe, it, expect } from 'vitest';
import {
  computeOverlapThresholdKm,
  combineOverlappingObservations,
} from './overlapCombiner';
import { InatObservation } from '../types/inat';

function makeObs(
  id: number,
  lng: number,
  lat: number,
  observedOn = '2026-06-01',
  taxonName = 'Formica rufa'
): InatObservation {
  return {
    id,
    uuid: `uuid-${id}`,
    observed_on: observedOn,
    time_observed_at: `${observedOn}T10:00:00Z`,
    created_at: `${observedOn}T12:00:00Z`,
    geojson: { type: 'Point', coordinates: [lng, lat] },
    faves_count: 0,
    comments_count: 0,
    identifications_count: 1,
    quality_grade: 'research',
    photos: [],
    taxon: {
      id: 100 + id,
      name: taxonName,
      rank: 'species',
      iconic_taxon_name: 'Insecta',
    },
  };
}

describe('overlapCombiner', () => {
  it('computes smaller overlap threshold at higher zoom levels and higher latitudes', () => {
    const lowZoom = computeOverlapThresholdKm(10, 50, 18);
    const highZoom = computeOverlapThresholdKm(16, 50, 18);
    expect(lowZoom).toBeGreaterThan(highZoom * 60);

    const equator = computeOverlapThresholdKm(14, 0, 18);
    const north = computeOverlapThresholdKm(14, 60, 18);
    expect(north).toBeCloseTo(equator * 0.5, 4);
  });

  it('combines spatially overlapping non-highlight points and keeps distant points separate', () => {
    // At zoom 14.1, lat 50: threshold ~ 0.052 km (~52 meters)
    const obs1 = makeObs(1, 14.40000, 50.08000);
    const obs2 = makeObs(2, 14.40010, 50.08005); // ~9 meters away -> combines
    const obs3 = makeObs(3, 14.40015, 50.08008); // ~14 meters away -> combines
    const obsFar = makeObs(4, 14.41000, 50.08000); // ~714 meters away -> separate

    const groups = combineOverlappingObservations([obs1, obs2, obs3, obsFar], {
      sequenceBaseZoom: 14.1,
    });

    expect(groups).toHaveLength(2);
    expect(groups[0].representative.id).toBe(1);
    expect(groups[0].combinedCount).toBe(3);
    expect(groups[0].combinedObsIds).toEqual([1, 2, 3]);
    expect(groups[0].allObservations).toHaveLength(3);

    expect(groups[1].representative.id).toBe(4);
    expect(groups[1].combinedCount).toBe(1);
    expect(groups[1].combinedObsIds).toEqual([4]);
  });

  it('promotes a selected highlight to group representative when overlapping a non-highlight group', () => {
    const obs1 = makeObs(10, 14.40000, 50.08000);
    const obs2Highlight = makeObs(20, 14.40005, 50.08002, '2026-06-02', 'Camponotus ligniperda');
    const obs3 = makeObs(30, 14.40008, 50.08003);

    const groups = combineOverlappingObservations([obs1, obs2Highlight, obs3], {
      sequenceBaseZoom: 14.1,
      selectedHighlightIds: new Set([20]),
    });

    expect(groups).toHaveLength(1);
    expect(groups[0].representative.id).toBe(20);
    expect(groups[0].representative.taxon?.name).toBe('Camponotus ligniperda');
    expect(groups[0].combinedCount).toBe(3);
    expect(groups[0].combinedObsIds).toEqual([10, 20, 30]);
  });

  it('never skips a second selected highlight overlapping an existing highlight group', () => {
    const hl1 = makeObs(101, 14.40000, 50.08000);
    const hl2 = makeObs(102, 14.40002, 50.08001);
    const regular = makeObs(103, 14.40003, 50.08001);

    const groups = combineOverlappingObservations([hl1, hl2, regular], {
      sequenceBaseZoom: 14.1,
      selectedHighlightIds: new Set([101, 102]),
    });

    expect(groups).toHaveLength(2);
    const repIds = groups.map((g) => g.representative.id);
    expect(repIds).toContain(101);
    expect(repIds).toContain(102);
    expect(groups.reduce((sum, g) => sum + g.combinedCount, 0)).toBe(3);
  });
});
