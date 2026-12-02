import { get, set, del } from 'idb-keyval';
import { InatObservation } from '../types/inat';

const CACHE_PREFIX = 'myinat_obs_';

export function buildObservationCacheKey(
  login?: string,
  d1?: string,
  d2?: string,
  locale = 'en',
  taxonId?: number,
  placeId?: number
): string {
  const normalizedLogin = (login?.trim() || 'any').toLowerCase();
  return `${CACHE_PREFIX}${normalizedLogin}_t${taxonId ?? 'all'}_p${placeId ?? 'all'}_${d1 || 'all'}_${d2 || 'all'}_${locale}`;
}

export async function getCachedObservations(
  login: string | undefined,
  d1?: string,
  d2?: string,
  locale = 'en',
  taxonId?: number,
  placeId?: number
): Promise<InatObservation[] | null> {
  try {
    const key = buildObservationCacheKey(login, d1, d2, locale, taxonId, placeId);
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
  placeId?: number
): Promise<void> {
  try {
    const key = buildObservationCacheKey(login, d1, d2, locale, taxonId, placeId);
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
  placeId?: number
): Promise<void> {
  try {
    const key = buildObservationCacheKey(login, d1, d2, locale, taxonId, placeId);
    await del(key);
  } catch (err) {
    console.warn('Could not delete the IndexedDB cache entry:', err);
  }
}

