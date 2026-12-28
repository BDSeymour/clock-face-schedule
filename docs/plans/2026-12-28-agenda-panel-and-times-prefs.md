# Plan: agenda panel and digital-times preferences (#214, #241)

**Status:** in progress — tracked in #214
**Issue:** #214, #241
**Docs:** `docs/plans/2026-12-28-dynamic-agenda-side.md`, ADR 0008 and ADR 0009 in `docs/DESIGN.md`

## Scope (Decision #6 Wave 1 — PR B)

1. **`#214` — `PREFERENCES.showAgendaPanel`** (`flag(true)`, settings-only, no top-bar switch):
   - `main.ts` resolves it with `chosenShowAgendaPanel(mount, stored)` →
     `resolveOverride(PREFERENCES.showAgendaPanel, [templated, query], stored)` over `?panel=1|0`,
     the same four layers as `?durations=`.
   - **The #185 asymmetry is unchanged.** `true` still means "where the board can carry it":
     `resolvePanelLayout` goes on to ask `choosePanelMode`, so no layer can force a column onto a
     board ADR 0009 says is too narrow. `false` hides `#panel` everywhere.
   - `panelPermitted` is still read once at module level, now from the templated wire
     (`decodePreferences(readPreferenceWire(mount))`), so the column drawn and the `?check=1`
     label-margin row cannot disagree. `panelAllowed` stays exported; a test holds it equal to the
     preference resolved over a stored default of `true`.

2. **`#241` — `PREFERENCES.showDigitalTimes`** (`flag(true)`, settings-only, no top-bar switch):
   - `?times=1|0` rides `doGet` (`timesParam`) → `Index.html` (`data-times`) →
     `chosenDigitalTimes(mount, stored)`; `url-parameter-wiring.test.ts` and `index-template.test.ts`
     cover the three-file path.
   - `agendaEntries(..., showDigitalTimes = true)` / `agendaPanel({ showDigitalTimes })`: `false`
     empties `timeSegments` on timed entries and **nothing else** — the duration, the `"min left"`
     wording and the `5u` progress bar belong to other switches. With `?durations=0` as well, a
     card is title-only (plus the playhead bar when active) and more of them fit a column.

3. **`#241` — status banner honours `timeFormat`:**
   - `describeClockPin(pin, today, timeFormat = "12h")` and `describeStatus(status, timeFormat = "12h")`.
     `24h` prints `HH:MM:SS` / `HH:MM`, zero-padded, no AM/PM; `12h` keeps the locale rendering the
     line has always used.

4. **Diagnostics:** `?check=1` gains `agenda panel` and `digital times` rows; a test holds both
   preferences out of `teacherBar`.

## Verification

- `npm run check-types`, `npm run build` (`build/Code.gs` carries no `shared/clock` runtime code),
  `npm run check-plans`, `npm test`.
- Rendered in headless Chromium at 1920×1080: `?times=0`, `?times=0&durations=0`,
  `?timeFormat=24h&now=14:30&freeze=1`, `?panel=0` (each with `now=11:00&freeze=1` where unstated).

## Out of scope

- A settings surface for either preference; they are written by hand into the store until #85's
  follow-ups give the display one.
- Retiring `panelAllowed`, which needs `shared/clock/index.ts` and is left to a hygiene PR.
