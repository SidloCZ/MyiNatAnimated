import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Download,
  Maximize2,
  Minimize2,
  ArrowLeft,
  Map as MapIcon,
  Calendar,
  ChevronDown,
  Check,
  Columns2,
  Square,
  Scissors,
  Star,
  Images,
  Image as ImageIcon,
  ImageDown,
} from 'lucide-react';
import { InatObservation } from '../types/inat';
import {
  ObsEvent,
  SoundSetKey,
  TimelineData,
  TimelinePacingSettings,
  TimelineSliceRange,
} from '../types/timeline';
import { PreloadedSprites } from '../engine/spriteAtlas';
import { interpolateCamera } from '../engine/cameraDirector';
import { warmupMapTiles, waitForMapIdle, waitForStyleLoad } from '../engine/tilePreloader';
import {
  computeSplitLayout,
  drawSplitPanel,
  renderDopamineFrame,
  SplitIntroInfo,
} from '../engine/dopamineCanvas';
import {
  buildTimeline,
  computeAutoPacing,
  getPlaybackStatsAtTime,
} from '../engine/timelineBuilder';
import { globalSoundEngine } from '../engine/soundEngine';
import {
  PhotoCacheManager,
  getActiveSplitPhotoEvent,
  getSafeMaxEntriesForQuality,
} from '../engine/photoCache';
import { findObservationAtPoint } from '../engine/hitTest';
import {
  applyMapDisplaySettings,
  loadSavedMapDisplaySettings,
  saveMapDisplaySettings,
} from '../engine/mapStyleController';
import {
  computeDatasetDateBounds,
  dateRangeFromSlice,
  sliceFromDateRange,
  sliceFromTrimRatios,
  sortObservationsForTimeline,
  trimRatiosFromSlice,
} from '../engine/timelineSlice';
import { getObservationPhotoUrl } from '../services/inatApi';
import { ExportDialog, ExportStartOptions } from './ExportDialog';
import { DebugReportModal } from './DebugReportModal';
import { TimelineScrubber } from './TimelineScrubber';
import { SpeedSlider } from './SpeedSlider';
import { TimingControlsPopover } from './TimingControlsPopover';
import { DateRangeCalendar } from './DateRangeCalendar';
import { ObservationDetailCard } from './ObservationDetailCard';
import { SplitPhotoPanel } from './SplitPhotoPanel';
import { SplitPreloadDialog } from './SplitPreloadDialog';
import {
  DEFAULT_MAP_DISPLAY_SETTINGS,
  ExportConfig,
  ExportFormat,
  ExportProgress,
  MapDisplaySettings,
  MapLabelLanguage,
  MapStyleKey,
  PlayerLayoutMode,
  SplitPhotoQuality,
  SplitPhotoScope,
  VideoAspectRatio,
} from '../types/export';
import { exportToMp4 } from '../engine/videoExporter';
import { exportToGif } from '../engine/gifExporter';
import { exportToApng } from '../engine/apngExporter';
import { Language, translations, formatLocalizedDate } from '../i18n/translations';
import { logToTerminal } from '../services/logger';
import { ActualMapSnapshot, findPivotEventIndex } from '../services/debugReportBuilder';

export interface PlayerProps {
  timeline: TimelineData;
  observations?: InatObservation[];
  selectedHighlightIds?: Set<number>;
  sequenceType?: 'observed' | 'created';
  sprites: PreloadedSprites;
  username: string;
  taxonName?: string;
  taxonRank?: string;
  placeName?: string;
  datasetLabel?: string;
  datasetSlug?: string;
  onBack: () => void;
  locale?: Language;
}

export type { MapStyleKey };

export const MAP_STYLE_STORAGE_KEY = 'myinat_map_style';
const VALID_MAP_STYLES: ReadonlySet<MapStyleKey> = new Set([
  'dark',
  'liberty',
  'positron',
  'bright',
  'osm',
]);

