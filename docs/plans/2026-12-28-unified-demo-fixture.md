# Plan: unified 12h/1h demo fixture

**Status:** in progress — tracked in #212
**Issue:** #212
**Docs:** `README.md`, `docs/plans/2026-08-18-recurring-demo-fixture.md`, & `docs/plans/2026-08-19-one-hour-scale-mode.md`

## Scope (Decision #6 Wave 2 — PR B, `#212`)

Unify the 12-hour and 1-hour demo schedules into **one single day fixture** (`Option A`) so toggling `12h <-> 1h` zooms into a strict subset of the exact same day's events without swapping to an unrelated fictional schedule.

1. **Unified demo fixture (`src/client/sample-events.ts`):**
   - Replace the separate `oneHourSampleEvents` schedule with sub-hour stress cases inside `sampleEvents` in the load-time 1h window `[+2:55, +3:50)` (`t`: 1-min `🟠 Bell` at `3:16..3:17`, `u`: 5-min `🟡 🍎 Snack` at `3:25..3:30`, `v`: 2-min emoji-only `🟤 🎨` at `3:36..3:38`, and `x`: `⚫ Assembly` at `3:46..4:00` crossing `+3:50`, alongside `b` elapsed leading-edge and `n` draining at `+3:00`).
   - Keep peak cluster depth at exactly `4` (`maxRings`, at `a, b, c, k` `1:45..2:00`, which also zooms cleanly onto `1h` at `?now=02:00`) and keep `sampleAllDayEvents` un-tiled (`id: "allday-1"` without copy suffix across seams).
   - Export `UNIFIED_FIXTURE` (with `TWELVE_HOUR_FIXTURE` and `ONE_HOUR_FIXTURE` aliased to it) and make `demoFixture(_scale)` return `UNIFIED_FIXTURE` for both `"12h"` and `"1h"`.
2. **Scale-invariant anchor (`src/client/clock-pin.ts`, `src/client/fixture-refresh.ts`):**
   - `fixtureAnchor(pin, now, _scale)` always anchors to `getDayStart(now)` when displaced and `dialWindow(now, TWELVE_HOUR_SCALE).windowStart` (`now - 3h`) otherwise, regardless of `scale`.
   - Update `fixture-refresh.ts` docstrings for the single unified fixture + scale-invariant anchor.
3. **Tests & README regeneration (`src/client/sample-events.test.ts`, `src/client/fixture-refresh.test.ts`, `src/client/clock-pin.test.ts`, `src/client/pin-table.test.ts`, `src/client/render/analog-clock.test.ts`, `README.md`):**
   - Update `README.md` arc counts (`19` at load/03:00, hourly counts across 03:00–21:00) and document 1h subset zoom behavior while preserving pure LF line endings.
   - Add strict-subset and anchor-invariance tests across scales, load, and displaced pins (`clock-pin.test.ts`, `fixture-refresh.test.ts`, `sample-events.test.ts`), and keep `#180` 24-pin 12h + 1h invariants green with 0 overlaps, 0 band covers, and 0 orphans.
