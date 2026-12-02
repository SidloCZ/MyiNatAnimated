# SUGGESTIONS.md

Postřehy a náměty zaznamenané během práce na projektu. Nejde o závazný plán, ale o podněty k rozhodnutí.

## Architektura a kód

- [x] **Dvojí způsob lokalizace (ternární výrazy vs. překladové klíče)**
  - **Kde:** `src/components/HighlightPicker.tsx`, `src/components/SearchForm.tsx`, `src/components/ExportDialog.tsx` (a navazující UI komponenty)
  - **Kontext:** Část textů byla řešena přes `translations[locale]`, část přes opakované `locale === 'cs' ? '…' : '…'`. Nové jazyky by vyžadovaly zásah do komponent.
  - **Řešení:** Všechny UI řetězce v celé aplikaci byly přesunuty do `src/i18n/translations.ts` včetně parametrizovaných funkcí.

- [x] **Nevyužité překladové klíče**
  - **Kde:** `src/i18n/translations.ts` (`appTitle`, `changeLanguage`, `dateFromLabel`, `dateToLabel`, `dateAnytime`, `totalObsFound`, `observationsCount`, `prepareTitle`, `startStoryBtn`, `noHighlightsFound`, `identificationsTooltip`, `favesTooltip`, `commentsTooltip`, `prepareMapTiles`, `speedLabel`)
  - **Kontext:** Klíče byly definovány v obou jazycích, ale v kódu se nevyskytovaly. Udržovaly falešný dojem hotové lokalizace.
  - **Řešení:** Použitelné klíče byly zapojeny do UI a zbytečné klíče byly odstraněny.

## UI, UX a frontend

- [x] **Datumová pole bez popisků a bez prázdného stavu výběru**
  - **Kde:** `src/components/SearchForm.tsx`, `src/components/HighlightPicker.tsx`
  - **Kontext:** Pole „Datum od/do“ neměla `<label>` ani `aria-label`, ačkoli hotové klíče `dateFromLabel`/`dateToLabel` existovaly. Výběr highlightů neměl prázdný stav (`noHighlightsFound` se nepoužíval).
  - **Řešení:** Doplněny `aria-label` (i `htmlFor` pro uživatelské jméno) v `SearchForm.tsx` a informativní prázdný stav v `HighlightPicker.tsx`.

## Bugy a potenciální rizika

- [x] **Možný souběh (race condition) v GitHub Actions při deployi Pages v jednom jobu**
  - **Kde:** `.github/workflows/deploy.yml`
  - **Kontext:** Krok `actions/deploy-pages@v4` volaný bezprostředně po `actions/upload-pages-artifact@v3` v tomtéž jobu mohl výjimečně selhat na chybě `No artifacts named "github-pages" were found`, pokud GitHub API nestihlo artefakt zaindexovat.
  - **Řešení:** Workflow rozděleno na dva joby (`build` s uploadem artefaktu a `deploy` s `needs: build`) a odstraněn záložní `peaceiris/actions-gh-pages`.

- [x] **Zastaralé české názvy mapových stylů v `MAP_STYLES`**
  - **Kde:** `src/components/Player.tsx` (`MAP_STYLES`, položka `label`)
  - **Kontext:** Pole `label` v `MAP_STYLES` se v UI nepoužívalo (výběr čerpá z `t.styleDark` apod.).
  - **Řešení:** Nepoužívané pole `label` bylo z `MAP_STYLES` odstraněno (alias `osm` zůstal zachován).

- [ ] **Dvojité vyvolání výběru data a UTC posun pro „Dnes“ v `DateRangeCalendar`**
  - **Kde:** `src/components/DateRangeCalendar.tsx` (`handleGlobalMouseUp`, `handleDayClick`, `todayIso`, `setToday`)
  - **Kontext:** Jedno kliknutí na den spustí jak globální `mouseup` (který při prvním výběru přepne `activeField` z `from` na `to`), tak následný `onClick`, čímž se stejné datum zapíše do obou polí. Zjišťování dnešního data přes `toISOString().slice(0, 10)` navíc používá UTC místo lokálního času.
  - **Návrh řešení:** Zamezit duplicitnímu volání `onSelectDate` při kliknutí (řešit výběr jediným handlerem, případně oddělit kliknutí od tahu myší) a formátovat dnešní datum z lokálního `new Date()` (`getFullYear`, `getMonth`, `getDate`).

- [ ] **Nechronologické pořadí zvukových podnětů (`soundCues`) při vyšším tempu**
  - **Kde:** `src/engine/timelineBuilder.ts` (kolem řádků 222–328)
  - **Kontext:** Zpožděné podněty (`star` s `+0.12 s`, `bubble` s `+0.18 s`) i středové `whoosh` se vkládají do pole `soundCues` v pořadí pozorování bez závěrečného seřazení podle `t`. Při rychlém vkládání bodů se tak může zpožděný tón dostat před čas následujícího `pop` a v sekvenčním přehrávači (`Player.tsx`) se přehrát opožděně nebo přeskočit.
  - **Návrh řešení:** Před vrácením objektu `TimelineData` pole `soundCues` seřadit vzestupně podle `a.t - b.t`.
