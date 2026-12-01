import { TimelineData, ObsEvent } from '../types/timeline';
import { calculateDistanceKm, interpolateCamera } from '../engine/cameraDirector';
import { lngLatToMercator } from '../engine/projectionClip';
import { isObservationObscured } from './inatApi';

export type DebugWindowRadius = 5 | 10 | 25 | 'all';
export type DropVisibilityStatus = 'VISIBLE' | 'EDGE' | 'OFF_SCREEN' | 'BEHIND_CAMERA';

export interface ActualMapSnapshot {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  bounds?: { west: number; south: number; east: number; north: number };
  areTilesLoaded: boolean;
}

export interface DropScreenProjection {
  x: number;
  y: number;
  w: number;
  status: DropVisibilityStatus;
  offsetSummary: string;
}

export interface DebugEventRow {
  index: number;
  displayNumber: number;
  obsId: number;
  t: number;
  dtFromPrev: number;
  distKmFromPrev: number;
  flightInfo: { duration: number; zoomDip: number; targetZoom: number } | null;
  coordinates: [number, number];
  isHighlight: boolean;
  isObscured: boolean;
  positionalAccuracy: number | null;
  taxonName: string;
  taxonRank?: string;
  commonName?: string;
  dateStr: string;
  cameraAtDrop: {
    center: [number, number];
    zoom: number;
    pitch: number;
    bearing: number;
  };
  dropScreen: DropScreenProjection;
}

export interface TimelineWindowAnalysis {
  pivotIndex: number;
  startIndex: number;
  endIndex: number;
  rows: DebugEventRow[];
}

/**
 * Returns the 0-based index of the most recent observation at or before `currentTime`.
 */
export function findPivotEventIndex(events: ObsEvent[], currentTime: number): number {
  if (events.length === 0) return -1;
  if (currentTime <= events[0].t) return 0;

  let low = 0;
  let high = events.length - 1;
  let best = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (events[mid].t <= currentTime) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

/**
 * Projects a [lng, lat] coordinate into screen pixels using MapLibre's perspective geometry
 * and reports whether it falls inside the safe viewport, near the edge, off-screen, or behind camera.
 */
export function projectAtCameraState(
  coord: [number, number],
  cam: { center: [number, number]; zoom: number; pitch: number; bearing: number },
  width: number,
  height: number
): DropScreenProjection {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);

  const centerMerc = lngLatToMercator(cam.center);
  const pointMerc = lngLatToMercator(coord);
  const worldSize = 512 * Math.pow(2, cam.zoom);

  const b = (cam.bearing * Math.PI) / 180;
  const p = (Math.max(0, Math.min(85, cam.pitch)) * Math.PI) / 180;

  const dx = (pointMerc[0] - centerMerc[0]) * worldSize;
  const dy = (pointMerc[1] - centerMerc[1]) * worldSize;

  const u = dx * Math.cos(b) + dy * Math.sin(b);
  const v = dx * Math.sin(b) - dy * Math.cos(b);

  const D = 1.5 * safeH;
  const w = D + v * Math.sin(p);

  if (w <= 0) {
    return {
      x: Number.NaN,
      y: Number.NaN,
      w,
      status: 'BEHIND_CAMERA',
      offsetSummary: 'behind-camera (w<=0)',
    };
  }

  const x = safeW / 2 + u * (D / w);
  const y = safeH / 2 - (v * Math.cos(p)) * (D / w);

  const overflows: string[] = [];
  if (x < 0) overflows.push(`left ${Math.round(x)}px`);
  if (x > safeW) overflows.push(`right +${Math.round(x - safeW)}px`);
  if (y < 0) overflows.push(`top ${Math.round(y)}px`);
  if (y > safeH) overflows.push(`bottom +${Math.round(y - safeH)}px`);

  if (overflows.length > 0) {
    return {
      x,
      y,
      w,
      status: 'OFF_SCREEN',
      offsetSummary: `off-screen (${overflows.join(', ')})`,
    };
  }

  const marginX = safeW * 0.08;
  const marginY = safeH * 0.08;
  const edgeNotes: string[] = [];
  if (x < marginX) edgeNotes.push(`left ${Math.round(x)}px`);
  if (x > safeW - marginX) edgeNotes.push(`right ${Math.round(safeW - x)}px`);
  if (y < marginY) edgeNotes.push(`top ${Math.round(y)}px`);
  if (y > safeH - marginY) edgeNotes.push(`bottom ${Math.round(safeH - y)}px`);

  if (edgeNotes.length > 0) {
    return {
      x,
      y,
      w,
      status: 'EDGE',
      offsetSummary: `edge (${edgeNotes.join(', ')})`,
    };
  }

  return {
    x,
    y,
    w,
    status: 'VISIBLE',
    offsetSummary: 'in-bounds',
  };
}

