# Record Review Principles (#200) and Rejected Approaches Registry (#210)

**Status:** done — shipped in #265
**Issue:** #200, #210
**Docs:** `AGENTS.md`, `docs/DESIGN.md`, `docs/REJECTED.md` (new)

## Context

- **#200** consolidated four review findings (plus two candidate Part 5 comments on `#200`) that all
  target `AGENTS.md` (formerly `CLAUDE.md`), `docs/DESIGN.md`, and one docstring in
  `src/shared/preferences.ts`:
  1. The fragment rule (coverage fraction is not a legibility ordering).
  2. Automatic per-element decisions falling under ADR 0008's "absence a viewer can account for"
     discriminator (`#175` / `d1b90e9`).
  3. Re-measuring after a merge of `main` and naming the base + pin set beside sweep figures (plus
     naming the board beside pixel figures).
  4. Fixing the one known violation in `src/shared/preferences.ts`'s `showEventDurations` docstring.
  5. Occlusion outranking box containment (`#138`).
- **#210** catalogued thirteen families of considered, measured, and rejected approaches scattered
  across brainstorms and plans (most notably `#88`'s unrecorded off-centre 81° connector tilt and
  inward-optimum band-occlusion cost), splitting recording (now) from brainstorm trimming (deferred
  to `#202`).

## Plan

1. Add the fragment rule, post-merge re-measurement rule, sweep-base convention, pixel-vs-viewBox
   convention, and `docs/REJECTED.md` pointer to `AGENTS.md`.
2. Update `docs/DESIGN.md` with the automatic per-element decision clause in ADR 0008, the
   occlusion-outranks-containment and fragment-rule invariants in ADR 0009, and cross-links to
   `docs/REJECTED.md` (including `#88`'s two previously-unrecorded ellipse variants).
3. Update `src/shared/preferences.ts`'s `showEventDurations` docstring with the exact 192-state pin
   set and re-measured `main @ 30c3893` figures (keeping the pre-#191 baseline of `16.6%` / `36.6%`,
   `192/192` mixed over 2,028 arcs in the PR body/plan to avoid bloating unminified comments in
   `Code.gs`, and explicitly skipping a slow sweep unit test per `#200` Part 4).
4. Create `docs/REJECTED.md` recording all thirteen rejected families from `#210`, verified against
   primary plans and brainstorms, without trimming `docs/brainstorms/` (deferred to `#202`).

## Verification

- `npm run build` — verify `build/Code.gs` has zero runtime or `src/shared/clock/*` delta (`19,472` B; +83 B comment-only in `src/shared/preferences.ts`)
- `npm run check-types`
- `npm run check-plans`
- `npm test`
