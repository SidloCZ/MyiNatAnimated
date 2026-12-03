import { describe, it, expect } from 'vitest';
import { buildTimeline, getPlaybackStatsAtTime, formatCzechDate } from './timelineBuilder';
import { InatObservation } from '../types/inat';

describe('timelineBuilder', () => {
  const createMockObs = (id: number, observedOn: string, createdAt: string, taxonName = 'Formica rufa'): InatObservation => ({
    id,
    uuid: `uuid-${id}`,
    observed_on: observedOn,
    time_observed_at: `${observedOn}T10:00:00Z`,
    created_at: `${createdAt}T12:00:00Z`,
    geojson: { type: 'Point', coordinates: [14.4 + id * 0.01, 50.0 + id * 0.01] },
    faves_count: 0,
    comments_count: 0,
    identifications_count: 1,
    quality_grade: 'casual',
    photos: [],
    taxon: {
      id: 100,
      name: taxonName,
      rank: 'species',
      iconic_taxon_name: 'Insecta',
    },
  });

  it('respects sequenceType for observed date vs created date', () => {
    // obs1: observed late (May 20), created early (May 1)
    const obs1 = createMockObs(1, '2024-05-20', '2024-05-01');
    // obs2: observed early (May 10), created late (May 15)
    const obs2 = createMockObs(2, '2024-05-10', '2024-05-15');

    // 1. Observed order: obs2 comes first
    const tlObserved = buildTimeline([obs1, obs2], { sequenceType: 'observed' });
    expect(tlObserved.events[0].id).toBe(2);
    expect(tlObserved.events[1].id).toBe(1);

    // 2. Created order: obs1 comes first
    const tlCreated = buildTimeline([obs1, obs2], { sequenceType: 'created' });
    expect(tlCreated.events[0].id).toBe(1);
    expect(tlCreated.events[1].id).toBe(2);
  });

  it('throttles flying SVG icons when identical taxa repeat in short sequence', () => {
    const list: InatObservation[] = [];
    for (let i = 1; i <= 6; i++) {
      list.push(createMockObs(i, `2024-05-0${i}`, `2024-05-0${i}`, 'Formica rufa'));
    }

    const tl = buildTimeline(list, { targetDurationSeconds: 15 });
    // Point 1 should fly (first sighting)
    expect(tl.events[0].shouldFlyIcon).toBe(true);

    // Points 2, 3, 4 of identical taxon should be throttled
    expect(tl.events[1].shouldFlyIcon).toBe(false);
    expect(tl.events[2].shouldFlyIcon).toBe(false);
    expect(tl.events[3].shouldFlyIcon).toBe(false);

    // Point 5 or 6 (5th sighting of identical taxon) should fly
    const flyingCount = tl.events.filter(e => e.shouldFlyIcon).length;
    // Out of 6 consecutive identical points, at most 2 should fly (reduction by ~67%)
    expect(flyingCount).toBeLessThanOrEqual(2);
  });

  it('filters isolated distant observations when filterIsolated is enabled', () => {
    // 5 in Prague
    const list: InatObservation[] = [];
    for (let i = 1; i <= 5; i++) {
      list.push(createMockObs(i, `2024-05-0${i}`, `2024-05-0${i}`));
    }
    // 1 isolated in Paris (~880 km away)
    const parisObs: InatObservation = {
      ...createMockObs(99, '2024-05-06', '2024-05-06'),
      geojson: { type: 'Point', coordinates: [2.35, 48.85] },
    };
    list.push(parisObs);
    // 5 more in Prague
    for (let i = 7; i <= 11; i++) {
      list.push(createMockObs(i, `2024-05-${i < 10 ? '0' + i : i}`, `2024-05-${i < 10 ? '0' + i : i}`));
    }

    // Default: filterIsolated is false
    const tlDefault = buildTimeline(list);
    expect(tlDefault.events).toHaveLength(11);
    expect(tlDefault.events.some(e => e.id === 99)).toBe(true);

    // Enabled: filterIsolated is true
    const tlFiltered = buildTimeline(list, { filterIsolated: true });
    expect(tlFiltered.events).toHaveLength(10);
    expect(tlFiltered.events.some(e => e.id === 99)).toBe(false);
  });

  it('correctly increments live observation and species counts and formats dates', () => {
    const obs1 = createMockObs(1, '2024-05-01', '2024-05-01', 'Formica rufa');
    const obs2 = createMockObs(2, '2024-05-05', '2024-05-05', 'Formica rufa'); // same species
    const obs3 = createMockObs(3, '2024-05-10', '2024-05-10', 'Lucanus cervus'); // new species

    const tl = buildTimeline([obs1, obs2, obs3], { targetDurationSeconds: 10 });
    expect(tl.events).toHaveLength(3);

    // Before any event triggers
    const stats0 = getPlaybackStatsAtTime(tl.events, 0);
    expect(stats0.obsCount).toBe(0);
    expect(stats0.speciesCount).toBe(0);
    expect(formatCzechDate(stats0.dateStr)).toBe('1.\u00A05.\u00A02024');

    // At event 1 time
    const stats1 = getPlaybackStatsAtTime(tl.events, tl.events[0].t);
    expect(stats1.obsCount).toBe(1);
    expect(stats1.speciesCount).toBe(1);
    expect(formatCzechDate(stats1.dateStr)).toBe('1.\u00A05.\u00A02024');

    // At event 2 time (same species -> speciesCount stays 1, obsCount is 2)
    const stats2 = getPlaybackStatsAtTime(tl.events, tl.events[1].t);
    expect(stats2.obsCount).toBe(2);
    expect(stats2.speciesCount).toBe(1);
    expect(formatCzechDate(stats2.dateStr)).toBe('5.\u00A05.\u00A02024');

    // At event 3 time (second species -> speciesCount is 2, obsCount is 3)
    const stats3 = getPlaybackStatsAtTime(tl.events, tl.events[2].t);
    expect(stats3.obsCount).toBe(3);
    expect(stats3.speciesCount).toBe(2);
    expect(formatCzechDate(stats3.dateStr)).toBe('10.\u00A05.\u00A02024');
  });

  it('combines overlapping points when combineOverlappingPoints is true while keeping highlights and truthful counts', () => {
    const obs1 = {
      ...createMockObs(1, '2024-05-01', '2024-05-01', 'Formica rufa'),
      geojson: { type: 'Point', coordinates: [14.40000, 50.08000] as [number, number] },
    };
    const obs2Highlight = {
      ...createMockObs(2, '2024-05-01', '2024-05-01', 'Camponotus ligniperda'),
      geojson: { type: 'Point', coordinates: [14.40005, 50.08002] as [number, number] },
    };
    const obs3 = {
      ...createMockObs(3, '2024-05-01', '2024-05-01', 'Lasius niger'),
      geojson: { type: 'Point', coordinates: [14.40008, 50.08003] as [number, number] },
    };
    const obsFar = {
      ...createMockObs(4, '2024-05-02', '2024-05-02', 'Apis mellifera'),
      geojson: { type: 'Point', coordinates: [14.45000, 50.08000] as [number, number] },
    };

    const tlDefault = buildTimeline([obs1, obs2Highlight, obs3, obsFar], {
      selectedHighlightIds: new Set([2]),
    });
    expect(tlDefault.events).toHaveLength(4);
    expect(tlDefault.events[0].combinedCount).toBeUndefined();

    const tlCombined = buildTimeline([obs1, obs2Highlight, obs3, obsFar], {
      selectedHighlightIds: new Set([2]),
      combineOverlappingPoints: true,
      sequenceBaseZoom: 14.1,
    });

    expect(tlCombined.events).toHaveLength(2);
    expect(tlCombined.events[0].id).toBe(2);
    expect(tlCombined.events[0].isHighlight).toBe(true);
    expect(tlCombined.events[0].combinedCount).toBe(3);
    expect(tlCombined.events[0].combinedObsIds).toEqual([1, 2, 3]);
    expect(tlCombined.events[0].cumObsCount).toBe(3);
    expect(tlCombined.events[0].cumSpeciesCount).toBe(3);

    expect(tlCombined.events[1].id).toBe(4);
    expect(tlCombined.events[1].combinedCount).toBe(1);
    expect(tlCombined.events[1].cumObsCount).toBe(4);
    expect(tlCombined.events[1].cumSpeciesCount).toBe(4);

    expect(tlCombined.stats.totalObservations).toBe(4);
    expect(tlCombined.stats.totalSpecies).toBe(4);
  });

  it('populates soundTaxonKey on pop and highlight sound cues using orderName or iconicTaxon', () => {
    const obsBird: InatObservation = {
      ...createMockObs(10, '2024-05-01', '2024-05-01', 'Turdus merula'),
      taxon: {
        id: 201,
        name: 'Turdus merula',
        rank: 'species',
        iconic_taxon_name: 'Aves',
      },
    };
    const obsOrder: InatObservation = {
      ...createMockObs(11, '2024-05-02', '2024-05-02', 'Hymenoptera'),
      taxon: {
        id: 202,
        name: 'Hymenoptera',
        rank: 'order',
        iconic_taxon_name: 'Insecta',
      },
    };

    const tl = buildTimeline([obsBird, obsOrder], {
      selectedHighlightIds: new Set([11]),
    });

    const popCue = tl.soundCues.find((c) => c.type === 'pop');
    const hlCue = tl.soundCues.find((c) => c.type === 'highlight');

    expect(popCue?.soundTaxonKey).toBe('aves');
    expect(hlCue?.soundTaxonKey).toBe('hymenoptera');
  });

  it('keeps soundCues sorted chronologically even when star/bubble cues are delayed at fast point rates', () => {
    const list: InatObservation[] = Array.from({ length: 8 }, (_, idx) => ({
      ...createMockObs(idx + 1, `2024-05-0${idx + 1}`, `2024-05-0${idx + 1}`),
      geojson: { type: 'Point', coordinates: [14.4 + idx * 0.0002, 50.08] as [number, number] },
      faves_count: idx % 2 === 0 ? 3 : 0,
      comments_count: idx % 2 === 0 ? 2 : 0,
    }));

    const tl = buildTimeline(list, { pointsPerSecond: 10 });
    expect(tl.soundCues.length).toBeGreaterThan(4);
    for (let i = 1; i < tl.soundCues.length; i++) {
      expect(tl.soundCues[i].t).toBeGreaterThanOrEqual(tl.soundCues[i - 1].t);
    }
  });
});

