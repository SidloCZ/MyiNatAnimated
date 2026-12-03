import React, { useState, useMemo } from 'react';
import {
  Star,
  MessageSquare,
  Check,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Calendar,
  SlidersHorizontal,
  Search,
  Image as ImageIcon,
  Award,
  Plus,
  Loader2,
  X,
} from 'lucide-react';
import { InatObservation, HighlightItem } from '../types/inat';
import { getObservationPhotoUrl } from '../services/inatApi';
import { calculateObservationScore } from '../services/highlightScorer';
import { Language, translations, formatLocalizedDate } from '../i18n/translations';
import { isItalicTaxonRank } from '../utils/taxonomy';

export const DEFAULT_VISIBLE_BATCH_SIZE = 60;

export interface HighlightClientFilter {
  query: string;
  withPhotoOnly: boolean;
  researchGradeOnly: boolean;
}

export type HighlightSortMode = 'faves' | 'score' | 'comments' | 'date';

export function buildAllObservationHighlights(observations: InatObservation[]): HighlightItem[] {
  return observations.map((observation) => ({
    observation,
    score: calculateObservationScore(observation),
  }));
}

/**
 * Reconciles selected highlight IDs when the observation pool changes (e.g. toggling
 * obscured or isolated filters), pruning removed IDs without re-selecting defaults if empty.
 */
export function reconcileSelectedHighlightsForPool(
  prevSelected: ReadonlySet<number>,
  pool: readonly InatObservation[]
): Set<number> {
  const activeIds = new Set(pool.map((obs) => obs.id));
  const next = new Set<number>();
  for (const id of prevSelected) {
    if (activeIds.has(id)) {
      next.add(id);
    }
  }
  return next;
}

export function observationHasOwnPhoto(obs: InatObservation): boolean {
  return Boolean(obs.photos && obs.photos.length > 0);
}

export function filterHighlightItems(
  items: HighlightItem[],
  filter: HighlightClientFilter
): HighlightItem[] {
  const normalizedQuery = filter.query.trim().toLowerCase();

  return items.filter(({ observation }) => {
    if (filter.withPhotoOnly && !observationHasOwnPhoto(observation)) {
      return false;
    }
    if (filter.researchGradeOnly && observation.quality_grade !== 'research') {
      return false;
    }
    if (normalizedQuery) {
      const scientific = observation.taxon?.name?.toLowerCase() || '';
      const common =
        observation.taxon?.preferred_common_name?.toLowerCase() ||
        observation.taxon?.common_name?.name?.toLowerCase() ||
        '';
      const place = observation.place_guess?.toLowerCase() || '';
      if (
        !scientific.includes(normalizedQuery) &&
        !common.includes(normalizedQuery) &&
        !place.includes(normalizedQuery)
      ) {
        return false;
      }
    }
    return true;
  });
}

export function sortHighlightItems(
  items: HighlightItem[],
  sortMode: HighlightSortMode
): HighlightItem[] {
  const list = [...items];
  return list.sort((a, b) => {
    if (sortMode === 'faves') {
      const diffFaves = (b.observation.faves_count || 0) - (a.observation.faves_count || 0);
      if (diffFaves !== 0) return diffFaves;
      const diffScore = b.score - a.score;
      if (diffScore !== 0) return diffScore;
      return (b.observation.comments_count || 0) - (a.observation.comments_count || 0);
    }
    if (sortMode === 'score') {
      const diffScore = b.score - a.score;
      if (diffScore !== 0) return diffScore;
      const diffFaves = (b.observation.faves_count || 0) - (a.observation.faves_count || 0);
      if (diffFaves !== 0) return diffFaves;
      return (b.observation.comments_count || 0) - (a.observation.comments_count || 0);
    }
    if (sortMode === 'comments') {
      const diffComments = (b.observation.comments_count || 0) - (a.observation.comments_count || 0);
      if (diffComments !== 0) return diffComments;
      const diffFaves = (b.observation.faves_count || 0) - (a.observation.faves_count || 0);
      if (diffFaves !== 0) return diffFaves;
      return b.score - a.score;
    }
    const timeA = new Date(a.observation.observed_on || a.observation.created_at).getTime();
    const timeB = new Date(b.observation.observed_on || b.observation.created_at).getTime();
    return timeA - timeB;
  });
}

export interface HighlightPickerProps {
  observations: InatObservation[];
  suggestedHighlights: HighlightItem[];
  selectedIds: Set<number>;
  recommendedCount?: number;
  sequenceType: 'observed' | 'created';
  onSequenceTypeChange: (type: 'observed' | 'created') => void;
  filterObscured: boolean;
  onFilterObscuredChange: (filter: boolean) => void;
  obscuredCount: number;
  filterIsolated: boolean;
  onFilterIsolatedChange: (filter: boolean) => void;
  isolatedCount: number;
  onToggleHighlight: (id: number) => void;
  onSelectBatch?: (ids: number[]) => void;
  onClearSelection?: () => void;
  onProceed: () => void;
  onBack: () => void;
  locale?: Language;
  hasMoreObservations?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => Promise<void>;
  initialShowAll?: boolean;
}

