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

  it('returns null for invalid URLs and non-iNaturalist hosts', () => {
    expect(parseInaturalistUrl('')).toBeNull();
    expect(parseInaturalistUrl('not a url')).toBeNull();
    expect(parseInaturalistUrl('https://example.com/observations?taxon_id=47336')).toBeNull();
    expect(parseInaturalistUrl('https://fakeinaturalist.org/observations?taxon_id=47336')).toBeNull();
    expect(parseInaturalistUrl('ftp://www.inaturalist.org/observations?taxon_id=47336')).toBeNull();
  });
});
