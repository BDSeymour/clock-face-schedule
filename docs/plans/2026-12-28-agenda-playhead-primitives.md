# Plan: agenda playhead math and 5u right-anchored progress bar primitive

**Status:** done — Part 1 shipped in #247; Part 2 shipped in #248
**Issue:** #40
**Docs:** `docs/DESIGN.md` (ADR 0003, ADR 0009), `docs/plans/2026-08-18-shared-event-card.md`, `docs/plans/2026-12-27-flush-swatch-dark-cards.md`

## Scope (Decision #5 Wave 1 — Part 1 of `#40`)

1. **Pure playhead, event-gap, and concurrency-group math (`src/shared/clock/agenda-playhead.ts`):**
   - `formatRemainingDuration(remainingMs)`: formats positive remaining time compactly (`<1m left` for `(0, 60_000)` ms so an active event never reads `0m left`, `<M>m left`, `<H>h left`, `<H>h <M>m left`, and `""` for `<= 0` or non-finite).
   - `eventProgress(startDate, endDate, now)`: computes `{ isActive, remainingMs, remainingFraction }` (`isActive` iff `startMs <= nowMs && nowMs < endMs` with `endMs > startMs`; `remainingFraction` clamped to `[0, 1]`).
   - `findCurrentEventGap(events, now)`: finds the active free-time gap (`"Now · Free"`, `"<dur> until next"` / `"<1 min until next"`) when no non-all-day timed event is running and at least one timed event lies ahead, anchoring `remainingFraction` from the latest same-day ended event if present (otherwise `1`).
   - `findConcurrentGroups(items)`: identifies contiguous connected components of sorted overlapping agenda items (`a.startMs < b.endMs && b.startMs < a.endMs`, touching endpoints excluded) spanning `>= 2` cards, ready for Wave 2's mirrored clock-facing G1 concurrency spine.
   - Kept out of `src/shared/clock/index.ts` in Wave 1 so `build/Code.gs` remains at `17,543` B (`0` B delta).
2. **5u white right-anchored bottom progress bar primitive (`src/client/render/event-card.ts`):**
   - Export `PROGRESS_BAR_HEIGHT = 5` and `PROGRESS_BAR_FILL = "#ffffff"` (calm white remaining time instead of red urgency).
   - Add optional `progressRemaining?: number` and `"gap"` surface variant (`variant?: "single" | "list" | "gap"`) on `EventCardParams`.
   - When `progressRemaining` is finite, render a full-width `5u` recessed dark track (`BAND_BACKGROUND` at `0.55` opacity) and a right-anchored `#ffffff` fill (`x = x + width - barWidth`, `barWidth = roundCoord(width * clampedRemaining)`) clipped to the card's rounded rectangle (`<clipPath id="${idPrefix}-clip-${id}">`), shift text vertical center upward by `PROGRESS_BAR_HEIGHT / 2` so text stays centered in `height - 5u`, and keep all existing callers (`progressRemaining === undefined`) 100% pixel-identical.
