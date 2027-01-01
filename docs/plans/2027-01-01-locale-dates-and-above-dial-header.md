# Locale-Aware Date Formatting & Shared Above-Dial Header Slot

**Status:** in progress — tracked in #283, #298
**Issue:** #283, #298
**Docs:** Owner Ruling Decision #9 (`docs/plans/artifacts/decision-9-locale-dates-and-header.html`)

## Scope (Locked Decision #9: DT1-A through DT4-A)

- **DT1-A (Shared Above-Dial Header Slot & `PREFERENCES.showDate`):**
  - Register `showDate: flag(true)` in `src/shared/preferences.ts` (preserving `[A-Za-z0-9;=]` wire invariant and ADR 0003 `Code.gs` isolation), wire `?showDate=` through `doGet` → `static/Index.html` (`data-show-date`) → `boot-coordinator.ts`, and expose `"Date header"` in `side-drawer.ts` (`Display preferences`, live in-place toggle + Reset to defaults).
  - Mount one centered above-dial header slot (`src/client/dial-header.ts`, `#dial-header`) absolutely inside `#dial`'s upper vertical `--label-frame` margin (**0.0 px** dial height loss; `#dial` remains `833.8 px` on `1920×1080` healthy boards per ADR 0009 / `#268` S1).
  - Move `#277`'s Bright Fuchsia F4 Preview pill out of `#bar` (`teacher-bar.ts`) into `#dial-header`, clearing `#bar` for `☰` + future `🔒` (`#293`).
  - Enforce a centered top-band 12:00 floating-card clearance guard (`headerClearanceLimit` / `clampCardBelowHeader` in `src/shared/clock/clamp-label.ts`, threaded through `floating-label.ts` and `analog-clock.ts`) so overflowing cards near 12 o'clock never brush the live date readout or F4 Preview pill.
- **DT2-A & DT4-A (`src/shared/clock/date-format.ts`):**
  - Pure literal-table module (zero `Intl.DateTimeFormat` instances; tree-shakes completely out of `build/Code.gs`, ADR 0003).
  - Exact pilot classroom strings for `en` (`en-US`), `es` (`es-US`), and `zhHans` (`zh-Hans`, space + elementary `星期` form):
    - `formatHeaderDate`: `Tuesday, September 15` · `martes, 15 de septiembre` · `9月15日 星期二` (`#f2f4f8` on `#0c0e12`, `17.54:1` AAA).
    - `formatCompactDate`: `Tue, Sep 15` · `mar, 15 de sept` · `9月15日 星期二`.
    - `formatFullDate`: `Tuesday, September 15, 2026` · `martes, 15 de septiembre de 2026` · `2026年9月15日 星期二`.
    - `formatNumericDate`, `formatLocaleTime`, `formatLocaleDateTime`, `isSameCalendarDay`.
  - Eliminate bare OS-locale `toLocaleDateString()` / `toLocaleTimeString()` / `toLocaleString()` calls in `time-source.ts`, `schedule-status.ts`, `preview-controls.ts`, `side-drawer.ts` (`formatSyncTime`), `analog-clock.ts` (`describe`), `main.ts` (`formatAbandonedTimestamp`), and display localized dates in `event-details-card.ts` for non-today / preview dates.
- **DT3-A (`#277` Drawer Picker Live Target-Locale Echo):**
  - Pair the native `<input type="datetime-local">` in `src/client/preview-controls.ts` with a live target-locale formatted echo (`data-testid="preview-locale-echo"`) directly beneath it, updating on input changes, `setLocale`, and `setTimeFormat`.

## Out of Scope

- `#284` (full UI chrome translation — Wave 6C)
- `#293` (PIN lock — Wave 7)

## Verification Plan

- `npm run check-types`, `npm run build`, `npm run check-plans`, `npm test`
- Confirm `build/Code.gs` only gains `PREFERENCES.showDate` + `showDateParam` plumbing (zero date-format tables or `Intl` leaked into `Code.gs`)
- Headless Chromium visual check on `build/preview.html?now=04:15&freeze=1` (`#status` hidden) at `1920×1080` and `1920×1200` for `en`, `es`, `zhHans`, active Preview mode with drawer live echo, and a 12:00 overflowing floating-card stress case.
