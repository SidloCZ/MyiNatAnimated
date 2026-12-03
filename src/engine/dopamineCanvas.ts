import { TimelineData, ObsEvent } from '../types/timeline';
import { SplitPhotoScope, VideoAspectRatio } from '../types/export';
import { PreloadedSprites } from './spriteAtlas';
import { getPlaybackStatsAtTime } from './timelineBuilder';
import { Language, formatLocalizedDate, translations } from '../i18n/translations';
import { isItalicTaxonRank } from '../utils/taxonomy';
import {
  CameraViewParams,
  clipSegmentToCameraFrustum,
  isCoordInCameraFrustum,
} from './projectionClip';

export interface SplitPanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SplitLayoutGeometry {
  direction: 'horizontal' | 'vertical';
  photoRect: SplitPanelRect;
  mapRect: SplitPanelRect;
}

export interface SplitIntroInfo {
  username?: string;
  taxonName?: string;
  taxonRank?: string;
  placeName?: string;
  datasetLabel?: string;
  startDate?: string;
  endDate?: string;
  totalObservations: number;
  totalSpecies: number;
  totalHighlights?: number;
}

export interface SplitPanelExportStats {
  dateStr: string;
  obsCount: number;
  totalObservations: number;
  speciesCount: number;
}

export interface SplitPanelDrawOptions {
  introInfo?: SplitIntroInfo;
  exportStats?: SplitPanelExportStats;
  photoScope?: SplitPhotoScope;
}

export function computeSplitLayout(
  width: number,
  height: number,
  aspectRatio: VideoAspectRatio
): SplitLayoutGeometry {
  if (aspectRatio === '9:16') {
    const photoH = Math.round(height * 0.42);
    return {
      direction: 'vertical',
      photoRect: { x: 0, y: 0, w: width, h: photoH },
      mapRect: { x: 0, y: photoH, w: width, h: height - photoH },
    };
  }

  const ratio = aspectRatio === '1:1' ? 0.45 : 0.42;
  const photoW = Math.round(width * ratio);
  return {
    direction: 'horizontal',
    photoRect: { x: 0, y: 0, w: photoW, h: height },
    mapRect: { x: photoW, y: 0, w: width - photoW, h: height },
  };
}

export interface DopamineRenderOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeline: TimelineData;
  t: number;
  project: (coord: [number, number]) => { x: number; y: number };
  cameraView?: CameraViewParams;
  sprites?: PreloadedSprites;
  isExport?: boolean;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  uiScale?: number;
  locale?: Language;
  hideHighlightCard?: boolean;
  hideExportHud?: boolean;
  mapStyle?: string;
}

