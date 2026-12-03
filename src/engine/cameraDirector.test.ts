import { describe, it, expect } from 'vitest';
import {
  calculateDistanceKm,
  interpolateCamera,
  detectWalkCluster,
  generateCameraKeyframes,
  calculateFlightDuration,
  calculateProgressiveZoomDip,
  assignSequenceIds,
  isWithinSequenceTimeWindow,
  NON_SEQUENCE_ZOOM,
} from './cameraDirector';
import { CameraKeyframe, ObsEvent } from '../types/timeline';
import { InatObservation } from '../types/inat';
import { DEMO_OBSERVATIONS } from '../services/demoData';
import { buildTimeline, computeAutoPacing } from './timelineBuilder';
import { analyzeTimelineWindow } from '../services/debugReportBuilder';

function makeObs(id: number, lng: number, lat: number, dayOffset: number): InatObservation {
  const day = String(1 + (dayOffset % 28)).padStart(2, '0');
  const hour = String(8 + Math.floor(dayOffset / 28)).padStart(2, '0');
  return {
    id,
    uuid: `uuid-${id}`,
    observed_on: `2026-06-${day}`,
    time_observed_at: `2026-06-${day}T${hour}:${String(id % 60).padStart(2, '0')}:00Z`,
    created_at: `2026-06-${day}T12:00:00Z`,
    geojson: { type: 'Point', coordinates: [lng, lat] },
    faves_count: 0,
    comments_count: 0,
    identifications_count: 1,
    quality_grade: 'research',
    photos: [],
    taxon: {
      id: 100 + id,
      name: 'Formica rufa',
      rank: 'species',
      iconic_taxon_name: 'Insecta',
    },
  };
}

