# Plán dalšího vývoje – MyiNatAnimated

Implementace probíhá postupně krok za krokem s průběžnou kontrolou a potvrzením po každém kroku. Níže jsou uvedeny dokončené kroky vývoje (kroky 1, 1.5, 2 a 2.5 byly dokončeny dříve, kroky 2.75–11 jsou nyní splněny).

## Krok 2.75 – Doladění ovládání přehrávače, překryvu oken a kalibrace Auto presetu

- [x] **Kliknutí do mapy pro Play/Pause:** Kliknutí bez tažení (`<= 6 px`, `< 450 ms`) v prostoru mapy přepne přehrávání stejně jako mezerník (`src/components/Player.tsx`).
- [x] **Oprava překryvu středového tlačítka Play:** Nastavení kontextu vrstvení (`z-index`) spodní lišty a skrytí velkého středového tlačítka Play při otevřeném vyskakovacím okně (`TimingControlsPopover`, výběr stylu mapy, exportní a debug modál) v `src/components/Player.tsx` a `src/components/TimingControlsPopover.tsx`.
- [x] **Vyvážená kalibrace Auto presetu a kamery:** Zklidnění automatického tempa (cca `6,0 bodů/s` při 500 pozorováních místo `10,5 bodů/s`), mírnější výchozí přiblížení sekvencí (`14,1`), pozvolnější postupný zoom (`+0,12 úrovně/s`), snížení prahu obloukového přeletu na `6,5 km` a klidnější časy přeletů (`src/engine/timelineBuilder.ts`, `src/engine/cameraDirector.ts`, `src/engine/cameraDirector.test.ts`).

## Krok 3 – Režim rozdělené obrazovky (Split-Screen: vlevo fotka, vpravo mapa)

- [x] **Přepínač rozložení v přehrávači i exportu:** Volba mezi plovoucí kartou na mapě a rozdělenou obrazovkou (vlevo velká fotografie pozorování a metadata, vpravo mapa s body) s možností zobrazit snímky pro vybrané highlighty nebo pro všechna pozorování s fotografií.
- [x] **Adaptace na poměry stran:** Zobrazení vedle sebe pro `16:9` a `1:1`, zobrazení nad sebou pro vertikální formát `9:16`.
- [x] **Přednačítání fotek a deterministický export:** Správce mezipaměti snímků (`PhotoCacheManager`) a přímé vykreslování rozděleného panelu do exportního plátna pro MP4, GIF a APNG (`src/engine/photoCache.ts`, `src/engine/videoExporter.ts`, `src/engine/dopamineCanvas.ts`, `src/components/Player.tsx`).

## Krok 4 – Filtry taxonu a regionu, import z iNaturalist URL a rozšíření výběru pozorování

- [x] **Našeptávač taxonu a regionu:** Vyhledávání konkrétních taxonů a geografických oblastí (míst) přímo ve formuláři `src/components/SearchForm.tsx` přes iNaturalist API v1.
- [x] **Import filtrů z iNaturalist URL:** Vložení odkazu z webu iNaturalist s automatickým rozparsováním parametrů (uživatel, taxon, místo, datum) do vyhledávacího formuláře (`src/utils/inatUrlParser.ts`).
- [x] **Vyhledávání bez uživatelského jména:** Možnost načíst pozorování čistě podle filtrů (např. taxon + region + období) s výchozím stropem 1 000 záznamů a tlačítkem pro dočtení dalších.
- [x] **Vylepšení `HighlightPicker`:** Přepínač pro zobrazení všech načtených pozorování, klientské filtrování a tlačítko „Vybrat vše“ (`src/components/HighlightPicker.tsx`).

## Krok 5 – Náhled pro sociální sítě (Open Graph a Twitter/X meta tagy)

- [x] **Statický náhledový obrázek:** Vytvoření `public/og-image.png` (`1200×630 px`) v tmavém vizuálním stylu aplikace.
- [x] **Meta tagy v `index.html`:** Doplnění `og:title`, `og:description`, `og:image`, `og:type` a `twitter:card` (`summary_large_image`) pro pěkný náhled při sdílení odkazu.

## Krok 6 – Interaktivní klikání na body pozorování při pozastavené animaci

- [x] **Hit-testing bodů na mapě při pauze:** Při pozastaveném přehrávání umožnit kliknutí na kterýkoliv již přidaný bod pozorování na mapě (`src/engine/hitTest.ts`, `src/components/Player.tsx`).
- [x] **Informační karta s odkazem na iNaturalist:** Zobrazení karty s fotografií, vědeckým názvem (kurzívou pro rod a druh), datem a tlačítkem se šipkou vpravo nahoru (`ArrowUpRight` inline SVG) jako hypertextovým odkazem na `https://www.inaturalist.org/observations/{id}` (`src/components/ObservationDetailCard.tsx`).
- [x] **Souhra s kliknutím pro Play/Pause:** Kliknutí na bod otevře či přepne detail pozorování bez spuštění přehrávání; kliknutí mimo body zavře otevřenou kartu nebo přepne Play/Pause.

