# Plán dalšího vývoje – MyiNatAnimated

Implementace probíhá postupně krok za krokem s průběžnou kontrolou a potvrzením po každém kroku. Níže jsou uvedeny dokončené kroky vývoje (kroky 1, 1.5, 2 a 2.5 byly dokončeny dříve, kroky 2.75–14 jsou nyní splněny).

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

## Krok 12 opravy

- [x] Při hover na časovou osu má mapa divný flicker a navíc se celá osa trošku zvětší, což posune věci nad ní. Zruš to zvětšení a oprav ten flicker. 
- [x] tlačítka v horním řádku zavazí při split screen mode
- [x] filtr kalendářový je nepoužitelný když je mapa světlá a ne tmavá. Navíc trim range není propojený s kalendářovým trimem (je to ta samá věc, akorát kalendář bere jen dny ne jednotlivá pozorování jako trim) nebo teda funguje to, ale neukáže se to na ose vždy. Musí být zaplý trim a potom vybrat v kalendáři rozsah, aby se to ukázalo na ose, což je špatně. Měl by se vždy trim range upravit když upravuju rozsah v kalendáři. A když kliknu na reset range, měl by se zrušit i trim range na ose.
- [x] při exportu ve split screenu je tam pořád ten box s datumem a počtem pozorování, přesunout ho (jen text, ne celý box) doleva dolů do volného prostoru a zrušit ukazování datumu, pokud přepnu ve splitscreen mode na všechna pozorování. Když jen highlighty, tak se může ukazovat datum právě přidaného bodu. A velikost tohoto textu sjednotit 
- [x] nahradit "čekání na první pozorování" na začátku při exportu. Místo toho tam ať je "MyInatAnimated" krátce o čem to je a nějaký pěkný souhrn o taxon, místa, které je vybraný, nebo prostě o tom datasetu. A něco o mně, kdo to udělal atd. (Po domluvě s uživatelem vždy aktivní bez vypínacího přepínače v Nastavení.)
- [x] bruuuh, zase je tam to, co jsme už opravovali, při rychlém přeletu lokalitami tam je místo rychlejšího odzoomování, moc pomalý odzoom, ale rychlý let. což potom dělá to, že se musí načítat moc tiles, místo toho, aby se načetlo méně tyles při odzoomování. Proporcionálně se to má dít. Když je to let na velké vzdálenosti, ale i tak když je to let na malou vzdálenost, ale je to zrovna při sekvenci, takže ten pohyb je stejně dlouhý a rychlý, jako při tom přeletu na velkou vzdálenost. 

## krok 13 opravy a další
- [x] je potřeba znovu vytvořit hero fotku, místo generického tečkování byc reálně využil screenshot co ti dodám nebo spustil simulaci a vytvořil to staticky, bez použití genAI na fotku, ale jako statickou stránku nebo pdf, plus tam chybí logo aplikace (které je v svg), je tam jen nějaká sračka
- [x] musíme přidat možnost preloadingu fotek když si uživatel zapne split screen mód a zapne zobrazení všech fotek, ať se mu zobrazí otázka, jestli chce pre-load všechny fotky a v jaké kvalitě, nebo nějak ošetřit, aby se fotky stíhaly načítat. 
- [x] u přepínadla all observations/highlights only a u vybírání kvlaity fotek mi chybí svg ikonka
- [x] opravit tlačítka checkboxy co jsou v map display (nebo jinde) aby nebyly generické, ale aby měly custom styl ve stylu zbytku aplikace (možná je to jen problém meho opera prohlizece)
- [x] v settings v temp&camera podtrhnout tečkami jednotlivá nastavení a při hover zobrazit boxík ve kterém bude vysvětlení co to nastavení dělá. 
- [x] do settings přidat nastavení pro flight zoom, takže bude možné nastavit oddálení kamery při letu.
- [x] při přepunití na splitscreen mod nezarovnávat spodní řádek tlačítek doleva, ale doprava. (myslím řádek s tlačítkem zvuku, kvalitou fotek atd.)


## 14
- [x] STATUS_BREAKPOINT při export videa
- [x] změnit svg ikonu pro preload photos tlačítko.