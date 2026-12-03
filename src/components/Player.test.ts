import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MAP_STYLE_STORAGE_KEY,
  Player,
  buildExportFilename,
  isSimpleMapClick,
  loadSavedMapStyle,
  resolveCalendarSliceAction,
  resolveEffectivePitch,
  resolvePausedMapClickAction,
  saveMapStyle,
} from './Player';
import { SplitPreloadDialog } from './SplitPreloadDialog';
import { ObsEvent, TimelineData } from '../types/timeline';
import { InatObservation } from '../types/inat';
import { PreloadedSprites } from '../engine/spriteAtlas';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function makeEvent(id: number, t = 1): ObsEvent {
  const obs: InatObservation = {
    id,
    uuid: `uuid-${id}`,
    observed_on: '2024-06-15',
    created_at: '2024-06-15T12:00:00Z',
    geojson: { type: 'Point', coordinates: [14.4, 50.08] },
    faves_count: 2,
    comments_count: 1,
    identifications_count: 1,
    quality_grade: 'research',
    photos: [],
    taxon: {
      id: 100 + id,
      name: 'Formica rufa',
      rank: 'species',
      preferred_common_name: 'Red wood ant',
      iconic_taxon_name: 'Insecta',
    },
  };

  return {
    id,
    t,
    observation: obs,
    coordinates: [14.4, 50.08],
    iconicTaxon: 'Insecta',
    color: '#ef4444',
    favesCount: 2,
    commentsCount: 1,
    isHighlight: id % 2 === 0,
    dateStr: '2024-06-15',
  };
}

describe('Player pure helpers', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it('validates map click threshold (R1: <= 6 px and < 450 ms)', () => {
    expect(isSimpleMapClick(0, 0, 120)).toBe(true);
    expect(isSimpleMapClick(3, 4, 250)).toBe(true); // hypot(3, 4) = 5 <= 6
    expect(isSimpleMapClick(6, 0, 449)).toBe(true);
    expect(isSimpleMapClick(4, 5, 100)).toBe(false); // hypot > 6
    expect(isSimpleMapClick(0, 0, 450)).toBe(false); // elapsed >= 450
  });

  it('arbitrates paused map clicks for inspection vs playback toggle (R5)', () => {
    const ev1 = makeEvent(1, 1.0);
    const ev2 = makeEvent(2, 2.0);

    // Playing: any simple click pauses
    expect(
      resolvePausedMapClickAction({
        isPlaying: true,
        hitEvent: ev1,
        currentInspectedEvent: null,
      })
    ).toEqual({ type: 'pause', nextInspectedEvent: null });

    // Paused + hit observation: opens card without starting playback
    expect(
      resolvePausedMapClickAction({
        isPlaying: false,
        hitEvent: ev1,
        currentInspectedEvent: null,
      })
    ).toEqual({ type: 'inspect', nextInspectedEvent: ev1 });

    // Paused + hit different observation: switches inspected card
    expect(
      resolvePausedMapClickAction({
        isPlaying: false,
        hitEvent: ev2,
        currentInspectedEvent: ev1,
      })
    ).toEqual({ type: 'inspect', nextInspectedEvent: ev2 });

    // Paused + hit same observation: toggles card closed
    expect(
      resolvePausedMapClickAction({
        isPlaying: false,
        hitEvent: ev1,
        currentInspectedEvent: ev1,
      })
    ).toEqual({ type: 'close_card', nextInspectedEvent: null });

    // Paused + miss while card open: closes card without starting playback
    expect(
      resolvePausedMapClickAction({
        isPlaying: false,
        hitEvent: null,
        currentInspectedEvent: ev1,
      })
    ).toEqual({ type: 'close_card', nextInspectedEvent: null });

    // Paused + miss with no card open: toggles playback
    expect(
      resolvePausedMapClickAction({
        isPlaying: false,
        hitEvent: null,
        currentInspectedEvent: null,
      })
    ).toEqual({ type: 'toggle_play', nextInspectedEvent: null });
  });

  it('persists and restores map style safely via localStorage (R7)', () => {
    expect(loadSavedMapStyle()).toBe('dark');

    saveMapStyle('liberty');
    expect(globalThis.localStorage.getItem(MAP_STYLE_STORAGE_KEY)).toBe('liberty');
    expect(loadSavedMapStyle()).toBe('liberty');

    saveMapStyle('positron');
    expect(loadSavedMapStyle()).toBe('positron');

    globalThis.localStorage.setItem(MAP_STYLE_STORAGE_KEY, 'invalid-style');
    expect(loadSavedMapStyle()).toBe('dark');

    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(loadSavedMapStyle()).toBe('dark');
    expect(() => saveMapStyle('bright')).not.toThrow();
  });

  it('builds export filenames with empty-username datasetSlug fallback (R3/R7)', () => {
    expect(
      buildExportFilename({
        username: 'antsczech',
        datasetSlug: 'formicidae',
        aspectRatio: '16:9',
        speed: 1.0,
        extension: 'mp4',
      })
    ).toBe('myinat_antsczech_16x9.mp4');

    expect(
      buildExportFilename({
        username: '',
        datasetSlug: 'formicidae_czech_republic',
        aspectRatio: '9:16',
        speed: 1.5,
        extension: 'mp4',
      })
    ).toBe('myinat_formicidae_czech_republic_9x16_1.5x.mp4');

    expect(
      buildExportFilename({
        username: '   ',
        datasetSlug: '',
        aspectRatio: '1:1',
        speed: 1.0,
        extension: 'gif',
      })
    ).toBe('myinat_filtered_1x1.gif');
  });

  it('forces pitch=0 when enable3dBuildingsAndPitch is false (R8)', () => {
    expect(resolveEffectivePitch(35, true)).toBe(35);
    expect(resolveEffectivePitch(35, false)).toBe(0);
    expect(resolveEffectivePitch(20, false)).toBe(0);
  });

  it('synchronizes Calendar selection and Reset Range with timeline trim mode (Krok 12)', () => {
    const obsA = { ...makeEvent(1, 0).observation, observed_on: '2024-06-10', time_observed_at: '2024-06-10T10:00:00Z' };
    const obsB = { ...makeEvent(2, 1).observation, observed_on: '2024-06-15', time_observed_at: '2024-06-15T10:00:00Z' };
    const obsC = { ...makeEvent(3, 2).observation, observed_on: '2024-06-20', time_observed_at: '2024-06-20T10:00:00Z' };
    const sorted = [obsA, obsB, obsC];

    // Selecting a sub-range activates trim mode immediately
    const subAction = resolveCalendarSliceAction({
      sortedObs: sorted,
      fromIso: '2024-06-15',
      toIso: '2024-06-20',
      sequenceType: 'observed',
      minDate: '2024-06-10',
      maxDate: '2024-06-20',
    });
    expect(subAction).toEqual({
      shouldApply: true,
      nextSlice: { startIndex: 1, endIndex: 2 },
      nextTrimMode: true,
    });

    // Selecting full dataset range clears slice and disables trim mode
    const fullAction = resolveCalendarSliceAction({
      sortedObs: sorted,
      fromIso: '2024-06-10',
      toIso: '2024-06-20',
      sequenceType: 'observed',
      minDate: '2024-06-10',
      maxDate: '2024-06-20',
    });
    expect(fullAction).toEqual({
      shouldApply: true,
      nextSlice: null,
      nextTrimMode: false,
    });

    // Clicking a date with zero observations does not reset an active filter
    const emptyAction = resolveCalendarSliceAction({
      sortedObs: sorted,
      fromIso: '2024-06-12',
      toIso: '2024-06-12',
      sequenceType: 'observed',
      minDate: '2024-06-10',
      maxDate: '2024-06-20',
    });
    expect(emptyAction.shouldApply).toBe(false);
  });
});

