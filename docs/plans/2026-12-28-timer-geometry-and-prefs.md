# Plan: timer geometry and display preferences (#46, #42, #48)

**Status:** in progress — tracked in #46
**Issue:** #46, #42
**Docs:** [../brainstorms/2026-08-17-class-timer.md](../brainstorms/2026-08-17-class-timer.md), ADR 0003 in `docs/DESIGN.md`

## Scope (Decision #7 Wave 1 — PR A)

1. **Pure timer geometry and readout helpers in `src/shared/clock/timer.ts`** (re-exported via `src/shared/clock/index.ts`, DOM-free):
   - Constants and types: `TIMER_STYLES` (`'bands' | 'pie'`), `TIMER_DIRECTIONS` (`'empties' | 'fills'`), `TIMER_PRESET_MINUTES` (`[1, 2, 5, 10, 20]`), `TIMER_INNER_RADIUS = 52`, `TIMER_OUTER_RADIUS = 240`.
   - `timerBandStepSeconds(durationSeconds)`: `60s` up to `9 min`, `300s` up to `45 min`, `600s` up to `120 min` (`6` bands at `60 min`, `12` bands at `120 min`), and `Math.ceil(durationSeconds / (12 * 60)) * 60` above `120 min` so total band count never exceeds `12` and hits `3600s` at `12h`.
   - `planTimerBands(durationSeconds, remainingSecs, direction, options)`: equal-area ring radii `sqrt(rInner^2 + (k / bandCount) * (rOuter^2 - rInner^2))` with optional capped radial gap inset at interior boundaries; `'empties'` drains outside-in (odd remainder spent first on the outermost band), `'fills'` builds inside-out monotonically from `t = 0` to `t = durationSeconds`.
   - `planTimerPie(durationSeconds, remainingSecs, direction)`: `{ fraction, sweepDegrees, remainingFraction, elapsedFraction }` clamped to `[0, 1]` and `[0, 360]`.
   - `effectiveTimerShowDigital(preference, durationSeconds, remainingSecs)`: `true` when `preference` is `true`, `timerBandStepSeconds(durationSeconds) > 60` (scaled bands), or `remainingSecs <= 60` (final minute).
   - `formatTimerReadout(remainingSecs)` (`MM:SS` / `H:MM:SS`) and `formatTimerPillReadout(remainingSecs)` (`00:00`, `:SS`, `M:SS`, `H:MM:SS`), rounding fractional seconds upward via `Math.ceil(Math.max(0, remainingSecs))`.
   - `restartTimer(state, now)` via `startTimer(state.durationSeconds, now)`.

2. **Timer display preferences in `src/shared/preferences.ts`:**
   - `timerStyle`: `oneOf<TimerStyle>("bands", TIMER_STYLES_LOCAL)`
   - `timerDirection`: `oneOf<TimerDirection>("empties", TIMER_DIRECTIONS_LOCAL)`
   - `timerShowDigital`: `flag(true)`
   - Uses `import type` and local constant arrays (`TIMER_STYLES_LOCAL`, `TIMER_DIRECTIONS_LOCAL`) per ADR 0003 so `build/Code.gs` carries zero `shared/clock` runtime code; parity specs in `src/shared/preferences.test.ts` keep the local lists aligned with `shared/clock`.

## Verification

- `npm run check-types`, `npm run check-plans`, `npm run build` (verify `build/Code.gs` has zero `shared/clock` runtime leakage), `npm test`.

## Out of scope

- Top-bar timer pill, setup popover, and clear confirmation modal (sibling PR B: #47, #48).
- SVG dial rendering of bands/pie, readout overlay, completion audio wiring, and `main.ts` integration (Wave 2).