export function analyzeTimelineWindow(params: {
  timeline: TimelineData;
  currentTime: number;
  radius: DebugWindowRadius;
  viewportWidth: number;
  viewportHeight: number;
}): TimelineWindowAnalysis {
  const { timeline, currentTime, radius, viewportWidth, viewportHeight } = params;
  const events = timeline.events;
  const pivotIndex = findPivotEventIndex(events, currentTime);

  if (events.length === 0 || pivotIndex < 0) {
    return { pivotIndex: -1, startIndex: 0, endIndex: -1, rows: [] };
  }

  const startIndex = radius === 'all' ? 0 : Math.max(0, pivotIndex - radius);
  const endIndex = radius === 'all' ? events.length - 1 : Math.min(events.length - 1, pivotIndex + radius);

  const rows: DebugEventRow[] = [];

  for (let i = startIndex; i <= endIndex; i++) {
    const ev = events[i];
    const prevEv = i > 0 ? events[i - 1] : null;
    const dtFromPrev = prevEv ? ev.t - prevEv.t : ev.t;
    const distKmFromPrev = prevEv ? calculateDistanceKm(prevEv.coordinates, ev.coordinates) : 0;

    const prevT = prevEv ? prevEv.t : 0;
    let flightInfo: DebugEventRow['flightInfo'] = null;
    for (const kf of timeline.cameraKeyframes) {
      if (kf.flight) {
        const arrivalT = kf.t + kf.flight.duration;
        if (arrivalT >= prevT - 0.05 && arrivalT <= ev.t + 0.05) {
          flightInfo = {
            duration: kf.flight.duration,
            zoomDip: kf.flight.zoomDip,
            targetZoom: kf.flight.targetZoom,
          };
          break;
        }
      }
    }

    const camAtDrop = interpolateCamera(timeline.cameraKeyframes, ev.t);
    const dropScreen = projectAtCameraState(
      ev.coordinates,
      {
        center: camAtDrop.center,
        zoom: camAtDrop.zoom,
        pitch: camAtDrop.pitch,
        bearing: camAtDrop.bearing,
      },
      viewportWidth,
      viewportHeight
    );

    rows.push({
      index: i,
      displayNumber: i + 1,
      obsId: ev.id,
      t: ev.t,
      dtFromPrev,
      distKmFromPrev,
      flightInfo,
      coordinates: ev.coordinates,
      isHighlight: ev.isHighlight,
      isObscured: isObservationObscured(ev.observation),
      positionalAccuracy: ev.observation.positional_accuracy ?? null,
      taxonName: ev.observation.taxon?.name || 'Unknown taxon',
      taxonRank: ev.observation.taxon?.rank,
      commonName: ev.observation.taxon?.preferred_common_name,
      dateStr: ev.dateStr || ev.observation.observed_on || ev.observation.created_at || '',
      cameraAtDrop: {
        center: camAtDrop.center,
        zoom: camAtDrop.zoom,
        pitch: camAtDrop.pitch,
        bearing: camAtDrop.bearing,
      },
      dropScreen,
    });
  }

  return { pivotIndex, startIndex, endIndex, rows };
}

