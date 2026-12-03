import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SplitPhotoPanel } from './SplitPhotoPanel';
import { ExportDialog } from './ExportDialog';
import { ObsEvent } from '../types/timeline';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

function makeEvent(options: {
  photoUrl?: string;
  rank?: string;
  taxonName?: string;
  commonName?: string;
}): ObsEvent {
  return {
    id: 424242,
    t: 2.0,
    coordinates: [16.6, 49.2],
    iconicTaxon: 'Aves',
    color: '#1e88e5',
    favesCount: 7,
    commentsCount: 2,
    isHighlight: true,
    dateStr: '2024-07-04',
    observation: {
      id: 424242,
      uuid: 'uuid-424242',
      observed_on: '2024-07-04',
      created_at: '2024-07-04T15:00:00Z',
      quality_grade: 'research',
      faves_count: 7,
      comments_count: 2,
      identifications_count: 1,
      place_guess: 'Brno, Czechia',
      photos: options.photoUrl ? [{ id: 10, url: options.photoUrl }] : [],
      taxon: {
        id: 99,
        name: options.taxonName ?? 'Lasius niger',
        rank: options.rank ?? 'species',
        preferred_common_name: options.commonName ?? 'Black garden ant',
        iconic_taxon_name: 'Insecta',
      },
    },
  };
}

describe('SplitPhotoPanel', () => {
  it('renders MyiNatAnimated intro card before first highlight/photo with logo, dataset summary, and SidloCZ credit', () => {
    const introHtmlEn = renderToStaticMarkup(
      React.createElement(SplitPhotoPanel, {
        event: null,
        photoScope: 'highlights',
        locale: 'en',
        introInfo: {
          username: 'antsczech',
          taxonName: 'Formica rufa',
          taxonRank: 'species',
          placeName: 'Czechia',
          startDate: '2024-06-01',
          endDate: '2024-07-01',
          totalObservations: 120,
          totalSpecies: 34,
          totalHighlights: 6,
        },
      })
    );
    expect(introHtmlEn).toContain('<svg');
    expect(introHtmlEn).toContain('MyiNatAnimated');
    expect(introHtmlEn).toContain('Animated map stories from iNaturalist observations');
    expect(introHtmlEn).toContain('@antsczech');
    expect(introHtmlEn).toContain('Formica rufa');
    expect(introHtmlEn).toContain('italic');
    expect(introHtmlEn).not.toContain('capitalize');
    expect(introHtmlEn).toContain('Created by SidloCZ');
    expect(introHtmlEn).toContain('sidlocz.github.io/MyiNatAnimated');
    expect(introHtmlEn).toContain('justify-between gap-x-3');
    expect(introHtmlEn).not.toContain('Waiting for first highlight');
    expect(EMOJI_REGEX.test(introHtmlEn)).toBe(false);

    const introHtmlCs = renderToStaticMarkup(
      React.createElement(SplitPhotoPanel, {
        event: null,
        photoScope: 'all',
        locale: 'cs',
        introInfo: {
          datasetLabel: 'Formicidae · Czechia',
          taxonName: 'Formicidae',
          taxonRank: 'family',
          totalObservations: 45,
          totalSpecies: 12,
        },
      })
    );
    expect(introHtmlCs).toContain('MyiNatAnimated');
    expect(introHtmlCs).toContain('Vytvořil SidloCZ');
    expect(introHtmlCs).toContain('sidlocz.github.io/MyiNatAnimated');
    expect(introHtmlCs).not.toContain('Pozorování bez fotografie');
    expect(EMOJI_REGEX.test(introHtmlCs)).toBe(false);
  });

  it('renders requested photoQuality URL variants (small, medium, large, original)', () => {
    const baseUrl = 'https://inaturalist-open-data.s3.amazonaws.com/photos/777/square.jpg';
    const event = makeEvent({ photoUrl: baseUrl });

    for (const quality of ['small', 'medium', 'large', 'original'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(SplitPhotoPanel, {
          event,
          photoScope: 'highlights',
          photoQuality: quality,
          locale: 'en',
        })
      );
      expect(html).toContain(
        `https://inaturalist-open-data.s3.amazonaws.com/photos/777/${quality}.jpg`
      );
      expect(html).toContain('https://www.inaturalist.org/observations/424242');
      expect(html).not.toContain('capitalize');
      expect(EMOJI_REGEX.test(html)).toBe(false);
    }
  });

  it('respects binomial italicization without CSS capitalize and handles missing photo gracefully', () => {
    const speciesHtml = renderToStaticMarkup(
      React.createElement(SplitPhotoPanel, {
        event: makeEvent({ rank: 'species', taxonName: 'Lasius niger' }),
        photoScope: 'all',
        locale: 'en',
      })
    );
    expect(speciesHtml).toContain('Lasius niger');
    expect(speciesHtml).toContain('italic');
    expect(speciesHtml).not.toContain('capitalize');
    expect(speciesHtml).toContain('Observation without photo');

    const tribeHtml = renderToStaticMarkup(
      React.createElement(SplitPhotoPanel, {
        event: makeEvent({
          rank: 'tribe',
          taxonName: 'Camponotini',
          commonName: 'Carpenter ants',
        }),
        photoScope: 'all',
        locale: 'en',
      })
    );
    expect(tribeHtml).toContain('Camponotini');
    expect(tribeHtml).not.toContain('text-slate-300 truncate italic');
    expect(tribeHtml).not.toContain('capitalize');
    expect(EMOJI_REGEX.test(tribeHtml)).toBe(false);
  });
});

describe('ExportDialog', () => {
  it('renders layout mode selector and split-screen photo scope & quality controls when split is active', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExportDialog, {
        isOpen: true,
        onClose: vi.fn(),
        onStartExport: vi.fn(async () => {}),
        onResetExport: vi.fn(),
        exportProgress: null,
        downloadUrl: null,
        downloadFilename: '',
        layoutMode: 'split',
        splitPhotoScope: 'all',
        splitPhotoQuality: 'large',
        locale: 'en',
      })
    );

    expect(html).toContain('Overlay card');
    expect(html).toContain('Split-screen');
    expect(html).toContain('Panel photos');
    expect(html).toContain('All observations');
    expect(html).toContain('Photo quality');
    expect(html).toContain('Large');
    expect(html).toContain('Original');
    expect(html).toContain('text-xs text-slate-400">With audio, 30 FPS');
    expect(html).toContain('text-xs text-slate-400 truncate">OpenFreeMap');
    expect(html).not.toContain('text-[11px]');
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });
});
