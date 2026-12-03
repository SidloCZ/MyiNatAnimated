import React, { useState, useRef, useCallback } from 'react';

export interface TimelineScrubberProps {
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  onScrubStateChange?: (isScrubbing: boolean) => void;
  onTogglePlay?: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  isTrimMode?: boolean;
  trimStartRatio?: number;
  trimEndRatio?: number;
  trimStartLabel?: string;
  trimEndLabel?: string;
  onTrimChange?: (startRatio: number, endRatio: number) => void;
}

export const MIN_TRIM_GAP = 0.01;

export function clampTrimRatios(
  startRatio: number,
  endRatio: number,
  minGap: number = MIN_TRIM_GAP
): { startRatio: number; endRatio: number } {
  const safeGap = Math.max(0.001, Math.min(0.5, minGap));
  let start = Number.isFinite(startRatio) ? Math.max(0, Math.min(1 - safeGap, startRatio)) : 0;
  let end = Number.isFinite(endRatio) ? Math.max(safeGap, Math.min(1, endRatio)) : 1;

  if (end - start < safeGap) {
    if (start + safeGap <= 1) {
      end = start + safeGap;
    } else {
      end = 1;
      start = Math.max(0, 1 - safeGap);
    }
  }

  return { startRatio: start, endRatio: end };
}

export function nudgeTrimHandle(
  handle: 'start' | 'end',
  startRatio: number,
  endRatio: number,
  delta: number,
  minGap: number = MIN_TRIM_GAP
): { startRatio: number; endRatio: number } {
  const clamped = clampTrimRatios(startRatio, endRatio, minGap);
  const safeGap = Math.max(0.001, Math.min(0.5, minGap));
  const round4 = (v: number) => Math.round(v * 10000) / 10000;

  if (handle === 'start') {
    const nextStart = round4(
      Math.max(0, Math.min(clamped.endRatio - safeGap, clamped.startRatio + delta))
    );
    return { startRatio: nextStart, endRatio: clamped.endRatio };
  }

  const nextEnd = round4(
    Math.min(1, Math.max(clamped.startRatio + safeGap, clamped.endRatio + delta))
  );
  return { startRatio: clamped.startRatio, endRatio: nextEnd };
}

