# Display Locale Preference: Times, Period Indicator & Durations

**Status:** in progress — tracked in #282
**Issue:** #282
**Docs:** Owner Ruling Decision #8 (`docs/plans/artifacts/decision-8-locale-time-duration.html`)

## Scope (Locked Decision #8: L1-A through L5-A)

- **L1-A:** Register `PREFERENCES.locale` (`"en"` | `"es"` | `"zhHans"`) in `src/shared/preferences.ts` preserving `[A-Za-z0-9;=]`, map to BCP 47 tags (`"en-US"`, `"es-US"`, `"zh-Hans"`) in `src/shared/clock/locale.ts`, wire `?lang=` through `doGet` → `Index.html` (`data-lang`) → `boot-coordinator.ts`, update `document.documentElement.lang` dynamically, and expose native endonyms (`English`, `Español`, `中文 (简体)`) in `side-drawer.ts`.
- **L2-A:** Keep `PREFERENCES.locale` strictly orthogonal to `PREFERENCES.timeFormat` (`12h` / `24h`).
- **L3-A (amended by Owner Ruling Option E):** Generalize `TimeSegment` for uniform `12h` cross-noon formatting (`en` `11:30ᴬ–12:15ᴾ`, `es` `11:30ᵃ–12:15ᵖ`, `zhHans` `0.65×` baseline-aligned prefix `上午11:30–下午12:15`, all `24h` `HH:MM–HH:MM`), with bounded time-line auto-scaling (`MIN_TIME_LINE_SCALE = 0.85`) when a narrow `183u` line overflows `textAreaWidth` so authentic `上午`/`下午` never abbreviate or drop, keeping `measureTimeSegmentsWidth`, SVG `<tspan>`, and HTML rendering in lockstep.
- **L4-A:** Hide the clock-face center period indicator and its halo in `24h` mode across all locales; show localized `AM`/`PM`, `a. m.`/`p. m.`, or `上午`/`下午` in `12h` mode with live `setTimeFormat` and `setLocale` updates.
- **L5-A:** Localize `formatEventDuration`, `formatRemainingDuration`, gap subtitles, and `formatTimerBandScaleCaption`, threading `locale` through `arc-title-layout.ts`, `event-arc.ts`, `analog-clock.ts`, `agenda-panel.ts`, `event-details-card.ts`, `timer-face.ts`, and `boot-coordinator.ts`.

## Out of Scope

- `#283` (dates / above-dial header — Wave 6B)
- `#284` (full UI chrome string catalog & translated demo fixtures — Wave 6C)

## Verification Plan

- `npm run check-types`, `npm run build`, `npm run check-plans`, `npm test`
- Confirm `build/Code.gs` carries only `PREFERENCES.locale` + `langParam` plumbing (no locale tables)
- Headless Chromium visual check on `build/preview.html?now=04:15&freeze=1` (`#status` hidden) at `1920×1080` and `1920×1200` (narrow `183u`) for `lang=es`, `lang=zhHans`, `lang=zhHans&timeFormat=24h`, and open drawer Language picker.
