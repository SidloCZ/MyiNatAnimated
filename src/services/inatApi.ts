import {
  InatApiResponse,
  InatObservation,
  InatPlaceAutocompleteResult,
  InatTaxonAutocompleteResult,
} from '../types/inat';
import { globalInatQueue } from './requestQueue';
import { getCachedObservations, setCachedObservations } from './cache';
import { Language, translations } from '../i18n/translations';

export { loadPhotoWithFallback } from '../engine/spriteAtlas';

const INAT_API_BASE = 'https://api.inaturalist.org/v1';

function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

type QueuedJsonResult<T> =
  | { aborted: true; error: unknown }
  | { aborted: false; status: number; ok: boolean; statusText: string; data: T | null };

async function enqueueInatJson<T>(
  url: string,
  locale: Language,
  signal?: AbortSignal,
  allowNotFound = false
): Promise<{ status: number; data: T }> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const outcome = await globalInatQueue.enqueue<QueuedJsonResult<T>>(async () => {
    if (signal?.aborted) {
      return { aborted: true, error: createAbortError() };
    }
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) {
        if (allowNotFound && res.status === 404) {
          return { aborted: false, status: 404, ok: false, statusText: res.statusText, data: null };
        }
        if (res.status === 429) {
          throw new Error(translations[locale].apiRateLimit);
        }
        throw new Error(`${translations[locale].apiRequestFailed}: ${res.status} ${res.statusText}`);
      }
      const data: T = await res.json();
      return { aborted: false, status: res.status, ok: true, statusText: res.statusText, data };
    } catch (err: unknown) {
      if (signal?.aborted || isAbortError(err)) {
        return { aborted: true, error: isAbortError(err) ? err : createAbortError() };
      }
      throw err;
    }
  });

  if (outcome.aborted) {
    throw outcome.error instanceof Error ? outcome.error : createAbortError();
  }

  return { status: outcome.status, data: outcome.data as T };
}

/**
 * Resolves an iNaturalist photo URL to the requested size (default 'medium').
 * Automatically transforms standard iNaturalist /square. URLs to /medium., /large., etc.
 */
export function getInatPhotoUrl(
  photoOrUrl?: { url?: string; medium_url?: string } | string | null,
  size: 'square' | 'small' | 'medium' | 'large' | 'original' = 'medium'
): string | undefined {
  if (!photoOrUrl) return undefined;

  let rawUrl: string | undefined;
  if (typeof photoOrUrl === 'string') {
    rawUrl = photoOrUrl;
  } else {
    if (size === 'medium' && photoOrUrl.medium_url) {
      return photoOrUrl.medium_url;
    }
    rawUrl = photoOrUrl.url || photoOrUrl.medium_url;
  }

  if (!rawUrl) return undefined;

  // Replace iNaturalist size token (/square., /small., /medium., /large., /original.)
  const inatPattern = /\/(square|small|medium|large|original)\.([a-zA-Z0-9]+)(\?.*)?$/i;
  if (inatPattern.test(rawUrl)) {
    return rawUrl.replace(inatPattern, `/${size}.$2$3`);
  }

  return rawUrl;
}

/**
 * Returns the best photo URL for an observation in the specified quality size.
 * Tries the observation's first photo, then falls back to the taxon default photo.
 */
export function getObservationPhotoUrl(
  obs: InatObservation,
  size: 'square' | 'small' | 'medium' | 'large' | 'original' = 'medium'
): string | undefined {
  if (obs.photos && obs.photos.length > 0 && obs.photos[0]) {
    const photoUrl = getInatPhotoUrl(obs.photos[0], size);
    if (photoUrl) return photoUrl;
  }
  if (obs.taxon?.default_photo) {
    const taxonPhotoUrl = getInatPhotoUrl(obs.taxon.default_photo, size);
    if (taxonPhotoUrl) return taxonPhotoUrl;
  }
  return undefined;
}

export function isObservationObscured(obs: InatObservation): boolean {
  if (obs.obscured === true) return true;
  if (obs.geoprivacy === 'obscured' || obs.geoprivacy === 'private') return true;
  if (obs.taxon_geoprivacy === 'obscured' || obs.taxon_geoprivacy === 'private') return true;
  if (!obs.geojson?.coordinates || obs.geojson.coordinates.length < 2) return true;
  if (typeof obs.positional_accuracy === 'number' && obs.positional_accuracy > 12000) return true;
  return false;
}

export async function searchTaxaAutocomplete(
  query: string,
  locale: Language = 'en',
  signal?: AbortSignal
): Promise<InatTaxonAutocompleteResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    q: trimmed,
    per_page: '10',
    locale,
  });
  const url = `${INAT_API_BASE}/taxa/autocomplete?${params.toString()}`;
  const { data } = await enqueueInatJson<{ results?: InatTaxonAutocompleteResult[] }>(url, locale, signal);
  return data.results || [];
}