export function applyTrimKeyEvent(
  handle: 'start' | 'end',
  e: { key: string; shiftKey: boolean; stopPropagation: () => void; preventDefault: () => void },
  startRatio: number,
  endRatio: number,
  onTrimChange?: (startRatio: number, endRatio: number) => void,
  disabled = false
): boolean {
  e.stopPropagation();
  if (disabled || !onTrimChange) return false;

  const { startRatio: safeStartRatio, endRatio: safeEndRatio } = clampTrimRatios(
    startRatio,
    endRatio
  );
  const step = e.shiftKey ? 0.05 : 0.01;
  let next: { startRatio: number; endRatio: number } | null = null;

  switch (e.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      e.preventDefault();
      next = nudgeTrimHandle(handle, safeStartRatio, safeEndRatio, -step);
      break;
    case 'ArrowRight':
    case 'ArrowUp':
      e.preventDefault();
      next = nudgeTrimHandle(handle, safeStartRatio, safeEndRatio, step);
      break;
    case 'Home':
      e.preventDefault();
      next =
        handle === 'start'
          ? clampTrimRatios(0, safeEndRatio)
          : clampTrimRatios(safeStartRatio, safeStartRatio + MIN_TRIM_GAP);
      break;
    case 'End':
      e.preventDefault();
      next =
        handle === 'end'
          ? clampTrimRatios(safeStartRatio, 1)
          : clampTrimRatios(safeEndRatio - MIN_TRIM_GAP, safeEndRatio);
      break;
  }

  if (next) {
    onTrimChange(next.startRatio, next.endRatio);
    return true;
  }
  return false;
}

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  currentTime,
  duration,
  onSeek,
  onScrubStateChange,
  onTogglePlay,
  disabled = false,
  ariaLabel,
  isTrimMode = false,
  trimStartRatio = 0,
  trimEndRatio = 1,
  trimStartLabel,
  trimEndLabel,
  onTrimChange,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);
  const [activeTrimHandle, setActiveTrimHandle] = useState<'start' | 'end' | null>(null);
  const activeTrimHandleRef = useRef<'start' | 'end' | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const { startRatio: safeStartRatio, endRatio: safeEndRatio } = clampTrimRatios(
    trimStartRatio,
    trimEndRatio
  );
  const isTrimmedWindow = isTrimMode && (safeStartRatio > 0 || safeEndRatio < 1);
  const trimSpan = isTrimmedWindow ? Math.max(MIN_TRIM_GAP, safeEndRatio - safeStartRatio) : 1;
  const trimStartPercent = safeStartRatio * 100;
  const trimEndPercent = safeEndRatio * 100;
  const fillLeftPercent = isTrimmedWindow ? trimStartPercent : 0;
  const fillWidthPercent = progressRatio * trimSpan * 100;
  const thumbLeftPercent = (isTrimmedWindow ? safeStartRatio + progressRatio * trimSpan : progressRatio) * 100;

  const getRatioFromClientX = useCallback((clientX: number) => {
    if (!containerRef.current) return 0;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const mapRawRatioToClipRatio = useCallback(
    (rawRatio: number) => {
      if (!isTrimmedWindow) return rawRatio;
      return Math.max(0, Math.min(1, (rawRatio - safeStartRatio) / trimSpan));
    },
    [isTrimmedWindow, safeStartRatio, trimSpan]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || duration <= 0) return;
    if (e.button !== 0) return; // Only primary button

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors in non-standard environments
    }

    isDraggingRef.current = true;
    setIsDragging(true);

    const rawRatio = getRatioFromClientX(e.clientX);
    const clipRatio = mapRawRatioToClipRatio(rawRatio);
    setHoverRatio(e.pointerType === 'mouse' ? rawRatio : null);

    if (onScrubStateChange) {
      onScrubStateChange(true);
    }

    onSeek(clipRatio * duration);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (containerRef.current && duration > 0 && (e.pointerType === 'mouse' || isDraggingRef.current)) {
      setHoverRatio(getRatioFromClientX(e.clientX));
    }

    if (!isDraggingRef.current || disabled || duration <= 0) return;
    onSeek(mapRawRatioToClipRatio(getRatioFromClientX(e.clientX)) * duration);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') {
      setHoverRatio(null);
    } else if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        setHoverRatio(null);
      }
    }

    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release capture errors
    }

    if (onScrubStateChange) {
      onScrubStateChange(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || duration <= 0) return;

    const step = e.shiftKey ? Math.max(1, duration * 0.1) : Math.max(0.2, duration * 0.02);

    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        e.preventDefault();
        onSeek(Math.max(0, currentTime - step));
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        e.preventDefault();
        onSeek(Math.min(duration, currentTime + step));
        break;
      case 'Home':
        e.preventDefault();
        onSeek(0);
        break;
      case 'End':
        e.preventDefault();
        onSeek(duration);
        break;
      case ' ':
      case 'Enter':
        e.preventDefault();
        if (onTogglePlay) onTogglePlay();
        break;
    }
  };

  const handleTrimPointerDown = (
    handle: 'start' | 'end',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    if (disabled || !onTrimChange) return;
    if (e.button !== 0) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors in non-standard environments
    }

    activeTrimHandleRef.current = handle;
    setActiveTrimHandle(handle);
  };

  const handleTrimPointerMove = (
    handle: 'start' | 'end',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (activeTrimHandleRef.current !== handle || disabled || !onTrimChange) return;
    e.stopPropagation();

    const ratio = getRatioFromClientX(e.clientX);
    if (handle === 'start') {
      const next = clampTrimRatios(
        Math.min(ratio, safeEndRatio - MIN_TRIM_GAP),
        safeEndRatio
      );
      onTrimChange(next.startRatio, next.endRatio);
    } else {
      const next = clampTrimRatios(
        safeStartRatio,
        Math.max(ratio, safeStartRatio + MIN_TRIM_GAP)
      );
      onTrimChange(next.startRatio, next.endRatio);
    }
  };

  const finishTrimDrag = (
    handle: 'start' | 'end',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    if (activeTrimHandleRef.current !== handle) return;
    activeTrimHandleRef.current = null;
    setActiveTrimHandle(null);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release capture errors
    }
  };

  const handleTrimKeyDown = (
    handle: 'start' | 'end',
    e: React.KeyboardEvent<HTMLDivElement>
  ) => {
    applyTrimKeyEvent(handle, e, safeStartRatio, safeEndRatio, onTrimChange, disabled);
  };

  const tooltipPercent = hoverRatio !== null ? Math.max(4, Math.min(96, hoverRatio * 100)) : null;
  const tooltipTime = hoverRatio !== null ? mapRawRatioToClipRatio(hoverRatio) * duration : null;

  return (
    <div
      ref={containerRef}
      role="slider"
      aria-label={ariaLabel || 'Playback timeline'}
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={currentTime}
      aria-valuetext={`${currentTime.toFixed(1)} s`}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
      onPointerLeave={() => {
        if (!isDraggingRef.current) setHoverRatio(null);
      }}
      onKeyDown={handleKeyDown}
      className={`relative w-full h-6 flex items-center cursor-pointer select-none group touch-none outline-none focus-visible:ring-1 focus-visible:ring-emerald-400/50 rounded-lg ${
        disabled ? 'opacity-50 pointer-events-none' : ''
      }`}
    >
      {/* Floating hover tooltip (opaque without backdrop-blur to prevent WebGL compositor flicker) */}
      {tooltipPercent !== null && tooltipTime !== null && !activeTrimHandle && (
        <div
          className="absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-xs text-emerald-400 font-medium tabular-nums shadow-xl pointer-events-none z-30"
          style={{ left: `${tooltipPercent}%` }}
        >
          {tooltipTime.toFixed(1)}s
        </div>
      )}

      {/* Track Background (constant height avoids layout shift on hover) */}
      <div className="w-full h-1.5 bg-slate-800/90 group-hover:bg-slate-700/90 transition-colors duration-150 rounded-full relative overflow-hidden">
        {/* Progress Fill */}
        <div
          className="absolute inset-y-0 bg-emerald-500 rounded-full"
          style={{ left: `${fillLeftPercent}%`, width: `${fillWidthPercent}%` }}
        />

        {/* Excluded Trim Regions */}
        {isTrimMode && (
          <>
            <div
              data-trim-excluded="start"
              className="absolute inset-y-0 left-0 bg-slate-950/80 border-r border-amber-400/60 pointer-events-none"
              style={{ width: `${trimStartPercent}%` }}
            />
            <div
              data-trim-excluded="end"
              className="absolute inset-y-0 right-0 bg-slate-950/80 border-l border-amber-400/60 pointer-events-none"
              style={{ width: `${Math.max(0, 100 - trimEndPercent)}%` }}
            />
            <div
              data-trim-included="active"
              className="absolute inset-y-0 border-y border-amber-400/50 pointer-events-none"
              style={{
                left: `${trimStartPercent}%`,
                width: `${Math.max(0, trimEndPercent - trimStartPercent)}%`,
              }}
            />
          </>
        )}
      </div>

      {/* Scrubber Thumb */}
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none z-20 flex items-center justify-center"
        style={{ left: `${thumbLeftPercent}%` }}
      >
        <div
          className={`w-3.5 h-3.5 rounded-full border-2 border-slate-950 shadow-sm transition-transform duration-100 ${
            isDragging ? 'scale-125 bg-emerald-400' : 'scale-100 bg-emerald-500 group-hover:scale-125 group-hover:bg-emerald-400'
          }`}
        />
      </div>

      {/* Trim Boundary Handles */}
      {isTrimMode && (
        <>
          <div
            role="slider"
            data-trim-handle="start"
            aria-label={trimStartLabel || 'Timeline range start'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(safeStartRatio * 100)}
            aria-valuetext={trimStartLabel || `${Math.round(safeStartRatio * 100)}%`}
            tabIndex={disabled ? -1 : 0}
            title={trimStartLabel}
            onPointerDown={(e) => handleTrimPointerDown('start', e)}
            onPointerMove={(e) => handleTrimPointerMove('start', e)}
            onPointerUp={(e) => finishTrimDrag('start', e)}
            onPointerCancel={(e) => finishTrimDrag('start', e)}
            onLostPointerCapture={(e) => finishTrimDrag('start', e)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => handleTrimKeyDown('start', e)}
            style={{ left: `${trimStartPercent}%` }}
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-30 w-3.5 h-6 rounded-md border flex items-center justify-center cursor-ew-resize outline-none focus-visible:ring-2 focus-visible:ring-amber-300 shadow-lg transition-colors ${
              activeTrimHandle === 'start'
                ? 'bg-amber-300 border-slate-950'
                : 'bg-amber-400 hover:bg-amber-300 border-slate-950'
            }`}
          >
            <span className="w-0.5 h-3 rounded-full bg-slate-950/80" aria-hidden="true" />
            {trimStartLabel && activeTrimHandle === 'start' && (
              <span className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-xs text-amber-300 whitespace-nowrap pointer-events-none shadow-xl">
                {trimStartLabel}
              </span>
            )}
          </div>

          <div
            role="slider"
            data-trim-handle="end"
            aria-label={trimEndLabel || 'Timeline range end'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(safeEndRatio * 100)}
            aria-valuetext={trimEndLabel || `${Math.round(safeEndRatio * 100)}%`}
            tabIndex={disabled ? -1 : 0}
            title={trimEndLabel}
            onPointerDown={(e) => handleTrimPointerDown('end', e)}
            onPointerMove={(e) => handleTrimPointerMove('end', e)}
            onPointerUp={(e) => finishTrimDrag('end', e)}
            onPointerCancel={(e) => finishTrimDrag('end', e)}
            onLostPointerCapture={(e) => finishTrimDrag('end', e)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => handleTrimKeyDown('end', e)}
            style={{ left: `${trimEndPercent}%` }}
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-30 w-3.5 h-6 rounded-md border flex items-center justify-center cursor-ew-resize outline-none focus-visible:ring-2 focus-visible:ring-amber-300 shadow-lg transition-colors ${
              activeTrimHandle === 'end'
                ? 'bg-amber-300 border-slate-950'
                : 'bg-amber-400 hover:bg-amber-300 border-slate-950'
            }`}
          >
            <span className="w-0.5 h-3 rounded-full bg-slate-950/80" aria-hidden="true" />
            {trimEndLabel && activeTrimHandle === 'end' && (
              <span className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-xs text-amber-300 whitespace-nowrap pointer-events-none shadow-xl">
                {trimEndLabel}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
};
