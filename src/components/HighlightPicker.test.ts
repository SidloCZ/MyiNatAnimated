import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HighlightPicker,
  buildAllObservationHighlights,
  filterHighlightItems,
  reconcileSelectedHighlightsForPool,
  sortHighlightItems,
  DEFAULT_VISIBLE_BATCH_SIZE,
} from './HighlightPicker';
import { InatObservation, HighlightItem } from '../types/inat';
import { translations } from '../i18n/translations';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

function makeObs(overrides: Partial<InatObservation> & { id: number }): InatObservation {
  return {
    uuid: `uuid-${overrides.id}`,
    observed_on: '2024-06-15',
    created_at: '2024-06-15T12:00:00Z',
    faves_count: 0,
    comments_count: 0,
    identifications_count: 2,
    quality_grade: 'needs_id',
    photos: [{ id: overrides.id * 10, url: `https://example.com/${overrides.id}/square.jpg` }],
    place_guess: 'Prague, Czechia',
    taxon: {
      id: overrides.id + 1000,
      name: 'Formica rufa',
      rank: 'species',
      preferred_common_name: 'Red Wood Ant',
    },
    ...overrides,
  };
}

describe('HighlightPicker', () => {
  it('filters highlights by text query (scientific name, common name, place_guess), photo, and research grade', () => {
    const items: HighlightItem[] = [
      {
        observation: makeObs({
          id: 1,
          quality_grade: 'research',
          place_guess: 'Prokopské údolí, Praha',
          taxon: {
            id: 101,
            name: 'Camponotus ligniperda',
            rank: 'species',
            preferred_common_name: 'Carpenter Ant',
          },
        }),
        score: 10,
      },
      {
        observation: makeObs({
          id: 2,
          quality_grade: 'needs_id',
          photos: [],
          place_guess: 'Brno, South Moravia',
          taxon: {
            id: 102,
            name: 'Formicidae',
            rank: 'family',
            preferred_common_name: 'Ants',
          },
        }),
        score: 5,
      },
      {
        observation: makeObs({
          id: 3,
          quality_grade: 'research',
          place_guess: 'Šumava National Park',
          taxon: {
            id: 103,
            name: 'Lasius niger',
            rank: 'species',
            preferred_common_name: 'Black Garden Ant',
          },
        }),
        score: 8,
      },
    ];

    // Scientific name match
    expect(
      filterHighlightItems(items, { query: 'camponotus', withPhotoOnly: false, researchGradeOnly: false }).map(
        (i) => i.observation.id
      )
    ).toEqual([1]);

    // Common name match
    expect(
      filterHighlightItems(items, { query: 'garden', withPhotoOnly: false, researchGradeOnly: false }).map(
        (i) => i.observation.id
      )
    ).toEqual([3]);

    // Place guess match
    expect(
      filterHighlightItems(items, { query: 'moravia', withPhotoOnly: false, researchGradeOnly: false }).map(
        (i) => i.observation.id
      )
    ).toEqual([2]);

    // With photo filter excludes obs 2
    expect(
      filterHighlightItems(items, { query: '', withPhotoOnly: true, researchGradeOnly: false }).map(
        (i) => i.observation.id
      )
    ).toEqual([1, 3]);

    // Research Grade filter excludes obs 2
    expect(
      filterHighlightItems(items, { query: '', withPhotoOnly: false, researchGradeOnly: true }).map(
        (i) => i.observation.id
      )
    ).toEqual([1, 3]);

    // Combined filters
    expect(
      filterHighlightItems(items, { query: 'praha', withPhotoOnly: true, researchGradeOnly: true }).map(
        (i) => i.observation.id
      )
    ).toEqual([1]);
  });

  it('builds all loaded observation highlights with calculated scores and sorts deterministically', () => {
    const observations = [
      makeObs({ id: 1, faves_count: 1, comments_count: 0, quality_grade: 'needs_id' }), // score = 3
      makeObs({ id: 2, faves_count: 4, comments_count: 2, quality_grade: 'research' }), // score = 12 + 4 + 2 = 18
      makeObs({ id: 3, faves_count: 2, comments_count: 5, quality_grade: 'casual' }), // score = 6 + 10 = 16
    ];

    const allHighlights = buildAllObservationHighlights(observations);
    expect(allHighlights).toHaveLength(3);
    expect(allHighlights.find((h) => h.observation.id === 2)?.score).toBe(18);

    const byFaves = sortHighlightItems(allHighlights, 'faves').map((h) => h.observation.id);
    expect(byFaves).toEqual([2, 3, 1]);

    const byComments = sortHighlightItems(allHighlights, 'comments').map((h) => h.observation.id);
    expect(byComments).toEqual([3, 2, 1]);
  });

  it('renders Recommended vs All loaded mode, 60-item Show More batching, Select All, and Load More button cleanly', () => {
    const observations = Array.from({ length: DEFAULT_VISIBLE_BATCH_SIZE + 15 }, (_, idx) =>
      makeObs({
        id: idx + 1,
        faves_count: 100 - idx,
        taxon: {
          id: idx + 100,
          name: idx === 0 ? 'Formicidae' : 'Formica rufa',
          rank: idx === 0 ? 'family' : 'species',
        },
      })
    );
    const suggested = buildAllObservationHighlights(observations.slice(0, 5));

    const commonProps = {
      observations,
      suggestedHighlights: suggested,
      selectedIds: new Set([1, 2]),
      recommendedCount: 4,
      sequenceType: 'observed' as const,
      onSequenceTypeChange: vi.fn(),
      filterObscured: true,
      onFilterObscuredChange: vi.fn(),
      obscuredCount: 0,
      filterIsolated: false,
      onFilterIsolatedChange: vi.fn(),
      isolatedCount: 0,
      onToggleHighlight: vi.fn(),
      onSelectBatch: vi.fn(),
      onClearSelection: vi.fn(),
      onProceed: vi.fn(),
      onBack: vi.fn(),
      hasMoreObservations: true,
      isLoadingMore: false,
      onLoadMore: vi.fn(async () => {}),
    };

    // Recommended mode (default)
    const recHtml = renderToStaticMarkup(React.createElement(HighlightPicker, { ...commonProps, locale: 'en' }));
    expect(recHtml).toContain(translations.en.selectAllFilteredBtn);
    expect(recHtml).toContain(translations.en.selectAllBtn);
    expect(recHtml).toContain(translations.en.deselectAllBtn);
    expect(recHtml).toContain(translations.en.loadMoreBtn);
    expect(recHtml).toContain(`${translations.en.modeRecommended} (5)`);
    expect(recHtml).toContain(`${translations.en.modeAllLoaded} (${observations.length})`);
    expect(recHtml).not.toContain('Show more (15)');

    // All-loaded mode renders first 60 and shows "Show more (15)"
    const allHtml = renderToStaticMarkup(
      React.createElement(HighlightPicker, { ...commonProps, locale: 'en', initialShowAll: true })
    );
    expect(allHtml).toContain(translations.en.showMoreItemsBtn(15));
    expect(allHtml).toContain('observations/60');
    expect(allHtml).not.toContain('observations/61');
  });

  it('enforces biological nomenclature (italic species, upright family, no CSS capitalize), zero emoji, and readable >=12px text', () => {
    const observations = [
      makeObs({
        id: 10,
        faves_count: 5,
        taxon: { id: 1001, name: 'Camponotus ligniperda', rank: 'species' },
      }),
      makeObs({
        id: 20,
        faves_count: 3,
        taxon: { id: 1002, name: 'Formicidae', rank: 'family' },
      }),
    ];
    const suggested = buildAllObservationHighlights(observations);

    for (const locale of ['en', 'cs'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(HighlightPicker, {
          observations,
          suggestedHighlights: suggested,
          selectedIds: new Set([10]),
          sequenceType: 'observed',
          onSequenceTypeChange: vi.fn(),
          filterObscured: true,
          onFilterObscuredChange: vi.fn(),
          obscuredCount: 1,
          filterIsolated: false,
          onFilterIsolatedChange: vi.fn(),
          isolatedCount: 0,
          onToggleHighlight: vi.fn(),
          onProceed: vi.fn(),
          onBack: vi.fn(),
          locale,
        })
      );

      expect(EMOJI_REGEX.test(html)).toBe(false);
      expect(/\bcapitalize\b/i.test(html)).toBe(false);
      expect(/text-transform:\s*capitalize/i.test(html)).toBe(false);
      expect(html).not.toContain('text-[10px]');
      expect(html).not.toContain('text-[11px]');

      // Species link is italicized; family link is upright (not italicized)
      expect(html).toMatch(/class="[^"]*\bitalic\b[^"]*"[^>]*>Camponotus ligniperda<\/a>/);
      expect(html).not.toMatch(/class="[^"]*\bitalic\b[^"]*"[^>]*>Formicidae<\/a>/);
      expect(html).toContain('>Formicidae</a>');
    }
  });

  it('keeps deselected highlights empty when reconciling pool on filter toggle', () => {
    const fullPool = [makeObs({ id: 1 }), makeObs({ id: 2 }), makeObs({ id: 3 })];
    const filteredPool = [makeObs({ id: 1 }), makeObs({ id: 3 })];

    // User cleared selection -> toggling a filter must keep it empty instead of re-selecting defaults
    expect(Array.from(reconcileSelectedHighlightsForPool(new Set(), fullPool))).toEqual([]);
    expect(Array.from(reconcileSelectedHighlightsForPool(new Set(), filteredPool))).toEqual([]);

    // User selected only obs #2 -> filtering it out prunes #2 and leaves selection empty
    expect(Array.from(reconcileSelectedHighlightsForPool(new Set([2]), filteredPool))).toEqual([]);

    // User selected #1 and #2 -> filtering preserves #1 and prunes #2
    expect(Array.from(reconcileSelectedHighlightsForPool(new Set([1, 2]), filteredPool))).toEqual([1]);
  });
});
