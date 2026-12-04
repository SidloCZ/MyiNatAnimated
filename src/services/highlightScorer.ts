import { InatObservation, HighlightItem } from '../types/inat';

export function calculateObservationScore(obs: InatObservation): number {
  let score = 0;
  // Počty oblíbení (hvězdičky) a komentáře od komunity
  score += (obs.faves_count || 0) * 3;
  score += (obs.comments_count || 0) * 2;

  // Počet potvrzení určení nad základní 2, každé za 0,5 bodu
  const idCount = obs.identifications_count || 0;
  if (idCount > 2) {
    score += (idCount - 2) * 0.5;
  }

  // Drobný bonus za potvrzenou vědeckou kvalitu (Research Grade)
  if (obs.quality_grade === 'research') {
    score += 2;
  }

  return score;
}

/**
 * Vypočítá doporučený počet předvybraných highlightů pro animaci a maximální
 * velikost nabídky (kandidátů k výběru) na základě celkového počtu pozorování.
 *
 * Progresivní křivka (sublineární mocninná f(N) = 0.38 * N^0.62):
 *  - 1–10 pozorování:   1–2 highlighty (nabídka 1–5)
 *  - 20 pozorování:     2 highlighty (nabídka 7)
 *  - 50 pozorování:     4 highlighty (nabídka 11)
 *  - 100 pozorování:    7 highlightů (nabídka 16)
 *  - 250 pozorování:    12 highlightů (nabídka 25)
 *  - 500 pozorování:    18 highlightů (nabídka 36)
 *  - 1 000 pozorování:  28 highlightů (nabídka 50)
 *  - 2 500 pozorování:  48 highlightů (nabídka 86)
 */
export function getRecommendedHighlightCounts(totalObservations: number): {
  recommendedCount: number;
  maxPoolSize: number;
} {
  if (totalObservations <= 0) {
    return { recommendedCount: 0, maxPoolSize: 0 };
  }
  if (totalObservations === 1) {
    return { recommendedCount: 1, maxPoolSize: 1 };
  }

  // Cílový doporučený počet vybraných highlightů pro plynulou animaci
  const rawTarget = Math.round(0.38 * Math.pow(totalObservations, 0.62));
  const recommendedCount = Math.max(1, Math.min(totalObservations, rawTarget));

  // Velikost nabídky pro uživatelský výběr v mřížce (kandidátský pool)
  const rawPool = Math.round(Math.max(recommendedCount * 1.8, Math.sqrt(totalObservations) * 1.6));
  const maxPoolSize = Math.max(recommendedCount, Math.min(totalObservations, rawPool));

  return { recommendedCount, maxPoolSize };
}

interface RankedHighlightEntry {
  item: HighlightItem;
  tieBreaker: number;
}

function compareRankedHighlights(a: RankedHighlightEntry, b: RankedHighlightEntry): number {
  const hasEngagementA =
    (a.item.observation.faves_count || 0) > 0 || (a.item.observation.comments_count || 0) > 0;
  const hasEngagementB =
    (b.item.observation.faves_count || 0) > 0 || (b.item.observation.comments_count || 0) > 0;
  if (hasEngagementA !== hasEngagementB) {
    return hasEngagementA ? -1 : 1;
  }

  const diffScore = b.item.score - a.item.score;
  if (diffScore !== 0) return diffScore;

  const diffFaves = (b.item.observation.faves_count || 0) - (a.item.observation.faves_count || 0);
  if (diffFaves !== 0) return diffFaves;

  const diffComments =
    (b.item.observation.comments_count || 0) - (a.item.observation.comments_count || 0);
  if (diffComments !== 0) return diffComments;

  return a.tieBreaker - b.tieBreaker;
}

function sortChronologically(items: HighlightItem[]): HighlightItem[] {
  return items.sort((a, b) => {
    const timeA = new Date(a.observation.observed_on || a.observation.created_at).getTime();
    const timeB = new Date(b.observation.observed_on || b.observation.created_at).getTime();
    return timeA - timeB;
  });
}

export function pickSuggestedHighlights(
  observations: InatObservation[],
  maxHighlights?: number,
  randomFn: () => number = Math.random
): HighlightItem[] {
  if (observations.length === 0) return [];

  const limit = maxHighlights !== undefined
    ? maxHighlights
    : getRecommendedHighlightCounts(observations.length).maxPoolSize;

  // Všechna pozorování (včetně zvukových) jsou rovnocenně ohodnocena
  const scored: HighlightItem[] = observations.map(obs => ({
    observation: obs,
    score: calculateObservationScore(obs),
  }));

  if (scored.length <= limit) {
    return sortChronologically(scored);
  }

  // Seřazení s předem vygenerovaným náhodným tie-breakerem při shodném hodnocení
  const ranked: RankedHighlightEntry[] = scored.map(item => ({
    item,
    tieBreaker: randomFn(),
  }));
  ranked.sort(compareRankedHighlights);

  // Výběr nejvýznamnějších pozorování až do limitu
  const selected = ranked.slice(0, limit).map(entry => entry.item);

  // Výsledné highlighty seřadíme chronologicky pro timeline animace
  return sortChronologically(selected);
}

/**
 * Vybere doporučený počet ID highlightů z kandidátského poolu s náhodným
 * rozstřelem (tie-breaking) mezi položkami se shodným hodnocením.
 */
export function selectRecommendedHighlightIds(
  highlights: HighlightItem[],
  count: number,
  randomFn: () => number = Math.random
): number[] {
  if (highlights.length === 0 || count <= 0) return [];

  const ranked: RankedHighlightEntry[] = highlights.map(item => ({
    item,
    tieBreaker: randomFn(),
  }));
  ranked.sort(compareRankedHighlights);

  return ranked
    .slice(0, Math.min(count, ranked.length))
    .map(entry => entry.item.observation.id);
}
