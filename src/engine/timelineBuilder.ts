import { InatObservation } from '../types/inat';
import { TimelineData, TimelinePacingSettings, ObsEvent, SoundCue } from '../types/timeline';
import { getTaxonVisuals } from '../assets/icons/taxaIcons';
import {
  generateCameraKeyframes,
  calculateDistanceKm,
  calculateFlightDuration,
  calculateLocalPanDuration,
  computePortraitZoomOffset,
  assignSequenceIds,
  SEQUENCE_MAX_SPAN_KM,
  SEQUENCE_MAX_TIME_GAP_HOURS,
  SEQUENCE_RESET_PAUSE_SEC,
  NON_SEQUENCE_ZOOM,
} from './cameraDirector';
import { filterIsolatedObservations } from '../services/spatialFilter';
import {
  combineOverlappingObservations,
  CombinedObservationGroup,
} from './overlapCombiner';

export interface TimelineBuilderOptions {
  targetDurationSeconds?: number;
  highlightPauseSeconds?: number;
  selectedHighlightIds?: Set<number>;
  sequenceType?: 'observed' | 'created';
  filterIsolated?: boolean;
  isolatedDistanceKm?: number;
  pointsPerSecond?: number;
  flightSpeedMultiplier?: number;
  flightZoomOffset?: number;
  sequenceBaseZoom?: number;
  sequenceZoomRate?: number;
  sequenceMaxSpanKm?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  combineOverlappingPoints?: boolean;
}

// Pentatonic scale frequencies in Hz (C major pentatonic across 3 octaves)
const PENTATONIC_SCALE = [
  261.63, 293.66, 329.63, 392.00, 440.00, // C4, D4, E4, G4, A4
  523.25, 587.33, 659.25, 783.99, 880.00, // C5, D5, E5, A5
  1046.50, 1174.66, 1318.51,              // C6, D6, E6
];

function getSortedObservations(
  observations: InatObservation[],
  sequenceType: 'observed' | 'created'
): { obs: InatObservation; timeMs: number }[] {
  const parsed = observations.map((obs) => {
    let rawTime = obs.time_observed_at || obs.observed_on || obs.created_at;
    if (sequenceType === 'created') {
      rawTime = obs.created_at || rawTime;
    }
    const timeMs = new Date(rawTime).getTime() || 0;
    return { obs, timeMs };
  });

  parsed.sort((a, b) => a.timeMs - b.timeMs);
  return parsed;
}

/**
 * Computes smart default pacing parameters based on dataset size, number of
 * spatial flights (>= 6.5 km), and number of featured highlight cards.
 */
export function computeAutoPacing(
  observations: InatObservation[],
  highlightCount: number,
  sequenceType: 'observed' | 'created' = 'observed'
): TimelinePacingSettings {
  const n = observations.length;
  const parsed = getSortedObservations(observations, sequenceType);

  let flightCount = 0;
  for (let i = 1; i < parsed.length; i++) {
    const prevCoords = parsed[i - 1].obs.geojson?.coordinates;
    const currCoords = parsed[i].obs.geojson?.coordinates;
    if (prevCoords && currCoords) {
      if (calculateDistanceKm(prevCoords, currCoords) >= 6.5) {
        flightCount++;
      }
    }
  }

  // Balanced sublinear point rate scaling: readable at ~3 pts/s for small runs, ~6 pts/s for 500 pts
  const rawRate = 0.95 * Math.pow(Math.max(1, n), 0.30);
  const pointsPerSecond = Math.min(7.5, Math.max(1.5, Math.round(rawRate * 2) / 2));

  let flightSpeedMultiplier = 1.0;
  if (flightCount > 50) {
    flightSpeedMultiplier = 1.2;
  } else if (flightCount > 25) {
    flightSpeedMultiplier = 1.1;
  }

  const cardDurationSeconds = highlightCount > 30 ? 1.8 : 2.0;

  return {
    isAuto: true,
    pointsPerSecond,
    flightSpeedMultiplier,
    flightZoomOffset: 0,
    cardDurationSeconds,
    sequenceBaseZoom: 14.1,
    sequenceZoomRate: 0.12,
    sequenceMaxSpanKm: SEQUENCE_MAX_SPAN_KM,
  };
}

