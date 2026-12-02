import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type maplibregl from 'maplibre-gl';
import {
  MAP_DISPLAY_SETTINGS_STORAGE_KEY,
  MapLayerLike,
  applyMapDisplaySettings,
  buildLabelTextFieldExpression,
  classifyMapLayer,
  loadSavedMapDisplaySettings,
  saveMapDisplaySettings,
} from './mapStyleController';
import { DEFAULT_MAP_DISPLAY_SETTINGS, MapDisplaySettings } from '../types/export';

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

function createMockMap(initialLayers: MapLayerLike[]) {
  const layers = initialLayers.map((layer) => ({
    ...layer,
    layout: layer.layout ? { ...layer.layout } : undefined,
  }));
  const calls: Array<{ layerId: string; name: string; value: unknown }> = [];

  const map = {
    getStyle: () => ({ layers }),
    setLayoutProperty: (layerId: string, name: string, value: unknown) => {
      calls.push({ layerId, name, value });
      // Simulate MapLibre mutating the live style layer layout in-place
      const target = layers.find((l) => l.id === layerId);
      if (target) {
        if (!target.layout) target.layout = {};
        target.layout[name] = value;
      }
    },
  } as unknown as maplibregl.Map;

  return { map, layers, calls };
}

describe('mapStyleController storage', () => {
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

  it('returns DEFAULT_MAP_DISPLAY_SETTINGS when storage is empty or unavailable', () => {
    expect(loadSavedMapDisplaySettings()).toEqual(DEFAULT_MAP_DISPLAY_SETTINGS);

    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(loadSavedMapDisplaySettings()).toEqual(DEFAULT_MAP_DISPLAY_SETTINGS);
  });

  it('round-trips valid settings via localStorage', () => {
    const custom: MapDisplaySettings = {
      showPlaceLabels: false,
      labelLanguage: 'cs',
      showRoads: false,
      showBoundaries: true,
      showPoiLabels: false,
      show2dBuildingsAndLanduse: false,
      enable3dBuildingsAndPitch: false,
    };

    saveMapDisplaySettings(custom);
    expect(globalThis.localStorage.getItem(MAP_DISPLAY_SETTINGS_STORAGE_KEY)).toBeTruthy();
    expect(loadSavedMapDisplaySettings()).toEqual(custom);
  });

  it('falls back safely on corrupted JSON or invalid field types', () => {
    globalThis.localStorage.setItem(MAP_DISPLAY_SETTINGS_STORAGE_KEY, '{bad json');
    expect(loadSavedMapDisplaySettings()).toEqual(DEFAULT_MAP_DISPLAY_SETTINGS);

    globalThis.localStorage.setItem(
      MAP_DISPLAY_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        showPlaceLabels: false,
        labelLanguage: 'klingon',
        showRoads: 'yes',
        enable3dBuildingsAndPitch: false,
      })
    );
    expect(loadSavedMapDisplaySettings()).toEqual({
      ...DEFAULT_MAP_DISPLAY_SETTINGS,
      showPlaceLabels: false,
      enable3dBuildingsAndPitch: false,
    });
  });

  it('does not throw when localStorage throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new Error('Quota denied');
        },
        setItem: () => {
          throw new Error('Quota exceeded');
        },
      },
      configurable: true,
      writable: true,
    });

    expect(() => saveMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS)).not.toThrow();
    expect(loadSavedMapDisplaySettings()).toEqual(DEFAULT_MAP_DISPLAY_SETTINGS);
  });
});