export function formatDebugReportMarkdown(input: {
  username: string;
  timeline: TimelineData;
  currentTime: number;
  playbackSpeed: number;
  mapStyle: string;
  isUserExploring: boolean;
  viewportWidth: number;
  viewportHeight: number;
  dpr: number;
  actualMap: ActualMapSnapshot | null;
  radius: DebugWindowRadius;
  pivotIndex: number;
  rows: DebugEventRow[];
  flaggedIndices: Set<number>;
  problemTags: string[];
  userNote: string;
}): string {
  const {
    username,
    timeline,
    currentTime,
    playbackSpeed,
    mapStyle,
    isUserExploring,
    viewportWidth,
    viewportHeight,
    dpr,
    actualMap,
    radius,
    pivotIndex,
    rows,
    flaggedIndices,
    problemTags,
    userNote,
  } = input;

  const highlightCount = timeline.events.filter((e) => e.isHighlight).length;
  const aspectRatio = (viewportWidth / Math.max(1, viewportHeight)).toFixed(2);
  const camAtPause = interpolateCamera(timeline.cameraKeyframes, currentTime);

  const lines: string[] = [];

  lines.push('# MyiNatAnimated - Diagnostic Debug Report');
  lines.push('');
  lines.push(`- **Generated:** ${new Date().toISOString()}`);
  lines.push(`- **User:** ${username || 'N/A'}`);
  lines.push(
    `- **Dataset:** ${timeline.events.length} events (${highlightCount} highlights), duration ${timeline.duration.toFixed(2)}s (${timeline.realStartDate || '?'} to ${timeline.realEndDate || '?'})`
  );
  lines.push(
    `- **Paused At:** t=${currentTime.toFixed(2)}s (pivot #${pivotIndex >= 0 ? pivotIndex + 1 : 'N/A'}, window=${radius === 'all' ? 'all' : `+-${radius}`})`
  );
  lines.push(
    `- **Playback & Map:** speed=${playbackSpeed}x, style=${mapStyle}, isUserExploring=${isUserExploring}, areTilesLoaded=${actualMap ? actualMap.areTilesLoaded : 'unknown'}`
  );
  lines.push(
    `- **Viewport:** ${Math.round(viewportWidth)}x${Math.round(viewportHeight)} CSS px (aspect ${aspectRatio}, DPR ${dpr})`
  );
  lines.push('');

  lines.push('## Reported Issue');
  lines.push(`- **Tags:** ${problemTags.length > 0 ? problemTags.join(', ') : 'None selected'}`);
  const cleanNote = userNote.trim();
  lines.push(`- **User Note:**`);
  if (cleanNote) {
    for (const noteLine of cleanNote.split(/\r?\n/)) {
      lines.push(`  > ${noteLine}`);
    }
  } else {
    lines.push('  > (no description provided)');
  }
  lines.push('');

  lines.push('## Camera State at Pause');
  lines.push(
    `- **Interpolated Keyframe Camera (t=${currentTime.toFixed(2)}s):** center=[${camAtPause.center[0].toFixed(5)}, ${camAtPause.center[1].toFixed(5)}], zoom=${camAtPause.zoom.toFixed(2)}, pitch=${camAtPause.pitch.toFixed(1)}, bearing=${camAtPause.bearing.toFixed(1)}`
  );
  if (actualMap) {
    lines.push(
      `- **Actual MapLibre Camera:** center=[${actualMap.center[0].toFixed(5)}, ${actualMap.center[1].toFixed(5)}], zoom=${actualMap.zoom.toFixed(2)}, pitch=${actualMap.pitch.toFixed(1)}, bearing=${actualMap.bearing.toFixed(1)}`
    );
    if (actualMap.bounds) {
      const b = actualMap.bounds;
      lines.push(
        `- **Visible Bounds:** W=${b.west.toFixed(4)}, S=${b.south.toFixed(4)}, E=${b.east.toFixed(4)}, N=${b.north.toFixed(4)}`
      );
    }
  }
  lines.push('');

  const flaggedRows = rows.filter(
    (r) =>
      flaggedIndices.has(r.index) ||
      r.dropScreen.status === 'OFF_SCREEN' ||
      r.dropScreen.status === 'BEHIND_CAMERA'
  );

  if (flaggedRows.length > 0) {
    lines.push('## Flagged & Off-Screen Observations');
    for (const r of flaggedRows) {
      const isUserFlagged = flaggedIndices.has(r.index);
      const labels: string[] = [];
      if (isUserFlagged) labels.push('USER_FLAGGED');
      if (r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA') {
        labels.push(r.dropScreen.status);
      }
      const flightDesc = r.flightInfo
        ? `flight ${r.flightInfo.duration.toFixed(2)}s (dip=${r.flightInfo.zoomDip.toFixed(2)}, targetZoom=${r.flightInfo.targetZoom.toFixed(2)})`
        : 'no-flight';
      const xyDesc = Number.isFinite(r.dropScreen.x)
        ? `(${Math.round(r.dropScreen.x)}, ${Math.round(r.dropScreen.y)})`
        : '(behind)';
      const accDesc = r.positionalAccuracy !== null ? `acc=${r.positionalAccuracy}m` : 'acc=n/a';
      lines.push(
        `- **#${r.displayNumber} [${labels.join(', ')}]** obs=${r.obsId} (*${r.taxonName}*, ${r.dateStr}) at t=${r.t.toFixed(2)}s | dt=+${r.dtFromPrev.toFixed(2)}s | dist=${r.distKmFromPrev.toFixed(2)} km | ${flightDesc} | dropXY=${xyDesc} [${r.dropScreen.offsetSummary}] | obscured=${r.isObscured} (${accDesc}) | coords=[${r.coordinates[0].toFixed(5)}, ${r.coordinates[1].toFixed(5)}]`
      );
    }
    lines.push('');
  }

  lines.push('## Observation Window');
  lines.push(
    '| # | Role | Obs ID | t (s) | dt (s) | dist (km) | Flight | Cam Zoom | Drop XY | Drop Status | Obscured | Taxon | Coords [lng, lat] |'
  );
  lines.push(
    '| ---: | :--- | ---: | ---: | ---: | ---: | :--- | ---: | :--- | :--- | :--- | :--- | :--- |'
  );

  for (const r of rows) {
    const roles: string[] = [];
    if (r.index === pivotIndex) roles.push('PIVOT');
    if (flaggedIndices.has(r.index)) roles.push('FLAG');
    if (r.isHighlight) roles.push('HL');
    const roleStr = roles.length > 0 ? roles.join(',') : '-';

    const flightStr = r.flightInfo
      ? `${r.flightInfo.duration.toFixed(2)}s (dip ${r.flightInfo.zoomDip.toFixed(1)})`
      : '-';

    const dropXyStr = Number.isFinite(r.dropScreen.x)
      ? `${Math.round(r.dropScreen.x)},${Math.round(r.dropScreen.y)}`
      : 'behind';

    const obsStr = r.isObscured
      ? `yes (${r.positionalAccuracy ?? '?'}m)`
      : r.positionalAccuracy !== null
      ? `no (${r.positionalAccuracy}m)`
      : 'no';

    const safeTaxon = r.taxonName.replace(/\|/g, '/');
    const coordsStr = `${r.coordinates[0].toFixed(4)}, ${r.coordinates[1].toFixed(4)}`;

    lines.push(
      `| ${r.displayNumber} | ${roleStr} | ${r.obsId} | ${r.t.toFixed(2)} | +${r.dtFromPrev.toFixed(2)} | ${r.distKmFromPrev.toFixed(2)} | ${flightStr} | ${r.cameraAtDrop.zoom.toFixed(2)} | ${dropXyStr} | ${r.dropScreen.offsetSummary} | ${obsStr} | ${safeTaxon} | ${coordsStr} |`
    );
  }
  lines.push('');

  const minT = rows.length > 0 ? rows[0].t - 6 : currentTime - 10;
  const maxT = rows.length > 0 ? rows[rows.length - 1].t + 6 : currentTime + 10;
  const surroundingKeyframes = timeline.cameraKeyframes
    .filter((kf) => kf.t >= minT && kf.t <= maxT)
    .map((kf) => ({
      t: Number(kf.t.toFixed(3)),
      center: [Number(kf.center[0].toFixed(5)), Number(kf.center[1].toFixed(5))],
      zoom: Number(kf.zoom.toFixed(2)),
      pitch: Number(kf.pitch.toFixed(1)),
      ...(kf.flight
        ? {
            flight: {
              duration: Number(kf.flight.duration.toFixed(2)),
              targetCenter: [
                Number(kf.flight.targetCenter[0].toFixed(5)),
                Number(kf.flight.targetCenter[1].toFixed(5)),
              ],
              targetZoom: Number(kf.flight.targetZoom.toFixed(2)),
              zoomDip: Number(kf.flight.zoomDip.toFixed(2)),
            },
          }
        : {}),
    }));

  lines.push('## Surrounding Camera Keyframes');
  lines.push('```json');
  lines.push(JSON.stringify(surroundingKeyframes, null, 2));
  lines.push('```');

  return lines.join('\n');
}
