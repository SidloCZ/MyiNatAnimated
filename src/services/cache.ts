import { get, set, del } from 'idb-keyval';
import { InatObservation } from '../types/inat';

const CACHE_PREFIX = 'myinat_obs_';

function serializeExtraParams(extraParams?: Record<string, string>): string {
  if (!extraParams) return '';
  const entries = Object.entries(extraParams)
    .filter(([, value]) => value !== undefined && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return '';
  return `_x_${new URLSearchParams(entries).toString()}`;
}

export function buildObservationCacheKey(
  login?: string,
  d1?: string,
  d2?: string,
  locale = 'en',
  taxonId?: number,
  placeId?: number,
  extraParams?: Record<string, string>
): string {
  const normalizedLogin = (login?.trim() || 'any').toLowerCase();
  const baseKey = `${CACHE_PREFIX}${normalizedLogin}_t${taxonId ?? 'all'}_p${placeId ?? 'all'}_${d1 || 'all'}_${d2 || 'all'}_${locale}`;
  return `${baseKey}${serializeExtraParams(extraParams)}`;
}

export async function getCachedObservations(
  login: string | undefined,
  d1?: string,
  d2?: string,
  locale = 'en',
  taxonId?: number,
  placeId?: number,
  extraParams?: Record<string, string>
): Promise<InatObservation[] | null> {
  try {
    const key = buildObservationCacheKey(login, d1, d2, locale, taxonId, placeId, extraParams);
    const data = await get<InatObservation[]>(key);
    return data || null;
  } catch (err) {
    console.warn('Could not read from the IndexedDB cache:', err);
    return null;
  }
}

export async function setCachedObservations(
  login: string | undefined,
  d1: string | undefined,
  d2: string | undefined,
  observations: InatObservation[],
  locale = 'en',
  taxonId?: number,
  placeId?: number,
  extraParams?: Record<string, string>
): Promise<void> {
  try {
    const key = buildObservationCacheKey(login, d1, d2, locale, taxonId, placeId, extraParams);
    await set(key, observations);
  } catch (err) {
    console.warn('Could not write to the IndexedDB cache:', err);
  }
}

export async function clearCachedObservations(
  login: string | undefined,
  d1?: string,
  d2?: string,
  locale = 'en',
  taxonId?: number,
  placeId?: number,
  extraParams?: Record<string, string>
): Promise<void> {
  try {
    const key = buildObservationCacheKey(login, d1, d2, locale, taxonId, placeId, extraParams);
    await del(key);
  } catch (err) {
    console.warn('Could not delete the IndexedDB cache entry:', err);
  }
}

