import React, { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Sparkles } from 'lucide-react';
import { TimelinePacingSettings } from '../types/timeline';
import { Language, translations } from '../i18n/translations';

export interface TimingControlsPopoverProps {
  value: TimelinePacingSettings;
  autoPreset: TimelinePacingSettings;
  totalDuration: number;
  onChange: (next: TimelinePacingSettings) => void;
  onOpenChange?: (isOpen: boolean) => void;
  disabled?: boolean;
  locale?: Language;
  placement?: 'top' | 'bottom';
}

export const TimingControlsPopover: React.FC<TimingControlsPopoverProps> = ({
  value,
  autoPreset,
  totalDuration,
  onChange,
  onOpenChange,
  disabled = false,
  locale = 'en',
  placement = 'top',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const t = translations[locale];

  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handlePointRateChange = (pointsPerSecond: number) => {
    onChange({
      ...value,
      isAuto: false,
      pointsPerSecond,
    });
  };

  const handleFlightSpeedChange = (flightSpeedMultiplier: number) => {
    onChange({
      ...value,
      isAuto: false,
      flightSpeedMultiplier,
    });
  };

  const handleCardDurationChange = (cardDurationSeconds: number) => {
    onChange({
      ...value,
      isAuto: false,
      cardDurationSeconds,
    });
  };

  const handleSequenceZoomChange = (sequenceBaseZoom: number) => {
    onChange({
      ...value,
      isAuto: false,
      sequenceBaseZoom,
    });
  };

  const handleGradualZoomChange = (sequenceZoomRate: number) => {
    onChange({
      ...value,
      isAuto: false,
      sequenceZoomRate,
    });
  };

  const handleSequenceSpanChange = (sequenceMaxSpanKm: number) => {
    onChange({
      ...value,
      isAuto: false,
      sequenceMaxSpanKm,
    });
  };

  const handleResetAuto = () => {
    onChange({ ...autoPreset, isAuto: true });
  };

  const sliderClass =
    'w-full h-5 bg-transparent appearance-none cursor-pointer focus:outline-none [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:bg-slate-800 [&::-webkit-slider-runnable-track]:rounded-full [&::-moz-range-track]:h-1.5 [&::-moz-range-track]:bg-slate-800 [&::-moz-range-track]:rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-emerald-500 hover:[&::-webkit-slider-thumb]:bg-emerald-400 [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-slate-950 [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-emerald-500 hover:[&::-moz-range-thumb]:bg-emerald-400 [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-slate-950 [&::-moz-range-thumb]:cursor-pointer';

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        title={t.pacingTitle}
        className={`h-9 flex items-center gap-1.5 px-2.5 rounded-xl border text-xs font-medium transition cursor-pointer ${
          placement === 'bottom' ? 'backdrop-blur-md shadow-md ' : ''
        }${
          isOpen
            ? placement === 'bottom'
              ? 'bg-slate-900/90 border-emerald-500/50 text-emerald-300'
              : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
            : placement === 'bottom'
              ? 'bg-slate-900/90 hover:bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
              : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white'
        } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span className="hidden sm:inline">{t.pacingBtn}</span>
        {value.isAuto && (
          <span className="hidden md:inline px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-semibold">
            Auto
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className={`absolute ${
            placement === 'bottom' ? 'top-full right-0 mt-1.5' : 'bottom-full left-0 mb-2.5'
          } w-72 sm:w-80 max-h-[75vh] overflow-y-auto p-4 rounded-2xl bg-slate-900/95 border border-slate-800 shadow-2xl backdrop-blur-md z-40 space-y-3.5`}
        >
          {/* Header + Auto preset button */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <span className="text-xs font-bold text-white tracking-tight">{t.pacingTitle}</span>
            <button
              type="button"
              onClick={handleResetAuto}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                value.isAuto
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              {t.autoPresetBtn}
            </button>
          </div>

          {/* 1. Point placement rate */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">{t.pointRateLabel}</span>
              <span className="tabular-nums font-semibold text-emerald-400">
                {value.pointsPerSecond.toFixed(1)}&nbsp;{t.pointRateUnit}
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              step={0.5}
              value={value.pointsPerSecond}
              onChange={(e) => handlePointRateChange(Number(e.target.value))}
              aria-label={t.pointRateLabel}
              className={sliderClass}
            />
          </div>

          {/* 2. Camera flight speed */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">{t.flightSpeedLabel}</span>
              <span className="tabular-nums font-semibold text-emerald-400">
                {value.flightSpeedMultiplier.toFixed(1)}×
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.5}
              step={0.1}
              value={value.flightSpeedMultiplier}
              onChange={(e) => handleFlightSpeedChange(Number(e.target.value))}
              aria-label={t.flightSpeedLabel}
              className={sliderClass}
            />
          </div>

          {/* 3. Card display duration */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">{t.cardDurationLabel}</span>
              <span className="tabular-nums font-semibold text-emerald-400">
                {value.cardDurationSeconds.toFixed(1)}&nbsp;s
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={6.0}
              step={0.5}
              value={value.cardDurationSeconds}
              onChange={(e) => handleCardDurationChange(Number(e.target.value))}
              aria-label={t.cardDurationLabel}
              className={sliderClass}
            />
          </div>

          {/* 4. Sequence base zoom */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">{t.sequenceZoomLabel}</span>
              <span className="tabular-nums font-semibold text-emerald-400">
                {value.sequenceBaseZoom.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={23}
              step={0.2}
              value={value.sequenceBaseZoom}
              onChange={(e) => handleSequenceZoomChange(Number(e.target.value))}
              aria-label={t.sequenceZoomLabel}
              className={sliderClass}
            />
          </div>

          {/* 5. Gradual zoom-in rate over sequences */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">{t.gradualZoomLabel}</span>
              <span className="tabular-nums font-semibold text-emerald-400">
                +{value.sequenceZoomRate.toFixed(2)}&nbsp;{t.gradualZoomUnit}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.6}
              step={0.05}
              value={value.sequenceZoomRate}
              onChange={(e) => handleGradualZoomChange(Number(e.target.value))}
              aria-label={t.gradualZoomLabel}
              className={sliderClass}
            />
          </div>

          {/* 6. Sequence spatial span limit */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">{t.sequenceSpanLabel}</span>
              <span className="tabular-nums font-semibold text-emerald-400">
                {value.sequenceMaxSpanKm.toFixed(1)}&nbsp;km
              </span>
            </div>
            <input
              type="range"
              min={1.0}
              max={6.0}
              step={0.5}
              value={value.sequenceMaxSpanKm}
              onChange={(e) => handleSequenceSpanChange(Number(e.target.value))}
              aria-label={t.sequenceSpanLabel}
              className={sliderClass}
            />
          </div>

          {/* Live duration readout */}
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
            <span>{t.totalDurationLabel}</span>
            <span className="tabular-nums font-semibold text-slate-200">
              {totalDuration.toFixed(1)}&nbsp;s
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
