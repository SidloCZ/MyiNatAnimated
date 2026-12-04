import { extractExtraInatParams } from './inatUrlParser';

export interface AppUrlParams {
  username?: string;
  taxonId?: number;
  placeId?: number;
  d1?: string;
  d2?: string;
  isAllRange?: boolean;
  extraParams?: Record<string, string>;
  sequenceType?: 'observed' | 'created';
  filterObscured?: boolean;
  filterIsolated?: boolean;
  autoload?: boolean;
}

const APP_RESERVED_QUERY_KEYS = new Set([
  'user_id',
  'd1',
  'd2',
  'all_dates',
  'sequence',
  'filter_obscured',
  'filter_isolated',
  'autoload',
]);

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const num = Number.parseInt(trimmed, 10);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

function parseIsoDate(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
  const [y, m, d] = trimmed.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return undefined;
  }
  return trimmed;
}

function parseBooleanParam(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  return undefined;
}

export function parseAppUrlParams(search: string): AppUrlParams {
  const params = new URLSearchParams(search);
  const result: AppUrlParams = {};

  const username = params.get('user_id')?.trim();
  if (username) {
    result.username = username;
  }

  const taxonId = parsePositiveInt(params.get('taxon_id'));
  if (taxonId !== undefined) {
    result.taxonId = taxonId;
  }

  const placeId = parsePositiveInt(params.get('place_id'));
  if (placeId !== undefined) {
    result.placeId = placeId;
  }

  const d1 = parseIsoDate(params.get('d1'));
  if (d1) {
    result.d1 = d1;
  }

  const d2 = parseIsoDate(params.get('d2'));
  if (d2) {
    result.d2 = d2;
  }

  const isAllRange = parseBooleanParam(params.get('all_dates'));
  if (isAllRange !== undefined) {
    result.isAllRange = isAllRange;
  }

  const seq = params.get('sequence')?.trim();
  if (seq === 'observed' || seq === 'created') {
    result.sequenceType = seq;
  }

  const filterObscured = parseBooleanParam(params.get('filter_obscured'));
  if (filterObscured !== undefined) {
    result.filterObscured = filterObscured;
  }

  const filterIsolated = parseBooleanParam(params.get('filter_isolated'));
  if (filterIsolated !== undefined) {
    result.filterIsolated = filterIsolated;
  }

  const autoload = parseBooleanParam(params.get('autoload'));
  if (autoload !== undefined) {
    result.autoload = autoload;
  }

  const extraParams = extractExtraInatParams(params, {
    hasSingleTaxonId: result.taxonId !== undefined,
    hasSinglePlaceId: result.placeId !== undefined,
  });
  if (Object.keys(extraParams).length > 0) {
    result.extraParams = extraParams;
  }

  return result;
}

export function buildAppSearchParams(state: AppUrlParams): URLSearchParams {
  const params = new URLSearchParams();

  const cleanUser = state.username?.trim();
  if (cleanUser) {
    params.set('user_id', cleanUser);
  }

  const hasSingleTaxonId =
    typeof state.taxonId === 'number' && Number.isInteger(state.taxonId) && state.taxonId > 0;
  if (hasSingleTaxonId && state.taxonId !== undefined) {
    params.set('taxon_id', state.taxonId.toString());
  }

  const hasSinglePlaceId =
    typeof state.placeId === 'number' && Number.isInteger(state.placeId) && state.placeId > 0;
  if (hasSinglePlaceId && state.placeId !== undefined) {
    params.set('place_id', state.placeId.toString());
  }

  if (state.isAllRange) {
    params.set('all_dates', '1');
  } else {
    if (state.d1) params.set('d1', state.d1);
    if (state.d2) params.set('d2', state.d2);
  }

  if (state.extraParams) {
    const sortedEntries = Object.entries(state.extraParams).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    for (const [key, value] of sortedEntries) {
      if (!value) continue;
      if (APP_RESERVED_QUERY_KEYS.has(key)) continue;
      if (key === 'taxon_id' && hasSingleTaxonId) continue;
      if (key === 'place_id' && hasSinglePlaceId) continue;
      params.set(key, value);
    }
  }

  if (state.sequenceType === 'observed' || state.sequenceType === 'created') {
    params.set('sequence', state.sequenceType);
  }

  if (typeof state.filterObscured === 'boolean') {
    params.set('filter_obscured', state.filterObscured ? '1' : '0');
  }

  if (typeof state.filterIsolated === 'boolean') {
    params.set('filter_isolated', state.filterIsolated ? '1' : '0');
  }

  if (state.autoload === true) {
    params.set('autoload', '1');
  } else if (state.autoload === false) {
    params.set('autoload', '0');
  }

  return params;
}

export function syncUrlParams(state: AppUrlParams): void {
  if (typeof window === 'undefined' || !window.history || typeof window.history.replaceState !== 'function') {
    return;
  }
  const query = buildAppSearchParams(state).toString();
  const pathname = window.location?.pathname || '/';
  const hash = window.location?.hash || '';
  const nextRelativeUrl = `${pathname}${query ? `?${query}` : ''}${hash}`;
  window.history.replaceState(null, '', nextRelativeUrl);
}

export function buildShareUrl(state: AppUrlParams): string {
  const hasSearchFilter = Boolean(
    state.username?.trim() ||
    (typeof state.taxonId === 'number' && Number.isInteger(state.taxonId) && state.taxonId > 0) ||
    (typeof state.placeId === 'number' && Number.isInteger(state.placeId) && state.placeId > 0) ||
    (state.extraParams && Object.keys(state.extraParams).length > 0)
  );

  const params = buildAppSearchParams({
    ...state,
    autoload: hasSearchFilter ? true : undefined,
  });
  const query = params.toString();
  const base =
    typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : '';
  return `${base}${query ? `?${query}` : ''}`;
}
