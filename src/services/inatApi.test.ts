import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isObservationObscured,
  getInatPhotoUrl,
  getObservationPhotoUrl,
  searchTaxaAutocomplete,
  searchPlacesAutocomplete,
  fetchTaxonById,
  fetchPlaceById,
  fetchObservationCount,
  fetchObservations,
  fetchObservationsPaginated,
} from './inatApi';
import { globalInatQueue } from './requestQueue';
import * as cache from './cache';
import { InatObservation } from '../types/inat';

const makeObs = (id: number, observedOn = '2024-05-10'): InatObservation => ({
  id,
  uuid: `uuid-${id}`,
  observed_on: observedOn,
  created_at: `${observedOn}T10:00:00Z`,
  quality_grade: 'research',
  photos: [],
  geojson: { type: 'Point', coordinates: [16.6, 49.2] },
  faves_count: 0,
  comments_count: 0,
  identifications_count: 1,
});

describe('isObservationObscured', () => {
  const baseObs: InatObservation = makeObs(1);

  it('identifies open and accurate observations as not obscured', () => {
    expect(isObservationObscured(baseObs)).toBe(false);
    expect(isObservationObscured({ ...baseObs, geoprivacy: 'open', positional_accuracy: 15 })).toBe(false);
  });

  it('detects obscured flag', () => {
    expect(isObservationObscured({ ...baseObs, obscured: true })).toBe(true);
  });

  it('detects geoprivacy obscured or private', () => {
    expect(isObservationObscured({ ...baseObs, geoprivacy: 'obscured' })).toBe(true);
    expect(isObservationObscured({ ...baseObs, geoprivacy: 'private' })).toBe(true);
  });

  it('detects taxon_geoprivacy obscured or private', () => {
    expect(isObservationObscured({ ...baseObs, taxon_geoprivacy: 'obscured' })).toBe(true);
    expect(isObservationObscured({ ...baseObs, taxon_geoprivacy: 'private' })).toBe(true);
  });

  it('detects missing or invalid coordinates', () => {
    expect(isObservationObscured({ ...baseObs, geojson: undefined as unknown as InatObservation['geojson'] })).toBe(true);
  });

  it('detects coarse grid uncertainty (positional_accuracy > 12000m)', () => {
    expect(isObservationObscured({ ...baseObs, positional_accuracy: 28000 })).toBe(true);
    expect(isObservationObscured({ ...baseObs, positional_accuracy: 5000 })).toBe(false);
  });
});

describe('getInatPhotoUrl and getObservationPhotoUrl', () => {
  it('converts square.jpg to medium.jpg', () => {
    const squareUrl = 'https://static.inaturalist.org/photos/759007061/square.jpg';
    expect(getInatPhotoUrl(squareUrl, 'medium')).toBe(
      'https://static.inaturalist.org/photos/759007061/medium.jpg'
    );
    expect(getInatPhotoUrl(squareUrl, 'large')).toBe(
      'https://static.inaturalist.org/photos/759007061/large.jpg'
    );
  });

  it('preserves query strings when converting photo size', () => {
    const squareUrlWithQuery = 'https://static.inaturalist.org/photos/123/square.jpeg?1700000000';
    expect(getInatPhotoUrl(squareUrlWithQuery, 'medium')).toBe(
      'https://static.inaturalist.org/photos/123/medium.jpeg?1700000000'
    );
  });

  it('uses medium_url if already provided on InatPhoto object', () => {
    const photo = {
      id: 1,
      url: 'https://demo.com/square.jpg',
      medium_url: 'https://demo.com/custom_medium.jpg',
    };
    expect(getInatPhotoUrl(photo, 'medium')).toBe('https://demo.com/custom_medium.jpg');
  });

  it('extracts medium photo from observation photos array', () => {
    const obs: InatObservation = {
      ...makeObs(1),
      photos: [
        {
          id: 10,
          url: 'https://static.inaturalist.org/photos/10/square.jpg',
        },
      ],
    };

    expect(getObservationPhotoUrl(obs, 'medium')).toBe(
      'https://static.inaturalist.org/photos/10/medium.jpg'
    );
  });

  it('falls back to taxon default_photo if observation has no photos', () => {
    const obs: InatObservation = {
      ...makeObs(2),
      taxon: {
        id: 100,
        name: 'Formica rufa',
        rank: 'species',
        default_photo: {
          id: 50,
          url: 'https://static.inaturalist.org/photos/50/square.jpg',
        },
      },
    };

    expect(getObservationPhotoUrl(obs, 'medium')).toBe(
      'https://static.inaturalist.org/photos/50/medium.jpg'
    );
  });
});

