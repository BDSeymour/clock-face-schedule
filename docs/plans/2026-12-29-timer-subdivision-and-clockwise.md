# Clean Timer Face Subdivision and Clockwise Emptying

**Status:** in progress — PR pending for #270, #272
**Issue:** #270, #272
**Docs:** ADR 0015 (`docs/DESIGN.md`), Decision #1 ruling (`#272` comment 1)

## Scope

1. **Clockwise emptying (#270):** Render `empties` arcs and pie sectors over `[360 - sweepDegrees, 360]` so the emptying leading edge advances clockwise from 12 o'clock (`0° -> 90° -> 180° -> 270° -> 360°`), matching `fills` mode and the analog clock hands.
2. **Option C guarded proportional-remainder bands (#272):**
   - `<= 60s` timers render `1` full-face band with capacity `durationSeconds` (`0° <-> 360°`).
   - `> 60s` timers keep round inner bands (`60s` / `300s` / `600s`) and either absorb small trailing remainders (`< 25%` of step) into the outermost full band (preventing sub-pixel sliver rings like `0.5u` at `5m 02s` or `1.1u` at `1m 01s`) or render a proportional-area outermost band sweeping `0° <-> 360°`.
   - `formatTimerBandScaleCaption` labels non-uniform and sub-minute band scales cleanly.
3. **Option P2 pie outer ticks (#272):** `durationSeconds` 1-second ticks (major every 5s, quarters when divisible by 4) for `<= 60s`; `12` clean clock-face ticks (`30°` spacing, 4 quarters emphasized) above `60s`.
4. **Smooth animation (#272):** Drive running timer face updates via `requestAnimationFrame` while the timer view is active and visible, respecting `prefers-reduced-motion: reduce` and cancelling on pause, expiry, tab hide, view switch, or `stop()`.
5. **Sub-minute duration floor (#272, #273):** Lower `TIMER_MIN_DURATION_SECONDS` and `PREFERENCES.timerDurationSeconds` from `60s` to `1s`, keeping presets `1 / 2 / 5 / 10 / 20 min` and letting `-15s` stop cleanly on `00:15` before stepping to `00:01`.

## Verification

- Unit tests in `src/shared/clock/timer.test.ts`, `src/shared/preferences.test.ts`, `src/client/render/timer-face.test.ts`, `src/client/timer-popover.test.ts`, and `src/client/boot-coordinator.test.ts`.
- Full quality gate (`npm run build`, `npm run check-types`, `npm run check-plans`, `npm test`) including `Code.gs` server bundle isolation.
- Headless Chromium visual inspection of `build/preview.html` showing both `bands` and `pie` in `empties` and `fills` modes across sub-minute and remainder durations.
