import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bug,
  Copy,
  Check,
  Download,
  X,
  Crosshair,
  AlertTriangle,
  Plane,
  ChevronDown,
} from 'lucide-react';
import { TimelineData } from '../types/timeline';
import { Language } from '../i18n/translations';
import {
  ActualMapSnapshot,
  DebugWindowRadius,
  analyzeTimelineWindow,
  formatDebugReportMarkdown,
} from '../services/debugReportBuilder';

export interface DebugReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  timeline: TimelineData;
  currentTime: number;
  onSeekToTime: (t: number) => void;
  username: string;
  playbackSpeed: number;
  mapStyle: string;
  isUserExploring: boolean;
  viewportWidth: number;
  viewportHeight: number;
  actualMap: ActualMapSnapshot | null;
  locale?: Language;
}

const ITALIC_RANKS = new Set(['species', 'genus', 'subspecies', 'variety', 'form']);

const PROBLEM_TAGS_CS = [
  'Mimo obraz',
  'Pomalý přelet',
  'Rychlý přelet',
  'Dlaždice',
  'Špatný zoom',
  'Cukání',
];

const PROBLEM_TAGS_EN = [
  'Off-screen',
  'Slow flight',
  'Fast flight',
  'Missing tiles',
  'Bad zoom',
  'Jitter',
];

