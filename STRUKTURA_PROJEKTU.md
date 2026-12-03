# Struktura projektu MyiNatAnimated

Přehled adresářové struktury a role jednotlivých modulů v aplikaci.

```
MyiNatAnimated/
├── .github/
│   └── workflows/
│       └── deploy.yml              # Automatické nasazení na GitHub Pages
├── dist/                           # Výstupní statický balíček po sestavení (build)
├── public/
│   └── og-image.png                # Statický náhledový obrázek (1200×630 px) pro Open Graph a Twitter/X
├── svg_icons/                      # Samostatné SVG ikony taxonů, řádů a náhledové HTML
├── src/
│   ├── assets/
│   │   └── icons/
│   │       └── taxaIcons.ts        # Vlastní vektorové SVG cesty pro taxony a efekty
│   ├── components/
│   │   ├── AppLogo.tsx             # Vektorové logo aplikace
│   │   ├── DateRangeCalendar.tsx   # Interaktivní kalendář pro výběr období i výřezu datasetu
│   │   ├── DebugReportModal.tsx    # Diagnostický dialog pro export Markdown reportu (Shift+D)
│   │   ├── ExportDialog.tsx        # Dialog pro export MP4, APNG a GIF s volbou rozložení a poměru stran
│   │   ├── HighlightPicker.tsx     # Mřížka pro výběr, filtrování a dočítání highlightů
│   │   ├── ObservationDetailCard.tsx # Detailní karta pozorování po kliknutí na bod při pauze
│   │   ├── Player.tsx              # MapLibre přehrávač s překryvným plátnem, split-screenem a ovládáním
│   │   ├── PrepareProgress.tsx     # Ukazatel průběhu předpočtu časové osy a assetů
│   │   ├── SearchForm.tsx          # Formulář s našeptávačem taxonu/regionu, importem URL a sdílením
│   │   ├── SpeedSlider.tsx         # Ovladač rychlosti přehrávání a exportu
│   │   ├── SplitPhotoPanel.tsx     # Levý/horní panel s fotografií a metadaty pro split-screen režim
│   │   ├── SplitPreloadDialog.tsx  # Dialog pro volbu přednačtení všech fotografií ve split-screen režimu
│   │   ├── TimelineScrubber.tsx    # Časová osa s podporou hraničních úchytů pro ořez rozsahu
│   │   └── TimingControlsPopover.tsx # Popover Nastavení (tempo, kamera, seskupování bodů, zvukové sady)
│   ├── engine/
│   │   ├── apngExporter.ts         # Deterministický snímkový export do formátu APNG
│   │   ├── cameraDirector.ts       # Výpočet a interpolace trajektorie, sekvencí a zoomu kamery
│   │   ├── dopamineCanvas.ts       # Vykreslování bodů, tras, karet highlightů, HUD a split-screen panelu
│   │   ├── gifExporter.ts          # Deterministický snímkový export do formátu GIF
│   │   ├── hitTest.ts              # Prostorové vyhledání bodu pozorování pod kurzorem při pauze
│   │   ├── mapStyleController.ts   # Řízení 7 vlastností zobrazení OpenFreeMap vrstev a localStorage paměť
│   │   ├── overlapCombiner.ts      # Slučování prostorově překrývajících se bodů podle přiblížení
│   │   ├── photoCache.ts           # Omezená LRU mezipaměť fotografií podle ID a kvality pro split-screen
│   │   ├── projectionClip.ts       # Ořez tras a bodů proti frustu kamery MapLibre
│   │   ├── soundEngine.ts          # Procedurální Web Audio syntezátor se 3 zvukovými sadami (classic, taxon, zen)
│   │   ├── spriteAtlas.ts          # Vykreslení SVG cest a omezené paralelní přednačítání fotografií
│   │   ├── tilePreloader.ts        # Přednačtení mapových dlaždic podél trasy animace
│   │   ├── timelineBuilder.ts      # Mapování událostí na časovou osu, auto preset a zvukové podněty
│   │   ├── timelineSlice.ts        # Obousměrná synchronizace časového výřezu mezi kalendářem a osou
│   │   └── videoExporter.ts        # Export do MP4 (H.264 + AAC) přes WebCodecs a mp4-muxer
│   ├── i18n/
│   │   └── translations.ts         # Překlady CZ / EN s podporou české mikrotypografie
│   ├── services/
│   │   ├── cache.ts                # Správa IndexedDB mezipaměti dotazů na pozorování
│   │   ├── debugReportBuilder.ts   # Sestavení diagnostických dat o kameře a viditelnosti bodů
│   │   ├── demoData.ts             # Ukázková data pro okamžité spuštění bez zadání účtu
│   │   ├── feedback.ts             # Generování předvyplněného odkazu pro GitHub Issue
│   │   ├── highlightScorer.ts      # Bodovací algoritmus a výběr reprezentativních nálezů
│   │   ├── inatApi.ts              # Komunikace s iNaturalist API v1 (pozorování, taxony, oblasti)
│   │   ├── logger.ts               # Strukturované logování do terminálu a konzole
│   │   ├── requestQueue.ts         # Fronta požadavků se zpožděním 1,1 s a exponenciálním backoffem
│   │   └── spatialFilter.ts        # Detekce a filtrování prostorově osamocených pozorování
│   ├── types/
│   │   ├── export.ts               # Datové typy pro export, split-screen a nastavení zobrazení mapy
│   │   ├── gifenc.d.ts             # Typové definice pro knihovnu gifenc
│   │   ├── inat.ts                 # Typové modely iNaturalist API entit a vyhledávacích filtrů
│   │   └── timeline.ts             # Modely pro časovou osu, kameru, výřez a zvukové podněty
│   ├── utils/
│   │   ├── inatUrlParser.ts        # Parser odkazů z webu iNaturalist na parametry vyhledávání
│   │   ├── taxonomy.ts             # Pravidla binomické nomenklatury (kurzíva pro rody a druhy)
│   │   └── urlParams.ts            # Čtení a synchronizace URL query parametrů aplikace
│   ├── App.tsx                     # Hlavní aplikační stavový orchestrátor a URL synchronizace
│   ├── index.css                   # Globální styly Tailwind CSS
│   └── main.tsx                    # Vstupní bod React aplikace
├── index.html                      # HTML šablona aplikace včetně Open Graph a Twitter/X meta tagů
├── netlify.toml                    # Konfigurace sestavení a přesměrování pro Netlify
├── package.json                    # Konfigurace závislostí a skriptů
├── PLANS.md                        # Plán vývoje a evidence dokončených kroků
├── postcss.config.js               # Konfigurace PostCSS
├── STRUKTURA_PROJEKTU.md           # Dokumentace adresářové struktury projektu
├── tailwind.config.js              # Konfigurace Tailwind CSS a palety taxonů
├── tsconfig.json                   # Konfigurace TypeScript kompilátoru
└── vite.config.ts                  # Konfigurace sestavení Vite s relativní bází ./
```
