import React, { useEffect, useId, useRef, useState } from 'react';
import { SlidersHorizontal, Sparkles, Volume2 } from 'lucide-react';
import { SoundSetKey, TimelinePacingSettings } from '../types/timeline';
import { Language, translations } from '../i18n/translations';

interface SettingLabelWithTooltipProps {
  label: string;
  helpText: string;
  placement?: 'above' | 'below';
}

const SettingLabelWithTooltip: React.FC<SettingLabelWithTooltipProps> = ({
  label,
  helpText,
  placement = 'below',
}) => {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  return (
    <>
      <span
        tabIndex={0}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="text-slate-300 font-medium border-b border-dotted border-slate-500 pb-0.5 cursor-help focus:outline-none focus:text-white focus:border-emerald-400 transition-colors"
      >
        {label}
      </span>
      {open && (
        <div
          id={tooltipId}
          role="tooltip"
          className={`absolute left-0 right-0 ${
            placement === 'above' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } z-50 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200 leading-relaxed shadow-2xl pointer-events-none`}
        >
          {helpText}
        </div>
      )}
    </>
  );
};

export interface TimingControlsPopoverProps {
  value: TimelinePacingSettings;
  autoPreset: TimelinePacingSettings;
  totalDuration: number;
  onChange: (next: TimelinePacingSettings) => void;
  onOpenChange?: (isOpen: boolean) => void;
  disabled?: boolean;
  locale?: Language;
  placement?: 'top' | 'bottom';
  soundSet?: SoundSetKey;
  onSoundSetChange?: (set: SoundSetKey) => void;
  defaultOpen?: boolean;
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
  soundSet = 'classic',
  onSoundSetChange,
  defaultOpen = false,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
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

  const handleFlightZoomChange = (flightZoomOffset: number) => {
    onChange({
      ...value,
      isAuto: false,
      flightZoomOffset,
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
    onChange({
      ...autoPreset,
      isAuto: true,
      combineOverlappingPoints: value.combineOverlappingPoints,
    });
  };

  const combineOverlapping = Boolean(value.combineOverlappingPoints);
  const flightZoomOffset = value.flightZoomOffset ?? 0;
  const formattedFlightZoomOffset = `${flightZoomOffset > 0 ? '+' : ''}${flightZoomOffset.toFixed(1)}`;

  const handleToggleCombineOverlapping = () => {
    onChange({
      ...value,
      combineOverlappingPoints: !combineOverlapping,
    });
  };

  const soundSetOptions: { key: SoundSetKey; label: string; desc: string }[] = [
    { key: 'classic', label: t.soundClassic, desc: t.soundClassicDesc },
    { key: 'taxon', label: t.soundTaxon, desc: t.soundTaxonDesc },
    { key: 'zen', label: t.soundZen, desc: t.soundZenDesc },
  ];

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
          <span className="hidden md:inline px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-xs font-semibold">
            Auto
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className={`absolute ${
            placement === 'bottom' ? 'top-full right-0 mt-1.5' : 'bottom-full left-0 mb-2.5'
          } w-72 sm:w-80 max-h-[75vh] overflow-y-auto p-4 rounded-2xl bg-slate-900/95 border border-slate-800 shadow-2xl backdrop-blur-md z-40 space-y-4`}
        >
          {/* Header + Auto preset button */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <span className="text-xs font-bold text-white tracking-tight">{t.pacingTitle}</span>
            <button
              type="button"
              onClick={handleResetAuto}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                value.isAuto
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              {t.autoPresetBtn}
            </button>
          </div>

          {/* Section 1: Tempo & Camera */}
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {t.settingsTempoSection}
            </div>

            {/* 1. Point placement rate */}
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip label={t.pointRateLabel} helpText={t.pointRateHelp} />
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
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip label={t.flightSpeedLabel} helpText={t.flightSpeedHelp} />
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

            {/* 3. Flight zoom offset (-4.0 .. +3.0) */}
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip label={t.flightZoomLabel} helpText={t.flightZoomHelp} />
                <span className="tabular-nums font-semibold text-emerald-400">
                  {formattedFlightZoomOffset}
                </span>
              </div>
              <input
                type="range"
                min={-4}
                max={3}
                step={0.2}
                value={flightZoomOffset}
                onChange={(e) => handleFlightZoomChange(Number(e.target.value))}
                aria-label={t.flightZoomLabel}
                className={sliderClass}
              />
            </div>

            {/* 4. Card display duration */}
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip label={t.cardDurationLabel} helpText={t.cardDurationHelp} />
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

            {/* 5. Sequence base zoom */}
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip label={t.sequenceZoomLabel} helpText={t.sequenceZoomHelp} />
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

            {/* 6. Gradual zoom-in rate over sequences */}
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip
                  label={t.gradualZoomLabel}
                  helpText={t.gradualZoomHelp}
                  placement="above"
                />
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

            {/* 7. Sequence spatial span limit */}
            <div className="relative space-y-1">
              <div className="flex items-center justify-between text-xs">
                <SettingLabelWithTooltip
                  label={t.sequenceSpanLabel}
                  helpText={t.sequenceSpanHelp}
                  placement="above"
                />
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
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
              <span>{t.totalDurationLabel}</span>
              <span className="tabular-nums font-semibold text-slate-200">
                {totalDuration.toFixed(1)}&nbsp;s
              </span>
            </div>
          </div>

          {/* Section 2: Overlap Grouping */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {t.settingsGroupingSection}
            </div>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-slate-200">
                  {t.combineOverlappingLabel}
                </div>
                <div className="text-xs text-slate-400 leading-relaxed">
                  {t.combineOverlappingHint}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={combineOverlapping}
                aria-label={t.combineOverlappingLabel}
                onClick={handleToggleCombineOverlapping}
                className={`relative shrink-0 mt-0.5 inline-flex h-5 w-9 items-center rounded-full border transition-colors cursor-pointer ${
                  combineOverlapping
                    ? 'bg-emerald-500 border-emerald-400'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-slate-950 transition-transform ${
                    combineOverlapping ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Section 3: Sound Set */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{t.soundSetLabel}</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {soundSetOptions.map((opt) => {
                const isActive = soundSet === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSoundSetChange?.(opt.key)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                      isActive
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-xs text-slate-400 truncate">{opt.desc}</div>
                    </div>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isActive ? 'bg-emerald-400' : 'bg-slate-700'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
