import type maplibregl from 'maplibre-gl';
import {
  DEFAULT_MAP_DISPLAY_SETTINGS,
  MapDisplaySettings,
  MapLabelLanguage,
} from '../types/export';

export const MAP_DISPLAY_SETTINGS_STORAGE_KEY = 'myinat_map_display_settings';

const VALID_LABEL_LANGUAGES: ReadonlySet<MapLabelLanguage> = new Set([
  'style',
  'en',
  'cs',
  'de',
  'es',
  'fr',
  'latin',
  'local',
]);

export type MapLayerCategory =
  | 'place_label'
  | 'road'
  | 'boundary'
  | 'poi_label'
  | 'building_2d_landuse'
  | 'building_3d'
  | 'other';

export interface MapLayerLike {
  id: string;
  type: string;
  'source-layer'?: string;
  filter?: unknown;
  layout?: Record<string, unknown>;
}

interface CachedLayerStyle {
  visibility: 'visible' | 'none';
  hasTextField: boolean;
  textField: unknown;
}

const mapStyleCache = new WeakMap<object, Map<string, CachedLayerStyle>>();

const BUILT_UP_LANDUSE_RE =
  /residential|commercial|industrial|retail|construction|suburb|urban|built[_-]?up/i;
const PLACE_ID_RE =
  /place|settlement|city|town|village|country|continent|state/i;
const BOUNDARY_ID_RE = /boundary|admin|border/i;
const ROAD_ID_RE =
  /road.*label|highway.*name|street.*label|^(?:road|highway|railway|transportation|aeroway)(?:[_-]|$)/i;
const POI_ID_RE =
  /poi|peak|water_name|waterway_label|park.*label|aerodrome/i;

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  const copy: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    copy[key] = cloneValue(val);
  }
  return copy as T;
}

function containsBuiltUpToken(value: unknown, depth = 0): boolean {
  if (depth > 16 || value === null || value === undefined) return false;
  if (typeof value === 'string') {
    return BUILT_UP_LANDUSE_RE.test(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsBuiltUpToken(item, depth + 1));
  }
  return false;
}

/**
 * Loads saved map display settings from localStorage with safe fallback.
 */
export function loadSavedMapDisplaySettings(): MapDisplaySettings {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_MAP_DISPLAY_SETTINGS };
    }
    const raw = localStorage.getItem(MAP_DISPLAY_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_MAP_DISPLAY_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<Record<keyof MapDisplaySettings, unknown>>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_MAP_DISPLAY_SETTINGS };
    }

    const lang =
      typeof parsed.labelLanguage === 'string' &&
      VALID_LABEL_LANGUAGES.has(parsed.labelLanguage as MapLabelLanguage)
        ? (parsed.labelLanguage as MapLabelLanguage)
        : DEFAULT_MAP_DISPLAY_SETTINGS.labelLanguage;

    return {
      showPlaceLabels:
        typeof parsed.showPlaceLabels === 'boolean'
          ? parsed.showPlaceLabels
          : DEFAULT_MAP_DISPLAY_SETTINGS.showPlaceLabels,
      labelLanguage: lang,
      showRoads:
        typeof parsed.showRoads === 'boolean'
          ? parsed.showRoads
          : DEFAULT_MAP_DISPLAY_SETTINGS.showRoads,
      showBoundaries:
        typeof parsed.showBoundaries === 'boolean'
          ? parsed.showBoundaries
          : DEFAULT_MAP_DISPLAY_SETTINGS.showBoundaries,
      showPoiLabels:
        typeof parsed.showPoiLabels === 'boolean'
          ? parsed.showPoiLabels
          : DEFAULT_MAP_DISPLAY_SETTINGS.showPoiLabels,
      show2dBuildingsAndLanduse:
        typeof parsed.show2dBuildingsAndLanduse === 'boolean'
          ? parsed.show2dBuildingsAndLanduse
          : DEFAULT_MAP_DISPLAY_SETTINGS.show2dBuildingsAndLanduse,
      enable3dBuildingsAndPitch:
        typeof parsed.enable3dBuildingsAndPitch === 'boolean'
          ? parsed.enable3dBuildingsAndPitch
          : DEFAULT_MAP_DISPLAY_SETTINGS.enable3dBuildingsAndPitch,
    };
  } catch {
    return { ...DEFAULT_MAP_DISPLAY_SETTINGS };
  }
}

/**
 * Persists map display settings to localStorage safely.
 */