export function loadSavedMapStyle(): MapStyleKey {
  try {
    if (typeof localStorage === 'undefined') return 'dark';
    const raw = localStorage.getItem(MAP_STYLE_STORAGE_KEY) as MapStyleKey | null;
    if (raw && VALID_MAP_STYLES.has(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'dark';
}

export function saveMapStyle(key: MapStyleKey): void {
  if (!VALID_MAP_STYLES.has(key)) return;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MAP_STYLE_STORAGE_KEY, key);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function buildExportFilename(params: {
  username?: string;
  datasetSlug?: string;
  aspectRatio: VideoAspectRatio;
  speed: number;
  extension: string;
}): string {
  const subjectSlug = params.username?.trim() || params.datasetSlug?.trim() || 'filtered';
  const speedSuffix = params.speed !== 1.0 ? `_${params.speed}x` : '';
  return `myinat_${subjectSlug}_${params.aspectRatio.replace(':', 'x')}${speedSuffix}.${params.extension}`;
}

export function resolveEffectivePitch(
  pitch: number,
  enable3dBuildingsAndPitch: boolean
): number {
  return enable3dBuildingsAndPitch ? pitch : 0;
}

export interface CalendarSliceAction {
  shouldApply: boolean;
  nextSlice: TimelineSliceRange | null;
  nextTrimMode: boolean;
}

export function resolveCalendarSliceAction(params: {
  sortedObs: InatObservation[];
  fromIso: string;
  toIso: string;
  sequenceType: 'observed' | 'created';
  minDate?: string;
  maxDate?: string;
}): CalendarSliceAction {
  const { sortedObs, fromIso, toIso, sequenceType, minDate, maxDate } = params;
  const nextSlice = sliceFromDateRange(sortedObs, fromIso, toIso, sequenceType);
  if (nextSlice !== null) {
    return {
      shouldApply: true,
      nextSlice,
      nextTrimMode: true,
    };
  }

  const normalizedFrom = fromIso.trim();
  const normalizedTo = toIso.trim();
  const coversFullDataset =
    Boolean(minDate) &&
    Boolean(maxDate) &&
    Boolean(normalizedFrom) &&
    Boolean(normalizedTo) &&
    normalizedFrom <= (minDate as string) &&
    normalizedTo >= (maxDate as string);

  if (coversFullDataset) {
    return {
      shouldApply: true,
      nextSlice: null,
      nextTrimMode: false,
    };
  }

  return {
    shouldApply: false,
    nextSlice: null,
    nextTrimMode: false,
  };
}

export function isSimpleMapClick(dx: number, dy: number, elapsedMs: number): boolean {
  return Math.hypot(dx, dy) <= 6 && elapsedMs < 450;
}

export interface PausedMapClickResolution {
  type: 'pause' | 'toggle_play' | 'inspect' | 'close_card';
  nextInspectedEvent: ObsEvent | null;
}

export function resolvePausedMapClickAction(params: {
  isPlaying: boolean;
  hitEvent: ObsEvent | null;
  currentInspectedEvent: ObsEvent | null;
}): PausedMapClickResolution {
  if (params.isPlaying) {
    return { type: 'pause', nextInspectedEvent: null };
  }

  if (params.hitEvent) {
    if (
      params.currentInspectedEvent &&
      params.currentInspectedEvent.id === params.hitEvent.id
    ) {
      return { type: 'close_card', nextInspectedEvent: null };
    }
    return { type: 'inspect', nextInspectedEvent: params.hitEvent };
  }

  if (params.currentInspectedEvent) {
    return { type: 'close_card', nextInspectedEvent: null };
  }

  return { type: 'toggle_play', nextInspectedEvent: null };
}

export const MAP_STYLES: Record<MapStyleKey, { style: string | maplibregl.StyleSpecification }> = {
  dark: {
    style: 'https://tiles.openfreemap.org/styles/dark',
  },
  liberty: {
    style: 'https://tiles.openfreemap.org/styles/liberty',
  },
  positron: {
    style: 'https://tiles.openfreemap.org/styles/positron',
  },
  bright: {
    style: 'https://tiles.openfreemap.org/styles/bright',
  },
  osm: {
    style: 'https://tiles.openfreemap.org/styles/liberty',
  },
};

const enableMapInteractions = (m: maplibregl.Map | null) => {
  if (!m) return;
  m.dragPan?.enable();
  m.scrollZoom?.enable();
  m.touchZoomRotate?.enable();
  m.doubleClickZoom?.enable();
  m.dragRotate?.enable();
};

const disableMapInteractions = (m: maplibregl.Map | null) => {
  if (!m) return;
  m.dragPan?.disable();
  m.scrollZoom?.disable();
  m.touchZoomRotate?.disable();
  m.doubleClickZoom?.disable();
  m.dragRotate?.disable();
  m.boxZoom?.disable();
  m.keyboard?.disable();
};

export const Player: React.FC<PlayerProps> = ({
  timeline: timelineProp,
  observations,
  selectedHighlightIds,
  sequenceType = 'observed',
  sprites,
  username,
  taxonName,
  taxonRank,
  placeName,
  datasetLabel,
  datasetSlug,
  onBack,
  locale = 'en',
}) => {
  const t = translations[locale];
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const currentExportAspectRatioRef = useRef<VideoAspectRatio>('16:9');
  const currentExportLayoutModeRef = useRef<PlayerLayoutMode>('overlay');
  const currentExportPhotoScopeRef = useRef<SplitPhotoScope>('highlights');
  const currentExportPhotoQualityRef = useRef<SplitPhotoQuality>('medium');
  const activeExportTimelineRef = useRef<TimelineData | null>(null);

  const playerViewportRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.72) : 720,
  }));
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.72) : 720,
  }));

  // Layout & Split-Screen state (R2)
  const [layoutMode, setLayoutMode] = useState<PlayerLayoutMode>('overlay');
  const layoutModeRef = useRef(layoutMode);
  layoutModeRef.current = layoutMode;
  const [splitPhotoScope, setSplitPhotoScope] = useState<SplitPhotoScope>('highlights');
  const splitPhotoScopeRef = useRef(splitPhotoScope);
  splitPhotoScopeRef.current = splitPhotoScope;
  const [splitPhotoQuality, setSplitPhotoQuality] = useState<SplitPhotoQuality>('medium');
  const splitPhotoQualityRef = useRef(splitPhotoQuality);
  splitPhotoQualityRef.current = splitPhotoQuality;

  const isPortraitStack = containerSize.height > containerSize.width;

  // Bounded PhotoCacheManager seeded with preloaded sprites (R2)
  const photoCache = useMemo(() => {
    return new PhotoCacheManager({
      maxEntries: 180,
      initialPhotos: sprites.photos,
    });
  }, [sprites]);

  const photoCacheRef = useRef(photoCache);
  photoCacheRef.current = photoCache;

  useEffect(() => {
    return () => {
      splitPreloadAbortRef.current?.abort();
      photoCache.clear();
    };
  }, [photoCache]);

  // Canonical sorted dataset & slice state (R6)
  const sortedBaseObservations = useMemo(() => {
    if (!observations || observations.length === 0) return [];
    return sortObservationsForTimeline(observations, sequenceType);
  }, [observations, sequenceType]);

  const datasetBounds = useMemo(() => {
    return computeDatasetDateBounds(sortedBaseObservations, sequenceType);
  }, [sortedBaseObservations, sequenceType]);

  const [activeSlice, setActiveSlice] = useState<TimelineSliceRange | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const calendarMenuRef = useRef<HTMLDivElement>(null);
  const [isTrimMode, setIsTrimMode] = useState(false);

  useEffect(() => {
    setActiveSlice(null);
  }, [observations, sequenceType]);

  const slicedObservations = useMemo(() => {
    if (sortedBaseObservations.length === 0) return [];
    if (!activeSlice) return sortedBaseObservations;
    const maxIdx = sortedBaseObservations.length - 1;
    const start = Math.max(0, Math.min(maxIdx, activeSlice.startIndex));
    const end = Math.max(start, Math.min(maxIdx, activeSlice.endIndex));
    return sortedBaseObservations.slice(start, end + 1);
  }, [sortedBaseObservations, activeSlice]);

  const activeDateRange = useMemo(
    () => dateRangeFromSlice(sortedBaseObservations, activeSlice, sequenceType),
    [sortedBaseObservations, activeSlice, sequenceType]
  );

  const trimRatios = useMemo(
    () => trimRatiosFromSlice(sortedBaseObservations.length, activeSlice),
    [sortedBaseObservations.length, activeSlice]
  );

  const trimStartLabel = activeDateRange.from
    ? formatLocalizedDate(activeDateRange.from, locale)
    : t.trimStartLabel;
  const trimEndLabel = activeDateRange.to
    ? formatLocalizedDate(activeDateRange.to, locale)
    : t.trimEndLabel;

  const highlightCount = useMemo(() => {
    if (!observations) return 0;
    return observations.filter((o) => selectedHighlightIds?.has(o.id)).length;
  }, [observations, selectedHighlightIds]);

  const autoPreset = useMemo<TimelinePacingSettings>(() => {
    if (observations && observations.length > 0) {
      return computeAutoPacing(observations, highlightCount, sequenceType);
    }
    return {
      isAuto: true,
      pointsPerSecond: 3.0,
      flightSpeedMultiplier: 1.0,
      flightZoomOffset: 0,
      cardDurationSeconds: timelineProp.cardDurationSeconds ?? 2.0,
      sequenceBaseZoom: 14.1,
      sequenceZoomRate: 0.12,
      sequenceMaxSpanKm: 2.5,
      combineOverlappingPoints: false,
    };
  }, [observations, highlightCount, sequenceType, timelineProp.cardDurationSeconds]);

  const [pacingSettings, setPacingSettings] = useState<TimelinePacingSettings>(autoPreset);

  useEffect(() => {
    setPacingSettings((prev) =>
      prev.isAuto
        ? { ...autoPreset, combineOverlappingPoints: prev.combineOverlappingPoints }
        : prev
    );
  }, [autoPreset]);

  const timeline = useMemo(() => {
    if (slicedObservations.length === 0) return timelineProp;
    return buildTimeline(slicedObservations, {
      selectedHighlightIds,
      sequenceType,
      pointsPerSecond: pacingSettings.pointsPerSecond,
      flightSpeedMultiplier: pacingSettings.flightSpeedMultiplier,
      flightZoomOffset: pacingSettings.flightZoomOffset ?? 0,
      highlightPauseSeconds: pacingSettings.cardDurationSeconds,
      sequenceBaseZoom: pacingSettings.sequenceBaseZoom,
      sequenceZoomRate: pacingSettings.sequenceZoomRate,
      sequenceMaxSpanKm: pacingSettings.sequenceMaxSpanKm,
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      combineOverlappingPoints: pacingSettings.combineOverlappingPoints,
    });
  }, [
    slicedObservations,
    timelineProp,
    selectedHighlightIds,
    sequenceType,
    pacingSettings,
    viewportSize.width,
    viewportSize.height,
  ]);

  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMapReady, setIsMapReady] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [bufferProgress, setBufferProgress] = useState(0);
  const cancelBufferingRef = useRef(false);

  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Map style & 7 OpenFreeMap display settings (R7, R8)
  const [mapStyleKey, setMapStyleKey] = useState<MapStyleKey>(() => loadSavedMapStyle());
  const mapStyleKeyRef = useRef(mapStyleKey);
  mapStyleKeyRef.current = mapStyleKey;

  const [mapDisplaySettings, setMapDisplaySettings] = useState<MapDisplaySettings>(() =>
    loadSavedMapDisplaySettings()
  );
  const mapDisplaySettingsRef = useRef(mapDisplaySettings);
  mapDisplaySettingsRef.current = mapDisplaySettings;

  // Sound set state (R7)
  const [soundSet, setSoundSet] = useState<SoundSetKey>(() => globalSoundEngine.getSoundSet());
  const soundSetRef = useRef(soundSet);
  soundSetRef.current = soundSet;

  const handleSoundSetChange = useCallback((nextSet: SoundSetKey) => {
    setSoundSet(nextSet);
    globalSoundEngine.setSoundSet(nextSet);
  }, []);

  const [isStyleMenuOpen, setIsStyleMenuOpen] = useState(false);
  const styleMenuRef = useRef<HTMLDivElement>(null);
  const [isPacingMenuOpen, setIsPacingMenuOpen] = useState(false);

  // Interactive observation clicking when paused (R5)
  const [inspectedEvent, setInspectedEvent] = useState<ObsEvent | null>(null);
  const inspectedEventRef = useRef(inspectedEvent);
  inspectedEventRef.current = inspectedEvent;
  const [isHoveringObs, setIsHoveringObs] = useState(false);

  const mapPointerDownRef = useRef<{
    x: number;
    y: number;
    time: number;
  } | null>(null);

  // Close the map style menu on outside click or Escape
  useEffect(() => {
    if (!isStyleMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (styleMenuRef.current && !styleMenuRef.current.contains(event.target as Node)) {
        setIsStyleMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsStyleMenuOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isStyleMenuOpen]);

  // Close the calendar popover on outside click or Escape
  useEffect(() => {
    if (!isCalendarOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (calendarMenuRef.current && !calendarMenuRef.current.contains(event.target as Node)) {
        setIsCalendarOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsCalendarOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isCalendarOpen]);

  const styleOptions: { key: MapStyleKey; label: string }[] = [
    { key: 'dark', label: t.styleDark },
    { key: 'liberty', label: t.styleLiberty },
    { key: 'positron', label: t.stylePositron },
    { key: 'bright', label: t.styleBright },
  ];
  const activeStyleLabel = styleOptions.find((option) => option.key === mapStyleKey)?.label;

  // Dynamic live playback stats (date, live observation count, live species count)
  const currentStats = useMemo(() => {
    return getPlaybackStatsAtTime(timeline.events, currentTime);
  }, [timeline.events, currentTime]);

  // Active split-panel event, intro summary & prefetch window (R2, Krok 12)
  const splitIntroInfo = useMemo<SplitIntroInfo>(() => {
    const trimmedUser = username.trim();
    return {
      username: trimmedUser || undefined,
      taxonName: taxonName?.trim() || undefined,
      taxonRank,
      placeName: placeName?.trim() || undefined,
      datasetLabel,
      startDate: timeline.realStartDate,
      endDate: timeline.realEndDate,
      totalObservations: timeline.stats.totalObservations,
      totalSpecies: timeline.stats.totalSpecies,
      totalHighlights: timeline.events.filter((ev) => ev.isHighlight).length,
    };
  }, [username, taxonName, taxonRank, placeName, datasetLabel, timeline]);

  const activeSplitEvent = useMemo(() => {
    if (layoutMode !== 'split') return null;
    return getActiveSplitPhotoEvent(
      timeline.events,
      currentTime,
      splitPhotoScope,
      splitPhotoQuality
    );
  }, [layoutMode, timeline.events, currentTime, splitPhotoScope, splitPhotoQuality]);

  const currentPivotIndex = useMemo(() => {
    if (layoutMode !== 'split' || timeline.events.length === 0) return -1;
    return findPivotEventIndex(timeline.events, currentTime);
  }, [layoutMode, timeline.events, currentTime]);

  // Clear inspected observation detail card automatically when playback starts
  useEffect(() => {
    if (isPlaying) {
      setInspectedEvent(null);
      setIsHoveringObs(false);
    }
  }, [isPlaying]);

  // Persist & apply MapDisplaySettings whenever they change (R8)
  useEffect(() => {
    saveMapDisplaySettings(mapDisplaySettings);
    const map = mapRef.current;
    if (!map) return;

    applyMapDisplaySettings(map, mapDisplaySettings, mapStyleKeyRef.current);

    if (!mapDisplaySettings.enable3dBuildingsAndPitch) {
      map.setPitch(0);
    } else if (!isUserExploringRef.current && isMapReadyRef.current) {
      const cam = interpolateCamera(timelineRef.current.cameraKeyframes, currentTimeRef.current);
      map.setPitch(cam.pitch);
    }
  }, [mapDisplaySettings]);

  // Split-screen photo preloading modal & reactive cache state (Krok 13, Photo Preload Fix)
  const [isSplitPreloadOpen, setIsSplitPreloadOpen] = useState(false);
  const [isPreloadingSplitPhotos, setIsPreloadingSplitPhotos] = useState(false);
  const [splitPreloadProgress, setSplitPreloadProgress] = useState<{
    loaded: number;
    total: number;
  } | null>(null);
  const [splitPreloadResult, setSplitPreloadResult] = useState<{
    loaded: number;
    failed: number;
    total: number;
  } | null>(null);
  const [photoCacheVersion, setPhotoCacheVersion] = useState(0);
  const [loadingPhotoKey, setLoadingPhotoKey] = useState<string | null>(null);
  const cancelSplitPreloadRef = useRef(false);
  const splitPreloadAbortRef = useRef<AbortController | null>(null);
  const dismissedPreloadKeysRef = useRef<Set<string>>(new Set());
  const isExportingRef = useRef(false);

  const activeSplitPhotoKey = activeSplitEvent
    ? `${activeSplitEvent.id}:${splitPhotoQuality}`
    : null;

  const activeSplitCachedImage = useMemo(() => {
    if (layoutMode !== 'split' || !activeSplitEvent) return null;
    void photoCacheVersion;
    return photoCache.getCached(activeSplitEvent.id, splitPhotoQuality) ?? null;
  }, [layoutMode, activeSplitEvent, splitPhotoQuality, photoCache, photoCacheVersion]);

  const isActiveSplitPhotoLoading = Boolean(
    layoutMode === 'split' &&
      activeSplitEvent &&
      !activeSplitCachedImage &&
      activeSplitPhotoKey &&
      loadingPhotoKey === activeSplitPhotoKey
  );

  // Ensure the active split-panel photo is loaded into PhotoCacheManager for zero-latency canvas display
  useEffect(() => {
    if (layoutMode !== 'split' || !activeSplitEvent) return;
    if (photoCache.has(activeSplitEvent.id, splitPhotoQuality)) return;

    const photoUrl = getObservationPhotoUrl(activeSplitEvent.observation, splitPhotoQuality);
    if (!photoUrl) return;

    const key = `${activeSplitEvent.id}:${splitPhotoQuality}`;
    let cancelled = false;
    setLoadingPhotoKey(key);

    void photoCache
      .ensurePhotoLoaded(activeSplitEvent.id, photoUrl, splitPhotoQuality, {
        requireCors: false,
      })
      .then(() => {
        if (!cancelled) {
          setPhotoCacheVersion((v) => v + 1);
          setLoadingPhotoKey((prev) => (prev === key ? null : prev));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [layoutMode, activeSplitEvent, splitPhotoQuality, photoCache]);

  // Sliding-window lookahead prefetch (paused while bulk preload dialog is active)
  useEffect(() => {
    if (
      layoutMode !== 'split' ||
      timeline.events.length === 0 ||
      isSplitPreloadOpen ||
      isPreloadingSplitPhotos ||
      isExportingRef.current
    ) {
      return;
    }
    photoCache.prefetchWindow(
      timeline.events,
      currentPivotIndex,
      splitPhotoScope === 'all' ? 40 : 12,
      splitPhotoQuality,
      8
    );
  }, [
    layoutMode,
    splitPhotoScope,
    timeline.events,
    currentPivotIndex,
    splitPhotoQuality,
    photoCache,
    isSplitPreloadOpen,
    isPreloadingSplitPhotos,
  ]);

  // Export modal state
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFilename, setDownloadFilename] = useState('');

  // Diagnostic debug modal state (Shift+D / Ctrl+Alt+D)
  const [isDebugOpen, setIsDebugOpen] = useState(false);
  const [debugMapSnapshot, setDebugMapSnapshot] = useState<ActualMapSnapshot | null>(null);
  const [debugViewport, setDebugViewport] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 720,
  });

  // Free map exploration state during pause
  const [isUserExploring, setIsUserExploring] = useState(false);
  const isUserExploringRef = useRef(false);
  isUserExploringRef.current = isUserExploring;

  // Smooth camera flyback state before continuing playback
  const [isFlyingBack, setIsFlyingBack] = useState(false);
  const isFlyingBackRef = useRef(false);
  isFlyingBackRef.current = isFlyingBack;

  const animFrameIdRef = useRef<number | null>(null);
  const lastWallTimeRef = useRef<number | null>(null);
  const centerPlayRef = useRef<HTMLDivElement | null>(null);
  const lastPlayedCueIndexRef = useRef<number>(-1);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const isMapReadyRef = useRef(false);
  isMapReadyRef.current = isMapReady;

  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const speedRef = useRef(playbackSpeed);
  speedRef.current = playbackSpeed;

  const handleSkipBuffering = () => {
    cancelBufferingRef.current = true;
    setIsBuffering(false);
    setIsMapReady(true);
    setIsPlaying(false);
    setIsUserExploring(false);
    isUserExploringRef.current = false;
    const map = mapRef.current;
    if (map) {
      enableMapInteractions(map);
      applyMapDisplaySettings(map, mapDisplaySettingsRef.current, mapStyleKeyRef.current);
      const initialKeyframe = timeline.cameraKeyframes[0];
      if (initialKeyframe) {
        map.jumpTo({
          center: initialKeyframe.center,
          zoom: initialKeyframe.zoom,
          pitch: resolveEffectivePitch(
            initialKeyframe.pitch,
            mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
          ),
          bearing: initialKeyframe.bearing,
        });
      }
    }
  };

  const styleChangeSeqRef = useRef(0);

  const handleStyleChange = async (key: MapStyleKey) => {
    setMapStyleKey(key);
    mapStyleKeyRef.current = key;
    saveMapStyle(key);
    const map = mapRef.current;
    if (!map) return;

    const seq = ++styleChangeSeqRef.current;

    // Pause playback on style switch and reset free exploration
    setIsPlaying(false);
    setInspectedEvent(null);
    setIsUserExploring(false);
    isUserExploringRef.current = false;
    setIsFlyingBack(false);
    isFlyingBackRef.current = false;

    // Cancel any existing buffering and activate buffering state with progress
    cancelBufferingRef.current = false;
    setIsMapReady(false);
    setIsBuffering(true);
    setBufferProgress(0);

    // Apply the selected style
    const selected = MAP_STYLES[key] || MAP_STYLES.dark;
    map.setStyle(selected.style);

    // Wait for the new style JSON and sources to load
    await waitForStyleLoad(map, 4000);
    if (seq !== styleChangeSeqRef.current) return;

    applyMapDisplaySettings(map, mapDisplaySettingsRef.current, key);

    // Warm up map tiles along the entire flight path for the newly selected style
    await warmupMapTiles(map, timelineRef.current.cameraKeyframes, {
      onProgress: (p) => {
        if (seq === styleChangeSeqRef.current) {
          setBufferProgress(Math.round(p * 100));
        }
      },
      shouldCancel: () => cancelBufferingRef.current || seq !== styleChangeSeqRef.current,
      samples: 28,
      timeoutPerStepMs: 750,
    });

    if (seq !== styleChangeSeqRef.current) return;

    // Restore camera to current time position
    const currentKf = interpolateCamera(timelineRef.current.cameraKeyframes, currentTimeRef.current || 0);
    map.jumpTo({
      center: currentKf.center,
      zoom: currentKf.zoom,
      pitch: resolveEffectivePitch(
        currentKf.pitch,
        mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
      ),
      bearing: currentKf.bearing,
    });

    await waitForMapIdle(map, 600);
    if (seq !== styleChangeSeqRef.current) return;

    setIsBuffering(false);
    setIsMapReady(true);
    setIsPlaying(false);
    enableMapInteractions(map);
  };

  // Sync map interaction handlers based on playback state
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    if (isPlaying || isFlyingBack || isBuffering) {
      disableMapInteractions(map);
    } else {
      enableMapInteractions(map);
    }
  }, [isPlaying, isFlyingBack, isBuffering, isMapReady]);

  // Initialize MapLibre (mount-only so live pacing slider changes never destroy WebGL map)
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const initialRect = mapContainerRef.current.getBoundingClientRect();
    if (initialRect.width > 0 && initialRect.height > 0) {
      setViewportSize({
        width: Math.round(initialRect.width),
        height: Math.round(initialRect.height),
      });
    }

    const initialTimeline = timelineRef.current;
    const initialKeyframe = initialTimeline.cameraKeyframes[0] || {
      center: [15.47, 49.81],
      zoom: 7,
      pitch: 20,
      bearing: 0,
    };
    const initialStyleKey = mapStyleKeyRef.current;
    const initialDisplay = mapDisplaySettingsRef.current;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: (MAP_STYLES[initialStyleKey] || MAP_STYLES.dark).style,
      center: initialKeyframe.center,
      zoom: initialKeyframe.zoom,
      maxZoom: 24,
      pitch: resolveEffectivePitch(
        initialKeyframe.pitch,
        initialDisplay.enable3dBuildingsAndPitch
      ),
      bearing: initialKeyframe.bearing,
      interactive: true,
      attributionControl: false,
      maxTileCacheSize: 300,
      renderWorldCopies: false,
      preserveDrawingBuffer: true,
    });

    disableMapInteractions(map);

    // Detect user-initiated map movements (click & drag, zoom, rotate) during pause
    const handleUserMove = (e: maplibregl.MapLibreEvent) => {
      if (!isPlayingRef.current && isMapReadyRef.current && !isFlyingBackRef.current) {
        if ((e as { originalEvent?: unknown }).originalEvent) {
          if (!isUserExploringRef.current) {
            isUserExploringRef.current = true;
            setIsUserExploring(true);
          }
        }
      }
    };

    map.on('movestart', handleUserMove);
    map.on('zoomstart', handleUserMove);
    map.on('rotatestart', handleUserMove);
    map.on('pitchstart', handleUserMove);

    cancelBufferingRef.current = false;
    setIsBuffering(true);
    setBufferProgress(0);
    setIsMapReady(false);
    setIsPlaying(false);
    setIsUserExploring(false);
    isUserExploringRef.current = false;

    map.once('load', async () => {
      applyMapDisplaySettings(map, mapDisplaySettingsRef.current, mapStyleKeyRef.current);

      // Warm up map tiles along the flight trajectory directly on this map instance
      await warmupMapTiles(map, timelineRef.current.cameraKeyframes, {
        onProgress: (p) => setBufferProgress(Math.round(p * 100)),
        shouldCancel: () => cancelBufferingRef.current,
        samples: 28,
        timeoutPerStepMs: 750,
      });

      if (!cancelBufferingRef.current) {
        setIsBuffering(false);
        setIsMapReady(true);
        setIsPlaying(false);
        enableMapInteractions(map);
      }
    });

    mapRef.current = map;

    return () => {
      cancelBufferingRef.current = true;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Last measured map container size to avoid redundant MapLibre/Canvas resizes on hover
  const lastMapContainerSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  // Sync canvas size and viewport dimensions with map container
  const updateCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = mapContainerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    if (rect.width > 0 && rect.height > 0) {
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      setViewportSize((prev) =>
        Math.abs(prev.width - nextW) > 4 || Math.abs(prev.height - nextH) > 4
          ? { width: nextW, height: nextH }
          : prev
      );
    }
  }, []);

  useEffect(() => {
    updateCanvasSize();
    window.addEventListener('resize', updateCanvasSize);
    return () => window.removeEventListener('resize', updateCanvasSize);
  }, [updateCanvasSize]);

  // ResizeObserver to adapt map & canvas immediately when toggling split/overlay or container size (R2)
  useEffect(() => {
    const mapEl = mapContainerRef.current;
    const viewportEl = playerViewportRef.current;
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (viewportEl) {
        const vRect = viewportEl.getBoundingClientRect();
        if (vRect.width > 0 && vRect.height > 0) {
          const nw = Math.round(vRect.width);
          const nh = Math.round(vRect.height);
          setContainerSize((prev) =>
            Math.abs(prev.width - nw) > 4 || Math.abs(prev.height - nh) > 4
              ? { width: nw, height: nh }
              : prev
          );
        }
      }
      if (mapEl) {
        const mRect = mapEl.getBoundingClientRect();
        const mw = Math.round(mRect.width);
        const mh = Math.round(mRect.height);
        const prev = lastMapContainerSizeRef.current;
        if (Math.abs(mw - prev.w) >= 1 || Math.abs(mh - prev.h) >= 1) {
          lastMapContainerSizeRef.current = { w: mw, h: mh };
          mapRef.current?.resize();
          updateCanvasSize();
        }
      }
    });

    if (mapEl) observer.observe(mapEl);
    if (viewportEl) observer.observe(viewportEl);

    return () => observer.disconnect();
  }, [updateCanvasSize]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      mapRef.current?.resize();
      updateCanvasSize();
    });
    return () => cancelAnimationFrame(id);
  }, [layoutMode, isPortraitStack, updateCanvasSize]);

  // Main animation render loop
  useEffect(() => {
    const loop = (wallNow: number) => {
      if (lastWallTimeRef.current === null) {
        lastWallTimeRef.current = wallNow;
      }
      const dt = Math.min(0.1, Math.max(0, (wallNow - lastWallTimeRef.current) / 1000));
      lastWallTimeRef.current = wallNow;

      const activeTl = timelineRef.current;

      if (isPlayingRef.current && isMapReadyRef.current) {
        let nextTime = currentTimeRef.current + dt * speedRef.current;
        if (nextTime >= activeTl.duration) {
          nextTime = activeTl.duration;
          setIsPlaying(false);
        }
        currentTimeRef.current = nextTime;
        setCurrentTime(nextTime);

        // Sound cues trigger
        const cues = activeTl.soundCues;
        while (
          lastPlayedCueIndexRef.current + 1 < cues.length &&
          cues[lastPlayedCueIndexRef.current + 1].t <= nextTime
        ) {
          lastPlayedCueIndexRef.current++;
          globalSoundEngine.playCue(
            cues[lastPlayedCueIndexRef.current],
            soundSetRef.current
          );
        }
      }

      // Render frame (pause live rAF WebGL work while offline export is rendering)
      const map = mapRef.current;
      const canvas = canvasRef.current;
      if (map && canvas && !isExportingRef.current) {
        if (isPlayingRef.current) {
          const cam = interpolateCamera(activeTl.cameraKeyframes, currentTimeRef.current);
          map.jumpTo({
            center: cam.center,
            zoom: cam.zoom,
            pitch: resolveEffectivePitch(
              cam.pitch,
              mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
            ),
            bearing: cam.bearing,
          });
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          ctx.save();
          ctx.scale(dpr, dpr);

          const w = canvas.width / dpr;
          const h = canvas.height / dpr;
          const mapCenter = map.getCenter();

          renderDopamineFrame({
            ctx,
            width: w,
            height: h,
            timeline: activeTl,
            t: currentTimeRef.current,
            project: (coord) => {
              const p = map.project(coord);
              return { x: p.x, y: p.y };
            },
            cameraView: {
              center: [mapCenter.lng, mapCenter.lat],
              zoom: map.getZoom(),
              pitch: map.getPitch(),
              bearing: map.getBearing(),
              width: w,
              height: h,
            },
            sprites,
            hideHighlightCard:
              layoutModeRef.current === 'split' ||
              isUserExploringRef.current ||
              isFlyingBackRef.current,
            locale: localeRef.current,
            mapStyle: mapStyleKeyRef.current,
          });

          ctx.restore();
        }
      }

      animFrameIdRef.current = requestAnimationFrame(loop);
    };

    animFrameIdRef.current = requestAnimationFrame(loop);
    return () => {
      if (animFrameIdRef.current) cancelAnimationFrame(animFrameIdRef.current);
    };
  }, [sprites]);

  const handleSeek = useCallback(
    (newTime: number) => {
      if (isFlyingBackRef.current) return;
      setIsUserExploring(false);
      isUserExploringRef.current = false;
      currentTimeRef.current = newTime;
      setCurrentTime(newTime);

      if (inspectedEventRef.current && newTime < inspectedEventRef.current.t) {
        setInspectedEvent(null);
      }

      const map = mapRef.current;
      if (map) {
        const cam = interpolateCamera(timeline.cameraKeyframes, newTime);
        map.jumpTo({
          center: cam.center,
          zoom: cam.zoom,
          pitch: resolveEffectivePitch(
            cam.pitch,
            mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
          ),
          bearing: cam.bearing,
        });
      }

      // Reset sound cue index to new time
      let idx = -1;
      while (idx + 1 < timeline.soundCues.length && timeline.soundCues[idx + 1].t <= newTime) {
        idx++;
      }
      lastPlayedCueIndexRef.current = idx;
    },
    [timeline.cameraKeyframes, timeline.soundCues]
  );

  // Apply slice changes from Calendar or Scrubber Trim cleanly (R6)
  const applyTimelineSlice = useCallback(
    (
      nextSlice: TimelineSliceRange | null,
      options?: { syncTrimMode?: 'auto' | 'keep' }
    ) => {
      const normalized =
        nextSlice &&
        sortedBaseObservations.length > 0 &&
        nextSlice.startIndex <= 0 &&
        nextSlice.endIndex >= sortedBaseObservations.length - 1
          ? null
          : nextSlice;

      setActiveSlice(normalized);
      if (options?.syncTrimMode !== 'keep') {
        setIsTrimMode(normalized !== null);
      }
      setIsPlaying(false);
      setInspectedEvent(null);
      setIsHoveringObs(false);
      setIsUserExploring(false);
      isUserExploringRef.current = false;
      setIsFlyingBack(false);
      isFlyingBackRef.current = false;
      currentTimeRef.current = 0;
      setCurrentTime(0);
      lastPlayedCueIndexRef.current = -1;

      const nextPool = normalized
        ? sortedBaseObservations.slice(normalized.startIndex, normalized.endIndex + 1)
        : sortedBaseObservations;

      if (nextPool.length > 0) {
        const nextTl = buildTimeline(nextPool, {
          selectedHighlightIds,
          sequenceType,
          pointsPerSecond: pacingSettings.pointsPerSecond,
          flightSpeedMultiplier: pacingSettings.flightSpeedMultiplier,
          flightZoomOffset: pacingSettings.flightZoomOffset ?? 0,
          highlightPauseSeconds: pacingSettings.cardDurationSeconds,
          sequenceBaseZoom: pacingSettings.sequenceBaseZoom,
          sequenceZoomRate: pacingSettings.sequenceZoomRate,
          sequenceMaxSpanKm: pacingSettings.sequenceMaxSpanKm,
          viewportWidth: viewportSize.width,
          viewportHeight: viewportSize.height,
          combineOverlappingPoints: pacingSettings.combineOverlappingPoints,
        });

        const firstKf = nextTl.cameraKeyframes[0];
        const map = mapRef.current;
        if (map && firstKf) {
          map.jumpTo({
            center: firstKf.center,
            zoom: firstKf.zoom,
            pitch: resolveEffectivePitch(
              firstKf.pitch,
              mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
            ),
            bearing: firstKf.bearing,
          });
        }
      }
    },
    [
      sortedBaseObservations,
      selectedHighlightIds,
      sequenceType,
      pacingSettings,
      viewportSize.width,
      viewportSize.height,
    ]
  );

  const wasPlayingBeforeScrubRef = useRef(false);
  const handleScrubStateChange = useCallback(
    (isScrubbing: boolean) => {
      if (isScrubbing) {
        wasPlayingBeforeScrubRef.current = isPlayingRef.current;
        if (isPlayingRef.current) {
          setIsPlaying(false);
        }
      } else {
        if (wasPlayingBeforeScrubRef.current) {
          wasPlayingBeforeScrubRef.current = false;
          if (currentTimeRef.current < timeline.duration) {
            setIsPlaying(true);
          }
        }
      }
    },
    [timeline.duration]
  );

  const resumePlaybackWithFlyback = useCallback(() => {
    const map = mapRef.current;
    if (!map) {
      setIsUserExploring(false);
      isUserExploringRef.current = false;
      setIsPlaying(true);
      return;
    }

    setIsFlyingBack(true);
    isFlyingBackRef.current = true;
    disableMapInteractions(map);

    const targetCam = interpolateCamera(timeline.cameraKeyframes, currentTimeRef.current);

    let finished = false;
    const onArrival = () => {
      if (finished) return;
      finished = true;
      map.off('moveend', onArrival);
      setIsFlyingBack(false);
      isFlyingBackRef.current = false;
      setIsUserExploring(false);
      isUserExploringRef.current = false;
      setIsPlaying(true);
    };

    map.on('moveend', onArrival);

    setTimeout(() => {
      if (!finished) onArrival();
    }, 2000);

    map.flyTo({
      center: targetCam.center,
      zoom: targetCam.zoom,
      pitch: resolveEffectivePitch(
        targetCam.pitch,
        mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
      ),
      bearing: targetCam.bearing,
      duration: 1200,
      essential: true,
    });
  }, [timeline.cameraKeyframes]);

  // Playback controls
  const handleTogglePlay = useCallback(() => {
    if (isFlyingBackRef.current || isBuffering || !isMapReady) return;

    if (currentTimeRef.current >= timeline.duration) {
      handleSeek(0);
      setIsPlaying(true);
      return;
    }

    if (!isPlaying) {
      if (isUserExploringRef.current) {
        resumePlaybackWithFlyback();
      } else {
        setIsPlaying(true);
      }
    } else {
      setIsPlaying(false);
    }
  }, [timeline.duration, isPlaying, isBuffering, isMapReady, handleSeek, resumePlaybackWithFlyback]);

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    globalSoundEngine.setMuted(nextMuted);
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setIsStyleMenuOpen(false);
      setIsCalendarOpen(false);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      playerViewportRef.current?.parentElement?.requestFullscreen?.()?.catch(() => {});
    } else {
      document.exitFullscreen?.()?.catch(() => {});
    }
  };

  const handlePacingChange = useCallback(
    (nextPacing: TimelinePacingSettings) => {
      const prevTl = timelineRef.current;
      const prevTime = currentTimeRef.current;

      setPacingSettings(nextPacing);

      if (slicedObservations.length === 0) return;

      const nextTl = buildTimeline(slicedObservations, {
        selectedHighlightIds,
        sequenceType,
        pointsPerSecond: nextPacing.pointsPerSecond,
        flightSpeedMultiplier: nextPacing.flightSpeedMultiplier,
        flightZoomOffset: nextPacing.flightZoomOffset ?? 0,
        highlightPauseSeconds: nextPacing.cardDurationSeconds,
        sequenceBaseZoom: nextPacing.sequenceBaseZoom,
        sequenceZoomRate: nextPacing.sequenceZoomRate,
        sequenceMaxSpanKm: nextPacing.sequenceMaxSpanKm,
        viewportWidth: viewportSize.width,
        viewportHeight: viewportSize.height,
        combineOverlappingPoints: nextPacing.combineOverlappingPoints,
      });

      let newTime = 0;
      if (prevTime > 0 && prevTl.events.length > 0 && nextTl.events.length > 0) {
        if (prevTime >= prevTl.duration) {
          newTime = nextTl.duration;
        } else {
          const pivotIdx = findPivotEventIndex(prevTl.events, prevTime);
          if (pivotIdx >= 0 && pivotIdx < nextTl.events.length) {
            const dtOffset = Math.max(0, prevTime - prevTl.events[pivotIdx].t);
            newTime = Math.min(nextTl.duration, nextTl.events[pivotIdx].t + Math.min(0.2, dtOffset));
          }
        }
      }

      currentTimeRef.current = newTime;
      setCurrentTime(newTime);

      let idx = -1;
      while (idx + 1 < nextTl.soundCues.length && nextTl.soundCues[idx + 1].t <= newTime) {
        idx++;
      }
      lastPlayedCueIndexRef.current = idx;

      const map = mapRef.current;
      if (map && !isUserExploringRef.current) {
        const cam = interpolateCamera(nextTl.cameraKeyframes, newTime);
        map.jumpTo({
          center: cam.center,
          zoom: cam.zoom,
          pitch: resolveEffectivePitch(
            cam.pitch,
            mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
          ),
          bearing: cam.bearing,
        });
      }
    },
    [slicedObservations, selectedHighlightIds, sequenceType, viewportSize.width, viewportSize.height]
  );

  // Offline frame renderer for deterministic video, GIF and APNG export
  const renderFrameForExport = async (timeSec: number, targetCanvas: HTMLCanvasElement) => {
    const map = mapRef.current;
    if (!map) return;

    const exportTl = activeExportTimelineRef.current || timelineRef.current;
    const exportLayout = currentExportLayoutModeRef.current;
    const exportScope = currentExportPhotoScopeRef.current;
    const exportQuality = currentExportPhotoQualityRef.current;
    const exportRatio = currentExportAspectRatioRef.current;

    const cam = interpolateCamera(exportTl.cameraKeyframes, timeSec);
    map.jumpTo({
      center: cam.center,
      zoom: cam.zoom,
      pitch: resolveEffectivePitch(
        cam.pitch,
        mapDisplaySettingsRef.current.enable3dBuildingsAndPitch
      ),
      bearing: cam.bearing,
    });

    // Ensure MapLibre updates sources and paints WebGL buffer synchronously
    const anyMap = map as unknown as { _render?: (now: number) => void };
    if (typeof anyMap._render === 'function') {
      anyMap._render(performance.now());
    }

    // Wait for map tiles to settle completely before grabbing frame
    if (!map.areTilesLoaded()) {
      await waitForMapIdle(map, 600);
      if (typeof anyMap._render === 'function') {
        anyMap._render(performance.now());
      }
    }

    const activeSplitEv =
      exportLayout === 'split'
        ? getActiveSplitPhotoEvent(exportTl.events, timeSec, exportScope, exportQuality)
        : null;
    const splitPhotoUrl = activeSplitEv
      ? getObservationPhotoUrl(activeSplitEv.observation, exportQuality)
      : undefined;
    const loadedPhotoImg =
      exportLayout === 'split' && activeSplitEv
        ? await photoCacheRef.current.ensurePhotoLoaded(
            activeSplitEv.id,
            splitPhotoUrl,
            exportQuality,
            { requireCors: true }
          )
        : null;

    const targetCtx = targetCanvas.getContext('2d');
    if (!targetCtx) return;

    const mapCanvas = map.getCanvas();
    const mapW = mapCanvas.width;
    const mapH = mapCanvas.height;
    const targetW = targetCanvas.width;
    const targetH = targetCanvas.height;
    const activeStyle = mapStyleKeyRef.current;

    // Fill background color matching map style so no black borders appear
    targetCtx.fillStyle = activeStyle === 'dark' ? '#0f172a' : '#f8fafc';
    targetCtx.fillRect(0, 0, targetW, targetH);

    if (exportLayout === 'split') {
      const { mapRect, photoRect } = computeSplitLayout(targetW, targetH, exportRatio);
      const paneRatio = mapRect.w / Math.max(1, mapRect.h);
      const mapRatio = mapW / Math.max(1, mapH);

      let sx = 0;
      let sy = 0;
      let sw = mapW;
      let sh = mapH;

      if (mapRatio > paneRatio) {
        sw = mapH * paneRatio;
        sx = (mapW - sw) / 2;
      } else {
        sh = mapW / paneRatio;
        sy = (mapH - sh) / 2;
      }

      // 1. Draw cropped map into mapRect
      targetCtx.drawImage(
        mapCanvas,
        sx,
        sy,
        sw,
        sh,
        mapRect.x,
        mapRect.y,
        mapRect.w,
        mapRect.h
      );

      // 2. Clip & translate to mapRect and draw markers + HUD (with floating highlight card suppressed)
      const scaleX = mapRect.w / sw;
      const scaleY = mapRect.h / sh;
      const mapCenter = map.getCenter();

      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);
      targetCtx.clip();
      targetCtx.translate(mapRect.x, mapRect.y);

      const exportStats = getPlaybackStatsAtTime(exportTl.events, timeSec);
      const exportIntroInfo: SplitIntroInfo = {
        username: username.trim() || undefined,
        taxonName: taxonName?.trim() || undefined,
        taxonRank,
        placeName: placeName?.trim() || undefined,
        datasetLabel,
        startDate: exportTl.realStartDate,
        endDate: exportTl.realEndDate,
        totalObservations: exportTl.stats.totalObservations,
        totalSpecies: exportTl.stats.totalSpecies,
        totalHighlights: exportTl.events.filter((ev) => ev.isHighlight).length,
      };

      renderDopamineFrame({
        ctx: targetCtx,
        width: mapRect.w,
        height: mapRect.h,
        timeline: exportTl,
        t: timeSec,
        project: (coord) => {
          const p = map.project(coord);
          const mx = p.x * (mapW / (mapCanvas.clientWidth || mapW));
          const my = p.y * (mapH / (mapCanvas.clientHeight || mapH));
          return {
            x: (mx - sx) * scaleX,
            y: (my - sy) * scaleY,
          };
        },
        cameraView: {
          center: [mapCenter.lng, mapCenter.lat],
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
          width: mapCanvas.clientWidth || mapW,
          height: mapCanvas.clientHeight || mapH,
        },
        sprites,
        isExport: true,
        hideHighlightCard: true,
        hideExportHud: true,
        aspectRatio: exportRatio,
        locale: localeRef.current,
        mapStyle: activeStyle,
      });

      targetCtx.restore();

      // 3. Draw split photo + metadata panel into photoRect (with bottom-left text-only HUD)
      drawSplitPanel(
        targetCtx,
        photoRect,
        activeSplitEv,
        loadedPhotoImg,
        sprites,
        localeRef.current,
        exportRatio,
        {
          introInfo: exportIntroInfo,
          exportStats: {
            dateStr: exportStats.dateStr,
            obsCount: exportStats.obsCount,
            totalObservations: exportTl.stats.totalObservations,
            speciesCount: exportStats.speciesCount,
          },
          photoScope: exportScope,
        }
      );
      return;
    }

    // Standard Overlay Export
    const targetRatio = targetW / targetH;
    const mapRatio = mapW / mapH;

    let sx = 0;
    let sy = 0;
    let sw = mapW;
    let sh = mapH;

    if (mapRatio > targetRatio) {
      sw = mapH * targetRatio;
      sx = (mapW - sw) / 2;
    } else {
      sh = mapW / targetRatio;
      sy = (mapH - sh) / 2;
    }

    targetCtx.drawImage(mapCanvas, sx, sy, sw, sh, 0, 0, targetW, targetH);

    const scaleFactor = targetW / sw;
    const mapCenter = map.getCenter();
    renderDopamineFrame({
      ctx: targetCtx,
      width: targetW,
      height: targetH,
      timeline: exportTl,
      t: timeSec,
      project: (coord) => {
        const p = map.project(coord);
        const mx = p.x * (mapW / mapCanvas.clientWidth);
        const my = p.y * (mapH / mapCanvas.clientHeight);
        return {
          x: (mx - sx) * scaleFactor,
          y: (my - sy) * scaleFactor,
        };
      },
      cameraView: {
        center: [mapCenter.lng, mapCenter.lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        width: mapCanvas.clientWidth || mapW,
        height: mapCanvas.clientHeight || mapH,
      },
      sprites,
      isExport: true,
      aspectRatio: exportRatio,
      locale: localeRef.current,
      mapStyle: activeStyle,
    });
  };

  useEffect(() => {
    return () => {
      if (downloadUrl) {
        URL.revokeObjectURL(downloadUrl);
      }
    };
  }, [downloadUrl]);

  const handleResetExport = () => {
    setDownloadUrl(null);
    setExportProgress(null);
  };

  const handleStartExport = async (
    format: ExportFormat,
    aspectRatio: VideoAspectRatio,
    speed = 1.0,
    exportOptions?: ExportStartOptions
  ) => {
    setIsPlaying(false);
    setInspectedEvent(null);
    const chosenLayoutMode = exportOptions?.layoutMode ?? layoutModeRef.current;
    const chosenPhotoScope = exportOptions?.splitPhotoScope ?? splitPhotoScopeRef.current;
    const chosenPhotoQuality = exportOptions?.splitPhotoQuality ?? splitPhotoQualityRef.current;

    currentExportAspectRatioRef.current = aspectRatio;
    currentExportLayoutModeRef.current = chosenLayoutMode;
    currentExportPhotoScopeRef.current = chosenPhotoScope;
    currentExportPhotoQualityRef.current = chosenPhotoQuality;
    setDownloadUrl(null);

    logToTerminal(
      'info',
      `Export started: ${format.toUpperCase()} (${aspectRatio}, ${speed}x, ${chosenLayoutMode})`
    );

    let width = 1920;
    let height = 1080;
    if (aspectRatio === '9:16') {
      width = 1080;
      height = 1920;
    } else if (aspectRatio === '1:1') {
      width = 1080;
      height = 1080;
    }

    if (format === 'gif') {
      width = Math.round(width / 2.5);
      height = Math.round(height / 2.5);
    } else if (format === 'apng') {
      width = Math.round(width / 2);
      height = Math.round(height / 2);
    }

    // Enforce even dimensions required for video and encoders
    width = Math.floor(width / 2) * 2;
    height = Math.floor(height / 2) * 2;

    const config: ExportConfig = {
      format,
      aspectRatio,
      fps: format === 'mp4' ? 30 : 15,
      width,
      height,
      quality: 0.9,
      speed,
      layoutMode: chosenLayoutMode,
      splitPhotoScope: chosenPhotoScope,
      splitPhotoQuality: chosenPhotoQuality,
    };

    const baseExportViewport =
      aspectRatio === '9:16'
        ? { w: 540, h: 960 }
        : aspectRatio === '1:1'
        ? { w: 720, h: 720 }
        : { w: 1280, h: 720 };

    const exportViewport =
      chosenLayoutMode === 'split'
        ? (() => {
            const split = computeSplitLayout(
              baseExportViewport.w,
              baseExportViewport.h,
              aspectRatio
            );
            return { w: split.mapRect.w, h: split.mapRect.h };
          })()
        : baseExportViewport;

    const exportTimeline =
      slicedObservations.length > 0
        ? buildTimeline(slicedObservations, {
            selectedHighlightIds,
            sequenceType,
            pointsPerSecond: pacingSettings.pointsPerSecond,
            flightSpeedMultiplier: pacingSettings.flightSpeedMultiplier,
            flightZoomOffset: pacingSettings.flightZoomOffset ?? 0,
            highlightPauseSeconds: pacingSettings.cardDurationSeconds,
            sequenceBaseZoom: pacingSettings.sequenceBaseZoom,
            sequenceZoomRate: pacingSettings.sequenceZoomRate,
            sequenceMaxSpanKm: pacingSettings.sequenceMaxSpanKm,
            viewportWidth: exportViewport.w,
            viewportHeight: exportViewport.h,
            combineOverlappingPoints: pacingSettings.combineOverlappingPoints,
          })
        : timelineRef.current;

    activeExportTimelineRef.current = exportTimeline;
    isExportingRef.current = true;

    try {
      let blob: Blob;
      if (format === 'mp4') {
        blob = await exportToMp4(
          exportTimeline.duration,
          exportTimeline.soundCues,
          config,
          renderFrameForExport,
          setExportProgress,
          soundSetRef.current
        );
      } else if (format === 'gif') {
        blob = await exportToGif(
          exportTimeline.duration,
          renderFrameForExport,
          setExportProgress,
          15,
          width,
          height,
          speed
        );
      } else {
        blob = await exportToApng(
          exportTimeline.duration,
          renderFrameForExport,
          setExportProgress,
          15,
          width,
          height,
          speed
        );
      }

      let extension = format === 'apng' ? 'png' : format;
      if (format === 'mp4' && blob.type.includes('webm')) {
        extension = 'webm';
      }

      const url = URL.createObjectURL(blob);
      const filename = buildExportFilename({
        username,
        datasetSlug,
        aspectRatio,
        speed,
        extension,
      });
      setDownloadUrl(url);
      setDownloadFilename(filename);

      setExportProgress({
        currentFrame: 100,
        totalFrames: 100,
        percentage: 100,
        phase: 'completed',
      });
      logToTerminal('info', `Export finished: ${filename} (size: ${(blob.size / (1024 * 1024)).toFixed(2)} MB)`);
    } catch (err: unknown) {
      console.error('Chyba exportu:', err);
      logToTerminal('error', `Export failed: ${err instanceof Error ? err.message : String(err)}`, err);
      setExportProgress({
        currentFrame: 0,
        totalFrames: 0,
        percentage: 0,
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : t.unknownExportError,
      });
    } finally {
      isExportingRef.current = false;
    }
  };

  const openDebugModal = useCallback(() => {
    setIsPlaying(false);

    const rect = mapContainerRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      setDebugViewport({ width: rect.width, height: rect.height });
    }

    const map = mapRef.current;
    if (map) {
      const center = map.getCenter();
      let bounds: ActualMapSnapshot['bounds'];
      try {
        const b = map.getBounds();
        bounds = {
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
        };
      } catch {
        bounds = undefined;
      }

      setDebugMapSnapshot({
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        bounds,
        areTilesLoaded: map.areTilesLoaded(),
      });
    } else {
      setDebugMapSnapshot(null);
    }

    setIsDebugOpen(true);
  }, []);

  // Keyboard shortcuts: Space (play/pause), Escape (close inspected card), Shift+D / Ctrl+Alt+D (debug modal)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape' && inspectedEventRef.current && !isExportOpen && !isDebugOpen && !isSplitPreloadOpen) {
        setInspectedEvent(null);
        return;
      }

      const isDebugShortcut =
        e.code === 'KeyD' &&
        ((e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) ||
          (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey));

      if (isDebugShortcut && !isExportOpen && !isSplitPreloadOpen) {
        e.preventDefault();
        if (isDebugOpen) {
          setIsDebugOpen(false);
        } else {
          openDebugModal();
        }
        return;
      }

      if (e.code === 'Space' && !isExportOpen && !isDebugOpen && !isSplitPreloadOpen) {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleTogglePlay, isExportOpen, isDebugOpen, isSplitPreloadOpen, openDebugModal]);

  // Playful magnetic dodge of the big center play button (a few pixels away from the cursor)
  useEffect(() => {
    if (
      isBuffering ||
      !isMapReady ||
      isPlaying ||
      isUserExploring ||
      isFlyingBack ||
      isPacingMenuOpen ||
      isStyleMenuOpen ||
      isExportOpen ||
      isDebugOpen ||
      isCalendarOpen ||
      isSplitPreloadOpen ||
      inspectedEvent !== null
    ) {
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(hover: none)').matches) return;

    const MAX_OFFSET = 10; // px – intentionally tiny
    const RADIUS = 420; // px – falloff distance from the button center
    const EASE = 0.14;

    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };
    let rafId = 0;

    const apply = () => {
      const el = centerPlayRef.current;
      if (!el) return;
      el.style.transform = `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0)`;
    };

    const tick = () => {
      rafId = 0;
      const dx = target.x - current.x;
      const dy = target.y - current.y;
      current.x += dx * EASE;
      current.y += dy * EASE;

      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
        current.x = target.x;
        current.y = target.y;
      } else {
        rafId = requestAnimationFrame(tick);
      }
      apply();
    };

    const kick = () => {
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: MouseEvent) => {
      const el = centerPlayRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = cx - e.clientX;
      const dy = cy - e.clientY;
      const dist = Math.hypot(dx, dy);

      if (dist < 1 || dist > RADIUS) {
        target.x = 0;
        target.y = 0;
      } else {
        const strength = (1 - dist / RADIUS) * MAX_OFFSET;
        target.x = (dx / dist) * strength;
        target.y = (dy / dist) * strength;
      }
      kick();
    };

    const reset = () => {
      target.x = 0;
      target.y = 0;
      kick();
    };

    window.addEventListener('mousemove', onPointerMove, { passive: true });
    window.addEventListener('blur', reset);

    return () => {
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('blur', reset);
      if (rafId) cancelAnimationFrame(rafId);
      if (centerPlayRef.current) centerPlayRef.current.style.transform = '';
    };
  }, [
    isBuffering,
    isMapReady,
    isPlaying,
    isUserExploring,
    isFlyingBack,
    isPacingMenuOpen,
    isStyleMenuOpen,
    isExportOpen,
    isDebugOpen,
    isCalendarOpen,
    isSplitPreloadOpen,
    inspectedEvent,
  ]);

  const handleMapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      e.button !== 0 ||
      isBuffering ||
      !isMapReady ||
      isFlyingBack ||
      isPacingMenuOpen ||
      isStyleMenuOpen ||
      isExportOpen ||
      isDebugOpen ||
      isCalendarOpen ||
      isSplitPreloadOpen
    ) {
      mapPointerDownRef.current = null;
      return;
    }
    mapPointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
    };
  };

  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      isPlayingRef.current ||
      !isMapReadyRef.current ||
      isBuffering ||
      !mapRef.current ||
      !mapContainerRef.current
    ) {
      if (isHoveringObs) setIsHoveringObs(false);
      return;
    }

    const rect = mapContainerRef.current.getBoundingClientRect();
    const hoverX = e.clientX - rect.left;
    const hoverY = e.clientY - rect.top;
    const map = mapRef.current;

    const hit = findObservationAtPoint(
      timelineRef.current.events,
      currentTimeRef.current,
      hoverX,
      hoverY,
      (coord) => {
        const p = map.project(coord);
        return { x: p.x, y: p.y };
      },
      14
    );

    const nextHover = Boolean(hit);
    if (nextHover !== isHoveringObs) {
      setIsHoveringObs(nextHover);
    }
  };

  const handleMapPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = mapPointerDownRef.current;
    mapPointerDownRef.current = null;
    if (!start || e.button !== 0 || isBuffering || !isMapReady || isFlyingBack) {
      return;
    }
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const elapsed = performance.now() - start.time;
    if (!isSimpleMapClick(dx, dy, elapsed)) return;

    if (isPlayingRef.current) {
      const action = resolvePausedMapClickAction({
        isPlaying: true,
        hitEvent: null,
        currentInspectedEvent: inspectedEventRef.current,
      });
      if (action.type === 'pause') {
        handleTogglePlay();
      }
      return;
    }

    const map = mapRef.current;
    const container = mapContainerRef.current;
    let hitEvent: ObsEvent | null = null;
    if (map && container) {
      const rect = container.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const hit = findObservationAtPoint(
        timelineRef.current.events,
        currentTimeRef.current,
        clickX,
        clickY,
        (coord) => {
          const p = map.project(coord);
          return { x: p.x, y: p.y };
        },
        14
      );
      hitEvent = hit?.event ?? null;
    }

    const resolution = resolvePausedMapClickAction({
      isPlaying: false,
      hitEvent,
      currentInspectedEvent: inspectedEventRef.current,
    });

    if (resolution.type === 'inspect' || resolution.type === 'close_card') {
      setInspectedEvent(resolution.nextInspectedEvent);
    } else if (resolution.type === 'toggle_play') {
      handleTogglePlay();
    }
  };

  const updateMapDisplaySetting = <K extends keyof MapDisplaySettings>(
    key: K,
    val: MapDisplaySettings[K]
  ) => {
    setMapDisplaySettings((prev) => ({
      ...prev,
      [key]: val,
    }));
  };

  const renderCustomCheckbox = (
    checked: boolean,
    onChange: (next: boolean) => void
  ) => (
    <span className="relative inline-flex items-center justify-center shrink-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        aria-hidden="true"
        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-400/60 ${
          checked
            ? 'bg-emerald-500 border-emerald-500 text-slate-950'
            : 'bg-slate-950 border-slate-600 text-transparent'
        }`}
      >
        <Check className="w-3 h-3 stroke-[3]" />
      </span>
    </span>
  );

  const splitPhotoCounts = useMemo(() => {
    void photoCacheVersion;
    return photoCache.countPhotoEvents(timeline.events, splitPhotoQuality);
  }, [photoCache, timeline.events, splitPhotoQuality, photoCacheVersion]);

  const cachedSplitPhotoCount = Math.max(0, splitPhotoCounts.total - splitPhotoCounts.uncached);

  const handleSplitPhotoQualityChange = (nextQuality: SplitPhotoQuality) => {
    setSplitPhotoQuality(nextQuality);
    setSplitPreloadResult(null);
  };

  const maybePromptSplitPreload = useCallback(
    (nextLayout: PlayerLayoutMode, nextScope: SplitPhotoScope, nextQuality: SplitPhotoQuality) => {
      if (nextLayout !== 'split' || nextScope !== 'all' || timeline.events.length === 0) return;
      const key = `${timeline.events.length}:${nextQuality}`;
      if (dismissedPreloadKeysRef.current.has(key)) return;
      const counts = photoCache.countPhotoEvents(timeline.events, nextQuality);
      if (counts.uncached > 0) {
        setIsPlaying(false);
        setSplitPreloadProgress(null);
        setSplitPreloadResult(null);
        setIsSplitPreloadOpen(true);
      }
    },
    [photoCache, timeline.events]
  );

  const handleLayoutModeChange = (nextLayout: PlayerLayoutMode) => {
    setLayoutMode(nextLayout);
    maybePromptSplitPreload(nextLayout, splitPhotoScope, splitPhotoQuality);
  };

  const handleToggleSplitPhotoScope = () => {
    const nextScope: SplitPhotoScope = splitPhotoScope === 'highlights' ? 'all' : 'highlights';
    setSplitPhotoScope(nextScope);
    maybePromptSplitPreload(layoutMode, nextScope, splitPhotoQuality);
  };

  const handleStartSplitPreload = async () => {
    if (isPreloadingSplitPhotos) return;
    splitPreloadAbortRef.current?.abort();
    const controller = new AbortController();
    splitPreloadAbortRef.current = controller;

    cancelSplitPreloadRef.current = false;
    setIsPreloadingSplitPhotos(true);
    setSplitPreloadResult(null);
    const initialTarget = Math.min(
      splitPhotoCounts.total,
      getSafeMaxEntriesForQuality(splitPhotoQuality)
    );
    setSplitPreloadProgress({ loaded: 0, total: initialTarget });

    const result = await photoCache.preloadAll(timeline.events, splitPhotoQuality, {
      concurrency: 10,
      startIndex: Math.max(0, currentPivotIndex),
      requireCors: false,
      signal: controller.signal,
      onProgress: (completed, total) => {
        setSplitPreloadProgress({ loaded: completed, total });
      },
      shouldCancel: () => cancelSplitPreloadRef.current,
    });

    if (splitPreloadAbortRef.current === controller) {
      splitPreloadAbortRef.current = null;
    }
    setIsPreloadingSplitPhotos(false);
    setPhotoCacheVersion((v) => v + 1);

    if (!result.cancelled) {
      if (result.failed > 0) {
        setSplitPreloadResult({
          loaded: result.loaded,
          failed: result.failed,
          total: result.total,
        });
      } else {
        dismissedPreloadKeysRef.current.add(`${timeline.events.length}:${splitPhotoQuality}`);
        setIsSplitPreloadOpen(false);
      }
    }
  };

  const handleCancelSplitPreload = () => {
    cancelSplitPreloadRef.current = true;
    splitPreloadAbortRef.current?.abort();
    splitPreloadAbortRef.current = null;
    setIsPreloadingSplitPhotos(false);
    setSplitPreloadResult(null);
    setPhotoCacheVersion((v) => v + 1);
    dismissedPreloadKeysRef.current.add(`${timeline.events.length}:${splitPhotoQuality}`);
    setIsSplitPreloadOpen(false);
  };

  const handleDismissSplitPreload = () => {
    setSplitPreloadResult(null);
    dismissedPreloadKeysRef.current.add(`${timeline.events.length}:${splitPhotoQuality}`);
    setIsSplitPreloadOpen(false);
  };

  const labelLanguageOptions: { key: MapLabelLanguage; label: string }[] = [
    { key: 'style', label: t.mapLangStyle },
    { key: 'en', label: t.mapLangEn },
    { key: 'cs', label: t.mapLangCs },
    { key: 'de', label: t.mapLangDe },
    { key: 'es', label: t.mapLangEs },
    { key: 'fr', label: t.mapLangFr },
    { key: 'latin', label: t.mapLangLatin },
    { key: 'local', label: t.mapLangLocal },
  ];

  const renderMapStyleControl = (placement: 'top' | 'bottom') => {
    const isTopBar = placement === 'bottom';
    return (
      <div className="relative" ref={styleMenuRef}>
        <button
          type="button"
          onClick={() => setIsStyleMenuOpen((open) => !open)}
          aria-haspopup="true"
          aria-expanded={isStyleMenuOpen}
          className={`h-9 flex items-center gap-1.5 pl-3 pr-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
            isTopBar
              ? `bg-slate-900/90 shadow-md backdrop-blur-md ${
                  isStyleMenuOpen
                    ? 'border-emerald-500/50 text-white'
                    : 'border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                }`
              : isStyleMenuOpen
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white'
          }`}
          title={t.mapStyleTitle}
        >
          <MapIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className={isTopBar ? 'truncate max-w-[9rem]' : 'hidden sm:inline truncate max-w-[9rem]'}>
            {activeStyleLabel}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
              isStyleMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {isStyleMenuOpen && (
          <div
            className={`absolute ${
              isTopBar ? 'top-full right-0 mt-1.5' : 'bottom-full left-0 mb-2.5'
            } w-64 sm:w-72 max-h-[75vh] overflow-y-auto p-2.5 rounded-2xl bg-slate-900/95 border border-slate-800 shadow-2xl backdrop-blur-md z-40 space-y-2.5`}
          >
            {/* Base Map Themes */}
            <div role="listbox" aria-label={t.mapStyleTitle} className="space-y-1">
              {styleOptions.map((option) => {
                const isActive = option.key === mapStyleKey;
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => {
                      handleStyleChange(option.key);
                      setIsStyleMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition cursor-pointer ${
                      isActive
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="whitespace-nowrap">{option.label}</span>
                    {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Extra OpenFreeMap Display Settings (7 controls, keeps menu open) */}
            <div className="pt-2.5 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {t.mapDisplaySectionTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setMapDisplaySettings({ ...DEFAULT_MAP_DISPLAY_SETTINGS })}
                  className="text-xs text-slate-400 hover:text-emerald-300 transition cursor-pointer"
                >
                  {t.resetRangeBtn}
                </button>
              </div>

              {/* 1. Place & city labels */}
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <span>{t.mapShowPlaceLabels}</span>
                {renderCustomCheckbox(mapDisplaySettings.showPlaceLabels, (v) =>
                  updateMapDisplaySetting('showPlaceLabels', v)
                )}
              </label>

              {/* 2. Label language */}
              <div className="space-y-1">
                <label className="block text-xs text-slate-300 font-medium">
                  {t.mapLabelLanguage}
                </label>
                <select
                  value={mapDisplaySettings.labelLanguage}
                  onChange={(e) =>
                    updateMapDisplaySetting('labelLanguage', e.target.value as MapLabelLanguage)
                  }
                  aria-label={t.mapLabelLanguage}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {labelLanguageOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Roads & railways */}
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <span>{t.mapShowRoads}</span>
                {renderCustomCheckbox(mapDisplaySettings.showRoads, (v) =>
                  updateMapDisplaySetting('showRoads', v)
                )}
              </label>

              {/* 4. Country & regional borders */}
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <span>{t.mapShowBoundaries}</span>
                {renderCustomCheckbox(mapDisplaySettings.showBoundaries, (v) =>
                  updateMapDisplaySetting('showBoundaries', v)
                )}
              </label>

              {/* 5. POIs & natural labels */}
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <span>{t.mapShowPoiLabels}</span>
                {renderCustomCheckbox(mapDisplaySettings.showPoiLabels, (v) =>
                  updateMapDisplaySetting('showPoiLabels', v)
                )}
              </label>

              {/* 6. 2D buildings & landuse */}
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <span>{t.mapShow2dBuildingsAndLanduse}</span>
                {renderCustomCheckbox(mapDisplaySettings.show2dBuildingsAndLanduse, (v) =>
                  updateMapDisplaySetting('show2dBuildingsAndLanduse', v)
                )}
              </label>

              {/* 7. 3D buildings & camera pitch */}
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <span>{t.mapEnable3dBuildingsAndPitch}</span>
                {renderCustomCheckbox(mapDisplaySettings.enable3dBuildingsAndPitch, (v) =>
                  updateMapDisplaySetting('enable3dBuildingsAndPitch', v)
                )}
              </label>
            </div>
          </div>
        )}
      </div>
    );
  };

  const showCenterPlay =
    !isBuffering &&
    isMapReady &&
    !isPlaying &&
    !isUserExploring &&
    !isFlyingBack &&
    !isPacingMenuOpen &&
    !isStyleMenuOpen &&
    !isExportOpen &&
    !isDebugOpen &&
    !isCalendarOpen &&
    !isSplitPreloadOpen &&
    inspectedEvent === null;

  return (
    <div className="relative w-full h-[85vh] sm:h-[88vh] rounded-2xl overflow-hidden border border-slate-800 shadow-2xl bg-slate-950 flex flex-col select-none">
      {/* Main Viewport Area (Overlay or Split-Screen) */}
      <div
        ref={playerViewportRef}
        className={`relative z-10 flex-1 w-full h-full overflow-hidden flex ${
          layoutMode === 'split' && isPortraitStack ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Split-Screen Photo + Metadata Panel (R2) */}
        {layoutMode === 'split' && (
          <SplitPhotoPanel
            event={activeSplitEvent}
            photoScope={splitPhotoScope}
            photoQuality={splitPhotoQuality}
            locale={locale}
            isPortraitStack={isPortraitStack}
            introInfo={splitIntroInfo}
            cachedImage={activeSplitCachedImage}
            isLoadingPhoto={isActiveSplitPhotoLoading}
            className={
              isPortraitStack
                ? 'w-full h-[42%] shrink-0 z-10'
                : 'w-[42%] max-w-md h-full shrink-0 z-10'
            }
          />
        )}

        {/* Map and Canvas Viewport */}
        <div className="relative flex-1 min-w-0 min-h-0 h-full overflow-hidden">
          <div
            ref={mapContainerRef}
            onPointerDown={handleMapPointerDown}
            onPointerMove={handleMapPointerMove}
            onPointerUp={handleMapPointerUp}
            onPointerLeave={() => {
              if (isHoveringObs) setIsHoveringObs(false);
            }}
            onPointerCancel={() => {
              mapPointerDownRef.current = null;
            }}
            className={`absolute inset-0 w-full h-full ${
              isPlaying || isHoveringObs ? 'cursor-pointer' : ''
            }`}
          />
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

          {/* Interactive Observation Detail Card when paused (R5) */}
          {inspectedEvent && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
              <ObservationDetailCard
                event={inspectedEvent}
                onClose={() => setInspectedEvent(null)}
                locale={locale}
              />
            </div>
          )}

          {/* Big Center Play Button */}
          {showCenterPlay && (
            <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none animate-in fade-in zoom-in-95 duration-200">
              <div ref={centerPlayRef} className="will-change-transform">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="pointer-events-auto w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center shadow-2xl hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer border border-emerald-300/40 ring-8 ring-emerald-500/20 group"
                  title={t.playTooltip}
                >
                  <Play className="w-10 h-10 sm:w-12 sm:h-12 fill-slate-950 ml-1.5 transition-transform group-hover:scale-110" />
                </button>
              </div>
            </div>
          )}

          {/* Top Header Overlay Bar (scoped to map pane so it never obstructs SplitPhotoPanel) */}
          <div className="absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 flex items-center justify-between pointer-events-none z-30 gap-2">
            <div className="flex items-center gap-2 pointer-events-auto min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="h-9 flex items-center gap-1.5 px-3 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-slate-200 hover:text-white border border-slate-800 backdrop-blur-md text-xs font-semibold transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t.backBtn}
              </button>
              {layoutMode !== 'split' && (
                <div className="h-9 px-3 rounded-xl bg-slate-900/90 border border-slate-700/80 backdrop-blur-md text-xs font-medium hidden sm:flex items-center shadow max-w-[14rem] truncate">
                  {username.trim() ? (
                    <>
                      <span className="text-slate-300">{t.userPrefix}</span>{' '}
                      <span className="text-white font-bold ml-1 truncate">{username}</span>
                    </>
                  ) : (
                    <span
                      className="text-white font-bold truncate"
                      title={datasetLabel || t.allObservationsLabel}
                    >
                      {datasetLabel || t.allObservationsLabel}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Center Clickable Date Calendar Button (R6) */}
            {currentStats.dateStr && (
              <div className="relative pointer-events-auto shrink-0" ref={calendarMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsCalendarOpen((open) => !open)}
                  aria-expanded={isCalendarOpen}
                  aria-haspopup="dialog"
                  title={t.calendarFilterTooltip}
                  className={`h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-xl border shadow-md backdrop-blur-md transition cursor-pointer ${
                    activeSlice
                      ? 'bg-slate-900/95 border-emerald-500/60 text-white'
                      : 'bg-slate-900/90 border-slate-800 hover:border-slate-700 text-white'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-xs sm:text-sm font-bold tracking-wide whitespace-nowrap">
                    {formatLocalizedDate(currentStats.dateStr, locale)}
                  </span>
                  {activeSlice && (
                    <span
                      className={`${
                        layoutMode === 'split' ? 'hidden xl:inline-flex' : 'hidden md:inline-flex'
                      } items-center px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-xs font-semibold`}
                    >
                      {t.activeDateFilterBadge}
                    </span>
                  )}
                </button>

                {isCalendarOpen && sortedBaseObservations.length > 0 && (
                  <div
                    role="dialog"
                    aria-label={t.calendarFilterTooltip}
                    className="absolute top-full left-1/2 -translate-x-1/2 mt-2 z-40 w-[330px] max-w-[calc(100vw-2rem)]"
                  >
                    <DateRangeCalendar
                      dateFrom={activeDateRange.from}
                      dateTo={activeDateRange.to}
                      activeField="from"
                      onSelectDate={(_field, dateStr) => {
                        const action = resolveCalendarSliceAction({
                          sortedObs: sortedBaseObservations,
                          fromIso: dateStr,
                          toIso: dateStr,
                          sequenceType,
                          minDate: datasetBounds.minDate,
                          maxDate: datasetBounds.maxDate,
                        });
                        if (action.shouldApply) {
                          applyTimelineSlice(action.nextSlice);
                        }
                      }}
                      onSelectRange={(fromStr, toStr) => {
                        const action = resolveCalendarSliceAction({
                          sortedObs: sortedBaseObservations,
                          fromIso: fromStr,
                          toIso: toStr,
                          sequenceType,
                          minDate: datasetBounds.minDate,
                          maxDate: datasetBounds.maxDate,
                        });
                        if (action.shouldApply) {
                          applyTimelineSlice(action.nextSlice);
                        }
                      }}
                      onClear={() => applyTimelineSlice(null)}
                      onResetRange={() => applyTimelineSlice(null)}
                      resetLabel={t.resetRangeBtn}
                      onClose={() => setIsCalendarOpen(false)}
                      locale={locale}
                      minDate={datasetBounds.minDate || undefined}
                      maxDate={datasetBounds.maxDate || undefined}
                      availableDates={datasetBounds.availableDates}
                      observationCountsByDate={datasetBounds.countsByDate}
                      singleClickSelectsDay
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
              {isFullscreen && (
                <>
                  <TimingControlsPopover
                    value={pacingSettings}
                    autoPreset={autoPreset}
                    totalDuration={timeline.duration}
                    onChange={handlePacingChange}
                    onOpenChange={setIsPacingMenuOpen}
                    disabled={isFlyingBack}
                    locale={locale}
                    placement="bottom"
                    soundSet={soundSet}
                    onSoundSetChange={handleSoundSetChange}
                  />
                  {renderMapStyleControl('bottom')}
                </>
              )}

              {/* Dynamic observation and species counters */}
              <div className="h-9 flex items-center gap-2 sm:gap-3 px-2.5 sm:px-3 rounded-xl bg-slate-900/90 border border-slate-700/80 backdrop-blur-md text-xs shadow">
                <div className="text-slate-300 flex items-center gap-1 sm:gap-1.5">
                  <span
                    className={`${
                      layoutMode === 'split' ? 'hidden xl:inline' : 'hidden sm:inline'
                    } font-medium text-slate-300`}
                  >
                    {t.observationsLabel}
                  </span>
                  <span className="text-white font-bold text-xs sm:text-sm tabular-nums">
                    {currentStats.obsCount}
                  </span>
                  <span className="text-slate-300 text-xs sm:text-sm font-semibold tabular-nums">
                    /&nbsp;{timeline.stats.totalObservations}
                  </span>
                </div>
                <div className="text-slate-300 flex items-center gap-1 sm:gap-1.5">
                  <span
                    className={`${
                      layoutMode === 'split' ? 'hidden xl:inline' : 'hidden sm:inline'
                    } font-medium text-slate-300`}
                  >
                    {t.speciesLabel}
                  </span>
                  <span className="text-emerald-400 font-bold text-xs sm:text-sm tabular-nums">
                    {currentStats.speciesCount}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsExportOpen(true)}
                className="h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold shadow-md transition cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className={layoutMode === 'split' ? 'hidden lg:inline' : 'hidden sm:inline'}>
                  {t.exportBtn}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Map Tile Preload / Warmup Overlay */}
        {isBuffering && (
          <div className="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center select-none animate-in fade-in duration-200">
            <div className="max-w-sm w-full bg-slate-900/90 border border-slate-800/90 rounded-2xl p-6 shadow-2xl flex flex-col items-center gap-4">
              <div className="relative w-12 h-12 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-emerald-500/20" />
                <div className="absolute inset-0 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
                <MapIcon className="w-5 h-5 text-emerald-400" />
              </div>

              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white tracking-tight">
                  {t.bufferingTitle}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {t.bufferingDesc}
                </p>
              </div>

              {/* Progress bar */}
              <div className="w-full space-y-1.5">
                <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300 rounded-full"
                    style={{ width: `${bufferProgress}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-xs tabular-nums text-slate-300">
                  <span>{t.cameraTrackProgress}</span>
                  <span className="text-emerald-400 font-semibold">{bufferProgress}&nbsp;%</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSkipBuffering}
                className="text-xs text-slate-300 hover:text-white px-3 py-1.5 rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                {t.skipBufferingBtn}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Floating Bottom Player Controls */}
      <div className="relative z-30 p-3 sm:p-4 bg-slate-950/95 border-t border-slate-800/80 backdrop-blur-md flex flex-col gap-2.5">
        {/* Scrubber timeline bar */}
        <div className="flex items-center gap-3">
          <span className="text-xs tabular-nums text-slate-300 w-10 text-right">
            {currentTime.toFixed(1)}s
          </span>
          <div className="relative flex-1">
            <TimelineScrubber
              currentTime={currentTime}
              duration={timeline.duration}
              onSeek={handleSeek}
              onScrubStateChange={handleScrubStateChange}
              onTogglePlay={handleTogglePlay}
              disabled={isFlyingBack}
              ariaLabel={t.timelineScrubberLabel}
              isTrimMode={isTrimMode}
              trimStartRatio={trimRatios.startRatio}
              trimEndRatio={trimRatios.endRatio}
              trimStartLabel={trimStartLabel}
              trimEndLabel={trimEndLabel}
              onTrimChange={(startRatio, endRatio) => {
                const nextSlice = sliceFromTrimRatios(
                  sortedBaseObservations,
                  startRatio,
                  endRatio
                );
                applyTimelineSlice(nextSlice, { syncTrimMode: 'keep' });
              }}
            />
          </div>
          <span className="text-xs tabular-nums text-slate-300 w-10">
            {timeline.duration.toFixed(1)}s
          </span>
        </div>

        {/* Buttons and toggles */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={isFlyingBack}
              className={`w-9 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center transition shadow-md cursor-pointer ${
                isFlyingBack ? 'opacity-80 cursor-wait' : ''
              }`}
              title={isPlaying ? t.pauseTooltip : t.playTooltip}
            >
              {isFlyingBack ? (
                <div className="w-4 h-4 rounded-full border-2 border-slate-950 border-t-transparent animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-slate-950" />
              ) : (
                <Play className="w-4 h-4 fill-slate-950 ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSeek(0)}
              className="w-9 h-9 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
              title={t.resetTooltip}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {/* Playback speed slider */}
            <SpeedSlider
              value={playbackSpeed}
              onChange={setPlaybackSpeed}
              compact
              resetTooltip={t.resetSpeedTooltip}
              ariaLabel={t.exportSpeedLabel}
            />

            {/* Settings & map style controls */}
            {!isFullscreen && (
              <>
                <TimingControlsPopover
                  value={pacingSettings}
                  autoPreset={autoPreset}
                  totalDuration={timeline.duration}
                  onChange={handlePacingChange}
                  onOpenChange={setIsPacingMenuOpen}
                  disabled={isFlyingBack}
                  locale={locale}
                  placement="top"
                  soundSet={soundSet}
                  onSoundSetChange={handleSoundSetChange}
                />
                {renderMapStyleControl('top')}
              </>
            )}

            {/* Timeline range trim toggle & reset button (R6) */}
            {sortedBaseObservations.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setIsTrimMode((prev) => !prev)}
                  aria-pressed={isTrimMode}
                  title={t.trimRangeBtn}
                  className={`h-9 flex items-center gap-1.5 px-2.5 rounded-xl border text-xs font-medium transition cursor-pointer ${
                    isTrimMode
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">{t.trimRangeBtn}</span>
                </button>

                {activeSlice && (
                  <button
                    type="button"
                    onClick={() => applyTimelineSlice(null)}
                    className="h-9 flex items-center gap-1.5 px-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-medium transition cursor-pointer"
                    title={t.resetRangeBtn}
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.resetRangeBtn}</span>
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap ml-auto justify-end">
            {/* Split-screen layout switcher & photo options (R2, Krok 13) */}
            <div
              role="group"
              aria-label={t.layoutModeLabel}
              className="h-9 flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800 text-xs"
            >
              <button
                type="button"
                onClick={() => handleLayoutModeChange('overlay')}
                aria-pressed={layoutMode === 'overlay'}
                title={t.layoutOverlay}
                className={`h-full flex items-center gap-1 px-2 rounded-lg font-medium transition cursor-pointer ${
                  layoutMode === 'overlay'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Square className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">{t.layoutOverlay}</span>
              </button>
              <button
                type="button"
                onClick={() => handleLayoutModeChange('split')}
                aria-pressed={layoutMode === 'split'}
                title={t.layoutSplit}
                className={`h-full flex items-center gap-1 px-2 rounded-lg font-medium transition cursor-pointer ${
                  layoutMode === 'split'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">{t.layoutSplit}</span>
              </button>
            </div>

            {layoutMode === 'split' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleToggleSplitPhotoScope}
                  title={t.splitPhotoScopeLabel}
                  className="h-9 flex items-center gap-1.5 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 transition cursor-pointer"
                >
                  {splitPhotoScope === 'highlights' ? (
                    <Star className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Images className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span>
                    {splitPhotoScope === 'highlights'
                      ? t.splitPhotoScopeHighlights
                      : t.splitPhotoScopeAll}
                  </span>
                </button>

                <div
                  className="relative h-9 flex items-center rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 focus-within:border-emerald-500 transition"
                  title={t.splitPhotoQualityLabel}
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400 ml-2.5 shrink-0 pointer-events-none" />
                  <select
                    value={splitPhotoQuality}
                    onChange={(e) =>
                      handleSplitPhotoQualityChange(e.target.value as SplitPhotoQuality)
                    }
                    aria-label={t.splitPhotoQualityLabel}
                    className="appearance-none bg-transparent pl-1.5 pr-7 h-full text-xs font-medium text-slate-200 focus:outline-none cursor-pointer"
                  >
                    <option value="small" className="bg-slate-900 text-slate-100">{t.splitQualitySmall}</option>
                    <option value="medium" className="bg-slate-900 text-slate-100">{t.splitQualityMedium}</option>
                    <option value="large" className="bg-slate-900 text-slate-100">{t.splitQualityLarge}</option>
                    <option value="original" className="bg-slate-900 text-slate-100">{t.splitQualityOriginal}</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
                </div>

                {splitPhotoScope === 'all' && splitPhotoCounts.total > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setSplitPreloadProgress(null);
                      setSplitPreloadResult(null);
                      setIsSplitPreloadOpen(true);
                    }}
                    title={t.splitPreloadTriggerTooltip(
                      cachedSplitPhotoCount,
                      splitPhotoCounts.total
                    )}
                    aria-label={t.splitPreloadTriggerTooltip(
                      cachedSplitPhotoCount,
                      splitPhotoCounts.total
                    )}
                    className="w-9 h-9 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-emerald-400 hover:text-emerald-300 flex items-center justify-center transition cursor-pointer shrink-0"
                  >
                    <ImageDown className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleToggleMute}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                isMuted
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
              }`}
              title={isMuted ? t.unmuteTooltip : t.muteTooltip}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
              title={t.fullscreenTooltip}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Split-Screen All Photos Preload Dialog (Krok 13) */}
      <SplitPreloadDialog
        isOpen={isSplitPreloadOpen}
        photoCount={splitPhotoCounts.total}
        uncachedCount={splitPhotoCounts.uncached}
        maxPreloadCap={getSafeMaxEntriesForQuality(splitPhotoQuality)}
        cachedCount={cachedSplitPhotoCount}
        lastResult={splitPreloadResult}
        selectedQuality={splitPhotoQuality}
        onSelectQuality={handleSplitPhotoQualityChange}
        isPreloading={isPreloadingSplitPhotos}
        progress={splitPreloadProgress}
        onPreloadAll={handleStartSplitPreload}
        onStreamOnly={handleDismissSplitPreload}
        onCancelPreload={handleCancelSplitPreload}
        onClose={handleDismissSplitPreload}
        locale={locale}
      />

      {/* Export modal dialog */}
      <ExportDialog
        isOpen={isExportOpen}
        onClose={() => {
          setIsExportOpen(false);
          handleResetExport();
        }}
        onStartExport={handleStartExport}
        onResetExport={handleResetExport}
        exportProgress={exportProgress}
        downloadUrl={downloadUrl}
        downloadFilename={downloadFilename}
        selectedMapStyle={mapStyleKey}
        onSelectMapStyle={handleStyleChange}
        layoutMode={layoutMode}
        onSelectLayoutMode={setLayoutMode}
        splitPhotoScope={splitPhotoScope}
        onSelectSplitPhotoScope={setSplitPhotoScope}
        splitPhotoQuality={splitPhotoQuality}
        onSelectSplitPhotoQuality={setSplitPhotoQuality}
        locale={locale}
        initialSpeed={playbackSpeed}
      />

      {/* Keyboard-triggered diagnostic debug export modal (Shift+D / Ctrl+Alt+D) */}
      <DebugReportModal
        isOpen={isDebugOpen}
        onClose={() => setIsDebugOpen(false)}
        timeline={timeline}
        currentTime={currentTime}
        onSeekToTime={(targetT) => handleSeek(targetT)}
        username={username || datasetLabel || 'filtered'}
        playbackSpeed={playbackSpeed}
        mapStyle={mapStyleKey}
        isUserExploring={isUserExploring}
        viewportWidth={debugViewport.width}
        viewportHeight={debugViewport.height}
        actualMap={debugMapSnapshot}
        locale={locale}
      />
    </div>
  );
};
