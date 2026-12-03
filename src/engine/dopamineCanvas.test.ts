import { describe, it, expect } from 'vitest';
import {
  renderDopamineFrame,
  computeSplitLayout,
  drawSplitPanel,
} from './dopamineCanvas';
import { TimelineData, ObsEvent } from '../types/timeline';

interface RecordedTextDraw {
  text: string;
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
}

function createMockContext() {
  const textDraws: RecordedTextDraw[] = [];
  const arcs: { x: number; y: number; r: number }[] = [];
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  const images: unknown[] = [];
  let currentFont = '12px sans-serif';
  let currentFillStyle: string | CanvasGradient | CanvasPattern = '#000000';

  const ctx = {
    save: () => {},
    restore: () => {},
    clearRect: () => {},
    fillRect: (x: number, y: number, w: number, h: number) => {
      rects.push({ x, y, w, h });
    },
    rect: (x: number, y: number, w: number, h: number) => {
      rects.push({ x, y, w, h });
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    arc: (x: number, y: number, r: number) => {
      arcs.push({ x, y, r });
    },
    fill: () => {},
    stroke: () => {},
    clip: () => {},
    drawImage: (img: unknown) => {
      images.push(img);
    },
    measureText: (text: string) => ({ width: text.length * 7 }),
    fillText: (text: string) => {
      textDraws.push({ text, font: currentFont, fillStyle: currentFillStyle });
    },
    get font() {
      return currentFont;
    },
    set font(value: string) {
      currentFont = value;
    },
    get fillStyle() {
      return currentFillStyle;
    },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) {
      currentFillStyle = value;
    },
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;

  return { ctx, textDraws, arcs, rects, images };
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

  it('suppresses floating highlight card when hideHighlightCard is true and upgrades readability contrast', () => {
    const tl = createHighlightTimeline({
      taxonName: 'Camponotus ligniperda',
      taxonRank: 'species',
      preferredCommonName: 'Carpenter Ant',
      observedOn: '2026-06-30',
    });

    const visibleMock = createMockContext();
    renderDopamineFrame({
      ctx: visibleMock.ctx,
      width: 1280,
      height: 720,
      timeline: tl,
      t: 1.5,
      project: () => ({ x: 640, y: 360 }),
      locale: 'en',
      isExport: true,
    });
    const sciDraw = visibleMock.textDraws.find((d) => d.text === 'Camponotus ligniperda');
    expect(sciDraw?.fillStyle).toBe('#cbd5e1');
    const hudLabel = visibleMock.textDraws.find((d) => d.text === 'Observations:');
    expect(hudLabel?.fillStyle).toBe('#cbd5e1');
    expect(hudLabel?.font.includes('px')).toBe(true);

    const hiddenMock = createMockContext();
    renderDopamineFrame({
      ctx: hiddenMock.ctx,
      width: 1280,
      height: 720,
      timeline: tl,
      t: 1.5,
      project: () => ({ x: 640, y: 360 }),
      locale: 'en',
      isExport: true,
      hideHighlightCard: true,
      hideExportHud: true,
    });
    expect(hiddenMock.textDraws.some((d) => d.text === 'Camponotus ligniperda')).toBe(false);
    expect(hiddenMock.textDraws.some((d) => d.text === 'Observations:')).toBe(false);
  });

  it('draws count pill and radius boost for combined overlapping points', () => {
    const tl = createHighlightTimeline({});
    tl.events[0].isHighlight = false;
    tl.events[0].combinedCount = 4;

    const singleTl = createHighlightTimeline({});
    singleTl.events[0].isHighlight = false;

    const combinedMock = createMockContext();
    renderDopamineFrame({
      ctx: combinedMock.ctx,
      width: 1280,
      height: 720,
      timeline: tl,
      t: 2.0,
      project: () => ({ x: 500, y: 300 }),
    });

    const singleMock = createMockContext();
    renderDopamineFrame({
      ctx: singleMock.ctx,
      width: 1280,
      height: 720,
      timeline: singleTl,
      t: 2.0,
      project: () => ({ x: 500, y: 300 }),
    });

    expect(combinedMock.textDraws.some((d) => d.text === '\u00D74')).toBe(true);
    expect(combinedMock.arcs[0].r).toBeGreaterThan(singleMock.arcs[0].r);
  });
});

