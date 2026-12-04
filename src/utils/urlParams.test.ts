import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  parseAppUrlParams,
  buildAppSearchParams,
  syncUrlParams,
  buildShareUrl,
} from './urlParams';

describe('urlParams', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      // @ts-expect-error Restoring undefined window in Node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('parses all supported query params including 1/true and 0/false booleans', () => {
    const parsed1 = parseAppUrlParams(
      '?user_id=antsczech&taxon_id=47336&place_id=8264&d1=2024-01-01&d2=2024-12-31&sequence=created&filter_obscured=1&filter_isolated=true&autoload=1'
    );
    expect(parsed1).toEqual({
      username: 'antsczech',
      taxonId: 47336,
      placeId: 8264,
      d1: '2024-01-01',
      d2: '2024-12-31',
      sequenceType: 'created',
      filterObscured: true,
      filterIsolated: true,
      autoload: true,
    });

    const parsed0 = parseAppUrlParams(
      '?all_dates=true&sequence=observed&filter_obscured=0&filter_isolated=false&autoload=0'
    );
    expect(parsed0).toEqual({
      isAllRange: true,
      sequenceType: 'observed',
      filterObscured: false,
      filterIsolated: false,
      autoload: false,
    });
  });

  it('ignores malformed numeric, date, and enum query params', () => {
    const parsed = parseAppUrlParams(
      '?taxon_id=-5&place_id=abc&d1=2024-99-99&d2=notadate&sequence=random&autoload=maybe'
    );
    expect(parsed).toEqual({});
  });

  it('round-trips state via buildAppSearchParams and parseAppUrlParams', () => {
    const state = {
      username: 'antsczech',
      taxonId: 47336,
      placeId: 8264,
      d1: '2024-05-01',
      d2: '2024-09-30',
      sequenceType: 'observed' as const,
      filterObscured: true,
      filterIsolated: false,
    };
    const qs = buildAppSearchParams(state).toString();
    expect(parseAppUrlParams(qs)).toEqual(state);

    const allRangeParams = buildAppSearchParams({
      taxonId: 47336,
      d1: '2024-01-01',
      d2: '2024-12-31',
      isAllRange: true,
    });
    expect(allRangeParams.get('all_dates')).toBe('1');
    expect(allRangeParams.has('d1')).toBe(false);
    expect(allRangeParams.has('d2')).toBe(false);
  });

  it('syncUrlParams preserves window.location.pathname and hash (GitHub Pages subdirectory safe)', () => {
    const replaceStateMock = vi.fn();
    globalThis.window = {
      location: {
        origin: 'https://sidlocz.github.io',
        pathname: '/MyiNatAnimated/',
        hash: '#player',
      } as unknown as Location,
      history: {
        replaceState: replaceStateMock,
      } as unknown as History,
    } as unknown as Window & typeof globalThis;

    syncUrlParams({
      username: 'antsczech',
      taxonId: 47336,
      filterObscured: true,
    });

    expect(replaceStateMock).toHaveBeenCalledTimes(1);
    expect(replaceStateMock).toHaveBeenCalledWith(
      null,
      '',
      '/MyiNatAnimated/?user_id=antsczech&taxon_id=47336&filter_obscured=1#player'
    );

    syncUrlParams({});
    expect(replaceStateMock).toHaveBeenLastCalledWith(null, '', '/MyiNatAnimated/#player');
  });

  it('buildShareUrl preserves origin + pathname and sets autoload=1 only when a filter is active', () => {
    globalThis.window = {
      location: {
        origin: 'https://sidlocz.github.io',
        pathname: '/MyiNatAnimated/',
        hash: '#ignored',
      } as unknown as Location,
    } as unknown as Window & typeof globalThis;

    const shareWithFilter = buildShareUrl({
      taxonId: 47336,
      placeId: 8264,
      sequenceType: 'created',
    });
    const parsedUrl = new URL(shareWithFilter);
    expect(parsedUrl.origin).toBe('https://sidlocz.github.io');
    expect(parsedUrl.pathname).toBe('/MyiNatAnimated/');
    expect(parsedUrl.searchParams.get('taxon_id')).toBe('47336');
    expect(parsedUrl.searchParams.get('place_id')).toBe('8264');
    expect(parsedUrl.searchParams.get('sequence')).toBe('created');
    expect(parsedUrl.searchParams.get('autoload')).toBe('1');

    const shareWithoutFilter = buildShareUrl({
      sequenceType: 'observed',
    });
    expect(shareWithoutFilter).toBe('https://sidlocz.github.io/MyiNatAnimated/?sequence=observed');
  });

  it('round-trips spatial bounds, radius, boolean flags, and extraParams via buildAppSearchParams, parseAppUrlParams, and buildShareUrl', () => {
    globalThis.window = {
      location: {
        origin: 'https://sidlocz.github.io',
        pathname: '/MyiNatAnimated/',
        hash: '',
      } as unknown as Location,
    } as unknown as Window & typeof globalThis;

    const state = {
      taxonId: 428218,
      extraParams: {
        captive: 'false',
        introduced: 'true',
        nelat: '48.411698879',
        nelng: '28.406267166',
        quality_grade: 'needs_id',
        swlat: '39.531162916',
        swlng: '6.750004292',
      },
      sequenceType: 'observed' as const,
      filterObscured: true,
    };

    const qs = buildAppSearchParams(state).toString();
    expect(parseAppUrlParams(qs)).toEqual(state);

    const bboxOnlyShare = buildShareUrl({
      extraParams: {
        lat: '48.77',
        lng: '16.97',
        radius: '82.18',
        threatened: 'true',
      },
    });
    const parsedShare = new URL(bboxOnlyShare);
    expect(parsedShare.searchParams.get('autoload')).toBe('1');
    expect(parsedShare.searchParams.get('lat')).toBe('48.77');
    expect(parsedShare.searchParams.get('lng')).toBe('16.97');
    expect(parsedShare.searchParams.get('radius')).toBe('82.18');
    expect(parsedShare.searchParams.get('threatened')).toBe('true');
  });
});
