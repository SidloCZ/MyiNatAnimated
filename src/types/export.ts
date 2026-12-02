export type VideoAspectRatio = '16:9' | '9:16' | '1:1';

export type ExportFormat = 'mp4' | 'gif' | 'apng';

export type MapStyleKey = 'dark' | 'liberty' | 'positron' | 'bright' | 'osm';

export type PlayerLayoutMode = 'overlay' | 'split';

export type SplitPhotoScope = 'highlights' | 'all';

export type SplitPhotoQuality = 'small' | 'medium' | 'large' | 'original';

export type MapLabelLanguage = 'style' | 'en' | 'cs' | 'de' | 'es' | 'fr' | 'latin' | 'local';

export interface MapDisplaySettings {
  showPlaceLabels: boolean;           // 1. Place/settlement/city/town/village/country/state symbol layers
  labelLanguage: MapLabelLanguage;    // 2. Map label language override via MapLibre text-field expression
  showRoads: boolean;                 // 3. Roads & railways (transportation/aeroway geometry + transportation_name labels)
  showBoundaries: boolean;            // 4. Country & administrative borders (boundary layers)
  showPoiLabels: boolean;             // 5. POI, mountain_peak, water_name & aerodrome_label icons/labels
  show2dBuildingsAndLanduse: boolean; // 6. 2D building footprints (non-extrusion) & built-up landuse areas
  enable3dBuildingsAndPitch: boolean; // 7. 3D building fill-extrusions (e.g. Liberty) & camera pitch tilt (false => pitch=0)
}

export const DEFAULT_MAP_DISPLAY_SETTINGS: MapDisplaySettings = {
  showPlaceLabels: true,
  labelLanguage: 'style',
  showRoads: true,
  showBoundaries: true,
  showPoiLabels: true,
  show2dBuildingsAndLanduse: true,
  enable3dBuildingsAndPitch: true,
};

export interface ExportConfig {
  format: ExportFormat;
  aspectRatio: VideoAspectRatio;
  fps: number;
  width: number;
  height: number;
  quality: number; // 0-1
  speed?: number;
  layoutMode?: PlayerLayoutMode;
  splitPhotoScope?: SplitPhotoScope;
  splitPhotoQuality?: SplitPhotoQuality;
}

export interface ExportProgress {
  currentFrame: number;
  totalFrames: number;
  percentage: number;
  phase: 'rendering' | 'encoding' | 'muxing' | 'completed' | 'error';
  errorMessage?: string;
}
