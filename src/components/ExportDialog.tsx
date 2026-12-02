import React, { useEffect, useState } from 'react';
import {
  X,
  Film,
  Image as ImageIcon,
  Sparkles,
  Download,
  Loader2,
  Check,
  AlertCircle,
  RotateCcw,
  Moon,
  Sun,
  Layers,
  Compass,
  Columns2,
  Square,
} from 'lucide-react';
import {
  VideoAspectRatio,
  ExportProgress,
  ExportFormat,
  MapStyleKey,
  PlayerLayoutMode,
  SplitPhotoScope,
  SplitPhotoQuality,
} from '../types/export';
import { Language, translations } from '../i18n/translations';
import { SpeedSlider } from './SpeedSlider';

export interface ExportStartOptions {
  layoutMode: PlayerLayoutMode;
  splitPhotoScope: SplitPhotoScope;
  splitPhotoQuality: SplitPhotoQuality;
}

export interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onStartExport: (
    format: ExportFormat,
    aspectRatio: VideoAspectRatio,
    speed: number,
    options?: ExportStartOptions
  ) => Promise<void>;
  onResetExport: () => void;
  exportProgress: ExportProgress | null;
  downloadUrl: string | null;
  downloadFilename: string;
  selectedMapStyle?: MapStyleKey;
  onSelectMapStyle?: (style: MapStyleKey) => void;
  layoutMode?: PlayerLayoutMode;
  onSelectLayoutMode?: (mode: PlayerLayoutMode) => void;
  splitPhotoScope?: SplitPhotoScope;
  onSelectSplitPhotoScope?: (scope: SplitPhotoScope) => void;
  splitPhotoQuality?: SplitPhotoQuality;
  onSelectSplitPhotoQuality?: (quality: SplitPhotoQuality) => void;
  locale?: Language;
  initialSpeed?: number;
}