describe('cameraDirector', () => {
  it('accurately calculates distance between Prague and Brno', () => {
    const prague: [number, number] = [14.42, 50.08];
    const brno: [number, number] = [16.61, 49.19];
    const dist = calculateDistanceKm(prague, brno);

    // Approximate distance is ~180-190 km
    expect(dist).toBeGreaterThan(170);
    expect(dist).toBeLessThan(200);
  });

  it('interpolates camera between keyframes smoothly', () => {
    const keyframes: CameraKeyframe[] = [
      { t: 0, center: [14.0, 50.0], zoom: 8, pitch: 0, bearing: 0 },
      { t: 10, center: [16.0, 48.0], zoom: 12, pitch: 30, bearing: 10 },
    ];

    const mid = interpolateCamera(keyframes, 5);
    expect(mid.center[0]).toBeCloseTo(15.0, 1);
    expect(mid.center[1]).toBeCloseTo(49.0, 1);
    expect(mid.zoom).toBeCloseTo(10.0, 1);
    expect(mid.pitch).toBeCloseTo(15.0, 1);
  });

  it('generates strictly smooth, continuous zoom transitions without abrupt jumps', () => {
    const obs = DEMO_OBSERVATIONS;
    const tl = buildTimeline(obs, { targetDurationSeconds: 30 });

    // Sample along the timeline at fine 50ms intervals
    const sampleInterval = 0.05;
    let prevZoom: number | null = null;
    let maxZoomStep = 0;

    for (let t = 0; t <= tl.duration; t += sampleInterval) {
      const cam = interpolateCamera(tl.cameraKeyframes, t);
      if (prevZoom !== null) {
        const step = Math.abs(cam.zoom - prevZoom);
        if (step > maxZoomStep) maxZoomStep = step;
        expect(step).toBeLessThan(0.20);
      }
      prevZoom = cam.zoom;
    }

    expect(maxZoomStep).toBeGreaterThan(0);
  });

  it('pulls back camera into stratosphere during long-distance flights (Google Earth style)', () => {
    const obs = DEMO_OBSERVATIONS;
    const tl = buildTimeline(obs, { pointsPerSecond: 3.5, flightSpeedMultiplier: 1.0 });

    // Flight from Prague 5 (381631529) to Uherské Hradiště (377761523), ~250 km
    const evPragueEnd = tl.events.find(e => e.id === 381631529)!;
    const evHradisteStart = tl.events.find(e => e.id === 377761523)!;

    expect(evPragueEnd).toBeDefined();
    expect(evHradisteStart).toBeDefined();

    const flightStart = evPragueEnd.t;
    const flightEnd = evHradisteStart.t;
    const flightMid = (flightStart + flightEnd) / 2;

    const camStart = interpolateCamera(tl.cameraKeyframes, flightStart);
    const camMid = interpolateCamera(tl.cameraKeyframes, flightMid);
    const camEnd = interpolateCamera(tl.cameraKeyframes, flightEnd);

    expect(camStart.zoom).toBeGreaterThan(10);
    expect(camMid.zoom).toBeLessThanOrEqual(6.5);
    expect(camMid.zoom).toBeGreaterThanOrEqual(2.5);
    expect(camEnd.zoom).toBeGreaterThan(10);
  });

  it('glides camera continuously and zooms in gradually over tight sequences in antsczech 2026-06-30 demo', () => {
    // Verify valid Czech [lng, lat] order on all DEMO_OBSERVATIONS
    for (const obs of DEMO_OBSERVATIONS) {
      const [lng, lat] = obs.geojson!.coordinates;
      expect(lng).toBeGreaterThan(12);
      expect(lng).toBeLessThan(19);
      expect(lat).toBeGreaterThan(48);
      expect(lat).toBeLessThan(51.5);
    }

    const tl = buildTimeline(DEMO_OBSERVATIONS, {
      pointsPerSecond: 2.5,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 14.1,
      sequenceZoomRate: 0.12,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    const walkStart = tl.events.find(e => e.id === 381347356)!;
    const walkEnd = tl.events.find(e => e.id === 381627564)!;
    expect(walkStart).toBeDefined();
    expect(walkEnd).toBeDefined();

    const camWalkStart = interpolateCamera(tl.cameraKeyframes, walkStart.t);
    const camWalkMid = interpolateCamera(tl.cameraKeyframes, (walkStart.t + walkEnd.t) / 2);
    const camWalkEnd = interpolateCamera(tl.cameraKeyframes, walkEnd.t);

    // Gradual zoom-in over the tight Prokopské údolí cluster
    expect(camWalkEnd.zoom - camWalkStart.zoom).toBeGreaterThan(0.35);
    expect(camWalkEnd.zoom).toBeGreaterThanOrEqual(14.4);

    // Continuous gliding center movement (not parked stationary)
    const moveStartToMidKm = calculateDistanceKm(camWalkStart.center, camWalkMid.center);
    const moveMidToEndKm = calculateDistanceKm(camWalkMid.center, camWalkEnd.center);
    expect(moveStartToMidKm).toBeGreaterThan(0.02);
    expect(moveMidToEndKm).toBeGreaterThan(0.02);
  });

  it('detects a tight walk cluster when more than 8 observations occur sequentially within 2-5 km', () => {
    // 10 points along a 2.5 km walking trail in Stromovka park, Prague
    const startLng = 14.415;
    const startLat = 50.105;

    const walkEvents: ObsEvent[] = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      t: i * 1.5,
      coordinates: [startLng + i * 0.0025, startLat + i * 0.0015], // total span ~2.5 km
      color: '#74ac00',
      iconicTaxon: 'Plantae',
      favesCount: 0,
      commentsCount: 0,
      isHighlight: false,
      observation: {} as any,
    }));

    const cluster = detectWalkCluster(walkEvents, 0, 5.0, 8);
    expect(cluster.isWalkCluster).toBe(true);
    expect(cluster.count).toBe(10);
    expect(cluster.spanKm).toBeLessThanOrEqual(5.0);
    expect(cluster.recommendedZoom).toBeGreaterThanOrEqual(13.5);

    // Initial keyframe should automatically adopt this detailed walk zoom
    const keyframes = generateCameraKeyframes(walkEvents, 15);
    expect(keyframes[0].zoom).toBeGreaterThanOrEqual(13.5);
    expect(keyframes[0].zoom).toBeLessThanOrEqual(15.5);
  });

  it('does not trigger walk cluster zoom when initial points are distant', () => {
    const scatteredEvents: ObsEvent[] = [
      { id: 1, t: 0, coordinates: [14.42, 50.08], color: '#74ac00', iconicTaxon: 'Aves', favesCount: 0, commentsCount: 0, isHighlight: false, observation: {} as any },
      { id: 2, t: 2, coordinates: [14.90, 50.40], color: '#74ac00', iconicTaxon: 'Aves', favesCount: 0, commentsCount: 0, isHighlight: false, observation: {} as any },
    ];

    const cluster = detectWalkCluster(scatteredEvents, 0, 5.0, 8);
    expect(cluster.isWalkCluster).toBe(false);

    const keyframes = generateCameraKeyframes(scatteredEvents, 4);
    // Standard regional zoom
    expect(keyframes[0].zoom).toBeCloseTo(10.5, 0.5);
  });

  it('progressively scales flight duration and zoomout dip based on distance', () => {
    // 1. Under 6.5 km (arcFlyDistanceKm = 6.5): no flight needed (handled seamlessly by continuous local glide)
    expect(calculateFlightDuration(5.0)).toBe(0);
    expect(calculateProgressiveZoomDip(5.0, 14)).toBe(0);
    expect(calculateFlightDuration(6.49)).toBe(0);
    expect(calculateProgressiveZoomDip(6.49, 14)).toBe(0);
    expect(calculateFlightDuration(6.5)).toBeGreaterThanOrEqual(2.1);
    expect(calculateProgressiveZoomDip(6.5, 14)).toBeGreaterThanOrEqual(0.4);

    // 2. Regional transfer (6.5-40 km, e.g. 14.7 km Olomouc -> Hlubocky): proportional overview dip (>= 1.8 && <= 2.6)
    const dur14 = calculateFlightDuration(14.7);
    const dip14 = calculateProgressiveZoomDip(14.7, 14);
    expect(dur14).toBeGreaterThanOrEqual(2.1);
    expect(dur14).toBeLessThanOrEqual(2.9);
    expect(dip14).toBeGreaterThanOrEqual(1.8);
    expect(dip14).toBeLessThanOrEqual(2.6);

    // 3. Medium-short flights (40-100 km): (2.9 - 4.4s) with proportional dip (3.4 - 5.0)
    const dur50 = calculateFlightDuration(50);
    const dip50 = calculateProgressiveZoomDip(50, 14);
    expect(dur50).toBeGreaterThanOrEqual(2.9);
    expect(dur50).toBeLessThanOrEqual(4.4);
    expect(dip50).toBeGreaterThanOrEqual(3.4);
    expect(dip50).toBeLessThanOrEqual(5.0);

    const dur80 = calculateFlightDuration(80);
    const dip80 = calculateProgressiveZoomDip(80, 14);
    expect(dur80).toBeGreaterThanOrEqual(2.9);
    expect(dur80).toBeLessThanOrEqual(5.5);
    expect(dip80).toBeGreaterThanOrEqual(3.4);
    expect(dip80).toBeLessThanOrEqual(5.0);

    // 4. Long / cross-country flights (> 200 km): grand overview with full dip
    const dur215 = calculateFlightDuration(215);
    const dip215 = calculateProgressiveZoomDip(215, 14);
    expect(dur215).toBeGreaterThan(5.5);
    expect(dip215).toBeGreaterThan(5.5);
  });

  it('computes balanced Auto Preset pacing for 500 observations without aggressive speedup', () => {
    const observations: InatObservation[] = [];
    const baseMs = Date.parse('2026-06-01T08:00:00Z');
    for (let i = 0; i < 500; i++) {
      // Cluster 0..4 with ~15 km regional steps every 100 observations, monotonic timestamps
      const cluster = Math.floor(i / 100);
      const obs = makeObs(
        1000 + i,
        14.4 + cluster * 0.2 + (i % 20) * 0.0003,
        50.08 + (i % 10) * 0.0002,
        0
      );
      const iso = new Date(baseMs + i * 120_000).toISOString();
      obs.time_observed_at = iso;
      obs.observed_on = iso.slice(0, 10);
      observations.push(obs);
    }

    const auto = computeAutoPacing(observations, 10, 'observed');
    expect(auto.isAuto).toBe(true);
    expect(auto.pointsPerSecond).toBe(6.0);
    expect(auto.flightSpeedMultiplier).toBe(1.0);
    expect(auto.sequenceBaseZoom).toBe(14.1);
    expect(auto.sequenceZoomRate).toBe(0.12);
    expect(auto.sequenceMaxSpanKm).toBe(2.5);
    expect(auto.cardDurationSeconds).toBe(2.0);
  });

  it('keeps every drop visible in the antsczech 14.7 km Olomouc-to-Hlubocky-to-Prague scenario', () => {
    const observations: InatObservation[] = [];
    // 138 dense points in Olomouc
    for (let i = 0; i < 138; i++) {
      observations.push(makeObs(i + 1, 17.172 + (i % 10) * 0.0005, 49.556 + Math.floor(i / 10) * 0.0003, i));
    }
    // 35 points 14.7 km NE in Hlubocky
    for (let i = 0; i < 35; i++) {
      observations.push(makeObs(200 + i, 17.3414 - i * 0.0001, 49.6355 - i * 0.0001, 140 + i));
    }
    // 10 points in Prague
    for (let i = 0; i < 10; i++) {
      observations.push(makeObs(300 + i, 14.4103 + i * 0.0002, 50.1174 + i * 0.0001, 180 + i));
    }

    const auto = computeAutoPacing(observations, 0, 'observed');
    const tl = buildTimeline(observations, {
      pointsPerSecond: auto.pointsPerSecond,
      flightSpeedMultiplier: auto.flightSpeedMultiplier,
      highlightPauseSeconds: auto.cardDurationSeconds,
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const analysis = analyzeTimelineWindow({
      timeline: tl,
      currentTime: 0,
      radius: 'all',
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const offScreen = analysis.rows.filter(
      (r) => r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA'
    );
    expect(offScreen).toHaveLength(0);
  });

  it('adapts zoom and tracks eastward walks cleanly on narrow 9:16 mobile portrait viewports', () => {
    // 25 steps walking ~8 km eastward on the same outing (5 min apart, each step ~0.35 km)
    const observations: InatObservation[] = [];
    const baseMs = Date.parse('2026-06-01T09:00:00Z');
    for (let i = 0; i < 25; i++) {
      const obs = makeObs(500 + i, 14.4 + i * 0.005, 50.08 + Math.sin(i * 0.4) * 0.002, 0);
      const iso = new Date(baseMs + i * 5 * 60_000).toISOString();
      obs.time_observed_at = iso;
      obs.observed_on = iso.slice(0, 10);
      observations.push(obs);
    }

    const tl = buildTimeline(observations, {
      pointsPerSecond: 6,
      flightSpeedMultiplier: 1.0,
      viewportWidth: 390,
      viewportHeight: 844,
    });

    const analysis = analyzeTimelineWindow({
      timeline: tl,
      currentTime: 0,
      radius: 'all',
      viewportWidth: 390,
      viewportHeight: 844,
    });

    const offScreen = analysis.rows.filter(
      (r) => r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA'
    );
    expect(offScreen).toHaveLength(0);
  });

  it('groups sequences by <= 2h time continuity (or same calendar day) and <= 2.5 km default area span', () => {
    const obsMorning1 = makeObs(1, 14.4, 50.08, 0);
    obsMorning1.time_observed_at = '2026-06-01T08:00:00Z';
    obsMorning1.observed_on = '2026-06-01';

    const obsMorning2 = makeObs(2, 14.405, 50.082, 0);
    obsMorning2.time_observed_at = '2026-06-01T09:30:00Z'; // 1.5 h later, < 1 km
    obsMorning2.observed_on = '2026-06-01';

    const obsEvening = makeObs(3, 14.406, 50.083, 0);
    obsEvening.time_observed_at = '2026-06-01T13:00:00Z'; // 3.5 h gap -> new sequence
    obsEvening.observed_on = '2026-06-01';

    // Date-only observations (no time_observed_at): same day groups, different day splits
    const obsDateOnlyA1 = makeObs(4, 14.41, 50.085, 1);
    delete obsDateOnlyA1.time_observed_at;
    obsDateOnlyA1.observed_on = '2026-06-02';

    const obsDateOnlyA2 = makeObs(5, 14.412, 50.086, 1);
    delete obsDateOnlyA2.time_observed_at;
    obsDateOnlyA2.observed_on = '2026-06-02';

    const obsDateOnlyB = makeObs(6, 14.413, 50.086, 2);
    delete obsDateOnlyB.time_observed_at;
    obsDateOnlyB.observed_on = '2026-06-03';

    expect(isWithinSequenceTimeWindow(obsMorning1, obsMorning2)).toBe(true);
    expect(isWithinSequenceTimeWindow(obsMorning2, obsEvening)).toBe(false);
    expect(isWithinSequenceTimeWindow(obsDateOnlyA1, obsDateOnlyA2)).toBe(true);
    expect(isWithinSequenceTimeWindow(obsDateOnlyA2, obsDateOnlyB)).toBe(false);

    // Points within 2h that cross > 2.5 km bounding-box diagonal must split into a new seqId by default
    const spread1 = makeObs(7, 14.40, 50.08, 3);
    spread1.time_observed_at = '2026-06-04T10:00:00Z';
    const spread2 = makeObs(8, 14.425, 50.08, 3); // ~1.79 km east (<= 2.5 km)
    spread2.time_observed_at = '2026-06-04T10:20:00Z';
    const spread3 = makeObs(9, 14.45, 50.08, 3); // ~3.57 km from spread1 (> 2.5 km default limit)
    spread3.time_observed_at = '2026-06-04T10:40:00Z';

    const groups = assignSequenceIds([
      { obs: obsMorning1, coordinates: obsMorning1.geojson!.coordinates },
      { obs: obsMorning2, coordinates: obsMorning2.geojson!.coordinates },
      { obs: obsEvening, coordinates: obsEvening.geojson!.coordinates },
      { obs: obsDateOnlyA1, coordinates: obsDateOnlyA1.geojson!.coordinates },
      { obs: obsDateOnlyA2, coordinates: obsDateOnlyA2.geojson!.coordinates },
      { obs: obsDateOnlyB, coordinates: obsDateOnlyB.geojson!.coordinates },
      { obs: spread1, coordinates: spread1.geojson!.coordinates },
      { obs: spread2, coordinates: spread2.geojson!.coordinates },
      { obs: spread3, coordinates: spread3.geojson!.coordinates },
    ]);

    expect(groups[0].seqId).toBe(groups[1].seqId);
    expect(groups[2].seqId).not.toBe(groups[1].seqId);
    expect(groups[2].timeContinuousFromPrev).toBe(false);
    expect(groups[3].seqId).toBe(groups[4].seqId);
    expect(groups[5].seqId).not.toBe(groups[4].seqId);
    expect(groups[6].seqId).toBe(groups[7].seqId);
    expect(groups[8].seqId).not.toBe(groups[7].seqId);
    expect(groups[8].timeContinuousFromPrev).toBe(true);

    // Default arcFlyDistanceKm = 6.5 km splits consecutive steps >= 6.5 km even with wide maxSpanKm
    const arcA = makeObs(10, 14.40, 50.08, 4);
    arcA.time_observed_at = '2026-06-05T10:00:00Z';
    const arcB = makeObs(11, 14.488, 50.08, 4); // ~6.29 km east (< 6.5 km)
    arcB.time_observed_at = '2026-06-05T10:20:00Z';
    const arcC = makeObs(12, 14.583, 50.08, 4); // ~6.79 km east (>= 6.5 km)
    arcC.time_observed_at = '2026-06-05T10:40:00Z';
    expect(calculateDistanceKm(arcA.geojson!.coordinates, arcB.geojson!.coordinates)).toBeLessThan(6.5);
    expect(calculateDistanceKm(arcB.geojson!.coordinates, arcC.geojson!.coordinates)).toBeGreaterThanOrEqual(6.5);
    const arcGroups = assignSequenceIds(
      [
        { obs: arcA, coordinates: arcA.geojson!.coordinates },
        { obs: arcB, coordinates: arcB.geojson!.coordinates },
        { obs: arcC, coordinates: arcC.geojson!.coordinates },
      ],
      'observed',
      15.0
    );
    expect(arcGroups[1].seqId).toBe(arcGroups[0].seqId);
    expect(arcGroups[2].seqId).not.toBe(arcGroups[1].seqId);
  });

  it('pauses briefly and resets zoom smoothly when a new multi-day sequence starts at the same reserve', () => {
    const observations: InatObservation[] = [];
    const day1Start = Date.parse('2026-06-01T09:00:00Z');
    for (let i = 0; i < 12; i++) {
      const obs = makeObs(800 + i, 14.37 + i * 0.00018, 50.043 + (i % 3) * 0.00008, 0);
      const iso = new Date(day1Start + i * 4 * 60_000).toISOString();
      obs.time_observed_at = iso;
      obs.observed_on = '2026-06-01';
      observations.push(obs);
    }

    const day4Start = Date.parse('2026-06-04T09:00:00Z');
    for (let i = 0; i < 12; i++) {
      const obs = makeObs(900 + i, 14.3701 + i * 0.00018, 50.0431 + (i % 3) * 0.00008, 3);
      const iso = new Date(day4Start + i * 4 * 60_000).toISOString();
      obs.time_observed_at = iso;
      obs.observed_on = '2026-06-04';
      observations.push(obs);
    }

    const tl = buildTimeline(observations, {
      pointsPerSecond: 2.5,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 14.1,
      sequenceZoomRate: 0.18,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    const ev1End = tl.events[11];
    const ev2Start = tl.events[12];
    const ev2End = tl.events[23];

    // Breathing pause (~0.5 s + step 0.4 s) between outing 1 and outing 2 at the same location
    expect(ev2Start.t - ev1End.t).toBeGreaterThanOrEqual(0.4 + 0.5 - 0.01);

    const camOuting1End = interpolateCamera(tl.cameraKeyframes, ev1End.t);
    const camOuting2Start = interpolateCamera(tl.cameraKeyframes, ev2Start.t);
    const camOuting2End = interpolateCamera(tl.cameraKeyframes, ev2End.t);

    expect(camOuting1End.zoom).toBeGreaterThan(14.5);
    expect(camOuting2Start.zoom).toBeLessThanOrEqual(14.2);
    expect(camOuting2End.zoom).toBeGreaterThan(14.5);

    // Smoothness check across the entire multi-day reset transition (< 0.20 per 50 ms)
    let prevZoom: number | null = null;
    for (let t = 0; t <= tl.duration; t += 0.05) {
      const cam = interpolateCamera(tl.cameraKeyframes, t);
      if (prevZoom !== null) {
        expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
      }
      prevZoom = cam.zoom;
    }
  });

  it('centers camera before dropping local hops and avoids Catmull-Rom slingshot (#471-#474 regression)', () => {
    const observations: InatObservation[] = [];
    const baseMs = Date.parse('2026-07-11T10:00:00Z');

    // 10 tight points around [14.4845, 50.7694]
    for (let i = 0; i < 10; i++) {
      const obs = makeObs(
        462 + i,
        14.4845 + (i % 3) * 0.0002,
        50.7694 + (i % 2) * 0.0001,
        10
      );
      obs.time_observed_at = new Date(baseMs + i * 2 * 60_000).toISOString();
      obs.observed_on = '2026-07-11';
      observations.push(obs);
    }

    // 2 points 0.92 km NW (reversal before 6.06 km East pan)
    for (let i = 0; i < 2; i++) {
      const obs = makeObs(472 + i, 14.47253, 50.77365 + i * 0.00005, 10);
      obs.time_observed_at = new Date(baseMs + (25 + i) * 60_000).toISOString();
      obs.observed_on = '2026-07-11';
      observations.push(obs);
    }

    // 5 points 6.06 km SE
    for (let i = 0; i < 5; i++) {
      const obs = makeObs(474 + i, 14.5556 + i * 0.0002, 50.7591 - i * 0.0001, 10);
      obs.time_observed_at = new Date(baseMs + (45 + i * 2) * 60_000).toISOString();
      obs.observed_on = '2026-07-11';
      observations.push(obs);
    }

    const tl = buildTimeline(observations, {
      pointsPerSecond: 6,
      flightSpeedMultiplier: 1.0,
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const ev471 = tl.events[9];
    const ev472 = tl.events[10];
    const ev473 = tl.events[11];
    const ev474 = tl.events[12];

    // 0.92 km NW hop must have dedicated pan time >= 0.50 s before #472 drops
    expect(ev472.t - ev471.t).toBeGreaterThanOrEqual(0.50);

    // Every drop in the window must land within the central zone of 1102x510
    const analysis = analyzeTimelineWindow({
      timeline: tl,
      currentTime: 0,
      radius: 'all',
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    for (const idx of [9, 10, 11, 12]) {
      const row = analysis.rows[idx];
      expect(row.dropScreen.status).toBe('VISIBLE');
      expect(Math.abs(row.dropScreen.x - 551)).toBeLessThanOrEqual(120);
      expect(Math.abs(row.dropScreen.y - 255)).toBeLessThanOrEqual(75);
    }

    // Between #472 and #473, camera must stay centered at ~14.4725 (no East slingshot toward #474)
    for (let t = ev472.t; t <= ev473.t; t += 0.02) {
      const cam = interpolateCamera(tl.cameraKeyframes, t);
      expect(cam.center[0]).toBeLessThan(14.474);
    }

    // Confirm smooth zoom transitions everywhere (< 0.20 per 50 ms) and unused var check
    expect(ev474.t).toBeGreaterThan(ev473.t);
    let prevZoom: number | null = null;
    for (let t = 0; t <= tl.duration; t += 0.05) {
      const cam = interpolateCamera(tl.cameraKeyframes, t);
      if (prevZoom !== null) {
        expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
      }
      prevZoom = cam.zoom;
    }
  });

  it('applies high sequenceBaseZoom (16.4) dynamically before sequence entry while keeping isolated points and mid-flights calm', () => {
    const observations: InatObservation[] = [];
    const baseMs = Date.parse('2026-07-05T08:00:00Z');

    // Sequence A: 12 tight points around [14.40, 50.08]
    for (let i = 0; i < 12; i++) {
      const obs = makeObs(
        2000 + i,
        14.40 + (i % 4) * 0.00012,
        50.08 + Math.floor(i / 4) * 0.0001,
        0
      );
      obs.time_observed_at = new Date(baseMs + i * 3 * 60_000).toISOString();
      obs.observed_on = '2026-07-05';
      observations.push(obs);
    }

    // Isolated Point B: ~18 km east at [14.65, 50.08]
    const obsB = makeObs(2100, 14.65, 50.08, 0);
    obsB.time_observed_at = new Date(baseMs + 90 * 60_000).toISOString();
    obsB.observed_on = '2026-07-05';
    observations.push(obsB);

    // Sequence C: 14 tight points ~22 km ENE at [14.95, 50.10]
    for (let i = 0; i < 14; i++) {
      const obs = makeObs(
        2200 + i,
        14.95 + (i % 4) * 0.00012,
        50.10 + Math.floor(i / 4) * 0.0001,
        0
      );
      obs.time_observed_at = new Date(baseMs + (150 + i * 3) * 60_000).toISOString();
      obs.observed_on = '2026-07-05';
      observations.push(obs);
    }

    // Sequence D: 8 tight points ~20 km SE at [15.18, 50.00]
    for (let i = 0; i < 8; i++) {
      const obs = makeObs(
        2300 + i,
        15.18 + (i % 4) * 0.00012,
        50.00 + Math.floor(i / 4) * 0.0001,
        0
      );
      obs.time_observed_at = new Date(baseMs + (240 + i * 3) * 60_000).toISOString();
      obs.observed_on = '2026-07-05';
      observations.push(obs);
    }

    const tlHigh = buildTimeline(observations, {
      pointsPerSecond: 4,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 16.4,
      sequenceZoomRate: 0.12,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    const tlModerate = buildTimeline(observations, {
      pointsPerSecond: 4,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 13.8,
      sequenceZoomRate: 0.12,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    const evAStart = tlHigh.events[0];
    const evAEnd = tlHigh.events[11];
    const evB = tlHigh.events[12];
    const evCStart = tlHigh.events[13];
    const evC5 = tlHigh.events[18];
    const evCEnd = tlHigh.events[26];
    const evDStart = tlHigh.events[27];

    // 1. Sequence A starts already zoomed to >= 16.2 (no aggressive dive after start)
    const camAStart = interpolateCamera(tlHigh.cameraKeyframes, evAStart.t);
    const camAEnd = interpolateCamera(tlHigh.cameraKeyframes, evAEnd.t);
    expect(camAStart.zoom).toBeGreaterThanOrEqual(16.2);
    expect(camAEnd.zoom).toBeGreaterThanOrEqual(16.2);

    // 2. Flight A->B pulls out below calm non-sequence zoom and lands on isolated point B near NON_SEQUENCE_ZOOM (13.4)
    const camFlightABMid = interpolateCamera(tlHigh.cameraKeyframes, (evAEnd.t + evB.t) / 2);
    const camBHigh = interpolateCamera(tlHigh.cameraKeyframes, evB.t);
    const camBModerate = interpolateCamera(tlModerate.cameraKeyframes, tlModerate.events[12].t);
    expect(camFlightABMid.zoom).toBeLessThan(13.6);
    expect(camBHigh.zoom).toBeLessThanOrEqual(NON_SEQUENCE_ZOOM + 0.2);
    expect(Math.abs(camBHigh.zoom - camBModerate.zoom)).toBeLessThanOrEqual(0.05);

    // 3. Flight isolated B->sequence C stays calm mid-flight (<= 13.8) and arrives ALREADY at >= 16.2 before C drops
    const camFlightBCMid = interpolateCamera(tlHigh.cameraKeyframes, (evB.t + evCStart.t) / 2);
    const camCStart = interpolateCamera(tlHigh.cameraKeyframes, evCStart.t);
    const camC5 = interpolateCamera(tlHigh.cameraKeyframes, evC5.t);
    const camCEnd = interpolateCamera(tlHigh.cameraKeyframes, evCEnd.t);
    expect(camFlightBCMid.zoom).toBeLessThanOrEqual(13.8);
    expect(camCStart.zoom).toBeGreaterThanOrEqual(16.2);
    // Gentle progression over the opening points of Sequence C (<= 0.35 over first 6 points, no dive)
    expect(Math.abs(camC5.zoom - camCStart.zoom)).toBeLessThanOrEqual(0.35);
    expect(camCEnd.zoom).toBeGreaterThanOrEqual(16.2);

    // 4. Flight sequence C->sequence D pulls out cleanly mid-flight (< 14.3) and swoops in to >= 16.2 before D begins
    const camFlightCDMid = interpolateCamera(tlHigh.cameraKeyframes, (evCEnd.t + evDStart.t) / 2);
    const camDStart = interpolateCamera(tlHigh.cameraKeyframes, evDStart.t);
    expect(camFlightCDMid.zoom).toBeLessThan(14.3);
    expect(camDStart.zoom).toBeGreaterThanOrEqual(16.2);

    // 5. Smoothness (< 0.20 per 50 ms) at both 1.0x and 2.0x flight speeds and zero off-screen drops
    const tlFast = buildTimeline(observations, {
      pointsPerSecond: 4,
      flightSpeedMultiplier: 2.0,
      sequenceBaseZoom: 16.4,
      sequenceZoomRate: 0.12,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    for (const tl of [tlHigh, tlFast]) {
      let prevZoom: number | null = null;
      for (let t = 0; t <= tl.duration; t += 0.05) {
        const cam = interpolateCamera(tl.cameraKeyframes, t);
        if (prevZoom !== null) {
          expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
        }
        prevZoom = cam.zoom;
      }

      const analysis = analyzeTimelineWindow({
        timeline: tl,
        currentTime: 0,
        radius: 'all',
        viewportWidth: 1280,
        viewportHeight: 720,
      });
      const offScreen = analysis.rows.filter(
        (r) => r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA'
      );
      expect(offScreen).toHaveLength(0);
    }
  });

  it('scales local pan and sequence flight durations proportionally at high sequenceBaseZoom (#264-#271 regression)', () => {
    const baseMs = Date.parse('2026-07-07T09:00:00Z');
    const coordsAndMins: [number, [number, number], number][] = [
      [263, [15.2291, 50.5161], 0],
      [264, [15.2309, 50.5151], 2],
      [265, [15.21258, 50.52092], 5],  // 1.45 km
      [266, [15.21045, 50.52234], 7],  // 0.22 km
      [267, [15.19926, 50.51687], 10], // 1.00 km
      [268, [15.19929, 50.51688], 11], // 0.00 km
      [269, [15.19431, 50.53226], 15], // 1.75 km
      [270, [15.19330, 50.53418], 17], // 0.22 km
      [271, [15.19441, 50.53249], 19], // 0.20 km
      // ~20 km sequence flight to another multi-point sequence
      [272, [14.9900, 50.6500], 60],
      [273, [14.9905, 50.6502], 62],
      [274, [14.9910, 50.6504], 64],
      // Isolated points separated by > 2h and ~20 km steps
      [275, [14.7100, 50.6500], 240],
      [276, [14.4300, 50.6500], 420],
    ];

    const observations: InatObservation[] = coordsAndMins.map(([id, [lng, lat], mins]) => {
      const obs = makeObs(id, lng, lat, 6);
      const iso = new Date(baseMs + mins * 60_000).toISOString();
      obs.time_observed_at = iso;
      obs.observed_on = '2026-07-07';
      return obs;
    });

    const tlHigh = buildTimeline(observations, {
      pointsPerSecond: 6,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 16.0,
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const tlLow = buildTimeline(observations, {
      pointsPerSecond: 6,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 13.0,
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const dtHigh = (idx: number) => tlHigh.events[idx].t - tlHigh.events[idx - 1].t;
    const dtLow = (idx: number) => tlLow.events[idx].t - tlLow.events[idx - 1].t;

    // 1. 1.45 km (#264->#265, idx 2), 1.00 km (#266->#267, idx 4), and 1.75 km (#268->#269, idx 6) >= 1.8x slower at zoom 16.0
    for (const idx of [2, 4, 6]) {
      expect(dtHigh(idx)).toBeGreaterThanOrEqual(dtLow(idx) * 1.8);
    }

    // 2. 0.22 km (#265->#266, idx 3) gets extra smooth pan time (> 0.35s) at zoom 16.0, remains snappy (< 0.25s) at 13.0
    expect(dtHigh(3)).toBeGreaterThan(0.35);
    expect(dtLow(3)).toBeLessThan(0.25);

    // 3. ~20 km flight between sequences (#271->#272, idx 9) is > 0.6s slower at zoom 16.0 than at 13.0
    expect(dtHigh(9) - dtLow(9)).toBeGreaterThan(0.6);

    // 4. ~20 km flight between isolated points (#275->#276, idx 13) keeps identical duration at 16.0 and 13.0
    expect(Math.abs(dtHigh(13) - dtLow(13))).toBeLessThanOrEqual(0.01);

    // 5. Smooth zoom transitions (< 0.20 per 50 ms) and zero off-screen drops
    let prevZoom: number | null = null;
    for (let t = 0; t <= tlHigh.duration; t += 0.05) {
      const cam = interpolateCamera(tlHigh.cameraKeyframes, t);
      if (prevZoom !== null) {
        expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
      }
      prevZoom = cam.zoom;
    }

    const analysis = analyzeTimelineWindow({
      timeline: tlHigh,
      currentTime: 0,
      radius: 'all',
      viewportWidth: 1102,
      viewportHeight: 510,
    });
    const offScreen = analysis.rows.filter(
      (r) => r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA'
    );
    expect(offScreen).toHaveLength(0);
  });

  it('zooms out proportionally on multi-viewport local hops, pauses briefly at stopovers, and supports 5..23 sequence zoom (#326-#332)', () => {
    const baseMs = Date.parse('2026-07-08T09:00:00Z');
    const seqData: [number, [number, number], number][] = [
      [325, [15.0005, 50.7255], 0],
      [326, [15.0004, 50.7254], 1],
      [327, [15.0011, 50.7243], 3],
      [328, [15.00175, 50.72367], 5],
      [329, [15.01183, 50.72926], 8],  // 0.94 km hop
      [330, [15.05833, 50.76129], 15], // 4.84 km hop (> 2.5 km area limit)
      [331, [15.06090, 50.76180], 17],
      [332, [15.07360, 50.75880], 20],
    ];

    const observations = seqData.map(([id, [lng, lat], mins]) => {
      const obs = makeObs(id, lng, lat, 7);
      const iso = new Date(baseMs + mins * 60_000).toISOString();
      obs.time_observed_at = iso;
      obs.observed_on = '2026-07-08';
      return obs;
    });

    const tl = buildTimeline(observations, {
      pointsPerSecond: 6,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 16.0,
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const ev328 = tl.events[3];
    const ev329 = tl.events[4];
    const ev330 = tl.events[5];

    // 1. #328 -> #329 (0.94 km at zoom ~16.4) performs a proportional mini zoom-out arc
    const camMid328_329 = interpolateCamera(tl.cameraKeyframes, (ev328.t + ev329.t) / 2);
    expect(camMid328_329.zoom).toBeLessThan(15.6);

    // 2. #329 holds briefly before #330 departure
    const camHold329 = interpolateCamera(tl.cameraKeyframes, ev329.t + 0.15);
    expect(calculateDistanceKm(camHold329.center, ev329.coordinates)).toBeLessThan(0.02);

    // 3. #329 -> #330 (4.84 km) zooms out proportionally mid-hop (< 14.2)
    const camMid329_330 = interpolateCamera(tl.cameraKeyframes, (ev329.t + ev330.t) / 2);
    expect(camMid329_330.zoom).toBeLessThan(14.2);

    // 4. sequenceMaxSpanKm = 5.5 keeps ~3.57 km spread in one sequence, while default 2.5 splits it
    const spreadBase = Date.parse('2026-07-09T10:00:00Z');
    const spreadItems = [
      { lng: 14.40, mins: 0 },
      { lng: 14.425, mins: 10 },
      { lng: 14.45, mins: 20 },
    ].map((pt, idx) => {
      const obs = makeObs(350 + idx, pt.lng, 50.08, 8);
      obs.time_observed_at = new Date(spreadBase + pt.mins * 60_000).toISOString();
      obs.observed_on = '2026-07-09';
      return { obs, coordinates: obs.geojson!.coordinates };
    });
    const splitDefault = assignSequenceIds(spreadItems, 'observed');
    const groupedWide = assignSequenceIds(spreadItems, 'observed', 5.5);
    expect(splitDefault[2].seqId).not.toBe(splitDefault[0].seqId);
    expect(groupedWide[2].seqId).toBe(groupedWide[0].seqId);

    // 5. Extreme sequenceBaseZoom bounds (5.0 .. 23.0) stay smooth (< 0.20 per 50 ms) with zero off-screen drops
    const tightObs: InatObservation[] = Array.from({ length: 8 }, (_, idx) => {
      const obs = makeObs(400 + idx, 14.40 + (idx % 3) * 0.00001, 50.08 + Math.floor(idx / 3) * 0.00001, 9);
      obs.time_observed_at = new Date(spreadBase + (60 + idx) * 60_000).toISOString();
      obs.observed_on = '2026-07-09';
      return obs;
    });

    const tlMinZoom = buildTimeline(tightObs, {
      pointsPerSecond: 4,
      sequenceBaseZoom: 5.0,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    const tlMaxZoom = buildTimeline(tightObs, {
      pointsPerSecond: 4,
      sequenceBaseZoom: 23.0,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    expect(interpolateCamera(tlMinZoom.cameraKeyframes, tlMinZoom.events[0].t).zoom).toBeLessThanOrEqual(5.2);
    expect(interpolateCamera(tlMaxZoom.cameraKeyframes, tlMaxZoom.events[0].t).zoom).toBeGreaterThanOrEqual(22.5);

    for (const checkTl of [tl, tlMinZoom, tlMaxZoom]) {
      let prevZoom: number | null = null;
      for (let t = 0; t <= checkTl.duration; t += 0.05) {
        const cam = interpolateCamera(checkTl.cameraKeyframes, t);
        if (prevZoom !== null) {
          expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
        }
        prevZoom = cam.zoom;
      }

      const analysis = analyzeTimelineWindow({
        timeline: checkTl,
        currentTime: 0,
        radius: 'all',
        viewportWidth: 1102,
        viewportHeight: 510,
      });
      const out = analysis.rows.filter(
        (r) => r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA'
      );
      expect(out).toHaveLength(0);
    }
  });

  it('zooms out before fast lateral travel and scales dip proportionally on high-zoom sequences (Krok 12)', () => {
    const baseMs = Date.parse('2026-07-10T09:00:00Z');
    const observations: InatObservation[] = [];

    // Sequence 1 at zoom 18.0 around [14.40, 50.08] with a 1.5 km intra-sequence hop
    for (let i = 0; i < 4; i++) {
      const obs = makeObs(600 + i, 14.40 + i * 0.00005, 50.08, 9);
      obs.time_observed_at = new Date(baseMs + i * 60_000).toISOString();
      obs.observed_on = '2026-07-10';
      observations.push(obs);
    }
    for (let i = 0; i < 4; i++) {
      const obs = makeObs(610 + i, 14.421 + i * 0.00005, 50.08, 9); // ~1.5 km east
      obs.time_observed_at = new Date(baseMs + (10 + i) * 60_000).toISOString();
      obs.observed_on = '2026-07-10';
      observations.push(obs);
    }

    // Regional transfer (~25 km east) to Sequence 2
    for (let i = 0; i < 4; i++) {
      const obs = makeObs(620 + i, 14.77 + i * 0.00005, 50.08, 9);
      obs.time_observed_at = new Date(baseMs + (120 + i) * 60_000).toISOString();
      obs.observed_on = '2026-07-10';
      observations.push(obs);
    }

    const tl = buildTimeline(observations, {
      pointsPerSecond: 6,
      flightSpeedMultiplier: 1.0,
      sequenceBaseZoom: 18.0,
      viewportWidth: 1102,
      viewportHeight: 510,
    });

    const evSeq1PreHop = tl.events[3];
    const evSeq1PostHop = tl.events[4];
    const evSeq1End = tl.events[7];
    const evSeq2Start = tl.events[8];

    // 1. At u=0.25 of the 25 km flight, zoom has already dipped strongly (>= 60% of peak dip) while lateral progress < 15%
    const flightKf = tl.cameraKeyframes.find(
      (k) => k.flight && k.t >= evSeq1End.t && k.t < evSeq2Start.t
    )!;
    expect(flightKf).toBeDefined();
    const camStart = interpolateCamera(tl.cameraKeyframes, flightKf.t);
    const camQuarter = interpolateCamera(tl.cameraKeyframes, flightKf.t + flightKf.flight!.duration * 0.25);
    const camMid = interpolateCamera(tl.cameraKeyframes, flightKf.t + flightKf.flight!.duration * 0.5);
    const camEnd = interpolateCamera(tl.cameraKeyframes, evSeq2Start.t);

    const totalDip = (camStart.zoom + camEnd.zoom) / 2 - camMid.zoom;
    const quarterDip = camStart.zoom - camQuarter.zoom;
    expect(totalDip).toBeGreaterThanOrEqual(4.5);
    expect(quarterDip).toBeGreaterThanOrEqual(totalDip * 0.6);

    const totalDistKm = calculateDistanceKm(camStart.center, camEnd.center);
    const quarterDistKm = calculateDistanceKm(camStart.center, camQuarter.center);
    expect(quarterDistKm / totalDistKm).toBeLessThan(0.15);

    // 2. The 1.5 km hop at zoom 18.0 pulls out proportionally (>= 1.8 levels below start zoom)
    const camHopStart = interpolateCamera(tl.cameraKeyframes, evSeq1PreHop.t);
    const camHopMid = interpolateCamera(tl.cameraKeyframes, (evSeq1PreHop.t + evSeq1PostHop.t) / 2);
    expect(camHopStart.zoom - camHopMid.zoom).toBeGreaterThanOrEqual(1.8);

    // 3. Strictly smooth everywhere (< 0.20 per 50 ms)
    let prevZoom: number | null = null;
    for (let t = 0; t <= tl.duration; t += 0.05) {
      const cam = interpolateCamera(tl.cameraKeyframes, t);
      if (prevZoom !== null) {
        expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
      }
      prevZoom = cam.zoom;
    }
  });

  it('applies flightZoomOffset (-4.0 .. +3.0) smoothly without violating 50ms zoom bounds (Krok 13)', () => {
    const baseMs = Date.parse('2026-07-12T09:00:00Z');
    const observations: InatObservation[] = [];

    // Cluster 1 at [14.40, 50.08]
    for (let i = 0; i < 4; i++) {
      const obs = makeObs(700 + i, 14.40 + i * 0.0001, 50.08, 11);
      obs.time_observed_at = new Date(baseMs + i * 60_000).toISOString();
      obs.observed_on = '2026-07-12';
      observations.push(obs);
    }
    // Cluster 2 ~30 km east at [14.82, 50.08]
    for (let i = 0; i < 4; i++) {
      const obs = makeObs(710 + i, 14.82 + i * 0.0001, 50.08, 11);
      obs.time_observed_at = new Date(baseMs + (60 + i) * 60_000).toISOString();
      obs.observed_on = '2026-07-12';
      observations.push(obs);
    }

    const tlHighAlt = buildTimeline(observations, {
      pointsPerSecond: 5,
      flightSpeedMultiplier: 1.0,
      flightZoomOffset: -2.5,
      sequenceBaseZoom: 14.5,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    const tlDefault = buildTimeline(observations, {
      pointsPerSecond: 5,
      flightSpeedMultiplier: 1.0,
      flightZoomOffset: 0,
      sequenceBaseZoom: 14.5,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    const tlLowAlt = buildTimeline(observations, {
      pointsPerSecond: 5,
      flightSpeedMultiplier: 1.0,
      flightZoomOffset: 2.0,
      sequenceBaseZoom: 14.5,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    const arcFlightMidZoomOf = (tl: typeof tlDefault) => {
      const evEnd = tl.events[3];
      const kf = tl.cameraKeyframes.find((k) => k.t >= evEnd.t && k.flight && k.flight.duration > 0)!;
      return interpolateCamera(tl.cameraKeyframes, kf.t + kf.flight!.duration * 0.5).zoom;
    };

    const zHighAlt = arcFlightMidZoomOf(tlHighAlt);
    const zDefault = arcFlightMidZoomOf(tlDefault);
    const zLowAlt = arcFlightMidZoomOf(tlLowAlt);

    expect(zHighAlt).toBeLessThan(zDefault - 1.5);
    expect(zLowAlt).toBeGreaterThan(zDefault + 1.2);

    // Extreme offsets (-4.0, +3.0) at 1x and 2x speed still keep 50ms zoom delta < 0.20
    for (const offset of [-4.0, 3.0]) {
      for (const speed of [1.0, 2.0]) {
        const tlExtreme = buildTimeline(observations, {
          pointsPerSecond: 5,
          flightSpeedMultiplier: speed,
          flightZoomOffset: offset,
          sequenceBaseZoom: 15.0,
          viewportWidth: 1280,
          viewportHeight: 720,
        });
        let prevZoom: number | null = null;
        for (let t = 0; t <= tlExtreme.duration; t += 0.05) {
          const cam = interpolateCamera(tlExtreme.cameraKeyframes, t);
          if (prevZoom !== null) {
            expect(Math.abs(cam.zoom - prevZoom)).toBeLessThan(0.20);
          }
          prevZoom = cam.zoom;
        }
      }
    }
  });
});
