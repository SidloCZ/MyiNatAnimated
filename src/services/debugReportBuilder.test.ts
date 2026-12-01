import { describe, it, expect } from 'vitest';
import {
  analyzeTimelineWindow,
  findPivotEventIndex,
  formatDebugReportMarkdown,
} from './debugReportBuilder';
import { TimelineData } from '../types/timeline';
import { InatObservation } from '../types/inat';

function makeObs(id: number, lng: number, lat: number, name = 'Formica rufa'): InatObservation {
  return {
    id,
    uuid: `uuid-${id}`,
    observed_on: '2025-05-10',
    created_at: '2025-05-10T10:00:00Z',
    geojson: { type: 'Point', coordinates: [lng, lat] },
    faves_count: 1,
    comments_count: 0,
    identifications_count: 2,
    quality_grade: 'research',
    photos: [],
    taxon: {
      id: 100 + id,
      name,
      rank: 'species',
      preferred_common_name: 'Red wood ant',
      iconic_taxon_name: 'Insecta',
    },
  };
}

function makeMockTimeline(count = 25): TimelineData {
  const events = Array.from({ length: count }, (_, idx) => {
    const isFarJump = idx === 12;
    const lng = isFarJump ? 18.0 : 14.4 + idx * 0.002;
    const lat = isFarJump ? 52.0 : 50.08;
    const t = 0.5 + idx * 0.5 + (idx >= 12 ? 2.0 : 0);
    return {
      id: 1000 + idx,
      t,
      observation: makeObs(1000 + idx, lng, lat),
      coordinates: [lng, lat] as [number, number],
      iconicTaxon: 'Insecta',
      color: '#ff7f00',
      favesCount: 1,
      commentsCount: 0,
      isHighlight: idx === 5,
    };
  });

  // Camera stays pinned in Prague (14.4, 50.08) at zoom 14 even during jump at idx=12,
  // so idx=12 is guaranteed to be OFF_SCREEN / BEHIND_CAMERA for diagnostics testing.
  const cameraKeyframes =
    events.length > 12
      ? [
          { t: 0, center: [14.4, 50.08] as [number, number], zoom: 14, pitch: 25, bearing: 0 },
          {
            t: events[11].t,
            center: [14.4, 50.08] as [number, number],
            zoom: 14,
            pitch: 25,
            bearing: 0,
            flight: {
              duration: 2.5,
              targetCenter: [18.0, 52.0] as [number, number],
              targetZoom: 12,
              zoomDip: 4.5,
              targetPitch: 22,
            },
          },
          { t: events[12].t, center: [14.4, 50.08] as [number, number], zoom: 14, pitch: 25, bearing: 0 },
          { t: 20, center: [14.4, 50.08] as [number, number], zoom: 14, pitch: 25, bearing: 0 },
        ]
      : [
          { t: 0, center: [14.4, 50.08] as [number, number], zoom: 14, pitch: 25, bearing: 0 },
          { t: 20, center: [14.4, 50.08] as [number, number], zoom: 14, pitch: 25, bearing: 0 },
        ];

  return {
    duration: 20,
    realStartDate: '2025-05-10',
    realEndDate: '2025-05-10',
    events,
    cameraKeyframes,
    soundCues: [],
    stats: {
      totalObservations: count,
      totalSpecies: 1,
      totalPhotos: 0,
      totalFaves: count,
      totalComments: 0,
    },
  };
}

describe('debugReportBuilder', () => {
  it('finds exact pivot observation index for a paused timestamp', () => {
    const timeline = makeMockTimeline(10);
    expect(findPivotEventIndex([], 1.0)).toBe(-1);
    expect(findPivotEventIndex(timeline.events, 0.1)).toBe(0);
    expect(findPivotEventIndex(timeline.events, timeline.events[4].t)).toBe(4);
    expect(findPivotEventIndex(timeline.events, timeline.events[4].t + 0.2)).toBe(4);
    expect(findPivotEventIndex(timeline.events, 999)).toBe(9);
  });

  it('slices +-10 window around pivot, computes deltas, flights, and flags off-screen drops', () => {
    const timeline = makeMockTimeline(30);
    const pivotTime = timeline.events[12].t;

    const analysis10 = analyzeTimelineWindow({
      timeline,
      currentTime: pivotTime,
      radius: 10,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    expect(analysis10.pivotIndex).toBe(12);
    expect(analysis10.startIndex).toBe(2);
    expect(analysis10.endIndex).toBe(22);
    expect(analysis10.rows).toHaveLength(21);

    const jumpRow = analysis10.rows.find((r) => r.index === 12)!;
    expect(jumpRow.dtFromPrev).toBeCloseTo(2.5, 2);
    expect(jumpRow.distKmFromPrev).toBeGreaterThan(200);
    expect(jumpRow.flightInfo).not.toBeNull();
    expect(jumpRow.flightInfo!.duration).toBeCloseTo(2.5, 2);
    expect(jumpRow.dropScreen.status).toBe('OFF_SCREEN');

    const analysisAll = analyzeTimelineWindow({
      timeline,
      currentTime: pivotTime,
      radius: 'all',
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(analysisAll.rows).toHaveLength(30);
  });

  it('formats a structured Markdown report containing flagged points, notes, and keyframes without emojis', () => {
    const timeline = makeMockTimeline(25);
    const pivotTime = timeline.events[12].t;
    const analysis = analyzeTimelineWindow({
      timeline,
      currentTime: pivotTime,
      radius: 5,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    const report = formatDebugReportMarkdown({
      username: 'antsczech',
      timeline,
      currentTime: pivotTime,
      playbackSpeed: 1.0,
      mapStyle: 'dark',
      isUserExploring: false,
      viewportWidth: 1280,
      viewportHeight: 720,
      dpr: 2,
      actualMap: {
        center: [14.4, 50.08],
        zoom: 14,
        pitch: 25,
        bearing: 0,
        bounds: { west: 14.3, south: 50.0, east: 14.5, north: 50.16 },
        areTilesLoaded: true,
      },
      radius: 5,
      pivotIndex: analysis.pivotIndex,
      rows: analysis.rows,
      flaggedIndices: new Set([11, 12]),
      problemTags: ['Mimo obraz', 'Pomalý přelet'],
      userNote: 'Body se položily mimo obraz ještě před příletem kamery.',
    });

    expect(report).toContain('# MyiNatAnimated - Diagnostic Debug Report');
    expect(report).toContain('**User:** antsczech');
    expect(report).toContain('Mimo obraz, Pomalý přelet');
    expect(report).toContain('Body se položily mimo obraz ještě před příletem kamery.');
    expect(report).toContain('## Flagged & Off-Screen Observations');
    expect(report).toContain('USER_FLAGGED');
    expect(report).toContain('## Surrounding Camera Keyframes');
    expect(report).toContain('"zoomDip": 4.5');
  });
});