export function buildTimeline(
  observations: InatObservation[],
  options: TimelineBuilderOptions = {}
): TimelineData {
  const {
    targetDurationSeconds,
    highlightPauseSeconds = 2.0,
    selectedHighlightIds = new Set<number>(),
    sequenceType = 'observed',
    filterIsolated = false,
    isolatedDistanceKm = 150,
    pointsPerSecond,
    flightSpeedMultiplier = 1.0,
    flightZoomOffset = 0,
    sequenceBaseZoom = 14.1,
    sequenceZoomRate = 0.12,
    sequenceMaxSpanKm = SEQUENCE_MAX_SPAN_KM,
    viewportWidth = 1280,
    viewportHeight = 720,
    combineOverlappingPoints = false,
  } = options;

  const effectiveObservations = filterIsolated
    ? filterIsolatedObservations(observations, { sequenceType, minDistanceKm: isolatedDistanceKm })
    : observations;

  if (effectiveObservations.length === 0) {
    return {
      duration: 5,
      realStartDate: '',
      realEndDate: '',
      events: [],
      cameraKeyframes: [],
      soundCues: [],
      cardDurationSeconds: highlightPauseSeconds,
      stats: {
        totalObservations: 0,
        totalSpecies: 0,
        totalPhotos: 0,
        totalFaves: 0,
        totalComments: 0,
      },
    };
  }

  // 1. Gather timestamps and sort by selected sequence
  const parsed = getSortedObservations(effectiveObservations, sequenceType);

  const realStartDate = parsed[0].obs.observed_on || parsed[0].obs.created_at || '';
  const realEndDate =
    parsed[parsed.length - 1].obs.observed_on || parsed[parsed.length - 1].obs.created_at || '';

  // Stats calculation
  const speciesSet = new Set<string>();
  let totalPhotos = 0;
  let totalFaves = 0;
  let totalComments = 0;

  for (const { obs } of parsed) {
    if (obs.taxon?.name) speciesSet.add(obs.taxon.name);
    totalPhotos += obs.photos?.length || 0;
    totalFaves += obs.faves_count || 0;
    totalComments += obs.comments_count || 0;
  }

  const portraitOffset = computePortraitZoomOffset(viewportWidth, viewportHeight);
  const effectiveBaseSeqZoom = sequenceBaseZoom + portraitOffset;
  const effectiveNonSeqZoom = NON_SEQUENCE_ZOOM + portraitOffset;

  const groups: CombinedObservationGroup[] = combineOverlappingPoints
    ? combineOverlappingObservations(
        parsed.map((p) => p.obs),
        {
          sequenceBaseZoom,
          viewportWidth,
          viewportHeight,
          selectedHighlightIds,
        }
      )
    : parsed.map((p) => ({
        representative: p.obs,
        allObservations: [p.obs],
        combinedCount: 1,
        combinedObsIds: [p.obs.id],
      }));

  // 2. Determine intra-cluster point step and flight lead time
  const highlightCount = groups.filter((g) => selectedHighlightIds.has(g.representative.id)).length;
  let actualStep: number;
  if (typeof pointsPerSecond === 'number' && pointsPerSecond > 0) {
    actualStep = 1 / Math.max(0.5, pointsPerSecond);
  } else if (typeof targetDurationSeconds === 'number') {
    const highlightBudget = highlightCount * highlightPauseSeconds;
    const normalBudget = Math.max(8, targetDurationSeconds - highlightBudget);
    const stepSec = normalBudget / Math.max(1, groups.length);
    actualStep = Math.min(0.65, Math.max(0.08, stepSec));
  } else {
    const auto = computeAutoPacing(effectiveObservations, highlightCount, sequenceType);
    actualStep = 1 / auto.pointsPerSecond;
  }

  let currentAnimTime = 0.5; // Start at 0.5s for initial camera settle
  const events: ObsEvent[] = [];
  const soundCues: SoundCue[] = [];

  let lastSoundTime = -1;
  const minSoundInterval = 0.09; // Don't overwhelm audio if hundreds of points

  // Throttle flying SVG icons (~2/3 fewer, 1 per 5 for identical taxa)
  const lastFlownTaxonTime: Record<string, number> = {};
  const countSinceLastFlown: Record<string, number> = {};
  let lastAnyIconTime = -1;

  const seqMeta = assignSequenceIds(
    groups.map((g) => ({
      obs: g.representative,
      coordinates: g.representative.geojson?.coordinates || [15.47, 49.81],
    })),
    sequenceType,
    sequenceMaxSpanKm,
    SEQUENCE_MAX_TIME_GAP_HOURS,
    6.5
  );

  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    const obs = group.representative;
    const prev = i > 0 ? groups[i - 1].representative : null;

    const isHighlight = selectedHighlightIds.has(obs.id);
    const coords: [number, number] = obs.geojson?.coordinates || [15.47, 49.81];
    const visuals = getTaxonVisuals(obs.taxon?.iconic_taxon_name, obs.taxon);

    // Allocate smooth flight time (>= 6.5 km), zoom-scaled local pan, or sequence reset pause
    if (prev && prev.geojson?.coordinates) {
      const dist = calculateDistanceKm(prev.geojson.coordinates, coords);
      const prevIsSeq = seqMeta[i - 1].seqLength >= 2;
      const currIsSeq = seqMeta[i].seqLength >= 2;
      const seqEndpointCount = (prevIsSeq ? 1 : 0) + (currIsSeq ? 1 : 0);

      const flightDuration = calculateFlightDuration(
        dist,
        flightSpeedMultiplier,
        effectiveBaseSeqZoom,
        seqEndpointCount,
        flightZoomOffset
      );
      if (flightDuration > 0) {
        currentAnimTime += flightDuration;

        // Progressive whoosh gain scaled by distance
        const whooshGain =
          dist <= 100
            ? 0.12 + 0.08 * Math.max(0, (dist - 6.5) / 93.5)
            : Math.min(0.35, 0.2 + 0.15 * Math.min(1.0, (dist - 100) / 400));

        soundCues.push({
          t: currentAnimTime - flightDuration * 0.5,
          type: 'whoosh',
          gain: Math.round(whooshGain * 100) / 100,
        });
      } else {
        const stepEffectiveZoom =
          seqEndpointCount > 0 ? effectiveBaseSeqZoom : effectiveNonSeqZoom;
        const targetPanSec = calculateLocalPanDuration(
          dist,
          stepEffectiveZoom,
          flightSpeedMultiplier,
          viewportWidth,
          flightZoomOffset
        );
        const panDuration =
          targetPanSec > 0 ? Math.max(0, targetPanSec - actualStep) : 0;
        const needsSeqResetPause =
          !seqMeta[i].timeContinuousFromPrev &&
          (seqMeta[i - 1].seqLength >= 2 || seqMeta[i].seqLength >= 2);
        currentAnimTime += needsSeqResetPause
          ? Math.max(SEQUENCE_RESET_PAUSE_SEC, panDuration)
          : panDuration;
      }
    }

    const eventTime = currentAnimTime;

    // Determine if flying SVG icon should appear (about 2/3 fewer to prevent spam)
    const iconicTaxon = obs.taxon?.iconic_taxon_name || 'unknown';
    const orderName = obs.taxon?.rank === 'order' ? obs.taxon.name : undefined;
    const taxonKey = (orderName || iconicTaxon).toLowerCase();
    const count = (countSinceLastFlown[taxonKey] || 0) + 1;
    countSinceLastFlown[taxonKey] = count;

    const timeSinceSame = eventTime - (lastFlownTaxonTime[taxonKey] ?? -999);
    const timeSinceAny = eventTime - lastAnyIconTime;

    let shouldFlyIcon = false;
    if (isHighlight) {
      shouldFlyIcon = true;
    } else if (timeSinceAny >= 0.45) {
      if (count >= 5 || timeSinceSame >= 2.5) {
        shouldFlyIcon = true;
      }
    }

    if (shouldFlyIcon) {
      lastFlownTaxonTime[taxonKey] = eventTime;
      countSinceLastFlown[taxonKey] = 0;
      lastAnyIconTime = eventTime;
    }

    const ev: ObsEvent = {
      id: obs.id,
      t: eventTime,
      observation: obs,
      coordinates: coords,
      iconicTaxon,
      orderName,
      color: visuals.color,
      favesCount: obs.faves_count || 0,
      commentsCount: obs.comments_count || 0,
      isHighlight,
      shouldFlyIcon,
      ...(combineOverlappingPoints
        ? {
            combinedCount: group.combinedCount,
            combinedObsIds: group.combinedObsIds,
          }
        : {}),
    };
    events.push(ev);

    const soundTaxonKey = ev.orderName?.toLowerCase() || ev.iconicTaxon.toLowerCase();

    // Sound cues
    if (isHighlight) {
      soundCues.push({
        t: eventTime,
        type: 'highlight',
        gain: 0.6,
        soundTaxonKey,
      });
      currentAnimTime += highlightPauseSeconds;
    } else {
      if (eventTime - lastSoundTime >= minSoundInterval) {
        const pitchIndex = (i * 2 + (obs.faves_count || 0)) % PENTATONIC_SCALE.length;
        soundCues.push({
          t: eventTime,
          type: 'pop',
          pitchFrequency: PENTATONIC_SCALE[pitchIndex],
          gain: 0.35,
          soundTaxonKey,
        });
        lastSoundTime = eventTime;
      }

      if ((obs.faves_count || 0) > 0) {
        soundCues.push({
          t: eventTime + 0.12,
          type: 'star',
          pitchFrequency: 880,
          gain: 0.2,
        });
      }

      if ((obs.comments_count || 0) > 0) {
        soundCues.push({
          t: eventTime + 0.18,
          type: 'bubble',
          pitchFrequency: 440,
          gain: 0.25,
        });
      }

      currentAnimTime += actualStep;
    }
  }

  const finalDuration = currentAnimTime + 2.0; // 2s outro hold

  // 3. Precompute cumulative counts and date for O(log N) live playback querying
  const seenSpecies = new Set<string>();
  let cumObsCount = 0;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const group = groups[i];
    cumObsCount += group.combinedCount;
    for (const underlyingObs of group.allObservations) {
      if (underlyingObs.taxon?.name) {
        seenSpecies.add(underlyingObs.taxon.name);
      }
    }
    ev.cumObsCount = cumObsCount;
    ev.cumSpeciesCount = seenSpecies.size;
    ev.dateStr =
      ev.observation.observed_on ||
      ev.observation.time_observed_at ||
      ev.observation.created_at ||
      '';
  }

  // 4. Generate smooth viewport-aware camera keyframes with continuous sequence gliding
  const cameraKeyframes = generateCameraKeyframes(events, finalDuration, {
    viewportWidth,
    viewportHeight,
    arcFlyDistanceKm: 6.5,
    flightZoomOffset,
    sequenceBaseZoom,
    maxZoom: Math.min(23.5, sequenceBaseZoom + 1.15),
    zoomInRate: sequenceZoomRate,
    sequenceMaxSpanKm,
    flightSpeedMultiplier,
    sequenceType,
  });

  soundCues.sort((a, b) => a.t - b.t);

  return {
    duration: finalDuration,
    realStartDate,
    realEndDate,
    events,
    cameraKeyframes,
    soundCues,
    cardDurationSeconds: highlightPauseSeconds,
    stats: {
      totalObservations: effectiveObservations.length,
      totalSpecies: speciesSet.size,
      totalPhotos,
      totalFaves,
      totalComments,
    },
  };
}

