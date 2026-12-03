import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Bug, MapPin } from 'lucide-react';
import { InatObservation, HighlightItem, SearchFilters } from './types/inat';
import { TimelineData } from './types/timeline';
import { PreloadedSprites, preloadSprites } from './engine/spriteAtlas';
import { pickSuggestedHighlights, getRecommendedHighlightCounts } from './services/highlightScorer';
import { buildTimeline, computeAutoPacing } from './engine/timelineBuilder';
import { getTaxonVisuals } from './assets/icons/taxaIcons';
import {
  FetchOptions,
  fetchObservationsPaginated,
  isObservationObscured,
  getObservationPhotoUrl,
} from './services/inatApi';
import { findIsolatedObservationIds, filterIsolatedObservations } from './services/spatialFilter';
import { SearchForm, SearchLoadedMeta } from './components/SearchForm';
import { HighlightPicker } from './components/HighlightPicker';
import { PrepareProgress } from './components/PrepareProgress';
import { Player } from './components/Player';
import { AppLogo } from './components/AppLogo';
import { Language, detectDefaultLanguage, translations } from './i18n/translations';
import { getFeedbackIssueUrl } from './services/feedback';
import {
  AppUrlParams,
  parseAppUrlParams,
  syncUrlParams,
  buildShareUrl,
} from './utils/urlParams';

type AppStep = 'search' | 'highlights' | 'preparing' | 'player';