describe('Player SSR markup integration', () => {
  it('renders datasetLabel fallback without User prefix, clickable calendar button, and layout switcher with zero emojis', () => {
    const ev = makeEvent(1, 0.5);
    const timeline: TimelineData = {
      duration: 5,
      realStartDate: '2024-06-15',
      realEndDate: '2024-06-15',
      events: [ev],
      cameraKeyframes: [{ t: 0, center: [14.4, 50.08], zoom: 12, pitch: 20, bearing: 0 }],
      soundCues: [],
      stats: {
        totalObservations: 1,
        totalSpecies: 1,
        totalPhotos: 0,
        totalFaves: 2,
        totalComments: 1,
      },
    };
    const fakeSprites = {
      taxa: new Map(),
      photos: new Map(),
      star: {} as HTMLCanvasElement,
      comment: {} as HTMLCanvasElement,
    } as PreloadedSprites;

    const html = renderToStaticMarkup(
      React.createElement(Player, {
        timeline,
        observations: [ev.observation],
        sprites: fakeSprites,
        username: '',
        datasetLabel: 'Formicidae · Czechia',
        datasetSlug: 'formicidae_czechia',
        onBack: vi.fn(),
        locale: 'en',
      })
    );

    expect(html).toContain('Formicidae · Czechia');
    expect(html).not.toContain('User:');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Overlay card');
    expect(html).toContain('Split-screen');
    expect(html).toContain('ml-auto justify-end');
    expect(html).not.toContain('accent-emerald-500');
    // Top Header Overlay Bar lives inside the Map container wrapper (after <canvas>)
    const canvasPos = html.indexOf('<canvas');
    const backBtnPos = html.indexOf('Back</button>');
    expect(canvasPos).toBeGreaterThan(-1);
    expect(backBtnPos).toBeGreaterThan(canvasPos);
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });

  it('renders SplitPreloadDialog cleanly with quality selector, counts, and zero emojis', () => {
    const dialogHtml = renderToStaticMarkup(
      React.createElement(SplitPreloadDialog, {
        isOpen: true,
        photoCount: 42,
        uncachedCount: 38,
        selectedQuality: 'medium',
        onSelectQuality: vi.fn(),
        isPreloading: false,
        progress: null,
        onPreloadAll: vi.fn(),
        onStreamOnly: vi.fn(),
        onCancelPreload: vi.fn(),
        onClose: vi.fn(),
        locale: 'cs',
      })
    );

    expect(dialogHtml).toContain('Přednačíst fotografie pro všechna pozorování?');
    expect(dialogHtml).toContain('42');
    expect(dialogHtml).toContain('Přednačíst vše');
    expect(dialogHtml).toContain('Načítat průběžně');
    expect(dialogHtml).toContain('<svg');
    expect(EMOJI_REGEX.test(dialogHtml)).toBe(false);
  });
});
