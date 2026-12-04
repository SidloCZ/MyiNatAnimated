export interface ParsedInatUrl {
  username?: string;
  taxonId?: number;
  placeId?: number;
  d1?: string;
  d2?: string;
  qualityGrade?: string;
  extraParams?: Record<string, string>;
}

const BOOLEAN_FILTER_PARAMS = new Set([
  'captive',
  'introduced',
  'native',
  'endemic',
  'threatened',
  'popular',
  'photos',
  'sounds',
  'verifiable',
  'identified',
  'out_of_range',
  'licensed',
  'photo_licensed',
  'sound_licensed',
  'acc',
  'mappable',
  'reviewed',
  'disagreements',
]);

const STRING_FILTER_PARAMS = new Set([
  'quality_grade',
  'license',
  'photo_license',
  'sound_license',
  'project_id',
  'not_in_project',
  'without_taxon_id',
  'without_taxon_ids',
  'ident_user_id',
  'iconic_taxa',
  'rank',
  'hrank',
  'lrank',
  'month',
  'year',
  'day',
  'created_d1',
  'created_d2',
  'created_on',
  'q',
  'search_on',
  'term_id',
  'term_value_id',
  'without_term_id',
  'without_term_value_id',
  'list_id',
  'id',
  'acc_above',
  'acc_below',
  'geoprivacy',
  'taxon_geoprivacy',
  'annotation_user_id',
]);

const IGNORED_INAT_PARAMS = new Set([
  'subview',
  'view',
  'order_by',
  'order',
  'page',
  'per_page',
  'id_above',
  'id_below',
  'geo',
  'locale',
  'utf8',
  'commit',
  'spam',
]);

function parsePositiveIntList(raw: string | null | undefined): {
  single?: number;
  multi?: string;
} {
  if (!raw) return {};
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'any') return {};
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return {};
  if (!parts.every((p) => /^\d+$/.test(p) && Number.parseInt(p, 10) > 0)) {
    return {};
  }
  if (parts.length === 1) {
    return { single: Number.parseInt(parts[0], 10) };
  }
  return { multi: parts.join(',') };
}

function parseBooleanFilterValue(raw: string | null): 'true' | 'false' | undefined {
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '' || normalized === 'true' || normalized === '1') return 'true';
  if (normalized === 'false' || normalized === '0') return 'false';
  return undefined;
}

function parseFiniteCoord(raw: string | null, min: number, max: number): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < min || num > max) return undefined;
  return trimmed;
}

function parsePositiveNumberString(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return trimmed;
}

export function extractExtraInatParams(
  sp: URLSearchParams,
  options?: { hasSingleTaxonId?: boolean; hasSinglePlaceId?: boolean }
): Record<string, string> {
  const extra: Record<string, string> = {};

  for (const key of BOOLEAN_FILTER_PARAMS) {
    if (!sp.has(key)) continue;
    const val = parseBooleanFilterValue(sp.get(key));
    if (val !== undefined) {
      extra[key] = val;
    }
  }

  // Bounding box (all 4 required and valid)
  const nelat = parseFiniteCoord(sp.get('nelat'), -90, 90);
  const nelng = parseFiniteCoord(sp.get('nelng'), -180, 180);
  const swlat = parseFiniteCoord(sp.get('swlat'), -90, 90);
  const swlng = parseFiniteCoord(sp.get('swlng'), -180, 180);
  if (nelat !== undefined && nelng !== undefined && swlat !== undefined && swlng !== undefined) {
    extra.nelat = nelat;
    extra.nelng = nelng;
    extra.swlat = swlat;
    extra.swlng = swlng;
  }

  // Circle radius (all 3 required and valid)
  const lat = parseFiniteCoord(sp.get('lat'), -90, 90);
  const lng = parseFiniteCoord(sp.get('lng'), -180, 180);
  const radius = parsePositiveNumberString(sp.get('radius'));
  if (lat !== undefined && lng !== undefined && radius !== undefined) {
    extra.lat = lat;
    extra.lng = lng;
    extra.radius = radius;
  }

  for (const key of STRING_FILTER_PARAMS) {
    if (!sp.has(key)) continue;
    const raw = sp.get(key)?.trim();
    if (!raw || raw.toLowerCase() === 'any') continue;
    extra[key] = raw;
  }

  // Multi-ID fallback for taxon_id / place_id when not already represented as a single ID
  if (!options?.hasSingleTaxonId) {
    const parsedTaxon = parsePositiveIntList(sp.get('taxon_id'));
    if (parsedTaxon.multi) {
      extra.taxon_id = parsedTaxon.multi;
    }
  }
  if (!options?.hasSinglePlaceId) {
    const parsedPlace = parsePositiveIntList(sp.get('place_id'));
    if (parsedPlace.multi) {
      extra.place_id = parsedPlace.multi;
    }
  }

  for (const ignoredKey of IGNORED_INAT_PARAMS) {
    delete extra[ignoredKey];
  }

  return extra;
}