export const ExportDialog: React.FC<ExportDialogProps> = ({
  isOpen,
  onClose,
  onStartExport,
  onResetExport,
  exportProgress,
  downloadUrl,
  downloadFilename,
  selectedMapStyle = 'dark',
  onSelectMapStyle,
  layoutMode,
  onSelectLayoutMode,
  splitPhotoScope,
  onSelectSplitPhotoScope,
  splitPhotoQuality,
  onSelectSplitPhotoQuality,
  locale = 'en',
  initialSpeed = 1.0,
}) => {
  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [speed, setSpeed] = useState<number>(initialSpeed);
  const [internalLayoutMode, setInternalLayoutMode] = useState<PlayerLayoutMode>('overlay');
  const [internalPhotoScope, setInternalPhotoScope] = useState<SplitPhotoScope>('highlights');
  const [internalPhotoQuality, setInternalPhotoQuality] = useState<SplitPhotoQuality>('medium');

  const activeLayoutMode = layoutMode ?? internalLayoutMode;
  const activePhotoScope = splitPhotoScope ?? internalPhotoScope;
  const activePhotoQuality = splitPhotoQuality ?? internalPhotoQuality;

  useEffect(() => {
    if (isOpen) {
      setSpeed(initialSpeed);
    }
  }, [isOpen, initialSpeed]);

  const isExporting =
    exportProgress !== null && exportProgress.phase !== 'completed' && exportProgress.phase !== 'error';
  const hasError = exportProgress !== null && exportProgress.phase === 'error';

  const t = translations[locale];

  const mapThemes: {
    key: MapStyleKey;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { key: 'dark', label: t.themeDark, desc: t.themeDarkDesc, icon: Moon },
    { key: 'liberty', label: t.themeLiberty, desc: t.themeLibertyDesc, icon: Layers },
    { key: 'positron', label: t.themePositron, desc: t.themePositronDesc, icon: Sun },
    { key: 'bright', label: t.themeBright, desc: t.themeBrightDesc, icon: Compass },
  ];

  const photoQualities: { key: SplitPhotoQuality; label: string }[] = [
    { key: 'small', label: t.splitQualitySmall },
    { key: 'medium', label: t.splitQualityMedium },
    { key: 'large', label: t.splitQualityLarge },
    { key: 'original', label: t.splitQualityOriginal },
  ];

  const handleSelectMapStyle = (newStyle: MapStyleKey) => {
    onSelectMapStyle?.(newStyle);
    if (downloadUrl) {
      onResetExport();
    }
  };

  const handleSelectFormat = (newFormat: ExportFormat) => {
    setFormat(newFormat);
    if (downloadUrl) {
      onResetExport();
    }
  };

  const handleSelectAspectRatio = (newRatio: VideoAspectRatio) => {
    setAspectRatio(newRatio);
    if (downloadUrl) {
      onResetExport();
    }
  };

  const handleSelectSpeed = (newSpeed: number) => {
    setSpeed(newSpeed);
    if (downloadUrl) {
      onResetExport();
    }
  };

  const handleSelectLayoutMode = (mode: PlayerLayoutMode) => {
    setInternalLayoutMode(mode);
    onSelectLayoutMode?.(mode);
    if (downloadUrl) {
      onResetExport();
    }
  };

  const handleSelectPhotoScope = (scope: SplitPhotoScope) => {
    setInternalPhotoScope(scope);
    onSelectSplitPhotoScope?.(scope);
    if (downloadUrl) {
      onResetExport();
    }
  };

  const handleSelectPhotoQuality = (quality: SplitPhotoQuality) => {
    setInternalPhotoQuality(quality);
    onSelectSplitPhotoQuality?.(quality);
    if (downloadUrl) {
      onResetExport();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl relative">
        <button
          type="button"
          onClick={onClose}
          disabled={isExporting}
          aria-label="Close"
          className="absolute top-4 right-4 text-slate-400 hover:text-white transition disabled:opacity-30 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <h3 className="text-lg font-bold text-white mb-1">{t.exportDialogTitle}</h3>
        <p className="text-xs text-slate-300 mb-5">{t.exportDialogSubtitle}</p>

        {/* Layout mode selector (Overlay vs Split-screen) */}
        <div className="mb-5">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
            {t.layoutModeLabel}
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isExporting}
              aria-pressed={activeLayoutMode === 'overlay'}
              onClick={() => handleSelectLayoutMode('overlay')}
              className={`flex items-center gap-2 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                activeLayoutMode === 'overlay'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white ring-1 ring-emerald-500/50'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <Square
                className={`w-4 h-4 shrink-0 ${
                  activeLayoutMode === 'overlay' ? 'text-emerald-400' : 'text-slate-400'
                }`}
              />
              <span className="text-xs font-semibold truncate">{t.layoutOverlay}</span>
            </button>

            <button
              type="button"
              disabled={isExporting}
              aria-pressed={activeLayoutMode === 'split'}
              onClick={() => handleSelectLayoutMode('split')}
              className={`flex items-center gap-2 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                activeLayoutMode === 'split'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white ring-1 ring-emerald-500/50'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <Columns2
                className={`w-4 h-4 shrink-0 ${
                  activeLayoutMode === 'split' ? 'text-emerald-400' : 'text-slate-400'
                }`}
              />
              <span className="text-xs font-semibold truncate">{t.layoutSplit}</span>
            </button>
          </div>
        </div>

        {/* Split-screen photo scope and quality (only when split layout is selected) */}
        {activeLayoutMode === 'split' && (
          <div className="mb-5 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t.splitPhotoScopeLabel}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  aria-pressed={activePhotoScope === 'highlights'}
                  onClick={() => handleSelectPhotoScope('highlights')}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                    activePhotoScope === 'highlights'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300'
                  }`}
                >
                  {t.splitPhotoScopeHighlights}
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  aria-pressed={activePhotoScope === 'all'}
                  onClick={() => handleSelectPhotoScope('all')}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                    activePhotoScope === 'all'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300'
                  }`}
                >
                  {t.splitPhotoScopeAll}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t.splitPhotoQualityLabel}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {photoQualities.map((q) => {
                  const isActive = activePhotoQuality === q.key;
                  return (
                    <button
                      key={q.key}
                      type="button"
                      disabled={isExporting}
                      aria-pressed={isActive}
                      onClick={() => handleSelectPhotoQuality(q.key)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                        isActive
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300'
                      }`}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Map theme selector */}
        <div className="mb-5">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
            {t.mapThemeLabel}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {mapThemes.map((theme) => {
              const isSelected = selectedMapStyle === theme.key;
              const Icon = theme.icon;
              return (
                <button
                  key={theme.key}
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleSelectMapStyle(theme.key)}
                  className={`flex flex-col gap-1 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-500/10 text-white ring-1 ring-emerald-500/50'
                      : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Icon className={`w-3.5 h-3.5 ${isSelected ? 'text-emerald-400' : 'text-slate-400'}`} />
                    <span className="text-xs font-semibold text-white truncate">{theme.label}</span>
                  </div>
                  <div className="text-xs text-slate-400 truncate">{theme.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Format selector */}
        <div className="mb-5">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
            {t.fileFormatLabel}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleSelectFormat('mp4')}
              className={`flex flex-col gap-1 p-3 rounded-xl border text-left transition cursor-pointer ${
                format === 'mp4'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white ring-1 ring-emerald-500/50'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <Film className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-semibold text-white">{t.mp4Title}</span>
              </div>
              <div className="text-xs text-slate-400">{t.mp4Desc}</div>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleSelectFormat('apng')}
              className={`flex flex-col gap-1 p-3 rounded-xl border text-left transition cursor-pointer ${
                format === 'apng'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white ring-1 ring-emerald-500/50'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-semibold text-white">{t.apngTitle}</span>
              </div>
              <div className="text-xs text-slate-400">{t.apngDesc}</div>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleSelectFormat('gif')}
              className={`flex flex-col gap-1 p-3 rounded-xl border text-left transition cursor-pointer ${
                format === 'gif'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white ring-1 ring-emerald-500/50'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-semibold text-white">{t.gifTitle}</span>
              </div>
              <div className="text-xs text-slate-400">{t.gifDesc}</div>
            </button>
          </div>
        </div>

        {/* Aspect ratio selector */}
        <div className="mb-6">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
            {t.aspectRatioLabel}
          </label>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleSelectAspectRatio('16:9')}
              className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                aspectRatio === '16:9'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <div className="text-xs font-semibold">{t.ratio169}</div>
              <div className="text-xs text-slate-400">{t.ratio169Desc}</div>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleSelectAspectRatio('9:16')}
              className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                aspectRatio === '9:16'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <div className="text-xs font-semibold">{t.ratio916}</div>
              <div className="text-xs text-slate-400">{t.ratio916Desc}</div>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleSelectAspectRatio('1:1')}
              className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                aspectRatio === '1:1'
                  ? 'border-emerald-500 bg-emerald-500/10 text-white'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300'
              }`}
            >
              <div className="text-xs font-semibold">{t.ratio11}</div>
              <div className="text-xs text-slate-400">{t.ratio11Desc}</div>
            </button>
          </div>
        </div>

        {/* Playback speed slider */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
              {t.exportSpeedLabel}
            </label>
            <span className="text-xs font-bold text-emerald-400 tabular-nums px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20">
              {speed}x
            </span>
          </div>
          <SpeedSlider
            value={speed}
            onChange={handleSelectSpeed}
            disabled={isExporting}
            resetTooltip={t.resetSpeedTooltip}
            ariaLabel={t.exportSpeedLabel}
          />
        </div>

        {/* Progress bar during rendering */}
        {isExporting && exportProgress && (
          <div className="mb-6 space-y-2">
            <div className="flex justify-between items-center text-xs text-slate-300">
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                {t.renderingFrame} {exportProgress.currentFrame}&nbsp;/ {exportProgress.totalFrames}
              </span>
              <span className="tabular-nums font-semibold text-emerald-400">{exportProgress.percentage}&nbsp;%</span>
            </div>
            <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
              <div
                className="h-full bg-emerald-500 transition-all duration-150"
                style={{ width: `${exportProgress.percentage}%` }}
              />
            </div>
          </div>
        )}

        {/* Error alert box */}
        {hasError && (
          <div className="mb-6 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <div className="font-semibold text-rose-200">{t.exportFailed}</div>
              <div className="mt-0.5 text-rose-300/90 text-xs">
                {exportProgress.errorMessage || t.exportRenderErrorFallback}
              </div>
            </div>
          </div>
        )}

        {/* Completed download action or start export */}
        {downloadUrl ? (
          <div className="space-y-2.5">
            <a
              href={downloadUrl}
              download={downloadFilename}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg transition"
            >
              <Check className="w-4 h-4" />
              {t.downloadReady} ({downloadFilename})
            </a>
            <button
              type="button"
              onClick={onResetExport}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium rounded-xl text-xs flex items-center justify-center gap-2 border border-slate-700/80 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t.newExportBtn}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isExporting}
            onClick={() =>
              onStartExport(format, aspectRatio, speed, {
                layoutMode: activeLayoutMode,
                splitPhotoScope: activePhotoScope,
                splitPhotoQuality: activePhotoQuality,
              })
            }
            className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg transition cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {isExporting ? t.exportInProgress : t.startExportBtn}
          </button>
        )}
      </div>
    </div>
  );
};
