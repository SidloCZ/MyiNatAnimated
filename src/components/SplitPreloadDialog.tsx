import React from 'react';
import { AlertTriangle, CheckCircle2, ImageDown, Images, Info, Loader2, Play, X } from 'lucide-react';
import { SplitPhotoQuality } from '../types/export';
import { Language, translations } from '../i18n/translations';

export interface SplitPreloadDialogProps {
  isOpen: boolean;
  photoCount: number;
  uncachedCount: number;
  maxPreloadCap?: number;
  cachedCount?: number;
  lastResult?: { loaded: number; failed: number; total: number } | null;
  selectedQuality: SplitPhotoQuality;
  onSelectQuality: (quality: SplitPhotoQuality) => void;
  isPreloading: boolean;
  progress: { loaded: number; total: number } | null;
  onPreloadAll: () => void;
  onStreamOnly: () => void;
  onCancelPreload: () => void;
  onClose: () => void;
  locale?: Language;
}

export const SplitPreloadDialog: React.FC<SplitPreloadDialogProps> = ({
  isOpen,
  photoCount,
  uncachedCount: _uncachedCount,
  maxPreloadCap,
  cachedCount = 0,
  lastResult = null,
  selectedQuality,
  onSelectQuality,
  isPreloading,
  progress,
  onPreloadAll,
  onStreamOnly,
  onCancelPreload,
  onClose,
  locale = 'en',
}) => {
  if (!isOpen) return null;

  const t = translations[locale];
  const qualities: { key: SplitPhotoQuality; label: string }[] = [
    { key: 'small', label: t.splitQualitySmall },
    { key: 'medium', label: t.splitQualityMedium },
    { key: 'large', label: t.splitQualityLarge },
    { key: 'original', label: t.splitQualityOriginal },
  ];

  const effectiveTarget = maxPreloadCap ? Math.min(photoCount, maxPreloadCap) : photoCount;
  const totalForProgress = progress?.total ?? effectiveTarget;
  const loadedForProgress = progress?.loaded ?? 0;
  const pct =
    totalForProgress > 0
      ? Math.min(100, Math.round((loadedForProgress / totalForProgress) * 100))
      : 0;
  const isCapped = Boolean(maxPreloadCap && photoCount > maxPreloadCap);
  const isAlreadyCached = !isPreloading && photoCount > 0 && cachedCount >= effectiveTarget;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
      onClick={() => {
        if (!isPreloading) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-preload-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl relative space-y-5 text-slate-200"
      >
        <button
          type="button"
          onClick={isPreloading ? onCancelPreload : onClose}
          aria-label={t.splitPreloadCancelBtn}
          className="absolute top-4 right-4 text-slate-400 hover:text-white transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-start gap-3 pr-6">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Images className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 id="split-preload-title" className="text-base font-bold text-white leading-snug">
              {t.splitPreloadTitle}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {t.splitPreloadDesc(photoCount)}
            </p>
          </div>
        </div>

        {/* Quality choice */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
            {t.splitPreloadQualityLabel}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {qualities.map((q) => {
              const active = selectedQuality === q.key;
              return (
                <button
                  key={q.key}
                  type="button"
                  disabled={isPreloading}
                  aria-pressed={active}
                  onClick={() => onSelectQuality(q.key)}
                  className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Memory safeguard cap, already-cached, and failure status notices */}
        {isCapped && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs text-amber-200 leading-relaxed">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{t.splitPreloadCapNote(maxPreloadCap as number, photoCount)}</span>
          </div>
        )}

        {isAlreadyCached && (
          <div className="flex items-start gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-200 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{t.splitPreloadAlreadyCached(cachedCount, effectiveTarget)}</span>
          </div>
        )}

        {!isPreloading && lastResult && lastResult.failed > 0 && (
          <div className="flex items-start gap-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{t.splitPreloadFailedWarning(lastResult.failed, lastResult.total)}</span>
          </div>
        )}

        {/* Progress or action buttons */}
        {isPreloading ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
                  <span>{t.splitPreloadProgress(loadedForProgress, totalForProgress)}</span>
                </span>
                <span className="font-semibold text-emerald-400">{pct}&nbsp;%</span>
              </div>
              <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                <div
                  className="h-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={onCancelPreload}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 hover:text-white transition cursor-pointer"
            >
              {t.splitPreloadCancelBtn}
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={onPreloadAll}
              className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 shadow-lg transition cursor-pointer"
            >
              <ImageDown className="w-4 h-4 shrink-0" />
              <span>{t.splitPreloadAllBtn}</span>
            </button>

            <button
              type="button"
              onClick={onStreamOnly}
              className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>{t.splitPreloadStreamBtn}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