export async function searchPlacesAutocomplete(
  query: string,
  signal?: AbortSignal
): Promise<InatPlaceAutocompleteResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    q: trimmed,
    per_page: '10',
  });
  const url = `${INAT_API_BASE}/places/autocomplete?${params.toString()}`;
  const { data } = await enqueueInatJson<{ results?: InatPlaceAutocompleteResult[] }>(url, 'en', signal);
  return data.results || [];
}

export async function fetchTaxonById(
  id: number,
  locale: Language = 'en',
  signal?: AbortSignal
): Promise<InatTaxonAutocompleteResult | null> {
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  const params = new URLSearchParams({ locale });
  const url = `${INAT_API_BASE}/taxa/${id}?${params.toString()}`;
  const { status, data } = await enqueueInatJson<{ results?: InatTaxonAutocompleteResult[] }>(
    url,
    locale,
    signal,
    true
  );
  if (status === 404 || !data) {
    return null;
  }
  return data.results?.[0] || null;
}

export async function fetchPlaceById(
  id: number,
  signal?: AbortSignal
): Promise<InatPlaceAutocompleteResult | null> {
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  const url = `${INAT_API_BASE}/places/${id}`;
  const { status, data } = await enqueueInatJson<{ results?: InatPlaceAutocompleteResult[] }>(
    url,
    'en',
    signal,
    true
  );
  if (status === 404 || !data) {
    return null;
  }
  return data.results?.[0] || null;
}

export interface FetchOptions {
  username?: string;
  taxonId?: number;
  placeId?: number;
  d1?: string;
  d2?: string;
  extraParams?: Record<string, string>;
  maxObservations?: number;
  startAfterId?: number;
  useCache?: boolean;
  locale?: 'cs' | 'en';
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}

export interface ObservationCountOptions {
  username?: string;
  taxonId?: number;
  placeId?: number;
  d1?: string;
  d2?: string;
  extraParams?: Record<string, string>;
  signal?: AbortSignal;
  locale?: Language;
}

export interface PaginatedObservationsResult {
  observations: InatObservation[];
  totalAvailable: number;
  lastId: number;
  hasMore: boolean;
}

const RESERVED_API_PARAMS = new Set([
  'geo',
  'per_page',
  'page',
  'order_by',
  'order',
  'id_above',
  'id_below',
  'locale',
  'user_id',
  'd1',
  'd2',
]);

function appendFilterParams(
  params: URLSearchParams,
  filters: {
    username?: string;
    taxonId?: number;
    placeId?: number;
    d1?: string;
    d2?: string;
    extraParams?: Record<string, string>;
  }
): void {
  const cleanUser = filters.username?.trim();
  if (cleanUser) {
    params.append('user_id', cleanUser);
  }
  const hasSingleTaxonId =
    typeof filters.taxonId === 'number' && Number.isInteger(filters.taxonId) && filters.taxonId > 0;
  if (hasSingleTaxonId && filters.taxonId !== undefined) {
    params.append('taxon_id', filters.taxonId.toString());
  }
  const hasSinglePlaceId =
    typeof filters.placeId === 'number' && Number.isInteger(filters.placeId) && filters.placeId > 0;
  if (hasSinglePlaceId && filters.placeId !== undefined) {
    params.append('place_id', filters.placeId.toString());
  }
  if (filters.d1) params.append('d1', filters.d1);
  if (filters.d2) params.append('d2', filters.d2);

  if (filters.extraParams) {
    const sortedEntries = Object.entries(filters.extraParams).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    for (const [key, value] of sortedEntries) {
      if (!value) continue;
      if (RESERVED_API_PARAMS.has(key)) continue;
      if (key === 'taxon_id' && hasSingleTaxonId) continue;
      if (key === 'place_id' && hasSinglePlaceId) continue;
      params.append(key, value);
    }
  }
}

export async function fetchObservationCount(
  username: string,
  d1?: string,
  d2?: string,
  signal?: AbortSignal,
  locale?: Language
): Promise<number>;
export async function fetchObservationCount(options: ObservationCountOptions): Promise<number>;
export async function fetchObservationCount(
  optionsOrUsername: string | ObservationCountOptions,
  d1Arg?: string,
  d2Arg?: string,
  signalArg?: AbortSignal,
  localeArg: Language = 'en'
): Promise<number> {
  const opts: ObservationCountOptions =
    typeof optionsOrUsername === 'string'
      ? {
          username: optionsOrUsername,
          d1: d1Arg,
          d2: d2Arg,
          signal: signalArg,
          locale: localeArg,
        }
      : optionsOrUsername;

  const locale = opts.locale ?? 'en';
  const params = new URLSearchParams({
    geo: 'true',
    per_page: '0',
  });
  appendFilterParams(params, opts);

  const url = `${INAT_API_BASE}/observations?${params.toString()}`;
  const { data } = await enqueueInatJson<InatApiResponse>(url, locale, opts.signal);
  return data.total_results || 0;
}

