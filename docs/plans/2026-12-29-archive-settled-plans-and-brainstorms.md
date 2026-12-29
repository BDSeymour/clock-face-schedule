# Archive Settled Plans and Promoted Brainstorms (#202)

**Status:** in progress — tracked in #202
**Issue:** #202
**Docs:** `docs/archive/README.md`, `docs/DESIGN.md`, `docs/REJECTED.md`, `scripts/plan-status.mjs`

## Context

With Waves 1–2 (`#263`, `#264`, `#265`) having promoted all durable ADRs, rules, and the 13
rejected-approach families into `docs/DESIGN.md`, `AGENTS.md`, and `docs/REJECTED.md`, 83 settled
plans and 5 fully resolved brainstorms still sat in active `docs/plans/` and `docs/brainstorms/`,
adding noise to every new session's discovery pass.

## Plan

1. Update `2026-09-01-teacher-bar-scale-switch.md` to `done` (`#85` shipped in `#211`, `#47` shipped
   in `#254`/`#255`, hardware verification tracked in `#10`) and `git mv` all **83** settled plans
   into `docs/archive/plans/`. Keep active `in progress` plans (`2026-08-15-mvp-clock-face.md` for
   `#10` and `2026-08-21-vertical-label-displacement.md` for `#180`) plus this PR's own plan in
   `docs/plans/`.
2. `git mv` all **5** fully resolved and promoted brainstorms into `docs/archive/brainstorms/` with
   `archived — ...` status headers (`2026-08-17-agenda-panel.md`, `2026-08-17-class-timer.md`,
   `2026-08-17-two-time-scales.md`, `2026-08-22-agenda-concurrency.md`,
   `2026-08-22-toggles-and-the-duration-promise.md`).
3. Keep `docs/brainstorms/2026-08-21-label-placement-fork.md` active for its remaining open
   follow-ups (`#180`, `#121`, `#135`, `#177`) while retiring its shipped/promoted items and
   rejected-approaches section in place per `docs/archive/README.md` (completing `#210`'s deferred
   brainstorm-trimming half).
4. Update `docs/archive/README.md` references from `CLAUDE.md` to `AGENTS.md` / `docs/REJECTED.md`
   and update `scripts/plan-status.test.mjs` so the corpus floor and `2026-08-21-soft-halo-edge.md`
   check cover both active and archived directories (with non-zero archive floors).

## Verification

- `npm run check-plans` (verifies both active `docs/plans/` and all 88 archived docs in
  `docs/archive/plans/` and `docs/archive/brainstorms/`)
- `npm test`