describe('cache key construction', () => {
  it('includes taxonId, placeId, and fallback "any" for empty login', () => {
    expect(cache.buildObservationCacheKey('', '2024-01-01', '2024-12-31', 'cs', 47336, 8264)).toBe(
      'myinat_obs_any_t47336_p8264_2024-01-01_2024-12-31_cs'
    );
    expect(cache.buildObservationCacheKey('AntsCzech', undefined, undefined, 'en')).toBe(
      'myinat_obs_antsczech_tall_pall_all_all_en'
    );
    const keyA = cache.buildObservationCacheKey('', undefined, undefined, 'en', 428218, undefined, {
      swlng: '6.75',
      nelat: '48.41',
      nelng: '28.40',
      swlat: '39.53',
    });
    const keyB = cache.buildObservationCacheKey('', undefined, undefined, 'en', 428218, undefined, {
      nelat: '48.41',
      nelng: '28.40',
      swlat: '39.53',
      swlng: '6.75',
    });
    expect(keyA).toBe(keyB);
    expect(keyA).not.toBe(
      cache.buildObservationCacheKey('', undefined, undefined, 'en', 428218, undefined)
    );
  });
});

describe('iNaturalist API v1 extensions', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.spyOn(globalInatQueue, 'enqueue').mockImplementation(async (fn) => fn());
    vi.spyOn(cache, 'getCachedObservations').mockResolvedValue(null);
    vi.spyOn(cache, 'setCachedObservations').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('searchTaxaAutocomplete skips queries shorter than 2 chars and calls /taxa/autocomplete via queue', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [{ id: 47336, name: 'Formicidae', rank: 'family', preferred_common_name: 'Ants' }],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(await searchTaxaAutocomplete('a')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const results = await searchTaxaAutocomplete('  Formicidae ', 'cs');
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(47336);
    expect(globalInatQueue.enqueue).toHaveBeenCalledTimes(1);

    const calledUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(calledUrl.pathname).toBe('/v1/taxa/autocomplete');
    expect(calledUrl.searchParams.get('q')).toBe('Formicidae');
    expect(calledUrl.searchParams.get('per_page')).toBe('10');
    expect(calledUrl.searchParams.get('locale')).toBe('cs');
  });

  it('searchPlacesAutocomplete skips queries shorter than 2 chars and calls /places/autocomplete', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [{ id: 8264, name: 'Czechia', display_name: 'Czechia', place_type_name: 'Country' }],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(await searchPlacesAutocomplete(' ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const results = await searchPlacesAutocomplete('Czechia');
    expect(results[0].id).toBe(8264);
    expect(globalInatQueue.enqueue).toHaveBeenCalledTimes(1);

    const calledUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(calledUrl.pathname).toBe('/v1/places/autocomplete');
    expect(calledUrl.searchParams.get('q')).toBe('Czechia');
    expect(calledUrl.searchParams.get('per_page')).toBe('10');
  });

  it('fetchTaxonById and fetchPlaceById resolve records and return null on 404', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ results: [{ id: 47336, name: 'Formicidae', rank: 'family' }] }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ results: [{ id: 8264, name: 'Czechia', display_name: 'Czechia' }] }),
      });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const taxon = await fetchTaxonById(47336, 'en');
    expect(taxon?.name).toBe('Formicidae');

    const missingTaxon = await fetchTaxonById(999999999, 'en');
    expect(missingTaxon).toBeNull();

    const place = await fetchPlaceById(8264);
    expect(place?.display_name).toBe('Czechia');
  });

  it('fetchObservationCount supports both positional and object signatures without requiring username', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ total_results: 342 }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const count1 = await fetchObservationCount('antsczech', '2024-01-01', '2024-12-31');
    expect(count1).toBe(342);
    const url1 = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url1.searchParams.get('user_id')).toBe('antsczech');
    expect(url1.searchParams.get('d1')).toBe('2024-01-01');
    expect(url1.searchParams.get('d2')).toBe('2024-12-31');
    expect(url1.searchParams.get('per_page')).toBe('0');

    const count2 = await fetchObservationCount({ taxonId: 47336, placeId: 8264 });
    expect(count2).toBe(342);
    const url2 = new URL(fetchMock.mock.calls[1][0] as string);
    expect(url2.searchParams.has('user_id')).toBe(false);
    expect(url2.searchParams.get('taxon_id')).toBe('47336');
    expect(url2.searchParams.get('place_id')).toBe('8264');
    expect(url2.searchParams.get('geo')).toBe('true');
  });

  it('fetchObservationsPaginated caps anonymous search at 1000 by default and sets hasMore accurately', async () => {
    const fetchMock = vi.fn(async (urlStr: string) => {
      const url = new URL(urlStr);
      const perPage = Number(url.searchParams.get('per_page'));
      if (perPage === 0) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ total_results: 2500 }),
        };
      }
      const idAbove = Number(url.searchParams.get('id_above') || '0');
      const results = Array.from({ length: perPage }, (_, idx) => makeObs(idAbove + idx + 1));
      return {
        ok: true,
        status: 200,
        json: async () => ({ results }),
      };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const page1 = await fetchObservationsPaginated({ taxonId: 47336, placeId: 8264 });
    expect(page1.observations).toHaveLength(1000);
    expect(page1.totalAvailable).toBe(2500);
    expect(page1.lastId).toBe(1000);
    expect(page1.hasMore).toBe(true);
    expect(cache.setCachedObservations).toHaveBeenCalledWith(
      '',
      undefined,
      undefined,
      expect.any(Array),
      'en',
      47336,
      8264
    );
  });

  it('fetchObservationsPaginated bypasses cache reads when startAfterId > 0 and sets hasMore=false on final short batch', async () => {
    vi.spyOn(cache, 'getCachedObservations').mockResolvedValue([makeObs(9999)]);
    const fetchMock = vi.fn(async (urlStr: string) => {
      const url = new URL(urlStr);
      const perPage = Number(url.searchParams.get('per_page'));
      if (perPage === 0) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ total_results: 1050 }),
        };
      }
      const idAbove = Number(url.searchParams.get('id_above') || '0');
      expect(idAbove).toBe(1000);
      const results = Array.from({ length: 50 }, (_, idx) => makeObs(idAbove + idx + 1));
      return {
        ok: true,
        status: 200,
        json: async () => ({ results }),
      };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const page2 = await fetchObservationsPaginated({
      taxonId: 47336,
      startAfterId: 1000,
      maxObservations: 1000,
    });

    expect(cache.getCachedObservations).not.toHaveBeenCalled();
    expect(cache.setCachedObservations).not.toHaveBeenCalled();
    expect(page2.observations).toHaveLength(50);
    expect(page2.lastId).toBe(1050);
    expect(page2.hasMore).toBe(false);
  });

  it('fetchObservations preserves InatObservation[] return type and handles AbortSignal', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ total_results: 2, results: [makeObs(10, '2024-06-01'), makeObs(5, '2024-05-01')] }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const obs = await fetchObservations({ username: 'antsczech', useCache: false });
    expect(Array.isArray(obs)).toBe(true);
    expect(obs.map((o) => o.id)).toEqual([5, 10]);

    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchObservations({ username: 'antsczech', useCache: false, signal: controller.signal, locale: 'en' })
    ).rejects.toThrow(/cancelled/i);
  });

  it('forwards extraParams to /v1/observations without overriding pagination/order params', async () => {
    const fetchMock = vi.fn(async (urlStr: string) => {
      const url = new URL(urlStr);
      const perPage = Number(url.searchParams.get('per_page'));
      if (perPage === 0) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ total_results: 1 }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ results: [makeObs(1)] }),
      };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await fetchObservationsPaginated({
      taxonId: 428218,
      extraParams: {
        nelat: '48.411698879',
        nelng: '28.406267166',
        swlat: '39.531162916',
        swlng: '6.750004292',
        captive: 'false',
        introduced: 'true',
        order_by: 'votes',
        geo: 'false',
      },
      useCache: false,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const countUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(countUrl.searchParams.get('nelat')).toBe('48.411698879');
    expect(countUrl.searchParams.get('swlng')).toBe('6.750004292');
    expect(countUrl.searchParams.get('captive')).toBe('false');
    expect(countUrl.searchParams.get('introduced')).toBe('true');
    expect(countUrl.searchParams.get('geo')).toBe('true');

    const dataUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(dataUrl.searchParams.get('taxon_id')).toBe('428218');
    expect(dataUrl.searchParams.get('nelat')).toBe('48.411698879');
    expect(dataUrl.searchParams.get('order_by')).toBe('id');
    expect(dataUrl.searchParams.get('order')).toBe('asc');
    expect(dataUrl.searchParams.get('geo')).toBe('true');
  });
});
