import React from 'react';
import { X, ArrowUpRight, Calendar, MapPin, Star, MessageSquare } from 'lucide-react';
import { ObsEvent } from '../types/timeline';
import { getObservationPhotoUrl } from '../services/inatApi';
import { getTaxonVisuals } from '../assets/icons/taxaIcons';
import { isItalicTaxonRank } from '../utils/taxonomy';
import { Language, translations, formatLocalizedDate } from '../i18n/translations';

export interface ObservationDetailCardProps {
  event: ObsEvent;
  onClose: () => void;
  locale?: Language;
}

export const ObservationDetailCard: React.FC<ObservationDetailCardProps> = ({
  event,
  onClose,
  locale = 'en',
}) => {
  const t = translations[locale];
  const obs = event.observation;
  const taxon = obs.taxon;

  const photoUrl = getObservationPhotoUrl(obs, 'medium');
  const commonName =
    taxon?.preferred_common_name ||
    taxon?.common_name?.name ||
    taxon?.name ||
    t.fallbackObservation;
  const scientificName = taxon?.name;
  const showScientific = Boolean(scientificName);
  const italicScientific = isItalicTaxonRank(taxon?.rank);

  const dateText = formatLocalizedDate(obs.observed_on || event.dateStr || '', locale);
  const placeText = obs.place_guess;
  const inatUrl = `https://www.inaturalist.org/observations/${obs.id}`;
  const taxonVisual = getTaxonVisuals(event.iconicTaxon, taxon);

  return (
    <div
      role="dialog"
      aria-label={commonName}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-2xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md overflow-hidden text-slate-200"
    >
      <div className="flex gap-3.5 p-3.5 items-start">
        {/* Photo or taxon icon fallback */}
        <div className="w-24 h-24 rounded-xl overflow-hidden bg-slate-950 border border-slate-700/80 shrink-0 flex items-center justify-center">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={scientificName || commonName}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-center">
              <svg
                viewBox="0 0 24 24"
                className="w-8 h-8 shrink-0"
                style={{ color: taxonVisual.color || event.color, fill: 'currentColor' }}
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: taxonVisual.svgInner }}
              />
              <span className="text-xs text-slate-300 leading-tight">{t.detailNoPhoto}</span>
            </div>
          )}
        </div>

        {/* Details column */}
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-bold text-white leading-snug truncate">
                {commonName}
              </div>
              {showScientific && (
                <div
                  className={`text-xs text-slate-300 truncate ${
                    italicScientific ? 'italic' : ''
                  }`}
                >
                  {scientificName}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={t.closeDetailCardTitle}
              title={t.closeDetailCardTitle}
              className="w-7 h-7 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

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

          <div className="flex items-center justify-between gap-2 pt-1">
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
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition"
            >
              <span>{t.openOnInat}</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
