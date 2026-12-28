# Plan: global 12h/24h time format preference and formatter

**Status:** in progress — Part 1 shipped in #238; Part 2 tracked in #169
**Issue:** #169
**Docs:** ADR 0003 (client-owned clock layer, server bundle boundary) & ADR 0008 (top bar discipline)
in `docs/DESIGN.md`

## Scope (Part 1 of Decision #2)

1. **Pure formatter (`src/shared/clock/time-format.ts`, re-exported from `src/shared/clock/index.ts`):**
   - `TimeFormat = "12h" | "24h"`, `TIME_FORMATS`, `TimeSegment`, `SUPERSCRIPT_SCALE = 0.55`.
   - `formatClockTimeSegments` and `formatClockTimeRangeSegments`:
     - `24h`: zero-padded `HH:MM` and `HH:MM–HH:MM` (en-dash `–`).
     - `12h`: unpadded `H:MM` with superscript `A`/`P` (rendered downstream at `0.55×`, Semi-Bold
       `600`); same-half ranges carry one trailing superscript, cross-half ranges (crossing noon or
       midnight) carry a superscript after each end.
   - Plain-text equivalents (`formatClockTime`, `formatClockTimeRange` using `ᴬ`/`ᴾ`) and
     `timeSegmentsVisualWidth(segments, superscriptScale = 0.55)` for downstream layout budgeting.
2. **Preference registration (`src/shared/preferences.ts`):**
   - `PREFERENCES.timeFormat` defaulting to `"12h"`, settings/preference-only (no top-bar toggle).
   - Uses `import type { TimeFormat }` and a local value list checked for parity in
     `src/shared/preferences.test.ts`, keeping `src/shared/clock` runtime modules out of `Code.gs`
     (ADR 0003).
3. **URL override wiring (`?timeFormat=12h|24h`):**
   - `src/server/main.ts` passes `timeFormatParam` as authored; `static/Index.html` emits
     `data-time-format="<?= timeFormatParam ?>"` unconditionally.
   - `src/client/main.ts` resolves `chosenTimeFormat(mount, preferences)` via `resolveOverride` and
     reports it in `?check=1` diagnostics. The analog dial's centre `AM`/`PM` indicator stays
     unchanged in both modes.

## Remaining for #169

- Part 2: render formatted event start/end time ranges on agenda panel cards and any other surfaces
  decided in #169 once card-surface updates (#176) land.
