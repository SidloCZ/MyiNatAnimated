# Plán dalšího vývoje – MyiNatAnimated

Implementace probíhá postupně krok za krokem s průběžnou kontrolou a potvrzením po každém kroku. Níže jsou uvedeny rozpracované a dosud nesplněné kroky (kroky 1, 1.5, 2 a 2.5 jsou již dokončeny).

## Krok 2.75 – Doladění ovládání přehrávače, překryvu oken a kalibrace Auto presetu (rozpracováno)

- [ ] **Kliknutí do mapy pro Play/Pause:** Kliknutí bez tažení (`<= 6 px`, `< 450 ms`) v prostoru mapy přepne přehrávání stejně jako mezerník (`src/components/Player.tsx`).
- [ ] **Oprava překryvu středového tlačítka Play:** Nastavení kontextu vrstvení (`z-index`) spodní lišty a skrytí velkého středového tlačítka Play při otevřeném vyskakovacím okně (`TimingControlsPopover`, výběr stylu mapy, exportní a debug modál) v `src/components/Player.tsx` a `src/components/TimingControlsPopover.tsx`.
- [ ] **Vyvážená kalibrace Auto presetu a kamery:** Zklidnění automatického tempa (cca `6,0 bodů/s` při 500 pozorováních místo `10,5 bodů/s`), mírnější výchozí přiblížení sekvencí (`14,1`), pozvolnější postupný zoom (`+0,12 úrovně/s`), snížení prahu obloukového přeletu na `6,5 km` a klidnější časy přeletů (`src/engine/timelineBuilder.ts`, `src/engine/cameraDirector.ts`, `src/engine/cameraDirector.test.ts`).

## Krok 3 – Režim rozdělené obrazovky (Split-Screen: vlevo fotka, vpravo mapa)

- [ ] **Přepínač rozložení v přehrávači i exportu:** Volba mezi plovoucí kartou na mapě a rozdělenou obrazovkou (vlevo velká fotografie pozorování a metadata, vpravo mapa s body) s možností zobrazit snímky pro vybrané highlighty nebo pro všechna pozorování s fotografií.
- [ ] **Adaptace na poměry stran:** Zobrazení vedle sebe pro `16:9` a `1:1`, zobrazení nad sebou pro vertikální formát `9:16`.
- [ ] **Přednačítání fotek a deterministický export:** Správce mezipaměti snímků (`PhotoCacheManager`) a přímé vykreslování rozděleného panelu do exportního plátna pro MP4 a GIF (`src/engine/videoExporter.ts`, `src/engine/dopamineCanvas.ts`, `src/components/Player.tsx`).

## Krok 4 – Filtry taxonu a regionu, import z iNaturalist URL a rozšíření výběru pozorování

- [ ] **Našeptávač taxonu a regionu:** Vyhledávání konkrétních taxonů a geografických oblastí (míst) přímo ve formuláři `src/components/SearchForm.tsx` přes iNaturalist API v1.
- [ ] **Import filtrů z iNaturalist URL:** Vložení odkazu z webu iNaturalist s automatickým rozparsováním parametrů (uživatel, taxon, místo, datum) do vyhledávacího formuláře.
- [ ] **Vyhledávání bez uživatelského jména:** Možnost načíst pozorování čistě podle filtrů (např. taxon + region + období) s výchozím stropem 1 000 záznamů a tlačítkem pro dočtení dalších.
- [ ] **Vylepšení `HighlightPicker`:** Přepínač pro zobrazení všech načtených pozorování, klientské filtrování a tlačítko „Vybrat vše“ (`src/components/HighlightPicker.tsx`).

## Krok 5 – Náhled pro sociální sítě (Open Graph a Twitter/X meta tagy)

- [ ] **Statický náhledový obrázek:** Vytvoření `public/og-image.png` (`1200×630 px`) v tmavém vizuálním stylu aplikace.
- [ ] **Meta tagy v `index.html`:** Doplnění `og:title`, `og:description`, `og:image`, `og:type` a `twitter:card` (`summary_large_image`) pro pěkný náhled při sdílení odkazu.

## Krok 6 – Interaktivní klikání na body pozorování při pozastavené animaci

- [ ] **Hit-testing bodů na mapě při pauze:** Při pozastaveném přehrávání umožnit kliknutí na kterýkoliv již přidaný bod pozorování na mapě (`src/components/Player.tsx`).
- [ ] **Informační karta s odkazem na iNaturalist:** Zobrazení karty s fotografií, vědeckým názvem (kurzívou pro rod a druh), datem a tlačítkem se šipkou vpravo nahoru (`ArrowUpRight` inline SVG) jako hypertextovým odkazem na `https://www.inaturalist.org/observations/{id}`.
- [ ] **Souhra s kliknutím pro Play/Pause:** Kliknutí na bod otevře či přepne detail pozorování bez spuštění přehrávání; kliknutí mimo body zavře otevřenou kartu nebo přepne Play/Pause.

## Krok 7 – Klikatelný kalendář v přehrávači a ořez rozsahu na časové ose

- [ ] **Klikatelné tlačítko kalendáře v horní liště přehrávače:** Přeměnit stávající statický ukazatel data (`Calendar` + datum v `src/components/Player.tsx`) na interaktivní tlačítko, které otevře kalendář (`src/components/DateRangeCalendar.tsx`) omezený na rozsah nahraných dat se zvýrazněním dnů s pozorováními.
- [ ] **Výběr jednotlivého dne i rozsahu dnů z nahraných dat:** Umožnit kliknutím v kalendáři vybrat jeden den nebo souvislé období (podobně jako na úvodní stránce) a tlačítkem výběr resetovat zpět na celý nahraný dataset; animace, kamera i statistiky se okamžitě přepočítají pouze pro vybraný podmnožinový rozsah bez nového dotazování API.
- [ ] **Omezení rozsahu přímo na časové ose:** Přidat pod časovou osu v ovládacím panelu tlačítko pro nastavení výřezu na ose (`src/components/TimelineScrubber.tsx`, `src/components/Player.tsx`), které zobrazí posuvné hraniční úchyty začátku a konce rozsahu (včetně možnosti rychlého zrušení omezení).
- [ ] **Synchronizace kalendáře, časové osy a exportu:** Obousměrně sladit omezení rozsahu s přehráváním a zajistit, aby export do MP4/GIF vyrenderoval přesně vybraný výřez.

## Krok 8 – Opravy a vylepšení

- [ ] **Zlepšení čitelnosti:** Zvětšit malý text a zlepšit kontrast textu karty.
- [ ] **Paměť:** Ať si to v localstorage pamatuje jaký typ mapy byl naposledy použit.
- [ ] **Zvuky:** Přidat 2 další sety zvuků. Každý set ať má nějakou ideologii. Jeden set ať má zvuky podle spukiny organizmů, co se přidává na mapu.
- [ ] **Přejmenování:** ať se tlačítko Pacing přejmenuje na Settings.

## Krok 9 – Mapy
- [ ] **Další nastavení:** Je možné přidat extra nastavení pro zobrazované mapy? Jako vypnutí místích názvů, jazyka nebo něco dalšího?

## Krok 10 – Přeskočení překrývajících se bodů

- [ ] **Nová tempo možnost:** Před implementací všech těchto kroků, tak mám pocit, že pokud se body moc překrývaly, tak byly přeskočeny a místo všech se ukázal jen jeden a až pak další víc vzdáelný - co se překrývá je podle úrovně přiblížení. Do tlačítka tempo přidej toggle kterým se zapne to zkombinování. 