describe('split-screen canvas layout & drawSplitPanel', () => {
  it('computes horizontal split for 16:9 and 1:1 and vertical split for 9:16', () => {
    const g169 = computeSplitLayout(1280, 720, '16:9');
    expect(g169.direction).toBe('horizontal');
    expect(g169.photoRect).toEqual({ x: 0, y: 0, w: Math.round(1280 * 0.42), h: 720 });
    expect(g169.mapRect.x).toBe(g169.photoRect.w);
    expect(g169.photoRect.w + g169.mapRect.w).toBe(1280);

    const g11 = computeSplitLayout(720, 720, '1:1');
    expect(g11.direction).toBe('horizontal');
    expect(g11.photoRect).toEqual({ x: 0, y: 0, w: Math.round(720 * 0.45), h: 720 });
    expect(g11.photoRect.w + g11.mapRect.w).toBe(720);

    const g916 = computeSplitLayout(540, 960, '9:16');
    expect(g916.direction).toBe('vertical');
    expect(g916.photoRect).toEqual({ x: 0, y: 0, w: 540, h: Math.round(960 * 0.42) });
    expect(g916.mapRect.y).toBe(g916.photoRect.h);
    expect(g916.photoRect.h + g916.mapRect.h).toBe(960);
  });

  it('draws MyiNatAnimated intro card when event is null and bottom-left text-only export HUD cleanly', () => {
    const fakeLogo = { width: 128, height: 113 } as HTMLCanvasElement;
    const waitMock = createMockContext();
    drawSplitPanel(
      waitMock.ctx,
      { x: 0, y: 0, w: 538, h: 720 },
      null,
      null,
      {
        taxa: new Map(),
        photos: new Map(),
        star: {} as HTMLCanvasElement,
        comment: {} as HTMLCanvasElement,
        logo: fakeLogo,
      },
      'en',
      '16:9',
      {
        introInfo: {
          username: 'antsczech',
          taxonName: 'Lasius niger',
          taxonRank: 'species',
          placeName: 'Czechia',
          startDate: '2026-06-01',
          endDate: '2026-06-30',
          totalObservations: 100,
          totalSpecies: 25,
          totalHighlights: 5,
        },
        photoScope: 'highlights',
        exportStats: {
          dateStr: '2026-06-15',
          obsCount: 12,
          totalObservations: 100,
          speciesCount: 6,
        },
      }
    );
    expect(waitMock.textDraws.some((d) => d.text === 'MyiNatAnimated')).toBe(true);
    expect(waitMock.textDraws.some((d) => d.text.includes('Created by SidloCZ'))).toBe(true);
    expect(waitMock.textDraws.some((d) => d.text.includes('sidlocz.github.io/MyiNatAnimated'))).toBe(true);
    expect(waitMock.images).toContain(fakeLogo);
    expect(waitMock.textDraws.some((d) => d.text === '15 Jun 2026')).toBe(true);
    expect(waitMock.textDraws.some((d) => d.text === '12 / 100')).toBe(true);
    expect(waitMock.textDraws.some((d) => d.text === '6')).toBe(true);

    // Unified font size on footer date + stats
    const dateDraw = waitMock.textDraws.find((d) => d.text === '15 Jun 2026');
    const obsCountDraw = waitMock.textDraws.find((d) => d.text === '12 / 100');
    const speciesCountDraw = waitMock.textDraws.find((d) => d.text === '6');
    const datePx = dateDraw?.font.match(/(\d+)px/)?.[1];
    const obsPx = obsCountDraw?.font.match(/(\d+)px/)?.[1];
    const spPx = speciesCountDraw?.font.match(/(\d+)px/)?.[1];
    expect(datePx).toBeDefined();
    expect(obsPx).toBe(datePx);
    expect(spPx).toBe(datePx);

    const ev: ObsEvent = {
      id: 77,
      t: 2.0,
      coordinates: [14.4, 50.08],
      iconicTaxon: 'Insecta',
      color: '#ef4444',
      favesCount: 3,
      commentsCount: 1,
      isHighlight: true,
      dateStr: '2026-06-30',
      observation: {
        id: 77,
        uuid: 'uuid-77',
        observed_on: '2026-06-30',
        created_at: '2026-06-30T12:00:00Z',
        geojson: { type: 'Point', coordinates: [14.4, 50.08] },
        faves_count: 3,
        comments_count: 1,
        identifications_count: 1,
        quality_grade: 'research',
        place_guess: 'Prague, CZ',
        photos: [],
        taxon: {
          id: 777,
          name: 'Lasius niger',
          rank: 'species',
          iconic_taxon_name: 'Insecta',
          preferred_common_name: 'Black Garden Ant',
        },
      },
    };

    // When photoScope is 'all', exportStats omits the footer date completely
    const allScopeMock = createMockContext();
    drawSplitPanel(
      allScopeMock.ctx,
      { x: 0, y: 0, w: 538, h: 720 },
      ev,
      null,
      undefined,
      'cs',
      '16:9',
      {
        photoScope: 'all',
        exportStats: {
          dateStr: '2026-06-30',
          obsCount: 40,
          totalObservations: 100,
          speciesCount: 18,
        },
      }
    );
    expect(allScopeMock.textDraws.some((d) => d.text === 'Black Garden Ant')).toBe(true);
    const sciDraw = allScopeMock.textDraws.find((d) => d.text === 'Lasius niger');
    expect(sciDraw?.font.startsWith('italic ')).toBe(true);
    // Card shows metadata date, while HUD date ticker is only drawn once (for the card, not the footer)
    const hudDateDraws = allScopeMock.textDraws.filter((d) => d.text === '30.\u00A06.\u00A02026');
    expect(hudDateDraws).toHaveLength(1);
    expect(allScopeMock.textDraws.some((d) => d.text === '40 / 100')).toBe(true);
    expect(allScopeMock.textDraws.some((d) => d.text === '18')).toBe(true);
    expect(allScopeMock.textDraws.some((d) => d.text === 'Prague, CZ')).toBe(true);
  });
});
