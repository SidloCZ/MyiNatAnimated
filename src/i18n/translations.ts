export type Language = 'cs' | 'en';

/**
 * Returns the language for the first render.
 * - A language chosen by the user (stored in localStorage) always wins.
 * - Otherwise English is the default, regardless of browser locale.
 * Localization runs entirely client-side, so it works on GitHub Pages as well.
 */
export function detectDefaultLanguage(): Language {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('myinat_language');
      if (saved === 'cs' || saved === 'en') return saved;
    } catch {
      // Ignore unavailable localStorage (private mode, blocked storage)
    }
  }
  return 'en';
}

export const translations = {
  cs: {
    // Header
    appTitle: 'MyiNatAnimated',
    appSubtitle: 'Animovaný příběh pozorování z\u00A0iNaturalist',
    changeLanguage: 'Jazyk / Language',
    returnHomeTitle: 'Návrat na úvodní obrazovku',

    // SearchForm
    searchTitle: 'Vytvořte si animovaný příběh',
    searchDesc: 'Zadejte uživatelské jméno na iNaturalist a\u00A0volitelně časové období. Aplikace připraví plynulý přelet nad mapou vašich pozorování.',
    usernameLabel: 'Uživatelské jméno (iNaturalist login)',
    usernamePlaceholder: 'např. antsczech',
    usernameRequired: 'Zadejte prosím uživatelské jméno na iNaturalistu.',
    dateFromLabel: 'Datum od (volitelné)',
    dateToLabel: 'Datum do (volitelné)',
    dateFromPlaceholder: 'Od',
    dateToPlaceholder: 'Do',
    sinceBegan: 'Od začátku',
    untilNow: 'Doposud',
    timeframeLabel: 'Období pozorování',
    presetLastYear: 'Minulý rok',
    presetSummer: 'Léto',
    presetAll: 'Vše',
    clearStartDateTitle: 'Vymazat počáteční datum',
    clearEndDateTitle: 'Vymazat koncové datum',
    loadDemoTitle: 'Načíst ukázková data',
    checkingUser: 'Ověřuji uživatele a\u00A0počet pozorování…',
    loadingObservations: (loaded: number, total: number) =>
      `Načteno ${loaded}\u00A0z\u00A0${total} pozorování…`,
    unexpectedLoadError: 'Nastala neočekávaná chyba při načítání dat.',
    userNotFound: 'Uživatel nenalezen nebo nemá žádná pozorování s\u00A0přesnou polohou.',
    loadStory: 'Načíst pozorování a\u00A0pokračovat',
    loading: 'Načítání…',
    invalidDateRange: 'Datum „Od“ musí být dřívější nebo rovno datu „Do“.',

    // DateRangeCalendar
    calendarMonths: [
      'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
      'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec',
    ] as readonly string[],
    calendarMonthsShort: [
      'Led', 'Úno', 'Bře', 'Dub', 'Kvě', 'Čvn',
      'Čvc', 'Srp', 'Zář', 'Říj', 'Lis', 'Pro',
    ] as readonly string[],
    calendarWeekdays: ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'] as readonly string[],
    calendarSelectYear: 'Vybrat rok',
    calendarSelectMonth: 'Vybrat měsíc',
    calendarPrev: 'Předchozí',
    calendarNext: 'Následující',
    calendarStep1Year: 'Krok 1: Vyberte rok',
    calendarStep2Month: (year: number) => `Krok 2: Vyberte měsíc v\u00A0roce ${year}`,
    calendarToday: 'Dnes',
    calendarClear: 'Smazat',
    calendarClearTitle: 'Vymazat vybraná data',
    calendarDone: 'Hotovo',

    // PrepareProgress
    prepareCameraTimeline: 'Výpočet časové osy a\u00A0vyhlazené dráhy kamery…',
    prepareSprites: 'Generování vektorových sprite atlasů pro taxony a\u00A0efekty…',
    preparePhotoSprites: 'Přednačítání fotografií vybraných highlightů…',
    prepareDone: 'Příprava dokončena.',
    prepareProgressTitle: 'Příprava animace',
    prepareProgressFallback: 'Předpočítávání dráhy kamery, zvuků a\u00A0vektorových efektů…',
    progressLabel: 'Průběh',

    // API errors
    apiRateLimit: 'Překročen limit požadavků iNaturalist API (429). Zkuste to prosím za chvíli.',
    apiRequestFailed: 'Chyba iNaturalist API',
    apiLoadCancelled: 'Načítání bylo zrušeno.',

    // HighlightPicker
    highlightTitle: 'Výběr významných pozorování (Highlightů)',
    highlightSubtitle: 'Během animace se u\u00A0vybraných bodů kamera přiblíží a\u00A0zobrazí detailní kartu s\u00A0fotografií. Výběr se progresivně přizpůsobuje počtu pozorování.',
    selectedCount: 'Vybráno',
    recommendedTarget: (count: number) => `doporučeno: ${count}`,
    totalPoolCount: (count: number) => `Z\u00A0celkem: ${count} pozorování`,
    obscuredHiddenCount: (count: number) => `${count} zkreslených skryto`,
    isolatedSkippedCount: (count: number) => `${count} osamocených vynecháno`,
    sortLabel: 'Řadit podle:',
    sortByFaves: 'Oblíbenost',
    sortByScore: 'Celkové skóre',
    sortByComments: 'Komentáře',
    sortByDate: 'Datum',
    selectAllBtn: 'Vybrat doporučené',
    deselectAllBtn: 'Zrušit výběr',
    noHighlightsFound: 'V\u00A0tomto období nebyla nalezena žádná pozorování vhodná pro highlighty.',
    unknownTaxon: 'Neznámý taxon',
    noPhoto: 'Bez fotografie',
    favesTooltip: 'Počet oblíbení',
    commentsTooltip: 'Počet komentářů',
    scoreTooltip: 'Celkové skóre',
    observationDateTooltip: 'Datum pozorování',
    scorePointsShort: 'b.',
    sequenceLabel: 'Pořadí:',
    sequenceObserved: 'Datum pozorování',
    sequenceCreated: 'Datum nahrání',
    hideObscured: 'Skrýt zkreslené',
    skipIsolated: 'Vynechat osamocené (> 150\u00A0km)',
    continueBtn: 'Pokračovat',

    // Player
    backBtn: 'Zpět',
    userPrefix: 'Uživatel:',
    observationsLabel: 'Pozorování:',
    speciesLabel: 'Druhy:',
    exportBtn: 'Exportovat',
    mapStyleTitle: 'Změnit podkladovou mapu',
    styleDark: 'Dark',
    styleLiberty: 'Liberty',
    stylePositron: 'Positron',
    styleBright: 'Bright',
    bufferingTitle: 'Přednačítání mapových podkladů',
    bufferingDesc: 'Ukládání trasy do paměti GPU pro plynulý přelet bez zpoždění a\u00A0problikávání dlaždic.',
    cameraTrackProgress: 'Trasa kamery',
    skipBufferingBtn: 'Přeskočit a\u00A0spustit ihned',
    timelineScrubberLabel: 'Časová osa přehrávání',
    resetSpeedTooltip: 'Obnovit rychlost na 1×',
    pacingBtn: 'Tempo',
    pacingTitle: 'Tempo a\u00A0karty',
    autoPresetBtn: 'Auto preset',
    pointRateLabel: 'Vkládání bodů',
    pointRateUnit: 'bodů/s',
    flightSpeedLabel: 'Rychlost přeletů',
    cardDurationLabel: 'Zobrazení karty',
    sequenceZoomLabel: 'Přiblížení sekvencí',
    gradualZoomLabel: 'Postupný zoom',
    gradualZoomUnit: 'úrovně/s',
    sequenceSpanLabel: 'Rozsah sekvence',
    totalDurationLabel: 'Celková délka',
    playTooltip: 'Přehrát (Mezerník)',
    pauseTooltip: 'Pozastavit (Mezerník)',
    resetTooltip: 'Znovu od začátku',
    muteTooltip: 'Ztlumit zvuk',
    unmuteTooltip: 'Zapnout zvuk',
    fullscreenTooltip: 'Celá obrazovka',

    // ExportDialog
    exportDialogTitle: 'Exportovat animaci',
    exportDialogSubtitle: 'Zvolte téma mapy, formát a\u00A0poměr stran pro export do videa nebo animovaného obrázku.',
    mapThemeLabel: 'Téma mapy',
    exportSpeedLabel: 'Rychlost přehrávání',
    themeDark: 'Dark',
    themeDarkDesc: 'OpenFreeMap',
    themeLiberty: 'Liberty',
    themeLibertyDesc: 'OpenFreeMap',
    themePositron: 'Positron',
    themePositronDesc: 'OpenFreeMap',
    themeBright: 'Bright',
    themeBrightDesc: 'OpenFreeMap',
    fileFormatLabel: 'Formát souboru',
    mp4Title: 'MP4 video',
    mp4Desc: 'Se zvukem, 30 FPS',
    apngTitle: 'APNG',
    apngDesc: 'Plné barvy, 15 FPS',
    gifTitle: 'GIF',
    gifDesc: '256 barev, 15 FPS',
    aspectRatioLabel: 'Poměr stran',
    ratio169: '16:9',
    ratio169Desc: 'Na šířku',
    ratio916: '9:16',
    ratio916Desc: 'Na výšku (Reels / TikTok)',
    ratio11: '1:1',
    ratio11Desc: 'Čtverec (Post)',
    renderingFrame: 'Vykreslování: snímek',
    exportFailed: 'Export se nezdařil',
    exportRenderErrorFallback: 'Došlo k\u00A0chybě při vykreslování souboru.',
    unknownExportError: 'Neznámá chyba při exportu',
    downloadReady: 'Stáhnout',
    newExportBtn: 'Vygenerovat další export',
    startExportBtn: 'Spustit export',
    exportInProgress: 'Probíhá export…',

    // DebugReportModal
    debugProblemTags: [
      'Mimo obraz', 'Pomalý přelet', 'Rychlý přelet', 'Dlaždice', 'Špatný zoom', 'Cukání',
    ] as readonly string[],
    debugTitle: 'Diagnostický debug export',
    debugSubtitle: (timeSec: string, pivotDisplay: string, total: number) =>
      `Pozastaveno v\u00A0${timeSec}\u00A0s · Bod #${pivotDisplay}\u00A0z\u00A0${total}`,
    debugCloseTitle: 'Zavřít (Esc)',
    debugIssueType: 'Typ problému',
    debugShortcut: 'Zkratka: Shift+D',
    debugNotePlaceholder: 'Popište, co se stalo mezi označenými body (např. při přeletu z\u00A0bodu #42 na #43 se body pokládají dříve, než kamera doletí)…',
    debugObsWindow: 'Okno pozorování',
    debugRadiusAll: 'Vše',
    debugFlagOffScreen: (count: number) => `Označit mimo obraz (${count})`,
    debugClearFlagged: (count: number) => `Zrušit výběr (${count})`,
    debugStatusVisible: 'V\u00A0obraze',
    debugStatusEdge: 'U\u00A0kraje',
    debugStatusOffScreen: 'Mimo obraz',
    debugSmallDistance: '<0,1\u00A0km',
    debugColTime: 'Čas',
    debugColDist: 'Vzdál.',
    debugColTaxon: 'Taxon',
    debugColStatus: 'Stav',
    debugSeekTo: (timeSec: string) => `Skočit na ${timeSec}\u00A0s`,
    debugPreviewToggle: 'Náhled vygenerovaného Markdown reportu',
    debugFooterSummary: (flagged: number, rows: number) =>
      `Vybráno ${flagged}\u00A0bodů · ${rows}\u00A0řádků v\u00A0reportu`,
    debugDownloadMd: 'Stáhnout .md',
    debugCopied: 'Zkopírováno',
    debugCopyReport: 'Zkopírovat report',

    // HUD / Canvas
    hudObsLabel: 'Pozorování:',
    hudSpeciesLabel: 'Druhy:',
    fallbackObservation: 'Pozorování',

    // Footer
    footerText: 'Data z\u00A0iNaturalist API · Zvukový engine ve Web Audio API · Bez trackerů',
    mapDataBy: 'Mapy:',
    createdBy: 'Vytvořil',
    foundBugOrFeature: 'Found a bug, want a feature?',
    reportFeedbackTitle: 'Nahlásit chybu nebo navrhnout novou funkci na GitHubu',
  },
  en: {
    // Header
    appTitle: 'MyiNatAnimated',
    appSubtitle: 'Animated observation story from iNaturalist',
    changeLanguage: 'Language / Jazyk',
    returnHomeTitle: 'Return to home screen',

    // SearchForm
    searchTitle: 'Create your animated story',
    searchDesc: 'Enter your iNaturalist username and optionally a date range. The app will generate a cinematic flight across the map of your observations.',
    usernameLabel: 'Username (iNaturalist login)',
    usernamePlaceholder: 'e.g. antsczech',
    usernameRequired: 'Please enter an iNaturalist username.',
    dateFromLabel: 'Date from (optional)',
    dateToLabel: 'Date to (optional)',
    dateFromPlaceholder: 'From',
    dateToPlaceholder: 'To',
    sinceBegan: 'Since you began',
    untilNow: 'Until now',
    timeframeLabel: 'Observation timeframe',
    presetLastYear: 'Last year',
    presetSummer: 'Summer',
    presetAll: 'All',
    clearStartDateTitle: 'Clear start date',
    clearEndDateTitle: 'Clear end date',
    loadDemoTitle: 'Load demo data',
    checkingUser: 'Verifying user and observation count…',
    loadingObservations: (loaded: number, total: number) =>
      `Loaded ${loaded} of ${total} observations…`,
    unexpectedLoadError: 'An unexpected error occurred while loading data.',
    userNotFound: 'User not found or has no observations with coordinates.',
    loadStory: 'Load observations and continue',
    loading: 'Loading…',
    invalidDateRange: 'Date "From" must be earlier than or equal to date "To".',

    // DateRangeCalendar
    calendarMonths: [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ] as readonly string[],
    calendarMonthsShort: [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ] as readonly string[],
    calendarWeekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as readonly string[],
    calendarSelectYear: 'Select year',
    calendarSelectMonth: 'Select month',
    calendarPrev: 'Previous',
    calendarNext: 'Next',
    calendarStep1Year: 'Step 1: Select a year',
    calendarStep2Month: (year: number) => `Step 2: Select a month in ${year}`,
    calendarToday: 'Today',
    calendarClear: 'Clear',
    calendarClearTitle: 'Clear dates',
    calendarDone: 'Done',

    // PrepareProgress
    prepareCameraTimeline: 'Calculating timeline and smoothed camera path…',
    prepareSprites: 'Generating vector sprite atlases for taxa and effects…',
    preparePhotoSprites: 'Preloading photos of selected highlights…',
    prepareDone: 'Preparation complete.',
    prepareProgressTitle: 'Preparing animation',
    prepareProgressFallback: 'Pre-calculating camera path, sounds and vector effects…',
    progressLabel: 'Progress',

    // API errors
    apiRateLimit: 'iNaturalist API rate limit exceeded (429). Please try again in a moment.',
    apiRequestFailed: 'iNaturalist API error',
    apiLoadCancelled: 'Loading was cancelled.',

    // HighlightPicker
    highlightTitle: 'Select featured observations (Highlights)',
    highlightSubtitle: 'During the animation, the camera zooms in on chosen points and displays a detail card with photo. Selection scales progressively with observation count.',
    selectedCount: 'Selected',
    recommendedTarget: (count: number) => `target: ${count}`,
    totalPoolCount: (count: number) => `Pool: ${count} observations`,
    obscuredHiddenCount: (count: number) => `${count} obscured hidden`,
    isolatedSkippedCount: (count: number) => `${count} isolated skipped`,
    sortLabel: 'Sort by:',
    sortByFaves: 'Favorites',
    sortByScore: 'Overall score',
    sortByComments: 'Comments',
    sortByDate: 'Date',
    selectAllBtn: 'Select recommended',
    deselectAllBtn: 'Clear selection',
    noHighlightsFound: 'No observations suitable for highlights found in this timeframe.',
    unknownTaxon: 'Unknown taxon',
    noPhoto: 'No photo',
    favesTooltip: 'Favorites',
    commentsTooltip: 'Comments',
    scoreTooltip: 'Total score',
    observationDateTooltip: 'Observation date',
    scorePointsShort: 'pts',
    sequenceLabel: 'Sequence:',
    sequenceObserved: 'Observation date',
    sequenceCreated: 'Upload date',
    hideObscured: 'Hide obscured',
    skipIsolated: 'Skip isolated (> 150 km)',
    continueBtn: 'Continue',

    // Player
    backBtn: 'Back',
    userPrefix: 'User:',
    observationsLabel: 'Observations:',
    speciesLabel: 'Species:',
    exportBtn: 'Export',
    mapStyleTitle: 'Change map background',
    styleDark: 'Dark',
    styleLiberty: 'Liberty',
    stylePositron: 'Positron',
    styleBright: 'Bright',
    bufferingTitle: 'Preloading map tiles',
    bufferingDesc: 'Caching trajectory into GPU memory for smooth flight without flicker.',
    cameraTrackProgress: 'Camera track',
    skipBufferingBtn: 'Skip and start now',
    timelineScrubberLabel: 'Playback timeline',
    resetSpeedTooltip: 'Reset speed to 1x',
    pacingBtn: 'Pacing',
    pacingTitle: 'Pacing & cards',
    autoPresetBtn: 'Auto preset',
    pointRateLabel: 'Point rate',
    pointRateUnit: 'pts/s',
    flightSpeedLabel: 'Flight speed',
    cardDurationLabel: 'Card duration',
    sequenceZoomLabel: 'Sequence zoom',
    gradualZoomLabel: 'Gradual zoom-in',
    gradualZoomUnit: 'lvl/s',
    sequenceSpanLabel: 'Sequence span',
    totalDurationLabel: 'Total duration',
    playTooltip: 'Play (Space)',
    pauseTooltip: 'Pause (Space)',
    resetTooltip: 'Restart from beginning',
    muteTooltip: 'Mute sound',
    unmuteTooltip: 'Unmute sound',
    fullscreenTooltip: 'Fullscreen',

    // ExportDialog
    exportDialogTitle: 'Export animation',
    exportDialogSubtitle: 'Choose map theme, file format, and aspect ratio for video or animated image export.',
    mapThemeLabel: 'Map theme',
    exportSpeedLabel: 'Playback speed',
    themeDark: 'Dark',
    themeDarkDesc: 'OpenFreeMap',
    themeLiberty: 'Liberty',
    themeLibertyDesc: 'OpenFreeMap',
    themePositron: 'Positron',
    themePositronDesc: 'OpenFreeMap',
    themeBright: 'Bright',
    themeBrightDesc: 'OpenFreeMap',
    fileFormatLabel: 'File format',
    mp4Title: 'MP4 video',
    mp4Desc: 'With audio, 30 FPS',
    apngTitle: 'APNG',
    apngDesc: 'Full color, 15 FPS',
    gifTitle: 'GIF',
    gifDesc: '256 colors, 15 FPS',
    aspectRatioLabel: 'Aspect ratio',
    ratio169: '16:9',
    ratio169Desc: 'Landscape',
    ratio916: '9:16',
    ratio916Desc: 'Portrait (Reels / TikTok)',
    ratio11: '1:1',
    ratio11Desc: 'Square (Post)',
    renderingFrame: 'Rendering: frame',
    exportFailed: 'Export failed',
    exportRenderErrorFallback: 'An unexpected error occurred during rendering.',
    unknownExportError: 'Unknown export error',
    downloadReady: 'Download',
    newExportBtn: 'Generate another export',
    startExportBtn: 'Start export',
    exportInProgress: 'Exporting…',

    // DebugReportModal
    debugProblemTags: [
      'Off-screen', 'Slow flight', 'Fast flight', 'Missing tiles', 'Bad zoom', 'Jitter',
    ] as readonly string[],
    debugTitle: 'Diagnostic debug export',
    debugSubtitle: (timeSec: string, pivotDisplay: string, total: number) =>
      `Paused at ${timeSec}s · Event #${pivotDisplay} of ${total}`,
    debugCloseTitle: 'Close (Esc)',
    debugIssueType: 'Issue type',
    debugShortcut: 'Shortcut: Shift+D',
    debugNotePlaceholder: 'Describe what happened between the selected points (e.g. during flight from #42 to #43 points drop before the camera arrives)…',
    debugObsWindow: 'Observation window',
    debugRadiusAll: 'All',
    debugFlagOffScreen: (count: number) => `Flag off-screen (${count})`,
    debugClearFlagged: (count: number) => `Clear (${count})`,
    debugStatusVisible: 'Visible',
    debugStatusEdge: 'Edge',
    debugStatusOffScreen: 'Off-screen',
    debugSmallDistance: '<0.1\u00A0km',
    debugColTime: 'Time',
    debugColDist: 'Dist',
    debugColTaxon: 'Taxon',
    debugColStatus: 'Status',
    debugSeekTo: (timeSec: string) => `Seek to ${timeSec}s`,
    debugPreviewToggle: 'Generated Markdown report preview',
    debugFooterSummary: (flagged: number, rows: number) =>
      `${flagged} flagged · ${rows} rows in report`,
    debugDownloadMd: 'Download .md',
    debugCopied: 'Copied',
    debugCopyReport: 'Copy report',

    // HUD / Canvas
    hudObsLabel: 'Observations:',
    hudSpeciesLabel: 'Species:',
    fallbackObservation: 'Observation',

    // Footer
    footerText: 'Data from iNaturalist API · Sound engine in Web Audio API · No trackers',
    mapDataBy: 'Maps:',
    createdBy: 'Created by',
    foundBugOrFeature: 'Found a bug, want a feature?',
    reportFeedbackTitle: 'Report a bug or request a feature on GitHub',
  },
};

const EN_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Formats date into localized string:
 * - 'cs': 15. 5. 2024
 * - 'en': 15 May 2024
 */
export function formatLocalizedDate(dateStr?: string, locale: Language = 'en'): string {
  if (!dateStr) return '';

  const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    if (locale === 'en') {
      return `${day} ${EN_MONTHS[month - 1]} ${year}`;
    }
    return `${day}.\u00A0${month}.\u00A0${year}`;
  }

  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const day = d.getDate();
    const month = d.getMonth() + 1;
    const year = d.getFullYear();
    if (locale === 'en') {
      return `${day} ${EN_MONTHS[month - 1]} ${year}`;
    }
    return `${day}.\u00A0${month}.\u00A0${year}`;
  }

  return dateStr;
}