export function renderDopamineFrame(options: DopamineRenderOptions) {
  const { ctx, width, height, timeline, t, project, cameraView, sprites, isExport, mapStyle } = options;

  if (!isExport) {
    ctx.clearRect(0, 0, width, height);
  }

  const pastEvents: ObsEvent[] = [];
  let activeHighlight: ObsEvent | null = null;
  let activeHighlightProgress = 0;
  const cardDuration = Math.max(0.1, timeline.cardDurationSeconds ?? 2.0);

  for (const ev of timeline.events) {
    if (ev.t <= t) {
      pastEvents.push(ev);

      if (ev.isHighlight && t >= ev.t && t <= ev.t + cardDuration) {
        activeHighlight = ev;
        activeHighlightProgress = (t - ev.t) / cardDuration;
      }
    }
  }

  // 1. Draw glowing trajectory trail between recent points
  if (pastEvents.length > 1) {
    const trailWindow = Math.min(pastEvents.length, 30);
    const startIdx = pastEvents.length - trailWindow;

    const isDarkLine = mapStyle === 'liberty' || mapStyle === 'positron' || mapStyle === 'bright' || mapStyle === 'osm';
    const lineRgb = isDarkLine ? '15, 23, 42' : '255, 255, 255';
    const lineAlpha = isDarkLine ? 0.65 : 0.45;

    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = startIdx; i < pastEvents.length - 1; i++) {
      let c1 = pastEvents[i].coordinates;
      let c2 = pastEvents[i + 1].coordinates;
      if (cameraView) {
        const clipped = clipSegmentToCameraFrustum(c1, c2, cameraView);
        if (!clipped) continue;
        c1 = clipped[0];
        c2 = clipped[1];
      }

      const p1 = project(c1);
      const p2 = project(c2);

      const ageRatio = (i - startIdx) / trailWindow; // 0 to 1
      ctx.strokeStyle = `rgba(${lineRgb}, ${ageRatio * lineAlpha})`;

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Draw clean observation markers (without neon glow or shockwaves)
  for (let i = 0; i < pastEvents.length; i++) {
    const ev = pastEvents[i];
    if (cameraView && !isCoordInCameraFrustum(ev.coordinates, cameraView)) {
      continue;
    }

    const pt = project(ev.coordinates);

    // Skip if offscreen
    if (pt.x < -40 || pt.x > width + 40 || pt.y < -40 || pt.y > height + 40) {
      continue;
    }

    const age = t - ev.t;

    // Dot on map - clean, crisp cartographic marker
    ctx.save();
    const isNew = age < 0.25;
    const combinedCount = ev.combinedCount ?? 1;
    const rawBaseRadius = ev.isHighlight ? 5.5 : 4.0;
    const baseRadius =
      combinedCount > 1
        ? Math.min(8.5, rawBaseRadius + Math.log2(combinedCount) * 1.2)
        : rawBaseRadius;
    const radius = isNew ? baseRadius * 1.25 : baseRadius;

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = ev.color;
    ctx.fill();

    // Crisp white outline
    ctx.lineWidth = ev.isHighlight ? 2.0 : 1.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    if (combinedCount > 1) {
      const pillText = `\u00D7${combinedCount}`;
      ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const pillTextW = ctx.measureText(pillText).width;
      const pillW = pillTextW + 8;
      const pillH = 14;
      const pillX = pt.x + radius + 3;
      const pillY = pt.y - radius - pillH * 0.6;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1;
      roundRect(ctx, pillX, pillY, pillW, pillH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.fillText(pillText, pillX + 4, pillY + 10.5);
    }

    ctx.restore();

    // 3. Flying SVG taxon icon (first 0.85s, throttled to avoid clutter)
    if (sprites && ev.shouldFlyIcon !== false && age >= 0 && age < 0.85) {
      const progress = age / 0.85;
      const direction = (ev.id % 2 === 0 ? 1 : -1);
      const iconX = pt.x + direction * (progress * 42);
      const iconY = pt.y - Math.sin(progress * Math.PI) * 32 - progress * 15;
      const iconOpacity = 1 - Math.pow(progress, 1.8);
      const iconSize = 24 * (0.6 + 0.4 * Math.sin(progress * Math.PI * 0.8));

      const taxonCanvas = sprites.taxa.get(ev.iconicTaxon.toLowerCase()) || sprites.taxa.get('unknown');
      if (taxonCanvas) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, iconOpacity);
        ctx.drawImage(taxonCanvas, iconX - iconSize / 2, iconY - iconSize / 2, iconSize, iconSize);
        ctx.restore();
      }
    }

    // 4. Flying SVG star for likes (from 0.08s to 0.95s)
    if (sprites && ev.favesCount > 0 && age >= 0.08 && age < 0.95) {
      const progress = (age - 0.08) / 0.87;
      const starX = pt.x + 16 + progress * 24;
      const starY = pt.y - progress * 42;
      const starOpacity = 1 - progress;
      const starSize = 20 * (1 - progress * 0.3);

      ctx.save();
      ctx.globalAlpha = Math.max(0, starOpacity);
      ctx.drawImage(sprites.star, starX - starSize / 2, starY - starSize / 2, starSize, starSize);
      ctx.restore();
    }

    // 5. Flying SVG comment bubble (from 0.12s to 0.98s)
    if (sprites && ev.commentsCount > 0 && age >= 0.12 && age < 0.98) {
      const progress = (age - 0.12) / 0.86;
      const bubbleX = pt.x - 16 - progress * 24;
      const bubbleY = pt.y - progress * 38;
      const bubbleOpacity = 1 - progress;
      const bubbleSize = 20 * (1 - progress * 0.3);

      ctx.save();
      ctx.globalAlpha = Math.max(0, bubbleOpacity);
      ctx.drawImage(sprites.comment, bubbleX - bubbleSize / 2, bubbleY - bubbleSize / 2, bubbleSize, bubbleSize);
      ctx.restore();
    }
  }

  // Calculate adaptive UI scale and margins based on export aspect ratio
  let uiScale = options.uiScale || 1.0;
  let topMargin = 24;
  let bottomMargin = 50;

  if (options.isExport) {
    let baseUiScale = 1.5;
    let baseTopMargin = 36;
    let baseBottomMargin = 50;

    if (options.aspectRatio === '9:16') {
      baseUiScale = 2.25;     // 1.5x larger (scaled from 1.5)
      baseTopMargin = 70;     // Safe margin from top status bar
      baseBottomMargin = 110; // Safe margin from bottom actions/captions
    } else if (options.aspectRatio === '1:1') {
      baseUiScale = 1.5;      // 1.5x larger (scaled from 1.0)
      baseTopMargin = 36;
      baseBottomMargin = 50;
    } else {
      // 16:9 standard video
      baseUiScale = 1.5;      // 1.5x larger (scaled from 1.0)
      baseTopMargin = 36;
      baseBottomMargin = 50;
    }

    // Adapt proportionally to resolution downscaling (e.g. GIF at 2.5x downscale or APNG at 2x downscale)
    const baseExportWidth = (options.aspectRatio === '9:16' || options.aspectRatio === '1:1') ? 1080 : 1920;
    const resScale = Math.min(1.0, width / baseExportWidth);

    uiScale = (options.uiScale || baseUiScale) * resScale;
    topMargin = Math.round(baseTopMargin * resScale);
    bottomMargin = Math.round(baseBottomMargin * resScale);
  }

  const locale = options.locale || 'en';

  // 6. Highlight card popup overlay
  if (activeHighlight && !options.hideHighlightCard) {
    drawHighlightCard(
      ctx,
      width,
      height,
      activeHighlight,
      activeHighlightProgress,
      sprites,
      uiScale,
      bottomMargin,
      locale
    );
  }

  // 7. Embedded HUD on export (date ticker and dynamic observation/species counters)
  if (options.isExport && !options.hideExportHud) {
    const stats = getPlaybackStatsAtTime(timeline.events, t);
    drawExportHud(
      ctx,
      width,
      height,
      stats.dateStr,
      stats.obsCount,
      timeline.stats.totalObservations,
      stats.speciesCount,
      uiScale,
      topMargin,
      locale
    );
  }
}

function drawExportHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  _height: number,
  dateStr: string,
  obsCount: number,
  totalObs: number,
  speciesCount: number,
  uiScale = 1.0,
  padY = 24,
  locale: Language = 'en'
) {
  const padX = Math.round(20 * uiScale);
  const formattedDate = formatLocalizedDate(dateStr, locale);

  ctx.save();
  const obsLabel = translations[locale].hudObsLabel;
  const speciesLabel = translations[locale].hudSpeciesLabel;
  const obsText = `${obsCount} / ${totalObs}`;
  const speciesText = `${speciesCount}`;

  ctx.font = `${Math.round(13 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const obsLabelWidth = ctx.measureText(obsLabel).width;
  const speciesLabelWidth = ctx.measureText(speciesLabel).width;

  ctx.font = `bold ${Math.round(13 * uiScale)}px monospace`;
  const obsTextWidth = ctx.measureText(obsText).width;
  const speciesCountWidth = ctx.measureText(speciesText).width;

  // Calculate needed content width to ensure no labels ever truncate or clip
  const contentWidth = 16 * uiScale + obsLabelWidth + 6 * uiScale + obsTextWidth + 14 * uiScale + speciesLabelWidth + 5 * uiScale + speciesCountWidth + 16 * uiScale;
  const hudW = Math.min(Math.max(336 * uiScale, contentWidth), width - padX * 2);
  const hudH = 60 * uiScale;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5 * uiScale;

  roundRect(ctx, padX, padY, hudW, hudH, 12 * uiScale);
  ctx.fill();
  ctx.stroke();

  // Date
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(16 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.fillText(formattedDate || 'iNaturalist', padX + 16 * uiScale, padY + 25 * uiScale);

  // Live counters below
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `${Math.round(13 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.fillText(obsLabel, padX + 16 * uiScale, padY + 47 * uiScale);

  ctx.fillStyle = '#f1f5f9';
  ctx.font = `bold ${Math.round(13 * uiScale)}px monospace`;
  ctx.fillText(obsText, padX + 16 * uiScale + obsLabelWidth + 6 * uiScale, padY + 47 * uiScale);

  const speciesX = padX + 16 * uiScale + obsLabelWidth + obsTextWidth + 14 * uiScale;

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `${Math.round(13 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.fillText(speciesLabel, speciesX, padY + 47 * uiScale);

  ctx.fillStyle = '#74ac00';
  ctx.font = `bold ${Math.round(13 * uiScale)}px monospace`;
  ctx.fillText(speciesText, speciesX + speciesLabelWidth + 5 * uiScale, padY + 47 * uiScale);

  ctx.restore();
}

function drawHighlightCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  event: ObsEvent,
  progress: number,
  sprites?: PreloadedSprites,
  uiScale = 1.0,
  bottomMargin = 50,
  locale: Language = 'en'
) {
  // Entrance and exit fade/slide
  let slideY = 0;
  let opacity = 1;
  if (progress < 0.15) {
    const p = progress / 0.15;
    slideY = (1 - p) * 30 * uiScale;
    opacity = p;
  } else if (progress > 0.85) {
    const p = (progress - 0.85) / 0.15;
    slideY = p * 20 * uiScale;
    opacity = 1 - p;
  }

  const cardW = Math.min(390 * uiScale, width - 40 * uiScale);
  const cardH = 124 * uiScale;
  const cardX = (width - cardW) / 2;
  const cardY = height - cardH - bottomMargin + slideY;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

  // Frosted dark background
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1.5 * uiScale;

  roundRect(ctx, cardX, cardY, cardW, cardH, 14 * uiScale);
  ctx.fill();
  ctx.stroke();

  // Photo thumbnail on the left
  const photoSize = 98 * uiScale;
  const photoX = cardX + 13 * uiScale;
  const photoY = cardY + 13 * uiScale;

  const photoImg = sprites?.photos.get(event.id);
  const hasPhoto = !!photoImg && (photoImg.naturalWidth > 0 || photoImg.width > 0);

  if (hasPhoto && photoImg) {
    ctx.save();
    roundRect(ctx, photoX, photoY, photoSize, photoSize, 10 * uiScale);
    ctx.clip();
    drawImageCover(ctx, photoImg, photoX, photoY, photoSize, photoSize);
    ctx.restore();
  } else {
    // Fallback colored taxon box
    ctx.save();
    ctx.fillStyle = event.color;
    roundRect(ctx, photoX, photoY, photoSize, photoSize, 10 * uiScale);
    ctx.fill();
    ctx.restore();
  }

  // Text details on the right
  const textX = photoX + photoSize + 14 * uiScale;
  const textMaxW = cardW - (photoSize + 40 * uiScale);

  // Common name
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(16 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const commonName = event.observation.taxon?.preferred_common_name || event.observation.taxon?.name || translations[locale].fallbackObservation;
  ctx.fillText(truncateText(ctx, commonName, textMaxW), textX, cardY + 30 * uiScale);

  // Scientific name in italics for genus, species, and infraspecific ranks only
  if (event.observation.taxon?.name) {
    ctx.fillStyle = '#cbd5e1';
    const fontStyle = isItalicTaxonRank(event.observation.taxon?.rank) ? 'italic ' : '';
    ctx.font = `${fontStyle}${Math.round(14 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(truncateText(ctx, event.observation.taxon.name, textMaxW), textX, cardY + 51 * uiScale);
  }

  // Date and place
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `${Math.round(12.5 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const dateStr = formatLocalizedDate(event.observation.observed_on || '', locale);
  const placeStr = event.observation.place_guess ? ` · ${event.observation.place_guess}` : '';
  ctx.fillText(truncateText(ctx, `${dateStr}${placeStr}`, textMaxW), textX, cardY + 72 * uiScale);

  // Badges: faves & comments with clean SVG sprites
  let badgeX = textX;
  const iconSize = 15 * uiScale;
  if (sprites && event.favesCount > 0) {
    ctx.drawImage(sprites.star, badgeX, cardY + 88 * uiScale, iconSize, iconSize);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `bold ${Math.round(12 * uiScale)}px sans-serif`;
    ctx.fillText(`${event.favesCount}`, badgeX + 19 * uiScale, cardY + 100 * uiScale);
    badgeX += 48 * uiScale;
  }

  if (sprites && event.commentsCount > 0) {
    ctx.drawImage(sprites.comment, badgeX, cardY + 88 * uiScale, iconSize, iconSize);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `bold ${Math.round(12 * uiScale)}px sans-serif`;
    ctx.fillText(`${event.commentsCount}`, badgeX + 19 * uiScale, cardY + 100 * uiScale);
  }

  ctx.restore();
}

/**
 * Draws the split-screen observation photo and metadata panel into `rect` for deterministic export.
 */
export function drawSplitPanel(
  ctx: CanvasRenderingContext2D,
  rect: SplitPanelRect,
  event: ObsEvent | null,
  photoImg: HTMLImageElement | null | undefined,
  sprites?: PreloadedSprites,
  locale: Language = 'en',
  aspectRatio: VideoAspectRatio = '16:9',
  options?: SplitPanelDrawOptions
): void {
  const t = translations[locale];
  const scale = Math.max(0.7, Math.min(1.6, Math.min(rect.w, rect.h) / 420));
  const exportStats = options?.exportStats;
  const photoScope: SplitPhotoScope = options?.photoScope ?? 'highlights';
  const showFooterDate =
    Boolean(exportStats && photoScope === 'highlights' && exportStats.dateStr);
  const footerFontSize = Math.round(13.5 * scale);
  const footerLineGap = Math.round(footerFontSize * 1.38);
  const footerReserveH = exportStats
    ? Math.round((showFooterDate ? footerLineGap * 2 : footerLineGap) + 14 * scale)
    : 0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();

  // Panel background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // Subtle divider border against map pane
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.beginPath();
  if (aspectRatio === '9:16') {
    ctx.moveTo(rect.x, rect.y + rect.h - 0.5);
    ctx.lineTo(rect.x + rect.w, rect.y + rect.h - 0.5);
  } else {
    ctx.moveTo(rect.x + rect.w - 0.5, rect.y);
    ctx.lineTo(rect.x + rect.w - 0.5, rect.y + rect.h);
  }
  ctx.stroke();

  const pad = Math.round(18 * scale);

  if (!event) {
    drawSplitIntroCard(
      ctx,
      {
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: Math.max(80, rect.h - footerReserveH),
      },
      sprites,
      locale,
      scale,
      pad,
      options?.introInfo
    );
    if (exportStats) {
      drawSplitBottomLeftStats(
        ctx,
        rect,
        exportStats,
        photoScope,
        locale,
        pad,
        footerFontSize,
        footerLineGap
      );
    }
    ctx.restore();
    return;
  }

  // Compute photo box and metadata box inside rect (leaving room for export footer stats if present)
  const usableH = Math.max(80, rect.h - footerReserveH);
  const isVerticalTopBar = aspectRatio === '9:16' && rect.w > rect.h * 1.1;
  let photoBox: SplitPanelRect;
  let metaBox: SplitPanelRect;

  if (isVerticalTopBar) {
    const photoW = Math.round((rect.w - pad * 3) * 0.54);
    const innerH = usableH - pad * 2;
    photoBox = { x: rect.x + pad, y: rect.y + pad, w: photoW, h: innerH };
    metaBox = {
      x: rect.x + pad * 2 + photoW,
      y: rect.y + pad,
      w: rect.w - pad * 3 - photoW,
      h: innerH,
    };
  } else {
    const photoH = Math.round((usableH - pad * 3) * 0.64);
    const innerW = rect.w - pad * 2;
    photoBox = { x: rect.x + pad, y: rect.y + pad, w: innerW, h: photoH };
    metaBox = {
      x: rect.x + pad,
      y: rect.y + pad * 2 + photoH,
      w: innerW,
      h: Math.max(40, usableH - pad * 3 - photoH),
    };
  }

  // 1. Photo or clean no-photo fallback
  const hasPhoto = !!photoImg && (photoImg.naturalWidth > 0 || photoImg.width > 0);
  if (hasPhoto && photoImg) {
    ctx.save();
    roundRect(ctx, photoBox.x, photoBox.y, photoBox.w, photoBox.h, 12 * scale);
    ctx.clip();
    drawImageCover(ctx, photoImg, photoBox.x, photoBox.y, photoBox.w, photoBox.h);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1, scale);
    roundRect(ctx, photoBox.x, photoBox.y, photoBox.w, photoBox.h, 12 * scale);
    ctx.stroke();
  } else {
    ctx.save();
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.strokeStyle = event.color;
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    roundRect(ctx, photoBox.x, photoBox.y, photoBox.w, photoBox.h, 12 * scale);
    ctx.fill();
    ctx.stroke();

    const taxonSprite = sprites?.taxa.get(event.iconicTaxon.toLowerCase()) || sprites?.taxa.get('unknown');
    if (taxonSprite) {
      const iconSz = Math.round(Math.min(photoBox.w, photoBox.h) * 0.28);
      ctx.drawImage(
        taxonSprite,
        photoBox.x + (photoBox.w - iconSz) / 2,
        photoBox.y + (photoBox.h - iconSz) / 2 - 14 * scale,
        iconSz,
        iconSz
      );
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `bold ${Math.round(13 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const noPhotoLabel = truncateText(ctx, t.splitNoPhotoTitle, photoBox.w - pad * 2);
    const labelW = ctx.measureText(noPhotoLabel).width;
    ctx.fillText(
      noPhotoLabel,
      photoBox.x + Math.max(pad, (photoBox.w - labelW) / 2),
      photoBox.y + photoBox.h / 2 + 28 * scale
    );
    ctx.restore();
  }

  // 2. Metadata details
  let cursorY = metaBox.y + Math.round(20 * scale);
  const maxTextW = Math.max(40, metaBox.w);

  // Common name
  const commonName =
    event.observation.taxon?.preferred_common_name ||
    event.observation.taxon?.name ||
    t.fallbackObservation;
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(18 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.fillText(truncateText(ctx, commonName, maxTextW), metaBox.x, cursorY);
  cursorY += Math.round(22 * scale);

  // Scientific name (italic only when isItalicTaxonRank is true; never CSS capitalize)
  if (event.observation.taxon?.name) {
    ctx.fillStyle = '#cbd5e1';
    const fontStyle = isItalicTaxonRank(event.observation.taxon?.rank) ? 'italic ' : '';
    ctx.font = `${fontStyle}${Math.round(14 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(truncateText(ctx, event.observation.taxon.name, maxTextW), metaBox.x, cursorY);
    cursorY += Math.round(21 * scale);
  }

  // Date
  const dateStr = formatLocalizedDate(
    event.observation.observed_on || event.dateStr || '',
    locale
  );
  if (dateStr) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `${Math.round(13 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(truncateText(ctx, dateStr, maxTextW), metaBox.x, cursorY);
    cursorY += Math.round(19 * scale);
  }

  // Place
  if (event.observation.place_guess) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `${Math.round(12.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(
      truncateText(ctx, event.observation.place_guess, maxTextW),
      metaBox.x,
      cursorY
    );
    cursorY += Math.round(20 * scale);
  }

  // Faves & comments
  let badgeX = metaBox.x;
  const iconSize = Math.round(15 * scale);
  const badgeTop = Math.min(metaBox.y + metaBox.h - iconSize - 2, cursorY - 6 * scale);
  if (sprites && event.favesCount > 0) {
    ctx.drawImage(sprites.star, badgeX, badgeTop, iconSize, iconSize);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `bold ${Math.round(12.5 * scale)}px sans-serif`;
    ctx.fillText(`${event.favesCount}`, badgeX + iconSize + 5 * scale, badgeTop + iconSize - 2 * scale);
    badgeX += 54 * scale;
  }

  if (sprites && event.commentsCount > 0) {
    ctx.drawImage(sprites.comment, badgeX, badgeTop, iconSize, iconSize);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `bold ${Math.round(12.5 * scale)}px sans-serif`;
    ctx.fillText(`${event.commentsCount}`, badgeX + iconSize + 5 * scale, badgeTop + iconSize - 2 * scale);
  }

  // 3. Bottom-left text-only HUD on export (never wrapped in a box)
  if (exportStats) {
    drawSplitBottomLeftStats(
      ctx,
      rect,
      exportStats,
      photoScope,
      locale,
      pad,
      footerFontSize,
      footerLineGap
    );
  }

  ctx.restore();
}

function drawSplitIntroCard(
  ctx: CanvasRenderingContext2D,
  area: SplitPanelRect,
  sprites: PreloadedSprites | undefined,
  locale: Language,
  scale: number,
  pad: number,
  introInfo?: SplitIntroInfo
): void {
  const t = translations[locale];
  const cardW = Math.max(120, area.w - pad * 2);
  const maxCardH = Math.max(100, area.h - pad * 2);
  const cardH = Math.min(maxCardH, Math.round(320 * scale));
  const cardX = area.x + pad;
  const cardY = area.y + Math.max(pad, Math.round((area.h - cardH) / 2));
  const innerPad = Math.round(16 * scale);
  const contentMaxW = Math.max(60, cardW - innerPad * 2);

  ctx.fillStyle = 'rgba(30, 41, 59, 0.78)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = Math.max(1, scale);
  roundRect(ctx, cardX, cardY, cardW, cardH, 14 * scale);
  ctx.fill();
  ctx.stroke();

  let cursorY = cardY + innerPad;

  // Header: SVG Logo + MyiNatAnimated + short description
  const logoH = Math.round(30 * scale);
  const logoW = Math.round(logoH * (1435 / 1270));
  if (sprites?.logo) {
    ctx.drawImage(sprites.logo, cardX + innerPad, cursorY, logoW, logoH);
  } else {
    ctx.fillStyle = '#74ac00';
    roundRect(ctx, cardX + innerPad, cursorY + logoH * 0.35, logoW, Math.round(7 * scale), 3 * scale);
    ctx.fill();
  }

  const titleX = cardX + innerPad + logoW + Math.round(10 * scale);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(17 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.fillText(truncateText(ctx, t.appTitle, cardX + cardW - innerPad - titleX), titleX, cursorY + Math.round(21 * scale));

  cursorY += logoH + Math.round(12 * scale);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `${Math.round(12.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const taglineLines = drawWrappedText(
    ctx,
    t.introAppTagline,
    cardX + innerPad,
    cursorY,
    contentMaxW,
    Math.round(17 * scale),
    2
  );
  cursorY += taglineLines * Math.round(17 * scale) + Math.round(6 * scale);

  // Subtle divider
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = Math.max(1, 0.8 * scale);
  ctx.beginPath();
  ctx.moveTo(cardX + innerPad, cursorY);
  ctx.lineTo(cardX + cardW - innerPad, cursorY);
  ctx.stroke();
  cursorY += Math.round(16 * scale);

  // Dataset summary
  if (introInfo) {
    const labelFont = `600 ${Math.round(11.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const valFont = `${Math.round(12.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const rowGap = Math.round(18 * scale);
    const maxCreditY = cardY + cardH - innerPad - Math.round(14 * scale);

    const drawMetaRow = (label: string, value: string, italic = false) => {
      if (!value || cursorY > maxCreditY) return;
      ctx.fillStyle = '#94a3b8';
      ctx.font = labelFont;
      const lbl = `${label}: `;
      ctx.fillText(lbl, cardX + innerPad, cursorY);
      const lblW = ctx.measureText(lbl).width;

      ctx.fillStyle = '#f8fafc';
      ctx.font = italic
        ? `italic ${Math.round(12.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
        : valFont;
      const truncatedVal = truncateText(ctx, value, Math.max(20, contentMaxW - lblW - 8 * scale));
      const valW = ctx.measureText(truncatedVal).width;
      const valX = Math.max(cardX + innerPad + lblW + 4 * scale, cardX + cardW - innerPad - valW);
      ctx.fillText(truncatedVal, valX, cursorY);
      cursorY += rowGap;
    };

    if (introInfo.username?.trim()) {
      drawMetaRow(t.introUserLabel, `@${introInfo.username.trim()}`);
    }
    if (introInfo.taxonName?.trim()) {
      drawMetaRow(
        t.introTaxonLabel,
        introInfo.taxonName.trim(),
        isItalicTaxonRank(introInfo.taxonRank)
      );
    }
    if (introInfo.placeName?.trim()) {
      drawMetaRow(t.introPlaceLabel, introInfo.placeName.trim());
    }
    if (!introInfo.username?.trim() && !introInfo.taxonName?.trim() && !introInfo.placeName?.trim() && introInfo.datasetLabel) {
      drawMetaRow(t.introDatasetSummaryLabel, introInfo.datasetLabel);
    }

    const startFmt = introInfo.startDate ? formatLocalizedDate(introInfo.startDate, locale) : '';
    const endFmt = introInfo.endDate ? formatLocalizedDate(introInfo.endDate, locale) : '';
    if (startFmt || endFmt) {
      const periodText = startFmt && endFmt && startFmt !== endFmt ? `${startFmt} – ${endFmt}` : startFmt || endFmt;
      drawMetaRow(t.introPeriodLabel, periodText);
    }

    if (cursorY <= maxCreditY) {
      const obsWord = t.hudObsLabel.replace(/:\s*$/, '');
      const spWord = t.hudSpeciesLabel.replace(/:\s*$/, '');
      const countSegments: { label: string; value: string; valueColor: string }[] = [
        { label: `${obsWord}: `, value: `${introInfo.totalObservations}`, valueColor: '#ffffff' },
        { label: `${spWord}: `, value: `${introInfo.totalSpecies}`, valueColor: '#74ac00' },
      ];
      if (typeof introInfo.totalHighlights === 'number' && introInfo.totalHighlights > 0) {
        countSegments.push({
          label: `${t.introHighlightsLabel}: `,
          value: `${introInfo.totalHighlights}`,
          valueColor: '#fbbf24',
        });
      }

      const countFont = `600 ${Math.round(12 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.font = countFont;
      const measured = countSegments.map((seg) => ({
        ...seg,
        labelW: ctx.measureText(seg.label).width,
        valW: ctx.measureText(seg.value).width,
      }));
      const totalSegW = measured.reduce((acc, seg) => acc + seg.labelW + seg.valW, 0);

      if (measured.length > 1 && totalSegW < contentMaxW) {
        const gapW = (contentMaxW - totalSegW) / (measured.length - 1);
        let drawX = cardX + innerPad;
        for (const seg of measured) {
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(seg.label, drawX, cursorY);
          ctx.fillStyle = seg.valueColor;
          ctx.fillText(seg.value, drawX + seg.labelW, cursorY);
          drawX += seg.labelW + seg.valW + gapW;
        }
      } else {
        const fallbackLine = measured.map((s) => `${s.label}${s.value}`).join(' · ');
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(truncateText(ctx, fallbackLine, contentMaxW), cardX + innerPad, cursorY);
      }
    }
  }

  // Author credit + URL at card bottom (justified edge-to-edge when space allows)
  const creditFont = `600 ${Math.round(11.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.font = creditFont;
  const authorW = ctx.measureText(t.introAuthorCredit).width;
  const urlW = ctx.measureText(t.introProjectUrl).width;
  const bottomY = cardY + cardH - innerPad;
  if (authorW + urlW + 10 * scale <= contentMaxW) {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(t.introAuthorCredit, cardX + innerPad, bottomY);
    ctx.fillStyle = '#87c400';
    ctx.fillText(t.introProjectUrl, cardX + cardW - innerPad - urlW, bottomY);
  } else {
    const creditText = `${t.introAuthorCredit} · ${t.introProjectUrl}`;
    ctx.fillStyle = '#87c400';
    ctx.fillText(truncateText(ctx, creditText, contentMaxW), cardX + innerPad, bottomY);
  }
}

function drawSplitBottomLeftStats(
  ctx: CanvasRenderingContext2D,
  rect: SplitPanelRect,
  stats: SplitPanelExportStats,
  photoScope: SplitPhotoScope,
  locale: Language,
  pad: number,
  fontSize: number,
  lineGap: number
): void {
  const t = translations[locale];
  const showDate = photoScope === 'highlights' && Boolean(stats.dateStr);
  const formattedDate = showDate ? formatLocalizedDate(stats.dateStr, locale) : '';
  const hasDateLine = showDate && Boolean(formattedDate);

  const bottomY = rect.y + rect.h - Math.max(10, Math.round(pad * 0.72));
  const statsY = bottomY;
  const dateY = bottomY - lineGap;
  const leftX = rect.x + pad;

  const baseFont = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const boldFont = `bold ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

  ctx.save();
  if (hasDateLine) {
    ctx.fillStyle = '#ffffff';
    ctx.font = boldFont;
    ctx.fillText(formattedDate, leftX, dateY);
  }

  const obsLabel = t.hudObsLabel;
  const obsValue = `${stats.obsCount} / ${stats.totalObservations}`;
  const speciesLabel = t.hudSpeciesLabel;
  const speciesValue = `${stats.speciesCount}`;
  const spaceW = Math.round(fontSize * 0.35);
  const groupGap = Math.round(fontSize * 0.9);

  let cx = leftX;
  ctx.fillStyle = '#cbd5e1';
  ctx.font = baseFont;
  ctx.fillText(obsLabel, cx, statsY);
  cx += ctx.measureText(obsLabel).width + spaceW;

  ctx.fillStyle = '#f1f5f9';
  ctx.font = boldFont;
  ctx.fillText(obsValue, cx, statsY);
  cx += ctx.measureText(obsValue).width + groupGap;

  ctx.fillStyle = '#cbd5e1';
  ctx.font = baseFont;
  ctx.fillText(speciesLabel, cx, statsY);
  cx += ctx.measureText(speciesLabel).width + spaceW;

  ctx.fillStyle = '#74ac00';
  ctx.font = boldFont;
  ctx.fillText(speciesValue, cx, statsY);
  ctx.restore();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let lineIdx = 0;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      if (lineIdx + 1 >= maxLines) {
        ctx.fillText(truncateText(ctx, `${line} ${words[i]}`, maxWidth), x, y + lineIdx * lineHeight);
        return lineIdx + 1;
      }
      ctx.fillText(line, x, y + lineIdx * lineHeight);
      line = words[i];
      lineIdx++;
    } else {
      line = testLine;
    }
  }
  if (line && lineIdx < maxLines) {
    ctx.fillText(truncateText(ctx, line, maxWidth), x, y + lineIdx * lineHeight);
    return lineIdx + 1;
  }
  return lineIdx;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(truncated + '…').width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated + '…';
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) {
    ctx.drawImage(img, x, y, w, h);
    return;
  }
  const imgRatio = imgW / imgH;
  const targetRatio = w / h;

  let sx = 0;
  let sy = 0;
  let sw = imgW;
  let sh = imgH;

  if (imgRatio > targetRatio) {
    sw = imgH * targetRatio;
    sx = (imgW - sw) / 2;
  } else {
    sh = imgW / targetRatio;
    sy = (imgH - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

