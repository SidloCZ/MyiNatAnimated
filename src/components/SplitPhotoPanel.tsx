import React from 'react';
import { ArrowUpRight, Calendar, MapPin, Star, MessageSquare } from 'lucide-react';
import { ObsEvent } from '../types/timeline';
import { SplitPhotoScope, SplitPhotoQuality } from '../types/export';
import { getObservationPhotoUrl } from '../services/inatApi';
import { getTaxonVisuals } from '../assets/icons/taxaIcons';
import { isItalicTaxonRank } from '../utils/taxonomy';
import { Language, translations, formatLocalizedDate } from '../i18n/translations';

export interface SplitPhotoPanelProps {
  event: ObsEvent | null;
  photoScope: SplitPhotoScope;
  photoQuality?: SplitPhotoQuality;
  locale?: Language;
  isPortraitStack?: boolean;
  className?: string;
}

export const SplitPhotoPanel: React.FC<SplitPhotoPanelProps> = ({
  event,
  photoScope,
  photoQuality = 'medium',
  locale = 'en',
  isPortraitStack = false,
  className = '',
}) => {
  const t = translations[locale];

  if (!event) {
    const emptyTitle =
      photoScope === 'highlights' ? t.splitWaitingTitle : t.splitNoPhotoTitle;
    const emptyDesc =
      photoScope === 'highlights' ? t.splitWaitingDesc : t.splitNoPhotoDesc;

    return (
      <div
        className={`bg-slate-900 border-slate-800 ${
          isPortraitStack ? 'border-b' : 'border-r'
        } flex items-center justify-center p-4 sm:p-6 ${className}`}
      >
        <div className="w-full max-w-md rounded-2xl bg-slate-800/60 border border-slate-700/80 p-5 space-y-2.5">
          <div className="w-9 h-1.5 rounded-full bg-[#74ac00]" aria-hidden="true" />
          <h3 className="text-base font-bold text-white leading-snug">{emptyTitle}</h3>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{emptyDesc}</p>
        </div>
      </div>
    );
  }

  const obs = event.observation;
  const taxon = obs.taxon;
  const photoUrl = getObservationPhotoUrl(obs, photoQuality);
  const commonName =
    taxon?.preferred_common_name ||
    taxon?.common_name?.name ||
    taxon?.name ||
    t.fallbackObservation;
  const scientificName = taxon?.name;
  const italicScientific = isItalicTaxonRank(taxon?.rank);
  const dateText = formatLocalizedDate(obs.observed_on || event.dateStr || '', locale);
  const placeText = obs.place_guess;
  const inatUrl = `https://www.inaturalist.org/observations/${obs.id}`;
  const taxonVisual = getTaxonVisuals(event.iconicTaxon, taxon);

  return (
    <div
      className={`bg-slate-900 border-slate-800 ${
        isPortraitStack ? 'border-b flex-row' : 'border-r flex-col'
      } flex gap-3 sm:gap-4 p-3 sm:p-4 overflow-hidden text-slate-200 ${className}`}
    >
      {/* Photo container */}
      <div
        className={`${
          isPortraitStack ? 'w-1/2 h-full' : 'w-full flex-1 min-h-0'
        } rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center`}
      >
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={scientificName || commonName}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center">
            <svg
              viewBox="0 0 24 24"
              className="w-12 h-12 shrink-0"
              style={{ color: taxonVisual.color || event.color, fill: 'currentColor' }}
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: taxonVisual.svgInner }}
            />
            <div className="text-xs font-semibold text-slate-200">{t.splitNoPhotoTitle}</div>
            <div className="text-xs text-slate-400 max-w-xs">{t.splitNoPhotoDesc}</div>
          </div>
        )}
      </div>

      {/* Metadata container */}
      <div
        className={`${
          isPortraitStack ? 'w-1/2 flex flex-col justify-between py-1' : 'shrink-0'
        } min-w-0 space-y-2`}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="text-base sm:text-lg font-bold text-white leading-tight truncate">
            {commonName}
          </div>
          {scientificName && (
            <div
              className={`text-xs sm:text-sm text-slate-300 truncate ${
                italicScientific ? 'italic' : ''
              }`}
            >
              {scientificName}
            </div>
          )}
        </div>

        <div className="space-y-1">
          {dateText && (
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{dateText}</span>
            </div>
          )}
          {placeText && (
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate" title={placeText}>
                {placeText}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-200 tabular-nums">
            <span className="flex items-center gap-1" title={t.favesTooltip}>
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              <span>{event.favesCount}</span>
            </span>
            <span className="flex items-center gap-1" title={t.commentsTooltip}>
              <MessageSquare className="w-3.5 h-3.5 text-cyan-400 fill-cyan-400" />
              <span>{event.commentsCount}</span>
            </span>
          </div>

          <a
            href={inatUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition"
          >
            <span>{t.openOnInat}</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </a>
        </div>
      </div>
    </div>
  );
};
