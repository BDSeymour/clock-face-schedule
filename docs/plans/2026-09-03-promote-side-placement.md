# Plan: promote side placement and band-clearing locus to default

**Status:** in progress — tracked in #138
**Issue:** #138
**Docs:** `docs/plans/2026-09-02-side-placement-spike.md` (the spike measurements that settled the
fork), `docs/brainstorms/2026-08-21-label-placement-fork.md`, ADR 0009 in `docs/DESIGN.md`

## Decisions locked (Decision #1, Q1.1–Q1.4)

1. **Q1.1 — Default promotion:** `labels = "sides"` and `locus = "clear"` (`bandClearingLocus`)
   become the default floating-label placement and locus in both `analogClock` and `main.ts`.
   `?labels=ring` (defaulting to the legacy 297.84 ring locus when `?locus=` is omitted) and
   `?locus=<number>|wide|clear` remain as query-string overrides for comparison and fallback.
2. **Q1.2 — 16:9 and 16:10 in scope:** Both `1920×1080` and `1920×1200` achieve 0 arc-title covers
   and 0 card overlaps under `bandClearingLocus` (accepting 1 ellipsized line on 16:10 where
   unavoidable).
3. **Q1.3 — Spike defaults locked:** Right-half arcs to the right sector, left-half to the left,
   angular order over `[45°, 135°]` and its mirror, board-solved fixed circle `bandClearingLocus`,
   with `displaceVertically` retained as a rare-path safety net. Connectors verified to draw visible
   pixels outside their card rects (#117).
4. **Q1.4 — Notice-on `+53%` width trap fixed:** Showing `#status` (`?demo=1`, clock pin, or fetch
   error) shrinks `#board` vertically without changing its width (`833.8 → 719.3 px` on 16:9,
   `926.4 → 802.8 px` on 16:10), which previously divided the same pixel width by fewer pixels per
   viewBox unit and inflated the granted margin by `+100.9 u/side` (`244.1 → 345.0`) on 16:9 and
   `+87.0 u/side` (`175.0 → 262.0`) on 16:10. That inflated card widths by `+53%` (`339.4 → 518.1u`),
   collapsed band clearance on fixed loci, and pushed `bandClearingLocus` to `499.8u` where cards at
   `45°`/`135°` hit the vertical clamp (`±350.4`), dropped duration lines, and collided with `#bar`
   (`-14.6 px` on 1h 16:9).

   **Fix:** `noticeFreeDialBox` in `src/shared/clock/label-margin.ts`, called by
   `measureLabelMargin` in `src/client/main.ts`, adds the visible `#status` row's vertical share
   (`statusRect.bottom − boardRect.bottom`) back onto the dial box height before computing
   `labelMarginUnits`. Because the shrunken notice-on dial physically has *more* room beside it than
   the notice-free grant, cards stay strictly inside the board and clear of `#panel`, while
   preserving identical card geometry, `bandClearingLocus`, 0 band covers, 0 card overlaps, and
   `+15–40 px` clearance from `#bar` and `#status` across both notice-off and notice-on states.
