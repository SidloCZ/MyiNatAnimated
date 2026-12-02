import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ObservationDetailCard } from './ObservationDetailCard';
import { ObsEvent } from '../types/timeline';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

function makeObsEvent(overrides: {
  rank?: string;
  taxonName?: string;
  commonName?: string;
  photoUrl?: string;
}): ObsEvent {
  return {
    id: 987654,
    t: 4.5,
    coordinates: [14.42, 50.08],
    iconicTaxon: 'Insecta',
    color: '#ff7f00',
    favesCount: 12,
    commentsCount: 3,
    isHighlight: true,
    dateStr: '2024-05-15',
    observation: {
      id: 987654,
      uuid: 'obs-uuid-987654',
      observed_on: '2024-05-15',
      created_at: '2024-05-15T10:00:00Z',
      quality_grade: 'research',
      faves_count: 12,
      comments_count: 3,
      identifications_count: 2,
      place_guess: 'Prague, Czechia',
      photos: overrides.photoUrl
        ? [{ id: 1, url: overrides.photoUrl }]
        : [],
      taxon: {
        id: 555,
        name: overrides.taxonName ?? 'Camponotus ligniperda',
        rank: overrides.rank ?? 'species',
        preferred_common_name: overrides.commonName ?? 'Carpenter ant',
        iconic_taxon_name: 'Insecta',
      },
    },
  };
}

describe('ObservationDetailCard', () => {
  it('renders italicized species binomial without CSS capitalize, photo, ArrowUpRight link, and zero emojis', () => {
    const html = renderToStaticMarkup(
      React.createElement(ObservationDetailCard, {
        event: makeObsEvent({
          rank: 'species',
          taxonName: 'Camponotus ligniperda',
          photoUrl: 'https://static.inaturalist.org/photos/1/square.jpg',
        }),
        onClose: vi.fn(),
        locale: 'en',
      })
    );

    expect(html).toContain('Carpenter ant');
    expect(html).toContain('Camponotus ligniperda');
    expect(html).toContain('italic');
    expect(html).not.toContain('capitalize');
    expect(html).toContain('https://static.inaturalist.org/photos/1/medium.jpg');
    expect(html).toContain('https://www.inaturalist.org/observations/987654');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('15 May 2024');
    expect(html).toContain('Prague, Czechia');
    expect(html).toContain('12');
    expect(html).toContain('3');
    expect(html).not.toContain('text-[10px]');
    expect(html).not.toContain('text-[11px]');
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });

  it('does not italicize higher taxon ranks (e.g. family) and shows taxon fallback icon when photo is missing', () => {
    const html = renderToStaticMarkup(
      React.createElement(ObservationDetailCard, {
        event: makeObsEvent({
          rank: 'family',
          taxonName: 'Formicidae',
          commonName: 'Ants',
        }),
        onClose: vi.fn(),
        locale: 'cs',
      })
    );

    expect(html).toContain('Formicidae');
    // Taxon name container must not have italic class for family rank
    expect(html).not.toContain('text-slate-300 truncate italic');
    expect(html).not.toContain('capitalize');
    expect(html).toContain('Bez fotografie');
    expect(html).toContain('15.\u00A05.\u00A02024');
    expect(html).toContain('Otevřít na iNaturalistu');
    expect(EMOJI_REGEX.test(html)).toBe(false);
  });
});