const INAT_ALLOWED_DOMAINS = [
  'inaturalist.org',
  'inaturalist.nz',
  'inaturalist.ca',
  'naturalista.mx',
  'argentinat.org',
  'inaturalist.lu',
  'biodiversity4all.org',
  'inaturalist.ala.org.au',
  'inaturalist.mma.gob.cl',
];

const RESERVED_OBSERVATION_SEGMENTS = new Set([
  'identify',
  'map',
  'new',
  'upload',
  'export',
  'import',
  'search',
  'project',
  'projects',
]);

function isInaturalistHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return INAT_ALLOWED_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

function parseIsoDate(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return undefined;
  const iso = match[1];
  const [y, m, d] = iso.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return undefined;
  }
  return iso;
}

function extractLeadingId(segment: string): number | undefined {
  const match = segment.match(/^(\d+)(?:-.*)?$/);
  if (!match) return undefined;
  const id = Number.parseInt(match[1], 10);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

export function parseInaturalistUrl(rawUrl: string): ParsedInatUrl | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(candidate)) {
    const firstSegment = candidate.split('/')[0];
    if (!firstSegment || !firstSegment.includes('.')) return null;
    candidate = `https://${candidate}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }

  if (!isInaturalistHost(url.hostname)) {
    return null;
  }

  const result: ParsedInatUrl = {};
  const sp = url.searchParams;

  const rawUser = sp.get('user_login')?.trim() || sp.get('user_id')?.trim();
  if (rawUser) {
    result.username = rawUser;
  }

  const parsedTaxonId = parsePositiveIntList(sp.get('taxon_id'));
  if (parsedTaxonId.single !== undefined) {
    result.taxonId = parsedTaxonId.single;
  }

  const parsedPlaceId = parsePositiveIntList(sp.get('place_id'));
  if (parsedPlaceId.single !== undefined) {
    result.placeId = parsedPlaceId.single;
  }

  const d1 = parseIsoDate(sp.get('d1'));
  if (d1) {
    result.d1 = d1;
  }

  const d2 = parseIsoDate(sp.get('d2'));
  if (d2) {
    result.d2 = d2;
  }

  if (!result.d1 && !result.d2) {
    const onDate = parseIsoDate(sp.get('on'));
    if (onDate) {
      result.d1 = onDate;
      result.d2 = onDate;
    }
  }

  // Extract path patterns as fallbacks
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length >= 2) {
    const root = segments[0].toLowerCase();
    let second = segments[1];
    try {
      second = decodeURIComponent(second);
    } catch {
      // Keep raw segment if percent-encoding is malformed
    }
    second = second.trim();

    if (root === 'people' && second && !result.username) {
      result.username = second;
    } else if (
      root === 'observations' &&
      second &&
      !result.username &&
      !/^\d+$/.test(second) &&
      !RESERVED_OBSERVATION_SEGMENTS.has(second.toLowerCase())
    ) {
      result.username = second;
    } else if (root === 'taxa' && second && result.taxonId === undefined) {
      const pathTaxonId = extractLeadingId(second);
      if (pathTaxonId !== undefined) {
        result.taxonId = pathTaxonId;
      }
    } else if (root === 'places' && second && result.placeId === undefined) {
      const pathPlaceId = extractLeadingId(second);
      if (pathPlaceId !== undefined) {
        result.placeId = pathPlaceId;
      }
    }
  }

  const extraParams = extractExtraInatParams(sp, {
    hasSingleTaxonId: result.taxonId !== undefined,
    hasSinglePlaceId: result.placeId !== undefined,
  });

  if (extraParams.quality_grade) {
    result.qualityGrade = extraParams.quality_grade;
  }

  if (Object.keys(extraParams).length > 0) {
    result.extraParams = extraParams;
  }

  if (Object.keys(result).length === 0) {
    return null;
  }

  return result;
}
