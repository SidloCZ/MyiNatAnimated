import { describe, it, expect } from 'vitest';
import { renderDopamineFrame } from './dopamineCanvas';
import { TimelineData } from '../types/timeline';

interface RecordedTextDraw {
  text: string;
  font: string;
}

function createMockContext() {
  const textDraws: RecordedTextDraw[] = [];
  let currentFont = '12px sans-serif';

  const ctx = {
    save: () => {},
    restore: () => {},
    clearRect: () => {},
    fillRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    clip: () => {},
    drawImage: () => {},
    measureText: (text: string) => ({ width: text.length * 7 }),
    fillText: (text: string) => {
      textDraws.push({ text, font: currentFont });
    },
    get font() {
      return currentFont;
    },
    set font(value: string) {
      currentFont = value;
    },
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;

  return { ctx, textDraws };
}

function createHighlightTimeline(options: {
  cardDurationSeconds?: number;
  taxonName?: string;
  taxonRank?: string;
  preferredCommonName?: string;
  observedOn?: string;
}): TimelineData {
  return {
    duration: 10,
    realStartDate: '2026-06-30',
    realEndDate: '2026-06-30',
    events: [
      {
        id: 1,
        t: 1.0,
        coordinates: [14.4, 50.08],
        iconicTaxon: 'Insecta',
        color: '#ef4444',
        favesCount: 0,
        commentsCount: 0,
        isHighlight: true,
        cumObsCount: 1,
        cumSpeciesCount: 1,
        dateStr: options.observedOn ?? '2026-06-30',
        observation: {
          id: 1,
          uuid: 'uuid-1',
          observed_on: options.observedOn ?? '2026-06-30',
          created_at: '2026-06-30T12:00:00Z',
          geojson: { type: 'Point', coordinates: [14.4, 50.08] },
          faves_count: 0,
          comments_count: 0,
          identifications_count: 1,
          quality_grade: 'research',
          photos: [],
          taxon: options.taxonName
            ? {
                id: 100,
                name: options.taxonName,
                rank: options.taxonRank ?? 'species',
                iconic_taxon_name: 'Insecta',
                preferred_common_name: options.preferredCommonName,
              }
            : undefined,
        },
      },
    ],
    cameraKeyframes: [
      {
        t: 0,
        center: [14.4, 50.08],
        zoom: 14,
        pitch: 20,
        bearing: 0,
      },
    ],
    soundCues: [],
    cardDurationSeconds: options.cardDurationSeconds,
    stats: {
      totalObservations: 1,
      totalSpecies: 1,
      totalPhotos: 0,
      totalFaves: 0,
      totalComments: 0,
    },
  };
}

describe('renderDopamineFrame highlight card', () => {
  it('respects timeline.cardDurationSeconds when showing and hiding the highlight card', () => {
    const longTimeline = createHighlightTimeline({
      cardDurationSeconds: 5.0,
      taxonName: 'Camponotus ligniperda',
      taxonRank: 'species',
      preferredCommonName: 'mravenec dřevokaz',
    });

    const longMock = createMockContext();
    renderDopamineFrame({
      ctx: longMock.ctx,
      width: 1280,
      height: 720,
      timeline: longTimeline,
      t: 4.5, // ev.t + 3.5s (would be hidden under hardcoded 2.0s)
      project: () => ({ x: 640, y: 360 }),
      locale: 'cs',
    });
    expect(longMock.textDraws.some((d) => d.text === 'Camponotus ligniperda')).toBe(true);

    const shortTimeline = createHighlightTimeline({
      cardDurationSeconds: 0.8,
      taxonName: 'Camponotus ligniperda',
      taxonRank: 'species',
      preferredCommonName: 'mravenec dřevokaz',
    });

    const shortMock = createMockContext();
    renderDopamineFrame({
      ctx: shortMock.ctx,
      width: 1280,
      height: 720,
      timeline: shortTimeline,
      t: 2.2, // ev.t + 1.2s (exceeds 0.8s duration)
      project: () => ({ x: 640, y: 360 }),
      locale: 'cs',
    });
    expect(shortMock.textDraws.some((d) => d.text === 'Camponotus ligniperda')).toBe(false);
  });

  it('italicizes species/genus names but renders higher taxa (tribe) in regular style', () => {
    const speciesTl = createHighlightTimeline({
      taxonName: 'Camponotus ligniperda',
      taxonRank: 'species',
      preferredCommonName: 'Brown-black Carpenter Ant',
    });
    const speciesMock = createMockContext();
    renderDopamineFrame({
      ctx: speciesMock.ctx,
      width: 1280,
      height: 720,
      timeline: speciesTl,
      t: 1.5,
      project: () => ({ x: 640, y: 360 }),
      locale: 'en',
    });
    const speciesDraw = speciesMock.textDraws.find((d) => d.text === 'Camponotus ligniperda');
    expect(speciesDraw).toBeDefined();
    expect(speciesDraw?.font.startsWith('italic ')).toBe(true);

    const tribeTl = createHighlightTimeline({
      taxonName: 'Myrmeleontini',
      taxonRank: 'tribe',
      preferredCommonName: 'Pit-trapping Antlions',
    });
    const tribeMock = createMockContext();
    renderDopamineFrame({
      ctx: tribeMock.ctx,
      width: 1280,
      height: 720,
      timeline: tribeTl,
      t: 1.5,
      project: () => ({ x: 640, y: 360 }),
      locale: 'en',
    });
    const tribeDraw = tribeMock.textDraws.find((d) => d.text === 'Myrmeleontini');
    expect(tribeDraw).toBeDefined();
    expect(tribeDraw?.font.startsWith('italic ')).toBe(false);
  });

  it('uses the supplied locale for card date formatting and fallback title', () => {
    const tl = createHighlightTimeline({
      observedOn: '2026-06-30',
    });

    const csMock = createMockContext();
    renderDopamineFrame({
      ctx: csMock.ctx,
      width: 1280,
      height: 720,
      timeline: tl,
      t: 1.5,
      project: () => ({ x: 640, y: 360 }),
      locale: 'cs',
    });
    expect(csMock.textDraws.some((d) => d.text === 'Pozorování')).toBe(true);
    expect(csMock.textDraws.some((d) => d.text === '30.\u00A06.\u00A02026')).toBe(true);

    const enMock = createMockContext();
    renderDopamineFrame({
      ctx: enMock.ctx,
      width: 1280,
      height: 720,
      timeline: tl,
      t: 1.5,
      project: () => ({ x: 640, y: 360 }),
      locale: 'en',
    });
    expect(enMock.textDraws.some((d) => d.text === 'Observation')).toBe(true);
    expect(enMock.textDraws.some((d) => d.text === '30 Jun 2026')).toBe(true);
  });
});