describe('classifyMapLayer', () => {
  it('classifies place label symbol layers', () => {
    expect(
      classifyMapLayer({ id: 'place_city', type: 'symbol', 'source-layer': 'place' })
    ).toBe('place_label');
    expect(
      classifyMapLayer({ id: 'label_town', type: 'symbol' })
    ).toBe('place_label');
    expect(
      classifyMapLayer({ id: 'country-label', type: 'symbol' })
    ).toBe('place_label');
  });

  it('classifies boundaries including country/state line layers without misclassifying as places', () => {
    expect(
      classifyMapLayer({ id: 'boundary_country', type: 'line', 'source-layer': 'boundary' })
    ).toBe('boundary');
    expect(
      classifyMapLayer({ id: 'boundary_state', type: 'line' })
    ).toBe('boundary');
    expect(
      classifyMapLayer({ id: 'admin_level_2', type: 'line' })
    ).toBe('boundary');
  });

  it('classifies road, railway, aeroway, and transportation_name layers', () => {
    expect(
      classifyMapLayer({ id: 'road_primary', type: 'line', 'source-layer': 'transportation' })
    ).toBe('road');
    expect(
      classifyMapLayer({ id: 'aeroway_runway', type: 'line', 'source-layer': 'aeroway' })
    ).toBe('road');
    expect(
      classifyMapLayer({ id: 'highway_name_other', type: 'symbol', 'source-layer': 'transportation_name' })
    ).toBe('road');
    expect(
      classifyMapLayer({ id: 'street_label_minor', type: 'symbol' })
    ).toBe('road');
  });

  it('classifies POI, peak, water name, and aerodrome_label layers', () => {
    expect(
      classifyMapLayer({ id: 'poi_r1', type: 'symbol', 'source-layer': 'poi' })
    ).toBe('poi_label');
    expect(
      classifyMapLayer({ id: 'mountain_peak', type: 'symbol', 'source-layer': 'mountain_peak' })
    ).toBe('poi_label');
    expect(
      classifyMapLayer({ id: 'water_name_lake', type: 'symbol', 'source-layer': 'water_name' })
    ).toBe('poi_label');
    expect(
      classifyMapLayer({ id: 'airport_label', type: 'symbol', 'source-layer': 'aerodrome_label' })
    ).toBe('poi_label');
    expect(
      classifyMapLayer({ id: 'park_label', type: 'symbol', 'source-layer': 'park' })
    ).toBe('poi_label');
  });

  it('classifies 2D buildings and built-up landuse separately from 3D buildings and natural landcover', () => {
    expect(
      classifyMapLayer({ id: 'building', type: 'fill', 'source-layer': 'building' })
    ).toBe('building_2d_landuse');
    expect(
      classifyMapLayer({ id: 'building-3d', type: 'fill-extrusion', 'source-layer': 'building' })
    ).toBe('building_3d');
    expect(
      classifyMapLayer({ id: 'landuse_residential', type: 'fill', 'source-layer': 'landuse' })
    ).toBe('building_2d_landuse');
    expect(
      classifyMapLayer({
        id: 'landuse_urban_fill',
        type: 'fill',
        'source-layer': 'landuse',
        filter: ['in', 'class', 'commercial', 'industrial'],
      })
    ).toBe('building_2d_landuse');
    expect(
      classifyMapLayer({
        id: 'landcover_wood',
        type: 'fill',
        'source-layer': 'landcover',
        filter: ['==', 'class', 'wood'],
      })
    ).toBe('other');
    expect(
      classifyMapLayer({ id: 'water', type: 'fill', 'source-layer': 'water' })
    ).toBe('other');
  });
});

describe('buildLabelTextFieldExpression', () => {
  it('returns cloned original expression for style', () => {
    const orig = ['coalesce', ['get', 'name:en'], ['get', 'name']];
    const result = buildLabelTextFieldExpression('style', orig);
    expect(result).toEqual(orig);
    expect(result).not.toBe(orig);
    expect(buildLabelTextFieldExpression('style')).toBeUndefined();
  });

  it('builds local, latin, and language-specific coalesce expressions', () => {
    expect(buildLabelTextFieldExpression('local')).toEqual(['get', 'name']);
    expect(buildLabelTextFieldExpression('latin')).toEqual([
      'coalesce',
      ['get', 'name:latin'],
      ['get', 'name'],
    ]);
    for (const lang of ['en', 'cs', 'de', 'es', 'fr'] as const) {
      expect(buildLabelTextFieldExpression(lang)).toEqual([
        'coalesce',
        ['get', `name:${lang}`],
        ['get', 'name:latin'],
        ['get', 'name'],
      ]);
    }
  });
});

