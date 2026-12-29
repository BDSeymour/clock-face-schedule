# Promote Shipped ADRs and Design Rules to `docs/DESIGN.md`

**Status:** done — shipped in #264
**Issue:** #205, #206, #207, #208
**Docs:** `docs/DESIGN.md` (primary deliverable)

## Context

The 2026-08-23 documentation sweep identified four batches of shipped architectural decisions and
rules that lived only in plans, brainstorms, or source comments while `docs/DESIGN.md` stayed
silent or stale:

- **#205:** ADR 0005 still named the retired 12-hour fixed period, and the shipped 1-hour scale
  mode had no ADR.
- **#206:** Live event drain masks (solid occlusion wedges, `now`-straddling ramps, and
  `textFlipCoverage` split titles) and window-edge feathering had no design record.
- **#207:** The `showEventDurations` board-wide promise and the `src/shared/` top-level side-effect
  rule keeping geometry/regexes out of `Code.gs` had no living-doc home.
- **#208:** Fifteen smaller rules and amendments across ADRs 0003, 0005, 0006, 0009, rings,
  platform constraints, testing conventions, contrast floors, and the countdown timer.

## Plan

1. Amend ADR 0003, ADR 0005, ADR 0006, ADR 0009, Platform constraints, and Overlapping events and
   concentric rings in `docs/DESIGN.md` with verified constants and current post-Decision-#1–#8 /
   #230 / #231 facts.
2. Add ADR 0011 (1-hour scale + five product constraints), ADR 0012 (window-edge feathering and
   live event drain masks), ADR 0013 (pedagogical text toggles), ADR 0014 (contrast floors and
   shape-carried elapsed state), ADR 0015 (countdown timer and Event Details Card), and the
   `Testing conventions` section.
3. Verify every referenced file path and constant against `src/`, check pure LF line endings, and
   run `npm run check-plans` and `npm test`.
4. Flag `#208` item 3 wording in ADR 0009 ("Each half of the divided display is readable on its
   own") for explicit owner review in the PR description.

## Verification

- `npm run check-plans`
- `npm test`
