import { describe, it, expect } from 'vitest';
import { findObservationAtPoint } from './hitTest';
import { ObsEvent } from '../types/timeline';

function makeEvent(
  id: number,
  t: number,
  coordinates: [number, number],
  isHighlight = false
): ObsEvent {
  return {
    id,
    t,
    coordinates,
    iconicTaxon: 'Insecta',
    color: '#74ac00',
    favesCount: 0,
    commentsCount: 0,
    isHighlight,
    observation: {
      id,
      uuid: `uuid-${id}`,
      observed_on: '2026-06-15',
      created_at: '2026-06-15T12:00:00Z',
      quality_grade: 'research',
      photos: [],
      geojson: { type: 'Point', coordinates },
      faves_count: 0,
      comments_count: 0,
      identifications_count: 1,
    },
  };
}

const identityProject = ([x, y]: [number, number]) => ({ x, y });

describe('findObservationAtPoint', () => {
  it('returns null when no events exist or none are within hitRadiusPx', () => {
    expect(findObservationAtPoint([], 10, 100, 100, identityProject)).toBeNull();

    const events = [makeEvent(1, 2, [100, 100])];
    expect(findObservationAtPoint(events, 5, 120, 100, identityProject, 14)).toBeNull();
    expect(findObservationAtPoint(events, 5, 114.1, 100, identityProject, 14)).toBeNull();
  });

  it('ignores future events with ev.t > currentTime and includes ev.t === currentTime', () => {
    const events = [
      makeEvent(1, 5.0, [100, 100]),
      makeEvent(2, 6.0, [100, 100]), // exact click match, but in the future at t=5
    ];

    const resAt5 = findObservationAtPoint(events, 5.0, 103, 100, identityProject, 14);
    expect(resAt5?.event.id).toBe(1);
    expect(resAt5?.distancePx).toBeCloseTo(3, 5);

    const resAt6 = findObservationAtPoint(events, 6.0, 103, 100, identityProject, 14);
    expect(resAt6?.event.id).toBe(2);
  });

  it('skips non-finite projected coordinates safely', () => {
    const events = [
      makeEvent(1, 1, [NaN, 100]),
      makeEvent(2, 2, [100, Infinity]),
      makeEvent(3, 3, [105, 100]),
    ];

    const res = findObservationAtPoint(events, 5, 100, 100, identityProject, 14);
    expect(res?.event.id).toBe(3);
    expect(res?.distancePx).toBeCloseTo(5, 5);

    expect(findObservationAtPoint(events, 5, NaN, 100, identityProject, 14)).toBeNull();
  });

  it('picks the closest match when distance difference exceeds 2 px', () => {
    const events = [
      makeEvent(1, 1, [102, 100], false), // 2 px away
      makeEvent(2, 5, [105, 100], true),  // 5 px away (diff = 3 px > 2 px)
    ];

    const res = findObservationAtPoint(events, 10, 100, 100, identityProject, 14);
    expect(res?.event.id).toBe(1);
  });

  it('breaks near-ties (<= 2 px) in favor of isHighlight, then later ev.t, then smaller distance', () => {
    // 1. Highlight beats non-highlight within 2 px
    const eventsHighlight = [
      makeEvent(1, 10, [102, 100], false), // 2.0 px, newer, non-highlight
      makeEvent(2, 3, [103.5, 100], true), // 3.5 px (diff 1.5 <= 2 px), highlight
    ];
    expect(
      findObservationAtPoint(eventsHighlight, 12, 100, 100, identityProject)?.event.id
    ).toBe(2);
    // Order-independent check
    expect(
      findObservationAtPoint([...eventsHighlight].reverse(), 12, 100, 100, identityProject)?.event.id
    ).toBe(2);

    // 2. Later ev.t beats earlier ev.t when highlight status matches within 2 px
    const eventsTime = [
      makeEvent(10, 2, [101, 100], false), // 1.0 px, earlier
      makeEvent(11, 8, [103, 100], false), // 3.0 px (diff 2.0 <= 2 px), later
    ];
    expect(
      findObservationAtPoint(eventsTime, 10, 100, 100, identityProject)?.event.id
    ).toBe(11);

    // 3. Smaller exact distance breaks ties when isHighlight and ev.t are equal
    const eventsSameTime = [
      makeEvent(20, 4, [104, 100], false), // 4.0 px
      makeEvent(21, 4, [102.5, 100], false), // 2.5 px
    ];
    expect(
      findObservationAtPoint(eventsSameTime, 10, 100, 100, identityProject)?.event.id
    ).toBe(21);
  });
});