describe('applyMapDisplaySettings', () => {
  it('toggles visibility for all 6 layer groups and preserves base none visibility and unrelated layers', () => {
    const { map, layers } = createMockMap([
      {
        id: 'background',
        type: 'background',
      },
      {
        id: 'water',
        type: 'fill',
        'source-layer': 'water',
      },
      {
        id: 'place_city',
        type: 'symbol',
        'source-layer': 'place',
        layout: { visibility: 'visible', 'text-field': '{name:latin}' },
      },
      {
        id: 'place_hamlet_hidden',
        type: 'symbol',
        'source-layer': 'place',
        layout: { visibility: 'none', 'text-field': '{name}' },
      },
      {
        id: 'road_primary',
        type: 'line',
        'source-layer': 'transportation',
      },
      {
        id: 'boundary_country',
        type: 'line',
        'source-layer': 'boundary',
      },
      {
        id: 'poi_park',
        type: 'symbol',
        'source-layer': 'poi',
        layout: { 'text-field': ['get', 'name'] },
      },
      {
        id: 'building_2d',
        type: 'fill',
        'source-layer': 'building',
      },
      {
        id: 'landuse_industrial',
        type: 'fill',
        'source-layer': 'landuse',
        filter: ['==', 'class', 'industrial'],
      },
      {
        id: 'building_3d',
        type: 'fill-extrusion',
        'source-layer': 'building',
      },
    ]);

    // Turn everything off
    applyMapDisplaySettings(
      map,
      {
        showPlaceLabels: false,
        labelLanguage: 'cs',
        showRoads: false,
        showBoundaries: false,
        showPoiLabels: false,
        show2dBuildingsAndLanduse: false,
        enable3dBuildingsAndPitch: false,
      },
      'liberty'
    );

    const byId = (id: string) => layers.find((l) => l.id === id)!;
    expect(byId('background').layout?.visibility).toBeUndefined();
    expect(byId('water').layout?.visibility).toBeUndefined();
    expect(byId('place_city').layout?.visibility).toBe('none');
    expect(byId('place_hamlet_hidden').layout?.visibility).toBe('none');
    expect(byId('road_primary').layout?.visibility).toBe('none');
    expect(byId('boundary_country').layout?.visibility).toBe('none');
    expect(byId('poi_park').layout?.visibility).toBe('none');
    expect(byId('building_2d').layout?.visibility).toBe('none');
    expect(byId('landuse_industrial').layout?.visibility).toBe('none');
    expect(byId('building_3d').layout?.visibility).toBe('none');

    // Text-field updated for symbol layers with text-field
    expect(byId('place_city').layout?.['text-field']).toEqual([
      'coalesce',
      ['get', 'name:cs'],
      ['get', 'name:latin'],
      ['get', 'name'],
    ]);
    expect(byId('poi_park').layout?.['text-field']).toEqual([
      'coalesce',
      ['get', 'name:cs'],
      ['get', 'name:latin'],
      ['get', 'name'],
    ]);

    // Restore defaults: base 'none' stays 'none', original text-field restored
    applyMapDisplaySettings(map, DEFAULT_MAP_DISPLAY_SETTINGS, 'liberty');

    expect(byId('place_city').layout?.visibility).toBe('visible');
    expect(byId('place_hamlet_hidden').layout?.visibility).toBe('none');
    expect(byId('road_primary').layout?.visibility).toBe('visible');
    expect(byId('boundary_country').layout?.visibility).toBe('visible');
    expect(byId('poi_park').layout?.visibility).toBe('visible');
    expect(byId('building_2d').layout?.visibility).toBe('visible');
    expect(byId('landuse_industrial').layout?.visibility).toBe('visible');
    expect(byId('building_3d').layout?.visibility).toBe('visible');
    expect(byId('place_city').layout?.['text-field']).toBe('{name:latin}');
    expect(byId('poi_park').layout?.['text-field']).toEqual(['get', 'name']);
  });

  it('caches original layout independently per styleKey', () => {
    const sharedLayerDark: MapLayerLike = {
      id: 'place_city',
      type: 'symbol',
      'source-layer': 'place',
      layout: { 'text-field': '{name:dark}' },
    };
    const sharedLayerPositron: MapLayerLike = {
      id: 'place_city',
      type: 'symbol',
      'source-layer': 'place',
      layout: { 'text-field': '{name:positron}' },
    };

    let currentLayers = [sharedLayerDark];
    const map = {
      getStyle: () => ({ layers: currentLayers }),
      setLayoutProperty: (layerId: string, name: string, value: unknown) => {
        const target = currentLayers.find((l) => l.id === layerId);
        if (target?.layout) target.layout[name] = value;
      },
    } as unknown as maplibregl.Map;

    applyMapDisplaySettings(map, { ...DEFAULT_MAP_DISPLAY_SETTINGS, labelLanguage: 'en' }, 'dark');
    expect(sharedLayerDark.layout?.['text-field']).toEqual([
      'coalesce',
      ['get', 'name:en'],
      ['get', 'name:latin'],
      ['get', 'name'],
    ]);

    // Switch style to positron with same layer ID
    currentLayers = [sharedLayerPositron];
    applyMapDisplaySettings(map, { ...DEFAULT_MAP_DISPLAY_SETTINGS, labelLanguage: 'local' }, 'positron');
    expect(sharedLayerPositron.layout?.['text-field']).toEqual(['get', 'name']);

    // Restore positron back to 'style'
    applyMapDisplaySettings(map, { ...DEFAULT_MAP_DISPLAY_SETTINGS, labelLanguage: 'style' }, 'positron');
    expect(sharedLayerPositron.layout?.['text-field']).toBe('{name:positron}');

    // Switch back to dark and restore 'style'
    currentLayers = [sharedLayerDark];
    applyMapDisplaySettings(map, { ...DEFAULT_MAP_DISPLAY_SETTINGS, labelLanguage: 'style' }, 'dark');
    expect(sharedLayerDark.layout?.['text-field']).toBe('{name:dark}');
  });

  it('handles map.getStyle or map.setLayoutProperty failures safely', () => {
    const throwingMap = {
      getStyle: () => {
        throw new Error('Style not ready');
      },
      setLayoutProperty: () => {
        throw new Error('Failed');
      },
    } as unknown as maplibregl.Map;

    expect(() =>
      applyMapDisplaySettings(throwingMap, DEFAULT_MAP_DISPLAY_SETTINGS, 'dark')
    ).not.toThrow();

    const throwingPropMap = {
      getStyle: () => ({
        layers: [
          {
            id: 'place_city',
            type: 'symbol',
            'source-layer': 'place',
            layout: { 'text-field': '{name}' },
          },
        ],
      }),
      setLayoutProperty: () => {
        throw new Error('Transient layer error');
      },
    } as unknown as maplibregl.Map;

    expect(() =>
      applyMapDisplaySettings(throwingPropMap, { ...DEFAULT_MAP_DISPLAY_SETTINGS, labelLanguage: 'cs' }, 'dark')
    ).not.toThrow();
  });
});
