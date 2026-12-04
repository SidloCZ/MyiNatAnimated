import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Search,
  Sparkles,
  Calendar,
  User,
  AlertCircle,
  X,
  Link2,
  Share2,
  Check,
  MapPin,
  Leaf,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { DEMO_USER, getDemoObservations } from '../services/demoData';
import {
  InatObservation,
  InatTaxonAutocompleteResult,
  InatPlaceAutocompleteResult,
  SearchFilters,
} from '../types/inat';
import {
  FetchOptions,
  fetchObservationsPaginated,
  searchTaxaAutocomplete,
  searchPlacesAutocomplete,
  fetchTaxonById,
  fetchPlaceById,
} from '../services/inatApi';
import { Language, translations } from '../i18n/translations';
import { DateRangeCalendar } from './DateRangeCalendar';
import { parseInaturalistUrl } from '../utils/inatUrlParser';
import { AppUrlParams, buildShareUrl } from '../utils/urlParams';
import { isItalicTaxonRank } from '../utils/taxonomy';

export interface SearchLoadedMeta {
  lastId: number;
  totalAvailable: number;
  hasMore: boolean;
  activeQuery: FetchOptions;
  taxon: InatTaxonAutocompleteResult | null;
  place: InatPlaceAutocompleteResult | null;
}

export interface SearchFormProps {
  onDataLoaded: (
    observations: InatObservation[],
    username: string,
    meta?: SearchLoadedMeta
  ) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  locale?: Language;
  initialUrlParams?: AppUrlParams;
  initialFilters?: SearchFilters;
  onFiltersChange?: (filters: SearchFilters) => void;
  shareUrl?: string;
  onAutoloadTriggered?: () => void;
}

const STORAGE_KEY_USERNAME = 'myinat_last_username';

function resolveInitialUsername(
  initialFilters?: SearchFilters,
  initialUrlParams?: AppUrlParams
): string {
  if (initialFilters) {
    return initialFilters.username;
  }
  if (initialUrlParams?.username !== undefined) {
    return initialUrlParams.username;
  }
  if (
    initialUrlParams?.taxonId !== undefined ||
    initialUrlParams?.placeId !== undefined ||
    (initialUrlParams?.extraParams && Object.keys(initialUrlParams.extraParams).length > 0)
  ) {
    return '';
  }
  try {
    return localStorage.getItem(STORAGE_KEY_USERNAME) || '';
  } catch {
    return '';
  }
}

