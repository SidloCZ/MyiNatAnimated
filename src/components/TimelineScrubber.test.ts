import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  TimelineScrubber,
  clampTrimRatios,
  nudgeTrimHandle,
  applyTrimKeyEvent,
} from './TimelineScrubber';
import { TimingControlsPopover } from './TimingControlsPopover';
import { TimelinePacingSettings } from '../types/timeline';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

describe('TimelineScrubber', () => {
  it('renders standard playback slider without trim handles when isTrimMode is false', () => {
    const html = renderToStaticMarkup(
      React.createElement(TimelineScrubber, {
        currentTime: 5,
        duration: 20,
        onSeek: vi.fn(),
        ariaLabel: 'Playback timeline',
      })
    );

    expect(html).toContain('role="slider"');
    expect(html).toContain('aria-valuenow="5"');
    expect(html).toContain('aria-valuemax="20"');
    expect(html).not.toContain('group-hover:h-2');
    expect(html).not.toContain('transition-[height]');
    expect(html).toContain('h-6 flex items-center');
    expect(html).not.toContain('data-trim-handle');
    expect(html).not.toContain('data-trim-excluded');
  });

  it('maps fill and thumb inside trimmed interval without hover tooltip blur', () => {
    const html = renderToStaticMarkup(
      React.createElement(TimelineScrubber, {
        currentTime: 10,
        duration: 20,
        onSeek: vi.fn(),
        isTrimMode: true,
        trimStartRatio: 0.25,
        trimEndRatio: 0.75,
        onTrimChange: vi.fn(),
      })
    );
    // At currentTime=10/20 (0.5) inside [25%, 75%], fill starts at 25%, width=25%, thumb at 50%
    expect(html).toContain('left:25%;width:25%');
    expect(html).toContain('left:50%');
    expect(html).not.toContain('backdrop-blur-sm');
  });

  it('renders shaded excluded regions and accessible trim handles when isTrimMode is true', () => {
    const html = renderToStaticMarkup(
      React.createElement(TimelineScrubber, {
        currentTime: 10,
        duration: 20,
        onSeek: vi.fn(),
        isTrimMode: true,
        trimStartRatio: 0.2,
        trimEndRatio: 0.8,
        trimStartLabel: 'Start 2024-05-01',
        trimEndLabel: 'End 2024-05-20',
        onTrimChange: vi.fn(),
      })
    );

    expect(html).toContain('data-trim-excluded="start"');
    expect(html).toContain('data-trim-excluded="end"');
    expect(html).toContain('data-trim-handle="start"');
    expect(html).toContain('data-trim-handle="end"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('aria-valuenow="20"');
    expect(html).toContain('aria-valuenow="80"');
    expect(html).toContain('aria-label="Start 2024-05-01"');
    expect(html).toContain('aria-label="End 2024-05-20"');
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });

  it('enforces startRatio < endRatio when clamping and nudging handles', () => {
    const crossed = clampTrimRatios(0.8, 0.2);
    expect(crossed.startRatio).toBeLessThan(crossed.endRatio);

    const nudgedStart = nudgeTrimHandle('start', 0.4, 0.6, 0.01);
    expect(nudgedStart.startRatio).toBeCloseTo(0.41, 5);
    expect(nudgedStart.endRatio).toBe(0.6);

    const nudgedPastEnd = nudgeTrimHandle('start', 0.58, 0.6, 0.1);
    expect(nudgedPastEnd.startRatio).toBeLessThan(nudgedPastEnd.endRatio);

    const nudgedPastStart = nudgeTrimHandle('end', 0.4, 0.42, -0.1);
    expect(nudgedPastStart.startRatio).toBeLessThan(nudgedPastStart.endRatio);
  });

  it('isolates keyboard events on trim handles with stopPropagation and 1% step', () => {
    const onTrimChange = vi.fn();
    const stopPropagation = vi.fn();
    const preventDefault = vi.fn();

    const changed = applyTrimKeyEvent(
      'start',
      { key: 'ArrowRight', shiftKey: false, stopPropagation, preventDefault },
      0.2,
      0.8,
      onTrimChange
    );

    expect(changed).toBe(true);
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onTrimChange).toHaveBeenCalledWith(0.21, 0.8);

    const stopPropEnd = vi.fn();
    const preventDefEnd = vi.fn();
    applyTrimKeyEvent(
      'end',
      { key: 'ArrowLeft', shiftKey: false, stopPropagation: stopPropEnd, preventDefault: preventDefEnd },
      0.2,
      0.8,
      onTrimChange
    );
    expect(stopPropEnd).toHaveBeenCalledTimes(1);
    expect(onTrimChange).toHaveBeenCalledWith(0.2, 0.79);
  });
});

describe('TimingControlsPopover (Settings)', () => {
  const basePacing: TimelinePacingSettings = {
    isAuto: true,
    pointsPerSecond: 6,
    flightSpeedMultiplier: 1,
    cardDurationSeconds: 2,
    sequenceBaseZoom: 14.1,
    sequenceZoomRate: 0.12,
    sequenceMaxSpanKm: 2.5,
    combineOverlappingPoints: false,
  };

  it('renders Settings / Nastavení button, Overlap Grouping switch, Sound Sets, and >= text-xs', () => {
    const htmlEn = renderToStaticMarkup(
      React.createElement(TimingControlsPopover, {
        value: { ...basePacing, combineOverlappingPoints: true },
        autoPreset: basePacing,
        totalDuration: 32.5,
        onChange: vi.fn(),
        soundSet: 'taxon',
        onSoundSetChange: vi.fn(),
        locale: 'en',
        defaultOpen: true,
      })
    );

    expect(htmlEn).toContain('Settings');
    expect(htmlEn).toContain('Flight zoom');
    expect(htmlEn).toContain('min="-4"');
    expect(htmlEn).toContain('max="3"');
    expect(htmlEn).toContain('border-dotted');
    expect(htmlEn).toContain('role="switch"');
    expect(htmlEn).toContain('aria-checked="true"');
    expect(htmlEn).toContain('Combine overlapping points');
    expect(htmlEn).toContain('Classic');
    expect(htmlEn).toContain('Taxon ensemble');
    expect(htmlEn).toContain('Forest zen');
    expect(htmlEn).not.toContain('text-[10px]');
    expect(htmlEn).not.toContain('text-[11px]');
    expect(htmlEn).not.toContain('Map display');
    expect(EMOJI_REGEX.test(htmlEn)).toBe(false);

    const htmlCs = renderToStaticMarkup(
      React.createElement(TimingControlsPopover, {
        value: basePacing,
        autoPreset: basePacing,
        totalDuration: 32.5,
        onChange: vi.fn(),
        soundSet: 'classic',
        locale: 'cs',
        defaultOpen: true,
      })
    );

    expect(htmlCs).toContain('Nastavení');
    expect(htmlCs).toContain('Zoom při přeletu');
    expect(htmlCs).toContain('aria-checked="false"');
    expect(htmlCs).toContain('Klasická');
    expect(htmlCs).toContain('Hlasy taxonů');
    expect(htmlCs).toContain('Lesní ticho');
    expect(EMOJI_REGEX.test(htmlCs)).toBe(false);
  });
});
