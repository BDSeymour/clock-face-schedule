# Timer View, Face Renderer, and Skylight Integration (Wave 2)

**Status:** in progress — tracked in #42
**Issue:** #42, #46, #47, #48
**Docs:** [../brainstorms/2026-08-17-class-timer.md](../brainstorms/2026-08-17-class-timer.md), ADR 0004, ADR 0008, ADR 0009 in `docs/DESIGN.md`

## Scope (Decision #7 Wave 2)

1. **Full 600×600 SVG timer face + under-timer controls (`src/client/render/timer-face.ts`):**
   - Renders inside `.timer-view-shell` with a `600×600` SVG (`data-testid="timer-face-svg"`) and `.timer-controls` touch row (`min-height: 2.75rem`).
   - **Equal-Area Bands (`style === 'bands'`):** Uses `planTimerBands` (`TIMER_INNER_RADIUS = 52`, `TIMER_OUTER_RADIUS = 240`, `3u` radial gap), subtle `--card` track rings (`--border` outline), calm blue `#38bdf8` full annulus and clockwise-sweeping active arcs, and 12/3/6/9 outer ticks (`r = 252..262`).
   - **Solid Pie (`style === 'pie'`):** Uses `planTimerPie` over a `--card` face circle with perimeter minute/quarter ticks (`12/3/6/9` accented) and a `#38bdf8` sector sweeping clockwise from 12 o'clock.
   - **Digital Readout & Status:** Honors `effectiveTimerShowDigital` with centered tabular-nums `MM:SS` / `H:MM:SS` inside a dark `--card` center badge (`r = 48` or pill for `>= 1h`), `"PAUSED"` subtitle when paused, quiet `N min / band` caption when scaled, and calm blue pulsing ring (`#38bdf8` / `#7dd3fc`, static under `prefers-reduced-motion: reduce)`) + `00:00` + `"TIME'S UP"` when expired.
   - **Under-timer Controls:** Running (`Pause`, `Restart`, `Clear`), Paused (`Resume`, `Restart`, `Clear`), Expired (`Dismiss`, `Restart`).

2. **End-to-end Skylight integration (`src/client/main.ts`, `static/Styles.html`):**
   - Dynamically mounts `<div id="timer-view" hidden>` after `#dial` in `#board` without modifying `static/Index.html`, leaving `#panel` intact across side-column and bottom-strip layouts.
   - Wires `teacherBar`'s `onTimerClick` to toggle `timerSetupPopover` when idle (persisting `timerDurationSeconds`, `timerStyle`, `timerDirection`, `timerShowDigital`, `timerMuted` and unlocking Web Audio synchronously inside the `Start` click handler) and toggle between `"timer"` and `"clock"` views when active.
   - Drives `tick`, `shouldPlayCompletionCue`, `playCompletionCue` + auto-switch to `"timer"` view on expiration inside the existing `TICK_INTERVAL_MS` interval, and guards `measureLabelMargin` / `trackBoardLayout` when `#dial` is hidden.

## Verification

- `npm run check-types`, `npm run check-plans`, `npm run build`, `npm test`
- Headless Chromium rendering at `1920×1080` and `1024×768` across Bands, Clock view live pill, Pause, Clear dialog, Pie, and Expired calm-blue end state.