export function saveMapDisplaySettings(settings: MapDisplaySettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MAP_DISPLAY_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Classifies an OpenFreeMap / OpenMapTiles MapLibre layer into one of the
 * controllable display categories.
 */
export function classifyMapLayer(layer: MapLayerLike): MapLayerCategory {
  const id = layer.id || '';
  const type = layer.type || '';
  const sourceLayer = layer['source-layer'] || '';

  // 7. 3D building fill-extrusions (check before 2D building footprints)
  if (type === 'fill-extrusion') {
    return 'building_3d';
  }

  // 4. Administrative & country boundaries (check before symbol place matching)
  if (sourceLayer === 'boundary' || BOUNDARY_ID_RE.test(id)) {
    return 'boundary';
  }

  // 3. Roads, railways & aeroways (geometry + transportation_name labels)
  if (
    sourceLayer === 'transportation' ||
    sourceLayer === 'aeroway' ||
    sourceLayer === 'transportation_name' ||
    ROAD_ID_RE.test(id)
  ) {
    return 'road';
  }

  // 5. POI, mountain peak, water name & aerodrome labels/icons
  if (
    sourceLayer === 'poi' ||
    sourceLayer === 'mountain_peak' ||
    sourceLayer === 'water_name' ||
    sourceLayer === 'aerodrome_label' ||
    (sourceLayer === 'park' && type === 'symbol') ||
    POI_ID_RE.test(id)
  ) {
    return 'poi_label';
  }

  // 1. Place/settlement/city/town/village/country/continent/state symbol layers
  if (
    type === 'symbol' &&
    (sourceLayer === 'place' || PLACE_ID_RE.test(id))
  ) {
    return 'place_label';
  }

  // 6. 2D building footprints & built-up landuse/landcover areas
  if (sourceLayer === 'building' || /building/i.test(id)) {
    return 'building_2d_landuse';
  }
  if (
    (sourceLayer === 'landuse' ||
      sourceLayer === 'landcover' ||
      /landuse|landcover/i.test(id)) &&
    (containsBuiltUpToken(id) || containsBuiltUpToken(layer.filter))
  ) {
    return 'building_2d_landuse';
  }

  return 'other';
}

/**
 * Builds the MapLibre `text-field` layout expression for a requested label language.
 */
export function buildLabelTextFieldExpression(
  lang: MapLabelLanguage,
  originalExpr?: unknown
): unknown {
  if (lang === 'style') {
    return originalExpr !== undefined ? cloneValue(originalExpr) : undefined;
  }
  if (lang === 'local') {
    return ['get', 'name'];
  }
  if (lang === 'latin') {
    return ['coalesce', ['get', 'name:latin'], ['get', 'name']];
  }
  return ['coalesce', ['get', `name:${lang}`], ['get', 'name:latin'], ['get', 'name']];
}

function getVisibilityForCategory(
  category: MapLayerCategory,
  settings: MapDisplaySettings
): boolean | null {
  switch (category) {
    case 'place_label':
      return settings.showPlaceLabels;
    case 'road':
      return settings.showRoads;
    case 'boundary':
      return settings.showBoundaries;
    case 'poi_label':
      return settings.showPoiLabels;
    case 'building_2d_landuse':
      return settings.show2dBuildingsAndLanduse;
    case 'building_3d':
      return settings.enable3dBuildingsAndPitch;
    case 'other':
    default:
      return null;
  }
}

function getOrCreateCacheForMap(map: object): Map<string, CachedLayerStyle> {
  let cache = mapStyleCache.get(map);
  if (!cache) {
    cache = new Map<string, CachedLayerStyle>();
    mapStyleCache.set(map, cache);
  }
  return cache;
}

/**
 * Applies all 7 MapDisplaySettings directly to the loaded MapLibre map style layers,
 * caching original visibility and `text-field` expressions per `(styleKey, layer.id)`.
 */
export function applyMapDisplaySettings(
  map: maplibregl.Map,
  settings: MapDisplaySettings,
  styleKey = 'default'
): void {
  let style: { layers?: MapLayerLike[] } | undefined;
  try {
    style = map.getStyle() as { layers?: MapLayerLike[] } | undefined;
  } catch {
    return;
  }

  const layers = style?.layers;
  if (!Array.isArray(layers) || layers.length === 0) return;

  const cache = getOrCreateCacheForMap(map);

  for (const layer of layers) {
    if (!layer || !layer.id) continue;

    const cacheKey = `${styleKey}::${layer.id}`;
    let cached = cache.get(cacheKey);
    if (!cached) {
      const rawVisibility = layer.layout?.visibility;
      const visibility: 'visible' | 'none' =
        rawVisibility === 'none' ? 'none' : 'visible';
      const rawTextField = layer.layout?.['text-field'];
      const hasTextField = rawTextField !== undefined && rawTextField !== null;

      cached = {
        visibility,
        hasTextField,
        textField: hasTextField ? cloneValue(rawTextField) : undefined,
      };
      cache.set(cacheKey, cached);
    }

    const category = classifyMapLayer(layer);
    const shouldBeVisible = getVisibilityForCategory(category, settings);
    if (shouldBeVisible !== null) {
      const targetVisibility = shouldBeVisible ? cached.visibility : 'none';
      try {
        map.setLayoutProperty(layer.id, 'visibility', targetVisibility);
      } catch {
        // Ignore transient style errors during async style swaps
      }
    }

    if (layer.type === 'symbol' && cached.hasTextField) {
      const expr = buildLabelTextFieldExpression(
        settings.labelLanguage,
        cached.textField
      );
      if (expr !== undefined) {
        try {
          map.setLayoutProperty(layer.id, 'text-field', expr);
        } catch {
          // Ignore transient style errors
        }
      }
    }
  }
}
