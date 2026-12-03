import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DateRangeCalendar,
  getLocalTodayIso,
  isDateWithinBounds,
  resolveSingleClickRange,
} from './DateRangeCalendar';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

describe('DateRangeCalendar', () => {
  it('validates date bounds cleanly via isDateWithinBounds', () => {
    expect(isDateWithinBounds('2024-06-15', '2024-06-05', '2024-06-20')).toBe(true);
    expect(isDateWithinBounds('2024-06-05', '2024-06-05', '2024-06-20')).toBe(true);
    expect(isDateWithinBounds('2024-06-20', '2024-06-05', '2024-06-20')).toBe(true);
    expect(isDateWithinBounds('2024-06-04', '2024-06-05', '2024-06-20')).toBe(false);
    expect(isDateWithinBounds('2024-06-21', '2024-06-05', '2024-06-20')).toBe(false);
    expect(isDateWithinBounds('2024-06-21')).toBe(true);
  });

  it('resolves single-day selection and expands to range on second day click', () => {
    // Initial click selects [d, d]
    expect(resolveSingleClickRange('2024-06-10', '', '')).toEqual(['2024-06-10', '2024-06-10']);
    // When range already spans multiple days, clicking a day resets to [d, d]
    expect(resolveSingleClickRange('2024-06-12', '2024-06-05', '2024-06-15')).toEqual([
      '2024-06-12',
      '2024-06-12',
    ]);
    // Clicking a second day while dateFrom === dateTo expands to [min, max]
    expect(resolveSingleClickRange('2024-06-18', '2024-06-10', '2024-06-10')).toEqual([
      '2024-06-10',
      '2024-06-18',
    ]);
    expect(resolveSingleClickRange('2024-06-03', '2024-06-10', '2024-06-10')).toEqual([
      '2024-06-03',
      '2024-06-10',
    ]);
    // Clicking the same single day keeps [d, d]
    expect(resolveSingleClickRange('2024-06-10', '2024-06-10', '2024-06-10')).toEqual([
      '2024-06-10',
      '2024-06-10',
    ]);
  });

  it('renders disabled out-of-bounds days, emerald dots for availableDates, count tooltips, and reset button', () => {
    const html = renderToStaticMarkup(
      React.createElement(DateRangeCalendar, {
        dateFrom: '2024-06-10',
        dateTo: '2024-06-15',
        activeField: 'from',
        minDate: '2024-06-05',
        maxDate: '2024-06-20',
        availableDates: new Set(['2024-06-10', '2024-06-12']),
        observationCountsByDate: new Map([
          ['2024-06-10', 4],
          ['2024-06-12', 9],
        ]),
        singleClickSelectsDay: true,
        onSelectDate: vi.fn(),
        onSelectRange: vi.fn(),
        onClear: vi.fn(),
        onClose: vi.fn(),
        onResetRange: vi.fn(),
        resetLabel: 'Full range',
        locale: 'en',
      })
    );

    // Out-of-bounds date 2024-06-04 has disabled attribute and muted cursor-not-allowed styling
    expect(html).toContain('data-date="2024-06-04"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('text-slate-700 cursor-not-allowed');

    // Available dates show emerald dot and count title
    expect(html).toContain('w-1 h-1 rounded-full bg-emerald-400');
    expect(html).toContain('title="10 Jun 2024: 4"');
    expect(html).toContain('title="12 Jun 2024: 9"');

    // Reset button label rendered
    expect(html).toContain('Full range');
    expect(html).toContain('bg-slate-900 border');
    expect(html).not.toContain('bg-slate-900/98');
    expect(html).not.toContain('backdrop-blur-xl');
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });

  it('supports backward-compatible SearchForm props without dataset constraints', () => {
    const html = renderToStaticMarkup(
      React.createElement(DateRangeCalendar, {
        dateFrom: '',
        dateTo: '',
        activeField: 'from',
        onSelectDate: vi.fn(),
        onSelectRange: vi.fn(),
        onClear: vi.fn(),
        onClose: vi.fn(),
        locale: 'cs',
      })
    );

    expect(html).toContain('Dnes');
    expect(html).toContain('Hotovo');
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });

  it('formats local today date without UTC day shift near midnight', () => {
    const localAfterMidnight = new Date(2026, 5, 1, 0, 30, 0);
    expect(getLocalTodayIso(localAfterMidnight)).toBe('2026-06-01');
  });
});