export async function fetchObservationsPaginated(
  options: FetchOptions
): Promise<PaginatedObservationsResult> {
  const {
    username,
    taxonId,
    placeId,
    d1,
    d2,
    extraParams,
    startAfterId = 0,
    useCache = true,
    locale = 'en',
    onProgress,
    signal,
  } = options;

  const normalizedExtraParams =
    extraParams && Object.keys(extraParams).length > 0 ? extraParams : undefined;
  const cleanUsername = username?.trim() || '';
  const effectiveMaxObservations = options.maxObservations ?? (cleanUsername ? 50000 : 1000);
  const isContinuation = startAfterId > 0;

  if (useCache && !isContinuation) {
    const cached = normalizedExtraParams
      ? await getCachedObservations(
          cleanUsername,
          d1,
          d2,
          locale,
          taxonId,
          placeId,
          normalizedExtraParams
        )
      : await getCachedObservations(cleanUsername, d1, d2, locale, taxonId, placeId);
    if (cached && cached.length > 0) {
      if (onProgress) onProgress(cached.length, cached.length);
      const cachedLastId = cached.reduce((max, obs) => Math.max(max, obs.id), 0);
      return {
        observations: cached,
        totalAvailable: cached.length,
        lastId: cachedLastId,
        hasMore: false,
      };
    }
  }

  let totalAvailable: number;
  try {
    totalAvailable = await fetchObservationCount({
      username: cleanUsername || undefined,
      taxonId,
      placeId,
      d1,
      d2,
      extraParams: normalizedExtraParams,
      signal,
      locale,
    });
  } catch (err: unknown) {
    if (signal?.aborted || isAbortError(err)) {
      throw new Error(translations[locale].apiLoadCancelled);
    }
    throw err;
  }

  const targetTotal = Math.min(totalAvailable, effectiveMaxObservations);

  if (targetTotal === 0) {
    return {
      observations: [],
      totalAvailable,
      lastId: startAfterId,
      hasMore: false,
    };
  }

  if (onProgress) onProgress(0, targetTotal);

  const allObservations: InatObservation[] = [];
  let lastId = startAfterId;
  const perPage = 200;
  let lastBatchLength = 0;
  let endedByShortBatch = false;

  while (allObservations.length < targetTotal) {
    if (signal?.aborted) {
      throw new Error(translations[locale].apiLoadCancelled);
    }

    const remaining = targetTotal - allObservations.length;
    const batchPerPage = Math.min(perPage, Math.max(1, remaining));

    const params = new URLSearchParams({
      geo: 'true',
      order_by: 'id',
      order: 'asc',
      per_page: batchPerPage.toString(),
      locale,
    });
    appendFilterParams(params, {
      username: cleanUsername || undefined,
      taxonId,
      placeId,
      d1,
      d2,
      extraParams: normalizedExtraParams,
    });
    if (lastId > 0) {
      params.append('id_above', lastId.toString());
    }

    const url = `${INAT_API_BASE}/observations?${params.toString()}`;

    let batch: InatObservation[];
    try {
      const { data } = await enqueueInatJson<InatApiResponse>(url, locale, signal);
      batch = data.results || [];
    } catch (err: unknown) {
      if (signal?.aborted || isAbortError(err)) {
        throw new Error(translations[locale].apiLoadCancelled);
      }
      throw err;
    }

    lastBatchLength = batch.length;
    if (batch.length === 0) {
      endedByShortBatch = true;
      break;
    }

    // Filter only records with valid coordinates
    for (const obs of batch) {
      if (obs.geojson?.coordinates && obs.geojson.coordinates.length === 2) {
        allObservations.push(obs);
      }
      lastId = Math.max(lastId, obs.id);
    }

    if (onProgress) {
      onProgress(Math.min(allObservations.length, targetTotal), targetTotal);
    }

    if (batch.length < batchPerPage) {
      endedByShortBatch = true;
      break; // End of list
    }
  }

  // Sort chronologically by observed_on
  allObservations.sort((a, b) => {
    const timeA = new Date(a.time_observed_at || a.observed_on || a.created_at).getTime();
    const timeB = new Date(b.time_observed_at || b.observed_on || b.created_at).getTime();
    return timeA - timeB;
  });

  // Save to cache only for initial page loads
  if (!isContinuation) {
    if (normalizedExtraParams) {
      await setCachedObservations(
        cleanUsername,
        d1,
        d2,
        allObservations,
        locale,
        taxonId,
        placeId,
        normalizedExtraParams
      );
    } else {
      await setCachedObservations(cleanUsername, d1, d2, allObservations, locale, taxonId, placeId);
    }
  }

  const hasMore = !endedByShortBatch && lastBatchLength > 0 && allObservations.length < totalAvailable;

  return {
    observations: allObservations,
    totalAvailable,
    lastId,
    hasMore,
  };
}

export async function fetchObservations(options: FetchOptions): Promise<InatObservation[]> {
  const result = await fetchObservationsPaginated(options);
  return result.observations;
}