export const HighlightPicker: React.FC<HighlightPickerProps> = ({
  observations,
  suggestedHighlights,
  selectedIds,
  recommendedCount = 8,
  sequenceType,
  onSequenceTypeChange,
  filterObscured,
  onFilterObscuredChange,
  obscuredCount,
  filterIsolated,
  onFilterIsolatedChange,
  isolatedCount,
  onToggleHighlight,
  onSelectBatch,
  onClearSelection,
  onProceed,
  onBack,
  locale = 'en',
  hasMoreObservations = false,
  isLoadingMore = false,
  onLoadMore,
  initialShowAll = false,
}) => {
  const t = translations[locale];
  const [sortMode, setSortMode] = useState<HighlightSortMode>('faves');
  const [showAllObservations, setShowAllObservations] = useState<boolean>(initialShowAll);
  const [visibleLimit, setVisibleLimit] = useState<number>(DEFAULT_VISIBLE_BATCH_SIZE);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterWithPhoto, setFilterWithPhoto] = useState<boolean>(false);
  const [filterResearchGrade, setFilterResearchGrade] = useState<boolean>(false);

  const baseItems = useMemo(() => {
    return showAllObservations
      ? buildAllObservationHighlights(observations)
      : suggestedHighlights;
  }, [showAllObservations, observations, suggestedHighlights]);

  const filteredSortedHighlights = useMemo(() => {
    const filtered = filterHighlightItems(baseItems, {
      query: searchQuery,
      withPhotoOnly: filterWithPhoto,
      researchGradeOnly: filterResearchGrade,
    });
    return sortHighlightItems(filtered, sortMode);
  }, [baseItems, searchQuery, filterWithPhoto, filterResearchGrade, sortMode]);

  const visibleHighlights = useMemo(() => {
    return filteredSortedHighlights.slice(0, visibleLimit);
  }, [filteredSortedHighlights, visibleLimit]);

  const remainingToReveal = Math.max(0, filteredSortedHighlights.length - visibleLimit);

  const handleModeChange = (allMode: boolean) => {
    setShowAllObservations(allMode);
    setVisibleLimit(DEFAULT_VISIBLE_BATCH_SIZE);
  };

  const handleQueryChange = (val: string) => {
    setSearchQuery(val);
    setVisibleLimit(DEFAULT_VISIBLE_BATCH_SIZE);
  };

  const handleToggleWithPhoto = () => {
    setFilterWithPhoto((prev) => !prev);
    setVisibleLimit(DEFAULT_VISIBLE_BATCH_SIZE);
  };

  const handleToggleResearchGrade = () => {
    setFilterResearchGrade((prev) => !prev);
    setVisibleLimit(DEFAULT_VISIBLE_BATCH_SIZE);
  };

  return (
    <div className="w-full max-w-6xl h-[calc(100dvh-5rem)] max-h-[860px] flex flex-col bg-slate-900/90 border border-slate-800 rounded-2xl p-3 sm:p-5 shadow-2xl backdrop-blur-md overflow-hidden">
      {/* 1. Header */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3 pb-3 border-b border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            {t.highlightTitle} ({filteredSortedHighlights.length})
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">{t.highlightSubtitle}</p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-semibold flex items-center gap-1">
            <span>{t.selectedCount}:</span>
            <span className="text-white font-bold">{selectedIds.size}</span>
            {recommendedCount > 0 && (
              <span className="text-emerald-300/90 font-normal ml-0.5">
                ({t.recommendedTarget(recommendedCount)})
              </span>
            )}
          </span>
          <span className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300">
            {t.totalPoolCount(observations.length)}
          </span>
          {hasMoreObservations && onLoadMore && (
            <button
              type="button"
              onClick={() => void onLoadMore()}
              disabled={isLoadingMore}
              className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-60 text-emerald-300 border border-emerald-500/40 font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              {isLoadingMore ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{isLoadingMore ? t.loadingMoreBtn : t.loadMoreBtn}</span>
            </button>
          )}
          {filterObscured && obscuredCount > 0 && (
            <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300">
              {t.obscuredHiddenCount(obscuredCount)}
            </span>
          )}
          {filterIsolated && isolatedCount > 0 && (
            <span className="text-xs px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-indigo-300">
              {t.isolatedSkippedCount(isolatedCount)}
            </span>
          )}
        </div>
      </div>

      {/* 2. Mode, Client Filters, Sort & Batch Selection Bar */}
      <div className="shrink-0 flex flex-col gap-2.5 mb-3 px-0.5">
        {/* Top row: Recommended vs All loaded + Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Recommended vs All loaded toggle */}
          <div
            role="group"
            aria-label={t.modeRecommended}
            className="inline-flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
          >
            <button
              type="button"
              onClick={() => handleModeChange(false)}
              className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                !showAllObservations
                  ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.modeRecommended} ({suggestedHighlights.length})
            </button>
            <button
              type="button"
              onClick={() => handleModeChange(true)}
              className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                showAllObservations
                  ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.modeAllLoaded} ({observations.length})
            </button>
          </div>

          {/* Search input & filter chips */}
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px] justify-end">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder={t.highlightSearchPlaceholder}
                aria-label={t.highlightSearchPlaceholder}
                className="w-full pl-8 pr-7 py-1.5 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-lg text-xs text-white placeholder-slate-400 outline-none transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => handleQueryChange('')}
                  aria-label={t.deselectAllBtn}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              role="checkbox"
              aria-checked={filterWithPhoto}
              onClick={handleToggleWithPhoto}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                filterWithPhoto
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{t.filterWithPhoto}</span>
            </button>

            <button
              type="button"
              role="checkbox"
              aria-checked={filterResearchGrade}
              onClick={handleToggleResearchGrade}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                filterResearchGrade
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>{t.filterResearchGrade}</span>
            </button>
          </div>
        </div>

        {/* Second row: Sort controls + Batch selection buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              {t.sortLabel}
            </span>
            <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setSortMode('faves')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition cursor-pointer ${
                  sortMode === 'faves'
                    ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Star className="w-3 h-3 fill-current" />
                {t.sortByFaves}
              </button>
              <button
                type="button"
                onClick={() => setSortMode('score')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition cursor-pointer ${
                  sortMode === 'score'
                    ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                {t.sortByScore}
              </button>
              <button
                type="button"
                onClick={() => setSortMode('comments')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition cursor-pointer ${
                  sortMode === 'comments'
                    ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                {t.sortByComments}
              </button>
              <button
                type="button"
                onClick={() => setSortMode('date')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition cursor-pointer ${
                  sortMode === 'date'
                    ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Calendar className="w-3 h-3" />
                {t.sortByDate}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const allFilteredIds = filteredSortedHighlights.map((h) => h.observation.id);
                if (onSelectBatch) {
                  onSelectBatch(allFilteredIds);
                }
              }}
              disabled={filteredSortedHighlights.length === 0}
              className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 hover:text-emerald-200 border border-emerald-500/35 transition cursor-pointer font-medium"
            >
              {t.selectAllFilteredBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                const topByOverallScore = [...suggestedHighlights]
                  .sort((a, b) => {
                    const diffScore = b.score - a.score;
                    if (diffScore !== 0) return diffScore;
                    const diffFaves =
                      (b.observation.faves_count || 0) - (a.observation.faves_count || 0);
                    if (diffFaves !== 0) return diffFaves;
                    return (
                      (b.observation.comments_count || 0) - (a.observation.comments_count || 0)
                    );
                  })
                  .slice(0, Math.max(1, recommendedCount))
                  .map((h) => h.observation.id);

                if (onSelectBatch) {
                  onSelectBatch(topByOverallScore);
                }
              }}
              className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700/80 hover:border-slate-600 transition cursor-pointer font-medium"
            >
              {t.selectAllBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                if (onClearSelection) {
                  onClearSelection();
                }
              }}
              className="text-xs px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-rose-200 border border-rose-500/30 hover:border-rose-500/50 transition cursor-pointer font-medium"
            >
              {t.deselectAllBtn}
            </button>
          </div>
        </div>
      </div>

      {/* 3. Cards Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 auto-rows-max content-start">
        {visibleHighlights.length === 0 ? (
          <div className="col-span-full flex flex-col items-center justify-center py-16 px-4 text-center text-sm text-slate-300">
            {baseItems.length > 0 ? t.noFilteredHighlights : t.noHighlightsFound}
          </div>
        ) : (
          <>
            {visibleHighlights.map(({ observation, score }) => {
              const isSelected = selectedIds.has(observation.id);
              const photoUrl = getObservationPhotoUrl(observation, 'medium');
              const scientificName = observation.taxon?.name || t.unknownTaxon;
              const isItalicRank = isItalicTaxonRank(observation.taxon?.rank);

              return (
                <div
                  key={observation.id}
                  onClick={() => onToggleHighlight(observation.id)}
                  className={`group relative flex flex-col rounded-xl overflow-hidden border cursor-pointer transition select-none shrink-0 bg-slate-950 ${
                    isSelected
                      ? 'border-emerald-500 bg-slate-900/90 shadow-md ring-1 ring-emerald-500/50'
                      : 'border-slate-800 hover:border-slate-700 opacity-85 hover:opacity-100'
                  }`}
                >
                  {/* Photo banner */}
                  <div className="relative w-full h-44 sm:h-48 md:h-52 bg-slate-900 overflow-hidden shrink-0">
                    {photoUrl ? (
                      <img
                        src={photoUrl}
                        alt={scientificName}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 bg-slate-950 p-2 text-center">
                        {t.noPhoto}
                      </div>
                    )}

                    {/* Selection toggle badge */}
                    <div
                      className={`absolute top-2 right-2 w-5 h-5 rounded-md flex items-center justify-center transition shadow ${
                        isSelected
                          ? 'bg-emerald-500 text-slate-950 font-bold'
                          : 'bg-slate-900/80 text-transparent border border-white/20'
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>

                    {/* Date badge */}
                    <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-slate-950/90 backdrop-blur-sm text-xs text-slate-200 tabular-nums shadow border border-slate-800/80">
                      {formatLocalizedDate(observation.observed_on, locale)}
                    </div>

                    {/* Dynamic sort metric badge */}
                    <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-slate-950/90 backdrop-blur-sm text-xs font-semibold flex items-center gap-1 shadow border border-slate-800">
                      {sortMode === 'faves' && (
                        <span className="text-amber-300 flex items-center gap-1" title={t.favesTooltip}>
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                          {observation.faves_count || 0}
                        </span>
                      )}
                      {sortMode === 'comments' && (
                        <span className="text-cyan-300 flex items-center gap-1" title={t.commentsTooltip}>
                          <MessageSquare className="w-3 h-3 fill-cyan-400 text-cyan-400" />
                          {observation.comments_count || 0}
                        </span>
                      )}
                      {sortMode === 'score' && (
                        <span className="text-emerald-300 flex items-center gap-1" title={t.scoreTooltip}>
                          <Sparkles className="w-3 h-3" />
                          {score}&nbsp;{t.scorePointsShort}
                        </span>
                      )}
                      {sortMode === 'date' && (
                        <span
                          className="text-slate-200 flex items-center gap-1"
                          title={t.observationDateTooltip}
                        >
                          <Calendar className="w-3 h-3" />
                          {formatLocalizedDate(observation.observed_on, locale)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Scientific name link */}
                  <div className="h-8 px-2.5 bg-slate-950/95 border-t border-slate-800/80 flex items-center shrink-0">
                    <a
                      href={`https://www.inaturalist.org/observations/${observation.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className={`truncate text-xs text-slate-200 hover:text-emerald-400 hover:underline transition font-medium ${
                        isItalicRank ? 'italic' : ''
                      }`}
                      title={`${scientificName} (iNaturalist #${observation.id})`}
                    >
                      {scientificName}
                    </a>
                  </div>
                </div>
              );
            })}

            {remainingToReveal > 0 && (
              <div className="col-span-full flex justify-center py-3">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + DEFAULT_VISIBLE_BATCH_SIZE)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition cursor-pointer"
                >
                  {t.showMoreItemsBtn(Math.min(DEFAULT_VISIBLE_BATCH_SIZE, remainingToReveal))}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* 4. Footer Controls */}
      <div className="shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 mt-3 border-t border-slate-800">
        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-300 font-medium">{t.sequenceLabel}</span>
            <div className="flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => onSequenceTypeChange('observed')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  sequenceType === 'observed'
                    ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {t.sequenceObserved}
              </button>
              <button
                type="button"
                onClick={() => onSequenceTypeChange('created')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  sequenceType === 'created'
                    ? 'bg-emerald-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {t.sequenceCreated}
              </button>
            </div>
          </div>

          <button
            type="button"
            role="checkbox"
            aria-checked={filterObscured}
            onClick={() => onFilterObscuredChange(!filterObscured)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium select-none transition cursor-pointer ${
              filterObscured
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-slate-100 hover:border-slate-700'
            }`}
          >
            <span
              className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                filterObscured
                  ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                  : 'bg-slate-900 border-slate-600 text-transparent'
              }`}
            >
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
            <span>{t.hideObscured}</span>
          </button>

          <button
            type="button"
            role="checkbox"
            aria-checked={filterIsolated}
            onClick={() => onFilterIsolatedChange(!filterIsolated)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium select-none transition cursor-pointer ${
              filterIsolated
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-slate-100 hover:border-slate-700'
            }`}
          >
            <span
              className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                filterIsolated
                  ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                  : 'bg-slate-900 border-slate-600 text-transparent'
              }`}
            >
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
            <span>{t.skipIsolated}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {t.backBtn}
          </button>
          <button
            type="button"
            onClick={onProceed}
            className="flex items-center gap-1.5 px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs shadow-md transition cursor-pointer"
          >
            {t.continueBtn}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
