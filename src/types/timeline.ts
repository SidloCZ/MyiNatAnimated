import { InatObservation } from './inat';

export interface CameraFlight {
  duration: number; // Flight duration in seconds
  targetCenter: [number, number]; // [lng, lat]
  targetZoom: number;
  zoomDip: number; // How many zoom levels camera pulls back at peak cruise altitude
  targetPitch: number;
}

export interface CameraKeyframe {
  t: number; // Animation time in seconds
  center: [number, number]; // [lng, lat]
  zoom: number;
  pitch: number;
  bearing: number;
  flight?: CameraFlight;
}

export type SoundSetKey = 'classic' | 'taxon' | 'zen';

export interface ObsEvent {
  id: number;
  t: number; // Animation time when observation triggers (seconds)
  observation: InatObservation;
  coordinates: [number, number]; // [lng, lat]
  iconicTaxon: string;
  orderName?: string;
  color: string;
  favesCount: number;
  commentsCount: number;
  isHighlight: boolean;
  shouldFlyIcon?: boolean;
  cumObsCount?: number;
  cumSpeciesCount?: number;
  dateStr?: string;
  combinedCount?: number; // >= 1 when overlap combining is enabled
  combinedObsIds?: number[]; // All observation IDs represented by this marker
}

export interface SoundCue {
  t: number; // Trigger time (seconds)
  type: 'pop' | 'star' | 'bubble' | 'highlight' | 'whoosh';
  pitchFrequency?: number;
  gain?: number;
  soundTaxonKey?: string; // e.g. orderName ('hymenoptera') or iconicTaxon ('aves') for 'taxon' sound set
}

export interface TimelinePacingSettings {
  isAuto: boolean;
  pointsPerSecond: number; // Point placement rate within clusters (1.0 .. 20.0)
  flightSpeedMultiplier: number; // Camera flight speed multiplier (0.4 .. 2.5)
  flightZoomOffset?: number; // Altitude offset during flights (-4.0 .. +3.0 zoom levels, default 0)
  cardDurationSeconds: number; // Highlight card display duration in seconds (0.5 .. 6.0)
  sequenceBaseZoom: number; // Base zoom level on local sequences (5.0 .. 23.0)
  sequenceZoomRate: number; // Gradual zoom-in rate while staying over a sequence (0.0 .. 0.6 zoom/s)
  sequenceMaxSpanKm: number; // Maximum spatial span (km) for a single sequence (1.0 .. 6.0, default 2.5)
  combineOverlappingPoints?: boolean; // Krok 10 toggle (default false)
}

export interface TimelineSliceRange {
  startIndex: number; // 0-based inclusive index in sorted activeObservations
  endIndex: number;   // 0-based inclusive index in sorted activeObservations
}

export interface TimelineData {
  duration: number; // Total length in seconds
  realStartDate: string;
  realEndDate: string;
  events: ObsEvent[];
  cameraKeyframes: CameraKeyframe[];
  soundCues: SoundCue[];
  cardDurationSeconds?: number;
  stats: {
    totalObservations: number;
    totalSpecies: number;
    totalPhotos: number;
    totalFaves: number;
    totalComments: number;
  };
}

