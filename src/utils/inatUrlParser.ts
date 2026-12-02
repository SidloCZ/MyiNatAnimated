export interface ParsedInatUrl {
  username?: string;
  taxonId?: number;
  placeId?: number;
  d1?: string;
  d2?: string;
  qualityGrade?: string;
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

function parsePositiveInt(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const firstPart = raw.trim().split(',')[0]?.trim();
  if (!firstPart || !/^\d+$/.test(firstPart)) return undefined;
  const num = Number.parseInt(firstPart, 10);
  return Number.isInteger(num) && num > 0 ? num : undefined;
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

  const taxonId = parsePositiveInt(sp.get('taxon_id'));
  if (taxonId !== undefined) {
    result.taxonId = taxonId;
  }

  const placeId = parsePositiveInt(sp.get('place_id'));
  if (placeId !== undefined) {
    result.placeId = placeId;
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

  const qualityGrade = sp.get('quality_grade')?.trim();
  if (qualityGrade) {
    result.qualityGrade = qualityGrade;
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

  if (Object.keys(result).length === 0) {
    return null;
  }

  return result;
}