export const SearchForm: React.FC<SearchFormProps> = ({
  onDataLoaded,
  isLoading,
  setIsLoading,
  locale = 'en',
  initialUrlParams,
  initialFilters,
  onFiltersChange,
  shareUrl,
  onAutoloadTriggered,
}) => {
  const t = translations[locale];

  const [username, setUsername] = useState(() =>
    resolveInitialUsername(initialFilters, initialUrlParams)
  );
  const [selectedTaxon, setSelectedTaxon] = useState<InatTaxonAutocompleteResult | null>(
    () => initialFilters?.taxon ?? null
  );
  const [selectedPlace, setSelectedPlace] = useState<InatPlaceAutocompleteResult | null>(
    () => initialFilters?.place ?? null
  );
  const [extraParams, setExtraParams] = useState<Record<string, string>>(
    () => initialFilters?.extraParams ?? initialUrlParams?.extraParams ?? {}
  );
  const [isAllRange, setIsAllRange] = useState<boolean>(() => {
    if (initialFilters) return initialFilters.isAllRange;
    return initialUrlParams?.isAllRange === true;
  });
  const [dateFrom, setDateFrom] = useState<string>(() => {
    if (initialFilters) return initialFilters.isAllRange ? '' : initialFilters.d1;
    if (initialUrlParams?.isAllRange) return '';
    return initialUrlParams?.d1 || '';
  });
  const [dateTo, setDateTo] = useState<string>(() => {
    if (initialFilters) return initialFilters.isAllRange ? '' : initialFilters.d2;
    if (initialUrlParams?.isAllRange) return '';
    return initialUrlParams?.d2 || '';
  });
  const [rawInputFrom, setRawInputFrom] = useState<string>(() => {
    if (initialFilters) {
      return initialFilters.isAllRange ? t.sinceBegan : initialFilters.d1.replace(/-/g, '/');
    }
    if (initialUrlParams?.isAllRange) return t.sinceBegan;
    return initialUrlParams?.d1 ? initialUrlParams.d1.replace(/-/g, '/') : '';
  });
  const [rawInputTo, setRawInputTo] = useState<string>(() => {
    if (initialFilters) {
      return initialFilters.isAllRange ? t.untilNow : initialFilters.d2.replace(/-/g, '/');
    }
    if (initialUrlParams?.isAllRange) return t.untilNow;
    return initialUrlParams?.d2 ? initialUrlParams.d2.replace(/-/g, '/') : '';
  });

  // URL import state
  const [importUrlInput, setImportUrlInput] = useState('');
  const [isImportingUrl, setIsImportingUrl] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Taxon autocomplete state
  const [taxonQuery, setTaxonQuery] = useState('');
  const [taxonResults, setTaxonResults] = useState<InatTaxonAutocompleteResult[]>([]);
  const [isTaxonSearching, setIsTaxonSearching] = useState(false);
  const [isTaxonOpen, setIsTaxonOpen] = useState(false);
  const [taxonActiveIndex, setTaxonActiveIndex] = useState(-1);
  const taxonContainerRef = useRef<HTMLDivElement>(null);

  // Place autocomplete state
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<InatPlaceAutocompleteResult[]>([]);
  const [isPlaceSearching, setIsPlaceSearching] = useState(false);
  const [isPlaceOpen, setIsPlaceOpen] = useState(false);
  const [placeActiveIndex, setPlaceActiveIndex] = useState(-1);
  const placeContainerRef = useRef<HTMLDivElement>(null);

  // Date calendar & loading state
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [activeField, setActiveField] = useState<'from' | 'to'>('from');
  const timeframeRef = useRef<HTMLDivElement>(null);
  const [progressText, setProgressText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  // URL hydration & one-shot autoload guards
  const isHydratingUrlRef = useRef<boolean>(
    !initialFilters && Boolean(initialUrlParams?.taxonId || initialUrlParams?.placeId)
  );
  const hasTriggeredInitialAutoloadRef = useRef<boolean>(false);

  // Refs holding latest callbacks for async mount effects
  const onDataLoadedRef = useRef(onDataLoaded);
  onDataLoadedRef.current = onDataLoaded;
  const onFiltersChangeRef = useRef(onFiltersChange);
  onFiltersChangeRef.current = onFiltersChange;
  const onAutoloadTriggeredRef = useRef(onAutoloadTriggered);
  onAutoloadTriggeredRef.current = onAutoloadTriggered;

  // Sync text inputs whenever dateFrom / dateTo is updated (presets, calendar selection, clear)
  useEffect(() => {
    if (!isAllRange) {
      setRawInputFrom(dateFrom ? dateFrom.replace(/-/g, '/') : '');
    }
  }, [dateFrom, isAllRange]);

  useEffect(() => {
    if (!isAllRange) {
      setRawInputTo(dateTo ? dateTo.replace(/-/g, '/') : '');
    }
  }, [dateTo, isAllRange]);

  // Keep "All" preset text localized if language switches while active
  useEffect(() => {
    if (isAllRange) {
      setRawInputFrom(t.sinceBegan);
      setRawInputTo(t.untilNow);
    }
  }, [locale, isAllRange, t.sinceBegan, t.untilNow]);

  // Close calendar and autocomplete dropdowns on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (isCalendarOpen && timeframeRef.current && !timeframeRef.current.contains(target)) {
        setIsCalendarOpen(false);
      }
      if (isTaxonOpen && taxonContainerRef.current && !taxonContainerRef.current.contains(target)) {
        setIsTaxonOpen(false);
      }
      if (isPlaceOpen && placeContainerRef.current && !placeContainerRef.current.contains(target)) {
        setIsPlaceOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isCalendarOpen, isTaxonOpen, isPlaceOpen]);

  // Debounced Taxon Autocomplete (350 ms)
  useEffect(() => {
    const trimmed = taxonQuery.trim();
    if (trimmed.length < 2) {
      setTaxonResults([]);
      setIsTaxonSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsTaxonSearching(true);
    const timerId = window.setTimeout(async () => {
      try {
        const results = await searchTaxaAutocomplete(trimmed, locale, controller.signal);
        if (!controller.signal.aborted) {
          setTaxonResults(results);
          setIsTaxonOpen(true);
          setTaxonActiveIndex(-1);
        }
      } catch {
        if (!controller.signal.aborted) {
          setTaxonResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsTaxonSearching(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [taxonQuery, locale]);

  // Debounced Place Autocomplete (350 ms)
  useEffect(() => {
    const trimmed = placeQuery.trim();
    if (trimmed.length < 2) {
      setPlaceResults([]);
      setIsPlaceSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsPlaceSearching(true);
    const timerId = window.setTimeout(async () => {
      try {
        const results = await searchPlacesAutocomplete(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setPlaceResults(results);
          setIsPlaceOpen(true);
          setPlaceActiveIndex(-1);
        }
      } catch {
        if (!controller.signal.aborted) {
          setPlaceResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsPlaceSearching(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [placeQuery]);

  // Notify parent whenever filters change after initial URL hydration finishes
  useEffect(() => {
    if (isHydratingUrlRef.current) return;
    onFiltersChangeRef.current?.({
      username,
      taxon: selectedTaxon,
      place: selectedPlace,
      d1: isAllRange ? '' : dateFrom,
      d2: isAllRange ? '' : dateTo,
      isAllRange,
      extraParams: Object.keys(extraParams).length > 0 ? extraParams : undefined,
    });
  }, [username, selectedTaxon, selectedPlace, dateFrom, dateTo, isAllRange, extraParams]);

  const executeObservationFetch = useCallback(
    async (params: {
      username: string;
      taxon: InatTaxonAutocompleteResult | null;
      place: InatPlaceAutocompleteResult | null;
      d1?: string;
      d2?: string;
      extraParams?: Record<string, string>;
    }) => {
      const cleanUsername = params.username.trim();
      const activeT = translations[locale];
      const normalizedExtra =
        params.extraParams && Object.keys(params.extraParams).length > 0
          ? params.extraParams
          : undefined;

      if (!cleanUsername && !params.taxon && !params.place && !normalizedExtra) {
        setErrorText(activeT.filterRequired);
        return;
      }

      if (params.d1 && params.d2 && params.d1 > params.d2) {
        setErrorText(activeT.invalidDateRange);
        return;
      }

      if (cleanUsername) {
        try {
          localStorage.setItem(STORAGE_KEY_USERNAME, cleanUsername);
        } catch {
          // Ignore local storage error
        }
      }

      const maxObservations = cleanUsername ? 50000 : 1000;
      const activeQuery: FetchOptions = {
        username: cleanUsername || undefined,
        taxonId: params.taxon?.id,
        placeId: params.place?.id,
        d1: params.d1,
        d2: params.d2,
        extraParams: normalizedExtra,
        locale,
        maxObservations,
      };

      setErrorText(null);
      setIsLoading(true);
      setProgressText(activeT.checkingUser);

      try {
        const result = await fetchObservationsPaginated({
          ...activeQuery,
          onProgress: (loaded, total) => {
            setProgressText(activeT.loadingObservations(loaded, total));
          },
        });

        if (result.observations.length === 0) {
          setErrorText(activeT.userNotFound);
        } else {
          onDataLoadedRef.current(result.observations, cleanUsername, {
            lastId: result.lastId,
            totalAvailable: result.totalAvailable,
            hasMore: result.hasMore,
            activeQuery,
            taxon: params.taxon,
            place: params.place,
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : activeT.unexpectedLoadError;
        setErrorText(msg);
      } finally {
        setIsLoading(false);
        setProgressText('');
      }
    },
    [locale, setIsLoading]
  );

  // Hydrate taxon_id / place_id from URL on initial mount and trigger one-shot autoload
  useEffect(() => {
    if (initialFilters) {
      isHydratingUrlRef.current = false;
      onFiltersChangeRef.current?.(initialFilters);
      return;
    }

    const urlParams = initialUrlParams;
    const hasTaxonId = typeof urlParams?.taxonId === 'number' && urlParams.taxonId > 0;
    const hasPlaceId = typeof urlParams?.placeId === 'number' && urlParams.placeId > 0;
    const initialUser = resolveInitialUsername(undefined, urlParams);
    const initialAllRange = urlParams?.isAllRange === true;
    const initialD1 = initialAllRange ? '' : urlParams?.d1 || '';
    const initialD2 = initialAllRange ? '' : urlParams?.d2 || '';
    const initialExtra =
      urlParams?.extraParams && Object.keys(urlParams.extraParams).length > 0
        ? urlParams.extraParams
        : undefined;

    const hasUrlFilter = Boolean(urlParams?.username || hasTaxonId || hasPlaceId || initialExtra);
    const shouldAutoload =
      !hasTriggeredInitialAutoloadRef.current &&
      (urlParams?.autoload === true || (hasUrlFilter && urlParams?.autoload !== false));

    const controller = new AbortController();

    const finishHydration = (
      hydratedTaxon: InatTaxonAutocompleteResult | null,
      hydratedPlace: InatPlaceAutocompleteResult | null
    ) => {
      if (controller.signal.aborted) return;

      isHydratingUrlRef.current = false;
      onFiltersChangeRef.current?.({
        username: initialUser,
        taxon: hydratedTaxon,
        place: hydratedPlace,
        d1: initialD1,
        d2: initialD2,
        isAllRange: initialAllRange,
        extraParams: initialExtra,
      });

      if (shouldAutoload && !hasTriggeredInitialAutoloadRef.current) {
        hasTriggeredInitialAutoloadRef.current = true;
        onAutoloadTriggeredRef.current?.();
        void executeObservationFetch({
          username: initialUser,
          taxon: hydratedTaxon,
          place: hydratedPlace,
          d1: initialD1 || undefined,
          d2: initialD2 || undefined,
          extraParams: initialExtra,
        });
      }
    };

    if (!hasTaxonId && !hasPlaceId) {
      finishHydration(null, null);
      return () => {
        controller.abort();
      };
    }

    isHydratingUrlRef.current = true;
    void (async () => {
      const [resolvedTaxon, resolvedPlace] = await Promise.all([
        hasTaxonId && urlParams?.taxonId
          ? fetchTaxonById(urlParams.taxonId, locale, controller.signal).catch(() => null)
          : Promise.resolve(null),
        hasPlaceId && urlParams?.placeId
          ? fetchPlaceById(urlParams.placeId, controller.signal).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (controller.signal.aborted) return;

      if (resolvedTaxon) {
        setSelectedTaxon(resolvedTaxon);
      }
      if (resolvedPlace) {
        setSelectedPlace(resolvedPlace);
      }

      finishHydration(resolvedTaxon, resolvedPlace);
    })();

    return () => {
      controller.abort();
    };
    // Run only once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isoToSlashFormat = (isoStr: string): string => {
    if (!isoStr) return '';
    return isoStr.replace(/-/g, '/');
  };

  const parseDateInputToIso = (val: string): string | null => {
    if (!val) return null;
    const match = val.trim().match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (!match) return null;
    const y = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const d = parseInt(match[3], 10);
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const daysInMonth = new Date(y, m, 0).getDate();
    if (d > daysInMonth) return null;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return `${y}-${pad(m)}-${pad(d)}`;
  };

  const formatAsDateInput = (value: string, prevValue: string): string => {
    if (value.length < prevValue.length) {
      return value;
    }

    let cleaned = value.replace(/[.-]/g, '/');
    cleaned = cleaned.replace(/[^\d/]/g, '');

    if (cleaned.length > 10) {
      cleaned = cleaned.slice(0, 10);
    }

    if (/^\d{4}$/.test(cleaned)) {
      cleaned = `${cleaned}/`;
    } else if (/^\d{4}\/\d{2}$/.test(cleaned)) {
      cleaned = `${cleaned}/`;
    }

    return cleaned;
  };

  const stripPresetText = (val: string): string => {
    return val
      .replace(translations.cs.sinceBegan, '')
      .replace(translations.en.sinceBegan, '')
      .replace(translations.cs.untilNow, '')
      .replace(translations.en.untilNow, '');
  };

  const handleInputChange = (field: 'from' | 'to', value: string) => {
    if (isAllRange) {
      setIsAllRange(false);
      value = stripPresetText(value);
    }
    if (field === 'from') {
      const formatted = formatAsDateInput(value, rawInputFrom);
      setRawInputFrom(formatted);
      if (formatted.trim() === '') {
        setDateFrom('');
      } else {
        const iso = parseDateInputToIso(formatted);
        if (iso) {
          setDateFrom(iso);
        }
      }
    } else {
      const formatted = formatAsDateInput(value, rawInputTo);
      setRawInputTo(formatted);
      if (formatted.trim() === '') {
        setDateTo('');
      } else {
        const iso = parseDateInputToIso(formatted);
        if (iso) {
          setDateTo(iso);
        }
      }
    }
  };

  const handleBlur = (field: 'from' | 'to') => {
    if (isAllRange) return;
    if (field === 'from') {
      if (rawInputFrom.trim() === '') {
        setDateFrom('');
        setRawInputFrom('');
      } else {
        const iso = parseDateInputToIso(rawInputFrom);
        if (iso) {
          setDateFrom(iso);
          setRawInputFrom(isoToSlashFormat(iso));
        } else {
          setRawInputFrom(dateFrom ? isoToSlashFormat(dateFrom) : '');
        }
      }
    } else {
      if (rawInputTo.trim() === '') {
        setDateTo('');
        setRawInputTo('');
      } else {
        const iso = parseDateInputToIso(rawInputTo);
        if (iso) {
          setDateTo(iso);
          setRawInputTo(isoToSlashFormat(iso));
        } else {
          setRawInputTo(dateTo ? isoToSlashFormat(dateTo) : '');
        }
      }
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, field: 'from' | 'to') => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleBlur(field);
      (e.target as HTMLInputElement).blur();
    }
  };

  const handleUsernameChange = (val: string) => {
    setUsername(val);
    try {
      if (val.trim()) {
        localStorage.setItem(STORAGE_KEY_USERNAME, val.trim());
      } else {
        localStorage.removeItem(STORAGE_KEY_USERNAME);
      }
    } catch {
      // Ignore local storage error
    }
  };

  const handlePreset = (preset: 'year' | 'summer' | 'all') => {
    const now = new Date();
    const currentYear = now.getFullYear();

    if (preset === 'year') {
      setIsAllRange(false);
      setDateFrom(`${currentYear - 1}-01-01`);
      setDateTo(`${currentYear - 1}-12-31`);
    } else if (preset === 'summer') {
      setIsAllRange(false);
      setDateFrom(`${currentYear}-06-01`);
      setDateTo(`${currentYear}-08-31`);
    } else if (preset === 'all') {
      setIsAllRange(true);
      setDateFrom('');
      setDateTo('');
      setRawInputFrom(t.sinceBegan);
      setRawInputTo(t.untilNow);
    }
  };

  const handleDemoClick = () => {
    setUsername(DEMO_USER);
    setSelectedTaxon(null);
    setSelectedPlace(null);
    setExtraParams({});
    setErrorText(null);
    onDataLoaded(getDemoObservations(locale), DEMO_USER);
  };

  const handleApplyImportUrl = async () => {
    const parsed = parseInaturalistUrl(importUrlInput);
    if (!parsed) {
      setImportFeedback({ type: 'error', message: t.invalidInatUrl });
      return;
    }

    setImportFeedback(null);
    setErrorText(null);
    setIsImportingUrl(true);

    try {
      const nextUsername = parsed.username ?? '';
      setUsername(nextUsername);
      if (nextUsername) {
        try {
          localStorage.setItem(STORAGE_KEY_USERNAME, nextUsername);
        } catch {
          // Ignore local storage error
        }
      }

      if (parsed.d1 || parsed.d2) {
        setIsAllRange(false);
        setDateFrom(parsed.d1 || '');
        setDateTo(parsed.d2 || '');
      } else {
        setIsAllRange(false);
        setDateFrom('');
        setDateTo('');
        setRawInputFrom('');
        setRawInputTo('');
      }

      setExtraParams(parsed.extraParams ?? {});

      const [resolvedTaxon, resolvedPlace] = await Promise.all([
        parsed.taxonId ? fetchTaxonById(parsed.taxonId, locale).catch(() => null) : Promise.resolve(null),
        parsed.placeId ? fetchPlaceById(parsed.placeId).catch(() => null) : Promise.resolve(null),
      ]);

      setSelectedTaxon(resolvedTaxon);
      setTaxonQuery('');
      setTaxonResults([]);
      setIsTaxonOpen(false);

      setSelectedPlace(resolvedPlace);
      setPlaceQuery('');
      setPlaceResults([]);
      setIsPlaceOpen(false);

      setImportFeedback({ type: 'success', message: t.importUrlSuccess });
    } catch {
      setImportFeedback({ type: 'error', message: t.invalidInatUrl });
    } finally {
      setIsImportingUrl(false);
    }
  };

  const handleSelectTaxon = (taxon: InatTaxonAutocompleteResult) => {
    setSelectedTaxon(taxon);
    setTaxonQuery('');
    setTaxonResults([]);
    setIsTaxonOpen(false);
    setTaxonActiveIndex(-1);
    setErrorText(null);
  };

  const handleTaxonKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isTaxonOpen && taxonResults.length > 0) {
        setIsTaxonOpen(true);
        setTaxonActiveIndex(0);
      } else if (taxonResults.length > 0) {
        setTaxonActiveIndex((prev) => (prev + 1 < taxonResults.length ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (taxonResults.length > 0) {
        setTaxonActiveIndex((prev) => (prev > 0 ? prev - 1 : taxonResults.length - 1));
      }
    } else if (e.key === 'Enter') {
      if (isTaxonOpen && taxonActiveIndex >= 0 && taxonResults[taxonActiveIndex]) {
        e.preventDefault();
        handleSelectTaxon(taxonResults[taxonActiveIndex]);
      }
    } else if (e.key === 'Escape') {
      if (isTaxonOpen) {
        e.preventDefault();
        setIsTaxonOpen(false);
        setTaxonActiveIndex(-1);
      }
    }
  };

  const handleSelectPlace = (place: InatPlaceAutocompleteResult) => {
    setSelectedPlace(place);
    setPlaceQuery('');
    setPlaceResults([]);
    setIsPlaceOpen(false);
    setPlaceActiveIndex(-1);
    setErrorText(null);
  };

  const handlePlaceKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isPlaceOpen && placeResults.length > 0) {
        setIsPlaceOpen(true);
        setPlaceActiveIndex(0);
      } else if (placeResults.length > 0) {
        setPlaceActiveIndex((prev) => (prev + 1 < placeResults.length ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (placeResults.length > 0) {
        setPlaceActiveIndex((prev) => (prev > 0 ? prev - 1 : placeResults.length - 1));
      }
    } else if (e.key === 'Enter') {
      if (isPlaceOpen && placeActiveIndex >= 0 && placeResults[placeActiveIndex]) {
        e.preventDefault();
        handleSelectPlace(placeResults[placeActiveIndex]);
      }
    } else if (e.key === 'Escape') {
      if (isPlaceOpen) {
        e.preventDefault();
        setIsPlaceOpen(false);
        setPlaceActiveIndex(-1);
      }
    }
  };

  const handleShareClick = async () => {
    const resolvedShareUrl =
      shareUrl ||
      buildShareUrl({
        username,
        taxonId: selectedTaxon?.id,
        placeId: selectedPlace?.id,
        d1: isAllRange ? undefined : dateFrom || undefined,
        d2: isAllRange ? undefined : dateTo || undefined,
        isAllRange,
        extraParams: Object.keys(extraParams).length > 0 ? extraParams : undefined,
      });

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(resolvedShareUrl);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = resolvedShareUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }

    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCalendarOpen(false);
    setIsTaxonOpen(false);
    setIsPlaceOpen(false);

    const parsedFrom = !isAllRange && rawInputFrom.trim() ? parseDateInputToIso(rawInputFrom) : null;
    const parsedTo = !isAllRange && rawInputTo.trim() ? parseDateInputToIso(rawInputTo) : null;
    const resolvedFrom = parsedFrom || (isAllRange ? undefined : dateFrom || undefined);
    const resolvedTo = parsedTo || (isAllRange ? undefined : dateTo || undefined);

    await executeObservationFetch({
      username,
      taxon: selectedTaxon,
      place: selectedPlace,
      d1: resolvedFrom,
      d2: resolvedTo,
      extraParams,
    });
  };

  const formatDecimal = (val: string, decimals = 2): string => {
    const num = Number(val);
    if (!Number.isFinite(num)) return val;
    const formatted = num.toFixed(decimals);
    return locale === 'cs' ? formatted.replace('.', ',') : formatted;
  };

  const urlFilterChips = (() => {
    const chips: Array<{ id: string; label: string; title: string; keysToRemove: string[] }> = [];
    const consumed = new Set<string>();

    if (
      extraParams.nelat !== undefined &&
      extraParams.nelng !== undefined &&
      extraParams.swlat !== undefined &&
      extraParams.swlng !== undefined
    ) {
      consumed.add('nelat');
      consumed.add('nelng');
      consumed.add('swlat');
      consumed.add('swlng');
      chips.push({
        id: '__bbox__',
        label: `${t.mapBoundsLabel}: ${formatDecimal(extraParams.swlat)}, ${formatDecimal(extraParams.swlng)} – ${formatDecimal(extraParams.nelat)}, ${formatDecimal(extraParams.nelng)}`,
        title: `swlat=${extraParams.swlat}, swlng=${extraParams.swlng}, nelat=${extraParams.nelat}, nelng=${extraParams.nelng}`,
        keysToRemove: ['nelat', 'nelng', 'swlat', 'swlng'],
      });
    }

    if (
      extraParams.lat !== undefined &&
      extraParams.lng !== undefined &&
      extraParams.radius !== undefined
    ) {
      consumed.add('lat');
      consumed.add('lng');
      consumed.add('radius');
      const kmNum = Number(extraParams.radius);
      const kmStr = Number.isFinite(kmNum)
        ? locale === 'cs'
          ? kmNum.toFixed(1).replace('.', ',')
          : kmNum.toFixed(1)
        : extraParams.radius;
      chips.push({
        id: '__radius__',
        label: `${t.radiusFilterLabel(kmStr)} (${formatDecimal(extraParams.lat)}, ${formatDecimal(extraParams.lng)})`,
        title: `lat=${extraParams.lat}, lng=${extraParams.lng}, radius=${extraParams.radius} km`,
        keysToRemove: ['lat', 'lng', 'radius'],
      });
    }

    const remainingKeys = Object.keys(extraParams)
      .filter((k) => !consumed.has(k))
      .sort((a, b) => a.localeCompare(b));

    for (const key of remainingKeys) {
      const value = extraParams[key];
      chips.push({
        id: key,
        label: value === 'true' ? key : `${key}: ${value}`,
        title: `${key}=${value}`,
        keysToRemove: [key],
      });
    }

    return chips;
  })();

  const handleRemoveFilterKeys = (keys: string[]) => {
    setExtraParams((prev) => {
      const next = { ...prev };
      for (const k of keys) {
        delete next[k];
      }
      return next;
    });
    setErrorText(null);
  };

  return (
    <div className="relative w-full max-w-xl mx-auto" ref={timeframeRef}>
      <div className="w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-md">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight flex items-center gap-2">
              {t.searchTitle}
            </h2>
            <p className="text-sm text-slate-300 mt-1">{t.searchDesc}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShareClick}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                linkCopied
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
              }`}
              title={t.shareLinkBtn}
            >
              {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>{linkCopied ? t.linkCopied : t.shareLinkBtn}</span>
            </button>
            <button
              type="button"
              onClick={handleDemoClick}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg text-xs font-semibold transition cursor-pointer"
              title={t.loadDemoTitle}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Demo
            </button>
          </div>
        </div>

        {/* Import from iNaturalist URL */}
        <div className="mb-5 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800/90">
          <label
            htmlFor="inat-url-import-input"
            className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2"
          >
            {t.importUrlLabel}
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                id="inat-url-import-input"
                type="url"
                value={importUrlInput}
                onChange={(e) => {
                  setImportUrlInput(e.target.value);
                  if (importFeedback) setImportFeedback(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleApplyImportUrl();
                  }
                }}
                placeholder={t.importUrlPlaceholder}
                disabled={isLoading || isImportingUrl}
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-lg text-white placeholder-slate-500 text-xs outline-none transition"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleApplyImportUrl()}
              disabled={isLoading || isImportingUrl || !importUrlInput.trim()}
              className="shrink-0 px-3 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5"
            >
              {isImportingUrl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {t.importUrlApplyBtn}
            </button>
          </div>
          {importFeedback && (
            <p
              className={`mt-2 text-xs ${
                importFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
              }`}
            >
              {importFeedback.message}
            </p>
          )}
        </div>

        {urlFilterChips.length > 0 && (
          <div className="mb-5 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/25">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300 uppercase tracking-wider">
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                {t.activeUrlFiltersLabel}
              </span>
              {urlFilterChips.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setExtraParams({});
                    setErrorText(null);
                  }}
                  disabled={isLoading}
                  className="text-xs text-slate-300 hover:text-rose-300 transition cursor-pointer"
                >
                  {t.clearAllUrlFiltersBtn}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {urlFilterChips.map((chip) => (
                <span
                  key={chip.id}
                  title={chip.title}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700/80 text-xs text-slate-200"
                >
                  <span className="truncate max-w-[260px]">{chip.label}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveFilterKeys(chip.keysToRemove)}
                    disabled={isLoading}
                    title={t.removeUrlFilterTitle}
                    aria-label={`${t.removeUrlFilterTitle}: ${chip.label}`}
                    className="p-0.5 text-slate-400 hover:text-rose-300 hover:bg-slate-800 rounded transition cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Username (optional) */}
          <div>
            <label
              htmlFor="inat-username-input"
              className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2"
            >
              {t.usernameLabel}
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                id="inat-username-input"
                type="text"
                value={username}
                onChange={(e) => handleUsernameChange(e.target.value)}
                placeholder={t.usernamePlaceholder}
                disabled={isLoading}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl text-white placeholder-slate-500 text-sm outline-none transition"
              />
            </div>
          </div>

          {/* Taxon & Place Autocomplete */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Taxon */}
            <div className="relative" ref={taxonContainerRef}>
              <label
                htmlFor="inat-taxon-input"
                className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2"
              >
                {t.taxonLabel}
              </label>

              {selectedTaxon ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-500/10 border border-emerald-500/35 rounded-xl text-xs text-slate-100">
                  <div className="flex items-center gap-2 min-w-0">
                    <Leaf className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      {selectedTaxon.preferred_common_name && (
                        <div className="font-semibold text-white truncate">
                          {selectedTaxon.preferred_common_name}
                        </div>
                      )}
                      <div className="text-slate-300 truncate">
                        <span className={isItalicTaxonRank(selectedTaxon.rank) ? 'italic' : ''}>
                          {selectedTaxon.name}
                        </span>
                        {selectedTaxon.rank && (
                          <span className="text-slate-400 ml-1">({selectedTaxon.rank})</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTaxon(null)}
                    disabled={isLoading}
                    title={t.clearTaxonTitle}
                    aria-label={t.clearTaxonTitle}
                    className="p-1 text-slate-300 hover:text-rose-300 hover:bg-slate-800 rounded transition cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Leaf className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    id="inat-taxon-input"
                    type="text"
                    role="combobox"
                    aria-expanded={isTaxonOpen}
                    aria-autocomplete="list"
                    value={taxonQuery}
                    onChange={(e) => {
                      setTaxonQuery(e.target.value);
                      if (e.target.value.trim().length >= 2) {
                        setIsTaxonOpen(true);
                      } else {
                        setIsTaxonOpen(false);
                      }
                    }}
                    onFocus={() => {
                      if (taxonResults.length > 0 && taxonQuery.trim().length >= 2) {
                        setIsTaxonOpen(true);
                      }
                    }}
                    onKeyDown={handleTaxonKeyDown}
                    placeholder={t.taxonPlaceholder}
                    disabled={isLoading}
                    className="w-full pl-9 pr-8 py-2.5 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl text-white placeholder-slate-500 text-xs outline-none transition"
                  />
                  {isTaxonSearching && (
                    <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-emerald-400 animate-spin" />
                  )}
                </div>
              )}

              {isTaxonOpen && !selectedTaxon && taxonQuery.trim().length >= 2 && (
                <div
                  role="listbox"
                  className="absolute left-0 right-0 mt-1.5 z-40 max-h-60 overflow-y-auto bg-slate-950 border border-slate-700 rounded-xl shadow-2xl divide-y divide-slate-800/80"
                >
                  {isTaxonSearching && taxonResults.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-300">{t.searchingTaxa}</div>
                  ) : taxonResults.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-400">{t.taxonNoResults}</div>
                  ) : (
                    taxonResults.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={idx === taxonActiveIndex}
                        onClick={() => handleSelectTaxon(item)}
                        className={`w-full text-left px-3 py-2 flex items-center gap-2.5 text-xs transition cursor-pointer ${
                          idx === taxonActiveIndex
                            ? 'bg-emerald-500/20 text-white'
                            : 'hover:bg-slate-900 text-slate-200'
                        }`}
                      >
                        {item.default_photo?.square_url ? (
                          <img
                            src={item.default_photo.square_url}
                            alt={item.name}
                            className="w-7 h-7 rounded object-cover shrink-0 bg-slate-900"
                          />
                        ) : (
                          <span className="w-7 h-7 rounded bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0">
                            <Leaf className="w-3.5 h-3.5 text-slate-400" />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          {item.preferred_common_name && (
                            <div className="font-semibold text-white truncate">
                              {item.preferred_common_name}
                            </div>
                          )}
                          <div className="text-slate-300 truncate">
                            <span className={isItalicTaxonRank(item.rank) ? 'italic' : ''}>
                              {item.name}
                            </span>
                            {item.rank && <span className="text-slate-400 ml-1">({item.rank})</span>}
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Place / Region */}
            <div className="relative" ref={placeContainerRef}>
              <label
                htmlFor="inat-place-input"
                className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2"
              >
                {t.placeLabel}
              </label>

              {selectedPlace ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-500/10 border border-emerald-500/35 rounded-xl text-xs text-slate-100">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">
                        {selectedPlace.display_name || selectedPlace.name}
                      </div>
                      {selectedPlace.place_type_name && (
                        <div className="text-slate-300 truncate">{selectedPlace.place_type_name}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPlace(null)}
                    disabled={isLoading}
                    title={t.clearPlaceTitle}
                    aria-label={t.clearPlaceTitle}
                    className="p-1 text-slate-300 hover:text-rose-300 hover:bg-slate-800 rounded transition cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    id="inat-place-input"
                    type="text"
                    role="combobox"
                    aria-expanded={isPlaceOpen}
                    aria-autocomplete="list"
                    value={placeQuery}
                    onChange={(e) => {
                      setPlaceQuery(e.target.value);
                      if (e.target.value.trim().length >= 2) {
                        setIsPlaceOpen(true);
                      } else {
                        setIsPlaceOpen(false);
                      }
                    }}
                    onFocus={() => {
                      if (placeResults.length > 0 && placeQuery.trim().length >= 2) {
                        setIsPlaceOpen(true);
                      }
                    }}
                    onKeyDown={handlePlaceKeyDown}
                    placeholder={t.placePlaceholder}
                    disabled={isLoading}
                    className="w-full pl-9 pr-8 py-2.5 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl text-white placeholder-slate-500 text-xs outline-none transition"
                  />
                  {isPlaceSearching && (
                    <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-emerald-400 animate-spin" />
                  )}
                </div>
              )}

              {isPlaceOpen && !selectedPlace && placeQuery.trim().length >= 2 && (
                <div
                  role="listbox"
                  className="absolute left-0 right-0 mt-1.5 z-40 max-h-60 overflow-y-auto bg-slate-950 border border-slate-700 rounded-xl shadow-2xl divide-y divide-slate-800/80"
                >
                  {isPlaceSearching && placeResults.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-300">{t.searchingPlaces}</div>
                  ) : placeResults.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-400">{t.placeNoResults}</div>
                  ) : (
                    placeResults.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={idx === placeActiveIndex}
                        onClick={() => handleSelectPlace(item)}
                        className={`w-full text-left px-3 py-2 flex items-start gap-2 text-xs transition cursor-pointer ${
                          idx === placeActiveIndex
                            ? 'bg-emerald-500/20 text-white'
                            : 'hover:bg-slate-900 text-slate-200'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-white truncate">
                            {item.display_name || item.name}
                          </div>
                          {item.place_type_name && (
                            <div className="text-slate-400 truncate">{item.place_type_name}</div>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Timeframe */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                {t.timeframeLabel}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    handlePreset('year');
                    setIsCalendarOpen(false);
                  }}
                  className="text-xs px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  {t.presetLastYear}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handlePreset('summer');
                    setIsCalendarOpen(false);
                  }}
                  className="text-xs px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  {t.presetSummer}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handlePreset('all');
                    setIsCalendarOpen(false);
                  }}
                  className="text-xs px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  {t.presetAll}
                </button>
              </div>
            </div>

            {/* Timeframe picker windows */}
            <div className="grid grid-cols-2 gap-3">
              {/* "From" window */}
              <div className="relative">
                <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400 shrink-0 pointer-events-none z-10" />
                <input
                  type="text"
                  value={rawInputFrom}
                  aria-label={t.dateFromLabel}
                  onChange={(e) => handleInputChange('from', e.target.value)}
                  onFocus={(e) => {
                    setActiveField('from');
                    setIsCalendarOpen(true);
                    if (isAllRange) {
                      e.target.select();
                    }
                  }}
                  onClick={() => {
                    setActiveField('from');
                    setIsCalendarOpen(true);
                  }}
                  onBlur={() => handleBlur('from')}
                  onKeyDown={(e) => handleInputKeyDown(e, 'from')}
                  placeholder={t.dateFromPlaceholder}
                  disabled={isLoading}
                  className={`w-full pl-10 pr-8 py-2.5 bg-slate-950 border rounded-xl text-xs font-medium tracking-wide text-white placeholder:text-slate-500 placeholder:opacity-50 placeholder:font-normal outline-none transition ${
                    isCalendarOpen && activeField === 'from'
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 bg-slate-900/90'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                />
                {(rawInputFrom || dateFrom || isAllRange) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsAllRange(false);
                      setDateFrom('');
                      setRawInputFrom('');
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded transition cursor-pointer z-10"
                    title={t.clearStartDateTitle}
                    aria-label={t.clearStartDateTitle}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* "To" window */}
              <div className="relative">
                <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400 shrink-0 pointer-events-none z-10" />
                <input
                  type="text"
                  value={rawInputTo}
                  aria-label={t.dateToLabel}
                  onChange={(e) => handleInputChange('to', e.target.value)}
                  onFocus={(e) => {
                    setActiveField('to');
                    setIsCalendarOpen(true);
                    if (isAllRange) {
                      e.target.select();
                    }
                  }}
                  onClick={() => {
                    setActiveField('to');
                    setIsCalendarOpen(true);
                  }}
                  onBlur={() => handleBlur('to')}
                  onKeyDown={(e) => handleInputKeyDown(e, 'to')}
                  placeholder={t.dateToPlaceholder}
                  disabled={isLoading}
                  className={`w-full pl-10 pr-8 py-2.5 bg-slate-950 border rounded-xl text-xs font-medium tracking-wide text-white placeholder:text-slate-500 placeholder:opacity-50 placeholder:font-normal outline-none transition ${
                    isCalendarOpen && activeField === 'to'
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 bg-slate-900/90'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                />
                {(rawInputTo || dateTo || isAllRange) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsAllRange(false);
                      setDateTo('');
                      setRawInputTo('');
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded transition cursor-pointer z-10"
                    title={t.clearEndDateTitle}
                    aria-label={t.clearEndDateTitle}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {errorText && (
            <div className="flex items-start gap-2.5 p-3.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}

          {isLoading && progressText && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs text-slate-300">
                <span>{progressText}</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 animate-pulse rounded-full w-2/3" />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold rounded-xl text-sm flex items-center justify-center gap-2 shadow-md transition cursor-pointer"
          >
            <Search className="w-4 h-4" />
            {isLoading ? t.loading : t.loadStory}
          </button>
        </form>
      </div>

      {/* Date Picker floating overlay */}
      {isCalendarOpen && (
        <div className="z-50 lg:absolute lg:left-[calc(100%+1.25rem)] lg:top-[160px] lg:w-[350px] max-lg:absolute max-lg:top-full max-lg:left-0 max-lg:right-0 max-lg:mt-3">
          <DateRangeCalendar
            dateFrom={dateFrom}
            dateTo={dateTo}
            activeField={activeField}
            onSelectDate={(field, dateStr) => {
              setIsAllRange(false);
              if (field === 'from') {
                setDateFrom(dateStr);
                if (dateTo && dateStr > dateTo) {
                  setDateTo(dateStr);
                }
                setActiveField('to');
              } else {
                setDateTo(dateStr);
                if (dateFrom && dateStr < dateFrom) {
                  setDateFrom(dateStr);
                }
              }
            }}
            onSelectRange={(fromStr, toStr) => {
              setIsAllRange(false);
              setDateFrom(fromStr);
              setDateTo(toStr);
            }}
            onClear={() => {
              setIsAllRange(false);
              setDateFrom('');
              setDateTo('');
              setRawInputFrom('');
              setRawInputTo('');
            }}
            onClose={() => setIsCalendarOpen(false)}
            locale={locale}
          />
        </div>
      )}
    </div>
  );
};