export const DebugReportModal: React.FC<DebugReportModalProps> = ({
  isOpen,
  onClose,
  timeline,
  currentTime,
  onSeekToTime,
  username,
  playbackSpeed,
  mapStyle,
  isUserExploring,
  viewportWidth,
  viewportHeight,
  actualMap,
  locale = 'en',
}) => {
  const [radius, setRadius] = useState<DebugWindowRadius>(10);
  const [flaggedIndices, setFlaggedIndices] = useState<Set<number>>(new Set());
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [userNote, setUserNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const pivotRowRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const analysis = useMemo(
    () =>
      analyzeTimelineWindow({
        timeline,
        currentTime,
        radius,
        viewportWidth,
        viewportHeight,
      }),
    [timeline, currentTime, radius, viewportWidth, viewportHeight]
  );

  // Scroll to the pivot observation when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      pivotRowRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, analysis.pivotIndex]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const reportMarkdown = useMemo(
    () =>
      formatDebugReportMarkdown({
        username,
        timeline,
        currentTime,
        playbackSpeed,
        mapStyle,
        isUserExploring,
        viewportWidth,
        viewportHeight,
        dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        actualMap,
        radius,
        pivotIndex: analysis.pivotIndex,
        rows: analysis.rows,
        flaggedIndices,
        problemTags: Array.from(selectedTags),
        userNote,
      }),
    [
      username,
      timeline,
      currentTime,
      playbackSpeed,
      mapStyle,
      isUserExploring,
      viewportWidth,
      viewportHeight,
      actualMap,
      radius,
      analysis.pivotIndex,
      analysis.rows,
      flaggedIndices,
      selectedTags,
      userNote,
    ]
  );

  if (!isOpen) return null;

  const isCs = locale === 'cs';
  const availableTags = isCs ? PROBLEM_TAGS_CS : PROBLEM_TAGS_EN;
  const offScreenRows = analysis.rows.filter(
    (r) => r.dropScreen.status === 'OFF_SCREEN' || r.dropScreen.status === 'BEHIND_CAMERA'
  );

  const toggleFlag = (idx: number) => {
    setFlaggedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
  };

  const handleFlagOffScreen = () => {
    setFlaggedIndices((prev) => {
      const next = new Set(prev);
      for (const r of offScreenRows) {
        next.add(r.index);
      }
      return next;
    });
  };

  const handleCopyReport = async () => {
    let success = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(reportMarkdown);
        success = true;
      }
    } catch {
      success = false;
    }

    if (!success) {
      const textarea = document.createElement('textarea');
      textarea.value = reportMarkdown;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        success = true;
      } catch {
        success = false;
      }
      document.body.removeChild(textarea);
    }

    if (success) {
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleDownloadMd = () => {
    const blob = new Blob([reportMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `myinat_debug_${username || 'story'}_${Math.round(currentTime)}s.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const radiusOptions: { value: DebugWindowRadius; label: string }[] = [
    { value: 5, label: '±5' },
    { value: 10, label: '±10' },
    { value: 25, label: '±25' },
    { value: 'all', label: isCs ? 'Vše' : 'All' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md select-text"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800 bg-slate-900/95">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Bug className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white leading-tight">
                {isCs ? 'Diagnostický debug export' : 'Diagnostic debug export'}
              </h3>
              <p className="text-[11px] text-slate-400 tabular-nums">
                {isCs
                  ? `Pozastaveno v\u00A0${currentTime.toFixed(2)}\u00A0s · Bod #${analysis.pivotIndex >= 0 ? analysis.pivotIndex + 1 : '–'}\u00A0z\u00A0${timeline.events.length}`
                  : `Paused at ${currentTime.toFixed(2)}s · Event #${analysis.pivotIndex >= 0 ? analysis.pivotIndex + 1 : '-'} of ${timeline.events.length}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={isCs ? 'Zavřít (Esc)' : 'Close (Esc)'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Quick tags & description */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                {isCs ? 'Typ problému' : 'Issue type'}
              </span>
              <span className="text-[11px] text-slate-500">
                {isCs ? 'Zkratka: Shift+D' : 'Shortcut: Shift+D'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {availableTags.map((tag) => {
                const active = selectedTags.has(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                      active
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            <textarea
              value={userNote}
              onChange={(e) => setUserNote(e.target.value)}
              rows={2}
              placeholder={
                isCs
                  ? 'Popište, co se stalo mezi označenými body (např. při přeletu z bodu #42 na #43 se body pokládají dříve, než kamera doletí)…'
                  : 'Describe what happened between the selected points (e.g. during flight from #42 to #43 points drop before the camera arrives)…'
              }
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl text-xs text-slate-100 placeholder-slate-500 outline-none transition resize-y"
            />
          </div>

          {/* Window range selector & quick actions */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  {isCs ? 'Okno pozorování' : 'Observation window'}
                </span>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px]">
                  {radiusOptions.map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setRadius(opt.value)}
                      className={`px-2 py-0.5 rounded-md font-medium transition cursor-pointer ${
                        radius === opt.value
                          ? 'bg-emerald-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {offScreenRows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFlagOffScreen}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-medium transition cursor-pointer"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    {isCs
                      ? `Označit mimo obraz (${offScreenRows.length})`
                      : `Flag off-screen (${offScreenRows.length})`}
                  </button>
                )}
                {flaggedIndices.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setFlaggedIndices(new Set())}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium transition cursor-pointer"
                  >
                    {isCs ? `Zrušit výběr (${flaggedIndices.size})` : `Clear (${flaggedIndices.size})`}
                  </button>
                )}
              </div>
            </div>

            {/* Interactive list of events */}
            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 divide-y divide-slate-800/70">
              {analysis.rows.map((row) => {
                const isPivot = row.index === analysis.pivotIndex;
                const isFlagged = flaggedIndices.has(row.index);
                const isItalic =
                  !row.taxonRank || ITALIC_RANKS.has(row.taxonRank.toLowerCase());

                const statusBadge =
                  row.dropScreen.status === 'VISIBLE'
                    ? {
                        cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
                        label: isCs ? 'V obraze' : 'Visible',
                      }
                    : row.dropScreen.status === 'EDGE'
                    ? {
                        cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
                        label: isCs ? 'U kraje' : 'Edge',
                      }
                    : {
                        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
                        label: isCs ? 'Mimo obraz' : 'Off-screen',
                      };

                return (
                  <div
                    key={row.obsId}
                    ref={isPivot ? pivotRowRef : undefined}
                    onClick={() => toggleFlag(row.index)}
                    className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer transition ${
                      isFlagged
                        ? 'bg-amber-500/10 hover:bg-amber-500/15'
                        : isPivot
                        ? 'bg-emerald-500/10 hover:bg-emerald-500/15'
                        : 'hover:bg-slate-900/90'
                    }`}
                  >
                    {/* Flag checkbox */}
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                        isFlagged
                          ? 'bg-amber-500 border-amber-500 text-slate-950'
                          : 'bg-slate-900 border-slate-700 text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>

                    {/* Number & Pivot badge */}
                    <div className="w-16 shrink-0 flex items-center gap-1 tabular-nums">
                      <span className="font-semibold text-slate-300">#{row.displayNumber}</span>
                      {isPivot && (
                        <span className="px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold uppercase">
                          NOW
                        </span>
                      )}
                    </div>

                    {/* Timing & flight */}
                    <div className="w-28 shrink-0 tabular-nums text-[11px] flex items-center gap-1.5">
                      <span className="text-slate-200 font-medium">{row.t.toFixed(2)}s</span>
                      <span className="text-slate-500 flex items-center gap-0.5">
                        {row.flightInfo && <Plane className="w-2.5 h-2.5 text-cyan-400" />}
                        +{row.dtFromPrev.toFixed(2)}s
                      </span>
                    </div>

                    {/* Distance */}
                    <div className="w-20 shrink-0 tabular-nums text-[11px] text-slate-400 hidden sm:block">
                      {row.distKmFromPrev >= 0.1
                        ? `${row.distKmFromPrev.toFixed(1)}\u00A0km`
                        : '<0,1\u00A0km'}
                    </div>

                    {/* Taxon */}
                    <div className="flex-1 min-w-0 truncate text-slate-200">
                      <span className={isItalic ? 'italic' : ''}>{row.taxonName}</span>
                    </div>

                    {/* Visibility status */}
                    <span
                      title={row.dropScreen.offsetSummary}
                      className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-medium ${statusBadge.cls}`}
                    >
                      {statusBadge.label}
                    </span>

                    {/* Seek to event time */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSeekToTime(row.t);
                        onClose();
                      }}
                      title={isCs ? `Skočit na ${row.t.toFixed(2)}\u00A0s` : `Seek to ${row.t.toFixed(2)}s`}
                      className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400 transition shrink-0 cursor-pointer"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Collapsible raw Markdown preview */}
          <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 transition cursor-pointer"
            >
              <span>{isCs ? 'Náhled vygenerovaného Markdown reportu' : 'Generated Markdown report preview'}</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showPreview ? 'rotate-180' : ''}`}
              />
            </button>
            {showPreview && (
              <pre className="max-h-48 overflow-auto p-3 border-t border-slate-800 text-[11px] leading-relaxed text-slate-300 font-mono whitespace-pre-wrap break-words">
                {reportMarkdown}
              </pre>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-5 py-3.5 border-t border-slate-800 bg-slate-900/95">
          <span className="text-[11px] text-slate-400">
            {isCs
              ? `Vybráno ${flaggedIndices.size}\u00A0bodů · ${analysis.rows.length}\u00A0řádků v\u00A0reportu`
              : `${flaggedIndices.size} flagged · ${analysis.rows.length} rows in report`}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadMd}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isCs ? 'Stáhnout .md' : 'Download .md'}
            </button>
            <button
              type="button"
              onClick={handleCopyReport}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold shadow-md transition cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied
                ? isCs
                  ? 'Zkopírováno'
                  : 'Copied'
                : isCs
                ? 'Zkopírovat report'
                : 'Copy report'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
