# Plan: deep-cluster title suppression and full-height standalone emoji (#70)

**Status:** in progress — tracked in #70
**Issue:** #70
**Docs:** `docs/DESIGN.md`, `docs/plans/2026-12-28-agenda-leaders-and-corridor-guard.md`

## Scope (Decision #6 Wave 1 — PR A)

1. **Suppress On-Arc Titles for Deep Stacks (`clusterDepth >= 3`):**
   - Export `MAX_ON_ARC_TITLE_DEPTH = 2` from `src/client/render/event-arc.ts` as the single source of truth shared between `analogClock` and tests.
   - In `src/client/render/analog-clock.ts`, flag `isDeepCluster = assigned.clusterDepth > MAX_ON_ARC_TITLE_DEPTH`, pass `forceHideTitle: isOverflow`, and promote `isDeepCluster` into `isOverflow` so every deep-stack arc hands its title to either a `#172` agenda leader line or a side floating card rather than printing illegible tiny curved text on 3- or 4-deep rings (and never dropping a title silently).
   - Keep `<= 2`-deep arcs unchanged: fitting titles remain on the arc and ordinary overflowing titles keep the `#33` rule where the emoji moves inline onto the floating card without leaving a duplicate glyph behind.

2. **Full-Radial-Height Standalone Emoji on Deep-Cluster Arcs:**
   - Add `deepClusterEmoji?: boolean` on `EventArcParams` (`src/client/render/event-arc.ts`), passed as `isDeepCluster` from `analogClock`.
   - When `deepClusterEmoji` is true (and `eventEmoji` is present with `arcSpan >= EMOJI_MIN_SPAN_DEGREES`), render `event-emoji-${id}` centered on the arc (`midRadius`, `midAngle`) with `font-size: roundCoord(arcHeight)` — the full radial thickness of the ring including its border (`~15.56u` on a 4-deep ring, `~23.9u` on a 3-deep ring) instead of `0.3 × arcHeight` — across live, draining, and elapsed arc states.

3. **Verification & Tests:**
   - Update `src/client/render/event-arc.test.ts` and `src/client/render/analog-clock.test.ts` to cover `MAX_ON_ARC_TITLE_DEPTH`, deep-cluster title promotion, full-height standalone emoji across live/draining/elapsed states, and `#180` 24-pin invariants.
   - Verify `npm run check-types`, `npm run build` (`build/Code.gs` byte-neutral), `npm run check-plans`, `npm test`, and headless Chromium renders at `1920×1080` and `1920×1200`.
