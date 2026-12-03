import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowUpRight, Calendar, Loader2, MapPin, Star, MessageSquare } from 'lucide-react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import { ObsEvent } from '../types/timeline';
import { SplitPhotoScope, SplitPhotoQuality } from '../types/export';
import { SplitIntroInfo } from '../engine/dopamineCanvas';
import { getObservationPhotoUrl } from '../services/inatApi';
import { getTaxonVisuals } from '../assets/icons/taxaIcons';
import { isItalicTaxonRank } from '../utils/taxonomy';
import { Language, translations, formatLocalizedDate } from '../i18n/translations';
import { AppLogo } from './AppLogo';

export interface SplitPhotoPanelProps {
  event: ObsEvent | null;
  photoScope: SplitPhotoScope;
  photoQuality?: SplitPhotoQuality;
  locale?: Language;
  isPortraitStack?: boolean;
  className?: string;
  introInfo?: SplitIntroInfo;
  cachedImage?: HTMLImageElement | null;
  isLoadingPhoto?: boolean;
}

export const SplitPhotoPanel: React.FC<SplitPhotoPanelProps> = ({
  event,
  photoScope: _photoScope,
  photoQuality = 'medium',
  locale = 'en',
  isPortraitStack = false,
  className = '',
  introInfo,
  cachedImage = null,
  isLoadingPhoto = false,
}) => {
  const t = translations[locale];
  const photoContainerRef = useRef<HTMLDivElement>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement>(null);

  const hasCachedBitmap = Boolean(
    cachedImage &&
      cachedImage.complete !== false &&
      cachedImage.naturalWidth > 0 &&
      cachedImage.naturalHeight > 0
  );

  useIsomorphicLayoutEffect(() => {
    if (
      !event ||
      !cachedImage ||
      cachedImage.complete === false ||
      cachedImage.naturalWidth <= 0 ||
      cachedImage.naturalHeight <= 0
    ) {
      return;
    }

    const container = photoContainerRef.current;
    const canvas = photoCanvasRef.current;
    if (!container || !canvas) return;

    const drawCover = () => {
      const rect = container.getBoundingClientRect();
      const cssW = rect.width;
      const cssH = rect.height;
      if (cssW <= 0 || cssH <= 0) return;

      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const iw = cachedImage.naturalWidth;
      const ih = cachedImage.naturalHeight;
      const containerRatio = targetW / targetH;
      const imgRatio = iw / ih;

      let sx = 0;
      let sy = 0;
      let sw = iw;
      let sh = ih;

      if (imgRatio > containerRatio) {
        sw = ih * containerRatio;
        sx = (iw - sw) / 2;
      } else {
        sh = iw / containerRatio;
        sy = (ih - sh) / 2;
      }

      ctx.clearRect(0, 0, targetW, targetH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(cachedImage, sx, sy, sw, sh, 0, 0, targetW, targetH);
    };

    drawCover();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      drawCover();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [event, cachedImage, isPortraitStack]);

  if (!event) {
    const startFmt = introInfo?.startDate ? formatLocalizedDate(introInfo.startDate, locale) : '';
    const endFmt = introInfo?.endDate ? formatLocalizedDate(introInfo.endDate, locale) : '';
    const periodText =
      startFmt && endFmt && startFmt !== endFmt
        ? `${startFmt} – ${endFmt}`
        : startFmt || endFmt;
    const italicTaxon = isItalicTaxonRank(introInfo?.taxonRank);
    const hasFilterRows = Boolean(
      introInfo?.username?.trim() ||
        introInfo?.taxonName?.trim() ||
        introInfo?.placeName?.trim() ||
        introInfo?.datasetLabel
    );

    return (
      <div
        className={`bg-slate-900 border-slate-800 ${
          isPortraitStack ? 'border-b' : 'border-r'
        } flex items-center justify-center p-4 sm:p-6 overflow-y-auto ${className}`}
      >
        <div className="w-full max-w-md rounded-2xl bg-slate-800/70 border border-slate-700/80 p-4 sm:p-5 space-y-3 text-slate-200">
          {/* App branding */}
          <div className="flex items-start gap-3">
            <AppLogo className="w-9 h-9 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-base sm:text-lg font-bold text-white leading-tight">
                {t.appTitle}
              </h3>
              <p className="text-xs text-slate-300 leading-snug">{t.introAppTagline}</p>
            </div>
          </div>

          {/* Dataset overview */}
          {introInfo && (
            <div className="pt-2.5 border-t border-slate-700/70 space-y-1.5 text-xs">
              {introInfo.username?.trim() && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-slate-400 shrink-0">{t.introUserLabel}</span>
                  <span className="text-white font-semibold truncate">
                    @{introInfo.username.trim()}
                  </span>
                </div>
              )}
              {introInfo.taxonName?.trim() && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-slate-400 shrink-0">{t.introTaxonLabel}</span>
                  <span
                    className={`text-white font-semibold truncate ${
                      italicTaxon ? 'italic' : ''
                    }`}
                  >
                    {introInfo.taxonName.trim()}
                  </span>
                </div>
              )}
              {introInfo.placeName?.trim() && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-slate-400 shrink-0">{t.introPlaceLabel}</span>
                  <span className="text-white font-semibold truncate" title={introInfo.placeName}>
                    {introInfo.placeName.trim()}
                  </span>
                </div>
              )}
              {!hasFilterRows && introInfo.datasetLabel && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-slate-400 shrink-0">{t.introDatasetSummaryLabel}</span>
                  <span className="text-white font-semibold truncate">{introInfo.datasetLabel}</span>
                </div>
              )}
              {periodText && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-slate-400 shrink-0">{t.introPeriodLabel}</span>
                  <span className="text-slate-200 font-medium tabular-nums truncate">
                    {periodText}
                  </span>
                </div>
              )}

              <div className="pt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-semibold tabular-nums">
                <span className="text-slate-300">
                  {t.observationsLabel}{' '}
                  <span className="text-white">{introInfo.totalObservations}</span>
                </span>
                <span className="text-slate-300">
                  {t.speciesLabel}{' '}
                  <span className="text-emerald-400">{introInfo.totalSpecies}</span>
                </span>
                {typeof introInfo.totalHighlights === 'number' &&
                  introInfo.totalHighlights > 0 && (
                    <span className="text-slate-300">
                      {t.introHighlightsLabel}:{' '}
                      <span className="text-amber-300">{introInfo.totalHighlights}</span>
                    </span>
                  )}
              </div>
            </div>
          )}

          {/* Author & project URL */}
          <div className="pt-2.5 border-t border-slate-700/70 flex items-center justify-between gap-2 flex-wrap text-xs">
            <span className="text-slate-300 font-medium">{t.introAuthorCredit}</span>
            <a
              href={`https://${t.introProjectUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-400 hover:text-emerald-300 hover:underline font-medium truncate"
            >
              {t.introProjectUrl}
            </a>
          </div>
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
        ref={photoContainerRef}
        className={`${
          isPortraitStack ? 'w-1/2 h-full' : 'w-full flex-1 min-h-0'
        } rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center relative`}
      >
        {hasCachedBitmap ? (
          <canvas
            ref={photoCanvasRef}
            role="img"
            aria-label={scientificName || commonName}
            className="w-full h-full block"
          />
        ) : photoUrl ? (
          isLoadingPhoto ? (
            <div className="w-full h-full flex items-center justify-center" aria-label={t.loading}>
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400/80" />
            </div>
          ) : (
            <img
              key={`${obs.id}:${photoQuality}`}
              src={photoUrl}
              alt={scientificName || commonName}
              className="w-full h-full object-cover"
            />
          )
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