## Krok 7 – Klikatelný kalendář v přehrávači a ořez rozsahu na časové ose

- [x] **Klikatelné tlačítko kalendáře v horní liště přehrávače:** Přeměnit stávající statický ukazatel data (`Calendar` + datum v `src/components/Player.tsx`) na interaktivní tlačítko, které otevře kalendář (`src/components/DateRangeCalendar.tsx`) omezený na rozsah nahraných dat se zvýrazněním dnů s pozorováními.
- [x] **Výběr jednotlivého dne i rozsahu dnů z nahraných dat:** Umožnit kliknutím v kalendáři vybrat jeden den nebo souvislé období a tlačítkem výběr resetovat zpět na celý nahraný dataset; animace, kamera i statistiky se okamžitě přepočítají pouze pro vybraný podmnožinový rozsah bez nového dotazování API.
- [x] **Omezení rozsahu přímo na časové ose:** Přidat pod časovou osu v ovládacím panelu tlačítko pro nastavení výřezu na ose (`src/components/TimelineScrubber.tsx`, `src/components/Player.tsx`), které zobrazí posuvné hraniční úchyty začátku a konce rozsahu (včetně možnosti rychlého zrušení omezení).
- [x] **Synchronizace kalendáře, časové osy a exportu:** Obousměrně sladit omezení rozsahu s přehráváním a zajistit, aby export do MP4/GIF/APNG vyrenderoval přesně vybraný výřez (`src/engine/timelineSlice.ts`).

## Krok 8 – Opravy a vylepšení

- [x] **Zlepšení čitelnosti:** Zvětšení drobného textu a zlepšení kontrastu karet i ovládacích prvků (`src/engine/dopamineCanvas.ts`, UI komponenty).
- [x] **Paměť stylu mapy:** Ukládání posledního použitého mapového podkladu do `localStorage` (`myinat_map_style`).
- [x] **Zvukové sady:** Přidání 2 nových sad zvuků (`taxon` – Hlasy taxonů podle skupiny organizmů, `zen` – Lesní ticho) v `src/engine/soundEngine.ts` a propojení s živým přehrávačem i exportem MP4.
- [x] **Přejmenování na Settings / Nastavení:** Přejmenování tlačítka a panelu `Pacing` na `Settings` / `Nastavení` (`src/i18n/translations.ts`, `src/components/TimingControlsPopover.tsx`).

## Krok 9 – Rozšířené nastavení zobrazení map

- [x] **Další nastavení zobrazení mapy:** 7 přepínačů a voleb pro OpenFreeMap podklady přímo v nabídce stylu mapy (místní názvy, jazyk popisků, silnice a železnice, hranice, body zájmu, 2D budovy a zástavba, 3D budovy a náklon kamery) s uložením do `localStorage` a aplikací i při exportu (`src/engine/mapStyleController.ts`, `src/components/Player.tsx`).

## Krok 10 – Slučování překrývajících se bodů podle přiblížení

- [x] **Přepínač slučování v Nastavení:** Doplnění přepínače v sekci Seskupování bodů (`TimingControlsPopover.tsx`), který sloučí prostorově překrývající se body v rámci aktuální úrovně přiblížení se zachováním všech highlightů a přesných souhrnných statistik (`src/engine/overlapCombiner.ts`, `src/engine/timelineBuilder.ts`, `src/engine/dopamineCanvas.ts`).

## Krok 11 – Sdílení filtrů a stavu přes URL (query parametry)

- [x] **Načítání filtrů z URL při startu:** Přes `URLSearchParams` načtení parametrů kompatibilních s iNaturalist API (`user_id`, `taxon_id`, `place_id`, `d1`, `d2`, `all_dates`) i nastavení přehrávače (`sequence`, `filter_obscured`, `filter_isolated`, `autoload`), předvyplnění formuláře a jednorázové automatické spuštění načtení (`src/utils/urlParams.ts`, `src/components/SearchForm.tsx`, `src/App.tsx`).
- [x] **Průběžná synchronizace URL a tlačítko pro sdílení:** Průběžná aktualizace query parametrů přes `window.history.replaceState` se zachováním relativní cesty pro GitHub Pages a tlačítko pro zkopírování sdíleného odkazu do schránky.