export function App() {
  const [language, setLanguage] = useState<Language>(() => detectDefaultLanguage());
  const t = translations[language];

  const initialUrlParams = useMemo<AppUrlParams>(
    () => parseAppUrlParams(typeof window !== 'undefined' ? window.location.search : ''),
    []
  );

  const handleLanguageChange = (newLang: Language) => {
    setLanguage(newLang);
    try {
      localStorage.setItem('myinat_language', newLang);
    } catch {
      // Ignore local storage error
    }
  };

  // Keep the document language in sync with the UI language
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const [step, setStep] = useState<AppStep>('search');
  const [username, setUsername] = useState(() => initialUrlParams.username ?? '');
  const [hydratedFilters, setHydratedFilters] = useState<SearchFilters | null>(null);
  const hasTriggeredInitialAutoloadRef = useRef<boolean>(false);

  const [observations, setObservations] = useState<InatObservation[]>([]);
  const [suggestedHighlights, setSuggestedHighlights] = useState<HighlightItem[]>([]);
  const [selectedHighlightIds, setSelectedHighlightIds] = useState<Set<number>>(new Set());
  const [sequenceType, setSequenceType] = useState<'observed' | 'created'>(
    () => initialUrlParams.sequenceType ?? 'observed'
  );
  const [filterObscured, setFilterObscured] = useState<boolean>(
    () => initialUrlParams.filterObscured ?? true
  );
  const [filterIsolated, setFilterIsolated] = useState<boolean>(
    () => initialUrlParams.filterIsolated ?? false
  );

  // Pagination state
  const [activeQuery, setActiveQuery] = useState<FetchOptions | null>(null);
  const [datasetMeta, setDatasetMeta] = useState<{
    taxonName?: string;
    taxonRank?: string;
    placeName?: string;
  }>({});
  const [lastLoadedId, setLastLoadedId] = useState<number>(0);
  const [totalAvailableCount, setTotalAvailableCount] = useState<number>(0);
  const [hasMoreObservations, setHasMoreObservations] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  // Preparation state
  const [prepareStatus, setPrepareStatus] = useState('');
  const [preparePercent, setPreparePercent] = useState(0);

  // Playback state
  const [timeline, setTimeline] = useState<TimelineData | null>(null);
  const [sprites, setSprites] = useState<PreloadedSprites | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Sync URL query params only after SearchForm completes async URL hydration
  useEffect(() => {
    if (!hydratedFilters) return;
    syncUrlParams({
      username: hydratedFilters.username,
      taxonId: hydratedFilters.taxon?.id,
      placeId: hydratedFilters.place?.id,
      d1: hydratedFilters.d1 || undefined,
      d2: hydratedFilters.d2 || undefined,
      isAllRange: hydratedFilters.isAllRange,
      sequenceType,
      filterObscured,
      filterIsolated,
    });
  }, [hydratedFilters, sequenceType, filterObscured, filterIsolated]);

  const shareUrl = useMemo(() => {
    const filterFields: AppUrlParams = hydratedFilters
      ? {
          username: hydratedFilters.username,
          taxonId: hydratedFilters.taxon?.id,
          placeId: hydratedFilters.place?.id,
          d1: hydratedFilters.d1 || undefined,
          d2: hydratedFilters.d2 || undefined,
          isAllRange: hydratedFilters.isAllRange,
        }
      : {
          username: initialUrlParams.username,
          taxonId: initialUrlParams.taxonId,
          placeId: initialUrlParams.placeId,
          d1: initialUrlParams.d1,
          d2: initialUrlParams.d2,
          isAllRange: initialUrlParams.isAllRange,
        };
    return buildShareUrl({
      ...filterFields,
      sequenceType,
      filterObscured,
      filterIsolated,
    });
  }, [hydratedFilters, initialUrlParams, sequenceType, filterObscured, filterIsolated]);

  const handleFiltersChange = useCallback((filters: SearchFilters) => {
    setHydratedFilters(filters);
  }, []);

  const handleAutoloadTriggered = useCallback(() => {
    hasTriggeredInitialAutoloadRef.current = true;
  }, []);

  // Helper to resolve active observation pool given filters and sequence
  const getFilteredPool = (
    obsList: InatObservation[],
    filterObs: boolean,
    filterIso: boolean,
    seqType: 'observed' | 'created'
  ) => {
    let pool = obsList;
    if (filterObs) {
      const nonObscured = pool.filter((obs) => !isObservationObscured(obs));
      if (nonObscured.length > 0) pool = nonObscured;
    }
    if (filterIso) {
      const nonIsolated = filterIsolatedObservations(pool, { sequenceType: seqType });
      if (nonIsolated.length > 0) pool = nonIsolated;
    }
    return pool;
  };

  // Filtered observations for playback and highlight selection
  const activeObservations = useMemo(() => {
    return getFilteredPool(observations, filterObscured, filterIsolated, sequenceType);
  }, [observations, filterObscured, filterIsolated, sequenceType]);

  const obscuredCount = useMemo(() => {
    return observations.filter(isObservationObscured).length;
  }, [observations]);

  const isolatedCount = useMemo(() => {
    const base = filterObscured ? observations.filter((o) => !isObservationObscured(o)) : observations;
    return findIsolatedObservationIds(base, { sequenceType }).size;
  }, [observations, filterObscured, sequenceType]);

  const updateHighlightsForPool = (pool: InatObservation[]) => {
    const { recommendedCount, maxPoolSize } = getRecommendedHighlightCounts(pool.length);
    const highlights = pickSuggestedHighlights(pool, maxPoolSize);
    setSuggestedHighlights(highlights);

    const activeIds = new Set(pool.map((o) => o.id));
    setSelectedHighlightIds((prev) => {
      const next = new Set<number>();
      for (const id of prev) {
        if (activeIds.has(id)) next.add(id);
      }
      if (next.size === 0) {
        const topByScore = [...highlights].sort((a, b) => {
          const diffScore = b.score - a.score;
          if (diffScore !== 0) return diffScore;
          return (b.observation.faves_count || 0) - (a.observation.faves_count || 0);
        });
        topByScore.slice(0, recommendedCount).forEach((h) => next.add(h.observation.id));
      }
      return next;
    });
  };

  // Step 1: Data loaded from API or Demo
  const handleDataLoaded = (
    loadedObs: InatObservation[],
    user: string,
    meta?: SearchLoadedMeta
  ) => {
    hasTriggeredInitialAutoloadRef.current = true;
    setUsername(user);
    setObservations(loadedObs);
    setActiveQuery(meta?.activeQuery ?? null);
    setDatasetMeta({
      taxonName: meta?.taxon?.name ?? hydratedFilters?.taxon?.name,
      taxonRank: meta?.taxon?.rank ?? hydratedFilters?.taxon?.rank,
      placeName: meta?.place?.name ?? hydratedFilters?.place?.name,
    });
    setLastLoadedId(meta?.lastId ?? 0);
    setTotalAvailableCount(meta?.totalAvailable ?? loadedObs.length);
    setHasMoreObservations(meta?.hasMore ?? false);
    setIsLoadingMore(false);

    const pool = getFilteredPool(loadedObs, filterObscured, filterIsolated, sequenceType);
    const { recommendedCount, maxPoolSize } = getRecommendedHighlightCounts(pool.length);
    const highlights = pickSuggestedHighlights(pool, maxPoolSize);
    setSuggestedHighlights(highlights);

    // Pre-select recommended count of highlights by default sorted by overall score
    const topByScore = [...highlights].sort((a, b) => {
      const diffScore = b.score - a.score;
      if (diffScore !== 0) return diffScore;
      const diffFaves = (b.observation.faves_count || 0) - (a.observation.faves_count || 0);
      if (diffFaves !== 0) return diffFaves;
      return (b.observation.comments_count || 0) - (a.observation.comments_count || 0);
    });
    const defaultIds = new Set(topByScore.slice(0, recommendedCount).map((h) => h.observation.id));
    setSelectedHighlightIds(defaultIds);

    setStep('highlights');
  };

  // Load next batch of 1,000 observations without resetting selectedHighlightIds
  const handleLoadMore = async () => {
    if (!activeQuery || !hasMoreObservations || isLoadingMore) return;
    setIsLoadingMore(true);

    try {
      const result = await fetchObservationsPaginated({
        ...activeQuery,
        startAfterId: lastLoadedId,
        maxObservations: 1000,
        useCache: false,
      });

      const mergedMap = new Map<number, InatObservation>();
      for (const obs of observations) {
        mergedMap.set(obs.id, obs);
      }
      for (const obs of result.observations) {
        mergedMap.set(obs.id, obs);
      }

      const merged = Array.from(mergedMap.values()).sort((a, b) => {
        const timeA = new Date(a.time_observed_at || a.observed_on || a.created_at).getTime();
        const timeB = new Date(b.time_observed_at || b.observed_on || b.created_at).getTime();
        return timeA - timeB;
      });

      const nextTotalAvailable = Math.max(totalAvailableCount, result.totalAvailable);
      const nextHasMore =
        result.hasMore && result.observations.length > 0 && merged.length < nextTotalAvailable;

      setObservations(merged);
      setLastLoadedId(Math.max(lastLoadedId, result.lastId));
      setTotalAvailableCount(nextTotalAvailable);
      setHasMoreObservations(nextHasMore);

      const nextPool = getFilteredPool(merged, filterObscured, filterIsolated, sequenceType);
      const { maxPoolSize } = getRecommendedHighlightCounts(nextPool.length);
      setSuggestedHighlights(pickSuggestedHighlights(nextPool, maxPoolSize));
    } catch {
      // Keep existing observations intact if incremental fetch fails
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Toggle filtering obscured observations
  const handleFilterObscuredChange = (val: boolean) => {
    setFilterObscured(val);
    const pool = getFilteredPool(observations, val, filterIsolated, sequenceType);
    updateHighlightsForPool(pool);
  };

  // Toggle filtering isolated distant observations
  const handleFilterIsolatedChange = (val: boolean) => {
    setFilterIsolated(val);
    const pool = getFilteredPool(observations, filterObscured, val, sequenceType);
    updateHighlightsForPool(pool);
  };

  // Change sequence order (observed date vs created date)
  const handleSequenceTypeChange = (type: 'observed' | 'created') => {
    setSequenceType(type);
    if (filterIsolated) {
      const pool = getFilteredPool(observations, filterObscured, true, type);
      updateHighlightsForPool(pool);
    }
  };

  // Step 2: Toggle highlights in/out
  const handleToggleHighlight = (id: number) => {
    setSelectedHighlightIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectBatch = (ids: number[]) => {
    setSelectedHighlightIds(new Set(ids));
  };

  const handleClearSelection = () => {
    setSelectedHighlightIds(new Set());
  };

  // Step 3: Preparation (deterministic pre-computation)
  const handleStartPreparation = async () => {
    setStep('preparing');
    setPreparePercent(10);
    setPrepareStatus(t.prepareCameraTimeline);

    // Slight delay so UI renders the progress card
    await new Promise((r) => setTimeout(r, 60));

    // 1. Build initial timeline with smart Auto pacing preset
    const highlightCount = activeObservations.filter((o) => selectedHighlightIds.has(o.id)).length;
    const autoPacing = computeAutoPacing(activeObservations, highlightCount, sequenceType);
    const tl = buildTimeline(activeObservations, {
      selectedHighlightIds,
      sequenceType,
      pointsPerSecond: autoPacing.pointsPerSecond,
      flightSpeedMultiplier: autoPacing.flightSpeedMultiplier,
      highlightPauseSeconds: autoPacing.cardDurationSeconds,
      sequenceBaseZoom: autoPacing.sequenceBaseZoom,
      sequenceZoomRate: autoPacing.sequenceZoomRate,
      sequenceMaxSpanKm: autoPacing.sequenceMaxSpanKm,
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
    });
    setTimeline(tl);
    setPreparePercent(30);
    setPrepareStatus(t.prepareSprites);

    await new Promise((r) => setTimeout(r, 60));

    // 2. Gather unique taxa visuals and photos to preload
    const visualsList = [
      getTaxonVisuals('plantae'),
      getTaxonVisuals('insecta'),
      getTaxonVisuals('aves'),
      getTaxonVisuals('fungi'),
      getTaxonVisuals('mammalia'),
      getTaxonVisuals('reptilia'),
      getTaxonVisuals('amphibia'),
      getTaxonVisuals('arachnida'),
      getTaxonVisuals('mollusca'),
      getTaxonVisuals('actinopterygii'),
      getTaxonVisuals('chromista'),
      getTaxonVisuals('protozoa'),
      getTaxonVisuals('animalia'),
      getTaxonVisuals('unknown'),
      getTaxonVisuals('insecta', { id: 0, name: 'Lepidoptera', rank: 'order' }),
      getTaxonVisuals('insecta', { id: 0, name: 'Coleoptera', rank: 'order' }),
      getTaxonVisuals('insecta', { id: 0, name: 'Hymenoptera', rank: 'order' }),
      getTaxonVisuals('insecta', { id: 0, name: 'Odonata', rank: 'order' }),
      getTaxonVisuals('insecta', { id: 0, name: 'Diptera', rank: 'order' }),
      getTaxonVisuals('insecta', { id: 0, name: 'Hemiptera', rank: 'order' }),
      getTaxonVisuals('arachnida', { id: 0, name: 'Araneae', rank: 'order' }),
    ];

    const photosToLoad = tl.events
      .filter((ev) => ev.isHighlight)
      .map((ev) => ({
        id: ev.id,
        url: getObservationPhotoUrl(ev.observation, 'medium'),
      }))
      .filter((p): p is { id: number; url: string } => typeof p.url === 'string' && p.url.length > 0);

    setPrepareStatus(t.preparePhotoSprites);
    const loadedSprites = await preloadSprites(visualsList, photosToLoad, (p) => {
      setPreparePercent(30 + Math.round(p * 68));
    });
    setSprites(loadedSprites);

    setPreparePercent(100);
    setPrepareStatus(t.prepareDone);

    await new Promise((r) => setTimeout(r, 120));
    setStep('player');
  };

  const datasetLabel = useMemo(() => {
    if (username.trim()) return undefined;
    const parts: string[] = [];
    if (datasetMeta.taxonName) parts.push(datasetMeta.taxonName);
    if (datasetMeta.placeName) parts.push(datasetMeta.placeName);
    return parts.length > 0 ? parts.join(' · ') : t.allObservationsLabel;
  }, [username, datasetMeta, t.allObservationsLabel]);

  const datasetSlug = useMemo(() => {
    if (username.trim()) return undefined;
    const toSlug = (raw: string) =>
      raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    const parts = [
      datasetMeta.taxonName ? toSlug(datasetMeta.taxonName) : '',
      datasetMeta.placeName ? toSlug(datasetMeta.placeName) : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join('_') : 'filtered';
  }, [username, datasetMeta]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Navigation Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-900/50 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setStep('search')}
            className="flex items-center gap-2.5 hover:opacity-85 transition cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg p-1 -m-1"
            title={t.returnHomeTitle}
          >
            <AppLogo className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
            <span className="font-bold text-white tracking-tight text-sm sm:text-base">
              {t.appTitle}
            </span>
          </button>

          <div className="flex items-center gap-4">
            <div className="text-xs text-slate-300 hidden sm:block">{t.appSubtitle}</div>

            {/* Language Switcher CZ / EN */}
            <div
              role="group"
              aria-label={t.changeLanguage}
              className="flex items-center gap-1 bg-slate-800/90 p-0.5 rounded-lg border border-slate-700/70 text-xs"
            >
              <button
                type="button"
                onClick={() => handleLanguageChange('cs')}
                className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                  language === 'cs'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Čeština"
              >
                CZ
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('en')}
                className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                  language === 'en'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="English"
              >
                EN
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main
        className={`flex-1 max-w-6xl w-full mx-auto flex flex-col justify-center ${
          step === 'highlights' ? 'p-1.5 sm:p-3' : 'p-4 sm:p-6'
        }`}
      >
        {step === 'search' && (
          <SearchForm
            locale={language}
            onDataLoaded={handleDataLoaded}
            isLoading={isLoading}
            setIsLoading={setIsLoading}
            initialUrlParams={
              hasTriggeredInitialAutoloadRef.current
                ? { ...initialUrlParams, autoload: false }
                : initialUrlParams
            }
            initialFilters={hydratedFilters ?? undefined}
            onFiltersChange={handleFiltersChange}
            shareUrl={shareUrl}
            onAutoloadTriggered={handleAutoloadTriggered}
          />
        )}

        {step === 'highlights' && (
          <HighlightPicker
            locale={language}
            observations={activeObservations}
            suggestedHighlights={suggestedHighlights}
            selectedIds={selectedHighlightIds}
            recommendedCount={getRecommendedHighlightCounts(activeObservations.length).recommendedCount}
            sequenceType={sequenceType}
            onSequenceTypeChange={handleSequenceTypeChange}
            filterObscured={filterObscured}
            onFilterObscuredChange={handleFilterObscuredChange}
            obscuredCount={obscuredCount}
            filterIsolated={filterIsolated}
            onFilterIsolatedChange={handleFilterIsolatedChange}
            isolatedCount={isolatedCount}
            onToggleHighlight={handleToggleHighlight}
            onSelectBatch={handleSelectBatch}
            onClearSelection={handleClearSelection}
            onProceed={handleStartPreparation}
            onBack={() => setStep('search')}
            hasMoreObservations={hasMoreObservations}
            isLoadingMore={isLoadingMore}
            onLoadMore={handleLoadMore}
          />
        )}

        {step === 'preparing' && (
          <PrepareProgress
            statusText={prepareStatus}
            progressPercent={preparePercent}
            locale={language}
          />
        )}

        {step === 'player' && timeline && sprites && (
          <Player
            locale={language}
            timeline={timeline}
            observations={activeObservations}
            selectedHighlightIds={selectedHighlightIds}
            sequenceType={sequenceType}
            sprites={sprites}
            username={username || ''}
            taxonName={datasetMeta.taxonName}
            taxonRank={datasetMeta.taxonRank}
            placeName={datasetMeta.placeName}
            datasetLabel={datasetLabel}
            datasetSlug={datasetSlug}
            onBack={() => setStep('highlights')}
          />
        )}
      </main>

      {/* Footer – zobrazuje se na úvodní vyhledávací obrazovce */}
      {step === 'search' && (
        <footer className="border-t border-slate-900/90 py-3 px-4 sm:px-6 text-xs text-slate-400">
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-2.5">
            {/* Vlevo: Odkud jsou mapy */}
            <div className="flex items-center gap-1.5 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>{t.mapDataBy}</span>
              <a
                href="https://openfreemap.org"
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-300 hover:text-emerald-400 hover:underline transition font-medium"
              >
                OpenFreeMap
              </a>
              <span className="text-slate-600">·</span>
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-300 hover:text-emerald-400 hover:underline transition"
              >
                ©&nbsp;OpenStreetMap
              </a>
            </div>

            {/* Uprostřed: Původ dat a autor */}
            <div className="flex items-center gap-1.5 flex-wrap justify-center text-center">
              <span>{t.footerText}</span>
              <span className="hidden sm:inline text-slate-600">·</span>
              <span>
                {t.createdBy}{' '}
                <a
                  href="https://github.com/SidloCZ"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-300 hover:text-emerald-400 hover:underline transition font-medium"
                >
                  SidloCZ
                </a>
              </span>
            </div>

            {/* Vpravo: Nahlášení chyby nebo nápad na funkci s předvyplněným GitHub Issue */}
            <div className="shrink-0">
              <a
                href={getFeedbackIssueUrl(language)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-slate-300 hover:text-emerald-400 hover:underline transition cursor-pointer font-medium"
                title={t.reportFeedbackTitle}
              >
                <Bug className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{t.foundBugOrFeature}</span>
              </a>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export default App;
