import { describe, it, expect } from 'vitest';
import { parseInaturalistUrl } from './inatUrlParser';

describe('parseInaturalistUrl', () => {
  it('extracts query params from standard observations URL', () => {
    const parsed = parseInaturalistUrl(
      'https://www.inaturalist.org/observations?user_id=antsczech&taxon_id=47336&place_id=8264&d1=2024-01-01&d2=2024-12-31&quality_grade=research'
    );
    expect(parsed).toEqual({
      username: 'antsczech',
      taxonId: 47336,
      placeId: 8264,
      d1: '2024-01-01',
      d2: '2024-12-31',
      qualityGrade: 'research',
      extraParams: {
        quality_grade: 'research',
      },
    });
  });

  it('supports user_login and single-day "on" parameter', () => {
    const parsed = parseInaturalistUrl(
      'https://inaturalist.org/observations?user_login=jane_doe&on=2024-07-15'
    );
    expect(parsed).toEqual({
      username: 'jane_doe',
      d1: '2024-07-15',
      d2: '2024-07-15',
    });
  });

  it('does not let "on" override explicit d1/d2', () => {
    const parsed = parseInaturalistUrl(
      'https://www.inaturalist.org/observations?d1=2024-06-01&d2=2024-06-30&on=2024-07-15'
    );
    expect(parsed).toEqual({
      d1: '2024-06-01',
      d2: '2024-06-30',
    });
  });

  it('extracts path patterns for /people, /observations/{user}, /taxa/{id-slug}, /places/{id-slug}', () => {
    expect(parseInaturalistUrl('https://www.inaturalist.org/people/antsczech')).toEqual({
      username: 'antsczech',
    });
    expect(parseInaturalistUrl('https://www.inaturalist.org/observations/antsczech')).toEqual({
      username: 'antsczech',
    });
    expect(parseInaturalistUrl('https://www.inaturalist.org/taxa/47336-Formicidae')).toEqual({
      taxonId: 47336,
    });
    expect(parseInaturalistUrl('https://www.inaturalist.org/places/8264-Czech-Republic')).toEqual({
      placeId: 8264,
    });
  });

  it('accepts regional iNaturalist Network domains and subdomains', () => {
    expect(parseInaturalistUrl('https://colombia.inaturalist.org/taxa/47336')).toEqual({
      taxonId: 47336,
    });
    expect(parseInaturalistUrl('https://inaturalist.nz/observations?place_id=6803')).toEqual({
      placeId: 6803,
    });
    expect(parseInaturalistUrl('https://www.inaturalist.ca/people/maple_observer')).toEqual({
      username: 'maple_observer',
    });
    expect(parseInaturalistUrl('https://www.naturalista.mx/observations?taxon_id=1234')).toEqual({
      taxonId: 1234,
    });
    expect(parseInaturalistUrl('https://www.argentinat.org/places/7190-Argentina')).toEqual({
      placeId: 7190,
    });
  });

  it('ignores numeric /observations/{id} and reserved subpaths', () => {
    expect(parseInaturalistUrl('https://www.inaturalist.org/observations/123456789')).toBeNull();
    expect(parseInaturalistUrl('https://www.inaturalist.org/observations/identify')).toBeNull();
    expect(parseInaturalistUrl('https://www.inaturalist.org/observations')).toBeNull();
  });

  it('parses complex Explore URL with radius, bare boolean flags, captive=false, licenses, and ignores UI params', () => {
    const parsed = parseInaturalistUrl(
      'https://www.inaturalist.org/observations?captive=false&d1=2026-05-01&d2=2026-09-17&introduced&lat=48.774285082000006&lng=16.977045119&order_by=votes&photo_license=cc-by&photos&popular&quality_grade=needs_id&radius=82.18711916091246&sounds&subview=map&taxon_id=47336&threatened&user_id=antsczech'
    );
    expect(parsed).toEqual({
      username: 'antsczech',
      taxonId: 47336,
      d1: '2026-05-01',
      d2: '2026-09-17',
      qualityGrade: 'needs_id',
      extraParams: {
        captive: 'false',
        introduced: 'true',
        lat: '48.774285082000006',
        lng: '16.977045119',
        photo_license: 'cc-by',
        photos: 'true',
        popular: 'true',
        quality_grade: 'needs_id',
        radius: '82.18711916091246',
        sounds: 'true',
        threatened: 'true',
      },
    });
  });

  it('parses Explore map bounding box URL with taxon_id and ignores subview=map', () => {
    const parsed = parseInaturalistUrl(
      'https://www.inaturalist.org/observations?nelat=48.411698879&nelng=28.406267166&subview=map&swlat=39.531162916&swlng=6.750004292&taxon_id=428218'
    );
    expect(parsed).toEqual({
      taxonId: 428218,
      extraParams: {
        nelat: '48.411698879',
        nelng: '28.406267166',
        swlat: '39.531162916',
        swlng: '6.750004292',
      },
    });
  });

  it('accepts URLs with only spatial bounds or radius without username/taxon/place', () => {
    expect(
      parseInaturalistUrl(
        'https://www.inaturalist.org/observations?nelat=48.4&nelng=28.4&swlat=39.5&swlng=6.7&subview=map'
      )
    ).toEqual({
      extraParams: {
        nelat: '48.4',
        nelng: '28.4',
        swlat: '39.5',
        swlng: '6.7',
      },
    });
  });

  it('rejects partial or out-of-range spatial bounds and radius parameters', () => {
    expect(
      parseInaturalistUrl('https://www.inaturalist.org/observations?nelat=48.4&nelng=28.4&swlat=39.5')
    ).toBeNull();
    expect(
      parseInaturalistUrl(
        'https://www.inaturalist.org/observations?nelat=95&nelng=28.4&swlat=39.5&swlng=6.7'
      )
    ).toBeNull();
    expect(
      parseInaturalistUrl('https://www.inaturalist.org/observations?lat=48.7&lng=16.9&radius=-5')
    ).toBeNull();
  });

  it('preserves multi-ID taxon_id / place_id in extraParams and ignores place_id=any', () => {
    expect(
      parseInaturalistUrl('https://www.inaturalist.org/observations?taxon_id=47336,47158&place_id=any')
    ).toEqual({
      extraParams: {
        taxon_id: '47336,47158',
      },
    });
  });

  it('returns null for invalid URLs and non-iNaturalist hosts', () => {
    expect(parseInaturalistUrl('')).toBeNull();
    expect(parseInaturalistUrl('not a url')).toBeNull();
    expect(parseInaturalistUrl('https://example.com/observations?taxon_id=47336')).toBeNull();
    expect(parseInaturalistUrl('https://fakeinaturalist.org/observations?taxon_id=47336')).toBeNull();
    expect(parseInaturalistUrl('ftp://www.inaturalist.org/observations?taxon_id=47336')).toBeNull();
  });
});