/**
 * Binary search to find live playback statistics (observation count, species count, date)
 * at any animation time t in O(log N).
 */
export function getPlaybackStatsAtTime(
  events: ObsEvent[],
  t: number
): { obsCount: number; speciesCount: number; dateStr: string } {
  if (events.length === 0) {
    return { obsCount: 0, speciesCount: 0, dateStr: '' };
  }

  if (t < events[0].t) {
    return {
      obsCount: 0,
      speciesCount: 0,
      dateStr: events[0].dateStr || events[0].observation.observed_on || '',
    };
  }

  const last = events[events.length - 1];
  if (t >= last.t) {
    return {
      obsCount: last.cumObsCount || events.length,
      speciesCount: last.cumSpeciesCount || 0,
      dateStr: last.dateStr || last.observation.observed_on || '',
    };
  }

  let low = 0;
  let high = events.length - 1;
  let best = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (events[mid].t <= t) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const ev = events[best];
  return {
    obsCount: ev.cumObsCount || best + 1,
    speciesCount: ev.cumSpeciesCount || 0,
    dateStr: ev.dateStr || ev.observation.observed_on || '',
  };
}

/**
 * Formats an ISO / YYYY-MM-DD date string into Czech microtypographic format (e.g. 15. 5. 2024).
 * Uses regex extraction to prevent UTC/local timezone day shifts.
 */
export function formatCzechDate(dateStr?: string): string {
  if (!dateStr) return '';

  const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    return `${day}.\u00A0${month}.\u00A0${year}`;
  }

  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const day = d.getDate();
    const month = d.getMonth() + 1;
    const year = d.getFullYear();
    return `${day}.\u00A0${month}.\u00A0${year}`;
  }

  return dateStr;
}
