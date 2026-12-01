import { describe, it, expect } from 'vitest';
import {
  calculateDistanceKm,
  interpolateCamera,
  detectWalkCluster,
  generateCameraKeyframes,
  calculateFlightDuration,
  calculateProgressiveZoomDip,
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
    // 1. Under 6.5 km: no flight needed (handled seamlessly by continuous local glide)
    expect(calculateFlightDuration(5.0)).toBe(0);
    expect(calculateProgressiveZoomDip(5.0, 14)).toBe(0);

    // 2. Regional transfer (6.5-40 km, e.g. 14.7 km Olomouc -> Hlubocky): calm flight (2.1 - 2.9s) & gentle dip (< 0.75)
    const dur14 = calculateFlightDuration(14.7);
    const dip14 = calculateProgressiveZoomDip(14.7, 14);
    expect(dur14).toBeGreaterThanOrEqual(2.1);
    expect(dur14).toBeLessThanOrEqual(2.9);
    expect(dip14).toBeGreaterThanOrEqual(0.4);
    expect(dip14).toBeLessThan(0.75);

    // 3. Medium-short flights (40-100 km): (2.9 - 4.4s) with moderate dip (1.1 - 2.4)
    const dur50 = calculateFlightDuration(50);
    const dip50 = calculateProgressiveZoomDip(50, 14);
    expect(dur50).toBeGreaterThanOrEqual(2.9);
    expect(dur50).toBeLessThanOrEqual(4.4);
    expect(dip50).toBeGreaterThanOrEqual(1.1);
    expect(dip50).toBeLessThanOrEqual(2.4);

    const dur80 = calculateFlightDuration(80);
    const dip80 = calculateProgressiveZoomDip(80, 14);
    expect(dur80).toBeGreaterThanOrEqual(2.9);
    expect(dur80).toBeLessThanOrEqual(4.4);
    expect(dip80).toBeGreaterThanOrEqual(1.1);
    expect(dip80).toBeLessThanOrEqual(2.4);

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
    // 25 steps walking ~8 km eastward (each step ~0.35 km, below the 2.5 km flight threshold)
    const observations: InatObservation[] = [];
    for (let i = 0; i < 25; i++) {
      observations.push(makeObs(500 + i, 14.4 + i * 0.005, 50.08 + Math.sin(i * 0.4) * 0.002, i));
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
});
