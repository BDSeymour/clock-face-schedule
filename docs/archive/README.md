# Docs archive

This directory is the standing retirement destination for documents that have outlived their role as
active work. Two questions drive it: **why retire anything at all**, and **what gets retired where**.

## Purpose

`docs/plans/` and `docs/brainstorms/` exist to be scanned: they hold what is planned, what is
in flight, and what is still open for debate. Once a document stops serving that purpose — a plan
whose decisions live on in `docs/DESIGN.md` / `CLAUDE.md`, or a brainstorm whose every item is
resolved — leaving it in place buries the live set under finished history.

Retirement keeps the active directories focused while **preserving the history in-tree**, so the
record of a decision is one `cat` away rather than a hunt through git-log archaeology. History is
kept, not deleted; it just moves.

## Retiring plans (`docs/plans/` → `docs/archive/plans/`)

Plans are moved with `git mv` — never delete-and-recreate, so the file's history follows it.
Which PR does the moving depends on whether the plan has anything worth promoting:

- **Decisions promoted to an ADR or `CLAUDE.md`.** Once a merged plan's durable decisions are
  promoted to `docs/DESIGN.md` / `CLAUDE.md`, `git mv` the plan into `docs/archive/plans/` in
  that promotion PR (never in the original shipping PR itself, per #111). The status header must already be true at merge
  time, so keep `**Status:** done — shipped in #NN` (or `superseded by ...`) intact, along with the
  `**Issue:**` and `**Docs:**` headers.
- **Nothing worth promoting.** When the plan's PR merged and a follow-up pass verifies that nothing
  in it needed promoting, move it into `docs/archive/plans/` during that **follow-up hygiene pass**
  — **never in the shipping PR itself**. This is the same structural rule as #111: a PR cannot make
  edits to itself after its own review ends, and a hygiene pass is not under that constraint.

Either way, a plan arriving here must carry an honest terminal status — `done — shipped in #NN`,
`superseded by ...`, or an equivalent — so a reader knows why it stopped being active.

## Retiring brainstorms (`docs/brainstorms/` → `docs/archive/brainstorms/`)

Brainstorms are mixed-state documents: several items, some resolved, some still open. They are
retired in two steps:

1. **Retire items in place.** Mark each resolved item with strikethrough plus a bold outcome, in
   the brainstorm file itself:

   ```markdown
   ~~**Item**~~ — **shipped in #NN / rejected / promoted to ADR NNNN**
   ```

2. **Move the whole document once it is fully resolved.** When every open item in a brainstorm has
   an outcome recorded, `git mv` the file into `docs/archive/brainstorms/` and give it a
   `**Status:** archived — ...` header (or `retired` / `superseded`, matching why). A brainstorm
   with even one open item stays in `docs/brainstorms/`.

## Offline guard

`npm run check-plans` (and `npm test`, via `scripts/plan-status.test.mjs`) enforces this lifecycle
offline, alongside the plan status rules it already checks:

- It scans `docs/plans/` as before, and additionally `docs/archive/plans/` when present — an
  `in progress` plan in the archive is rejected, because archived means terminal.
- It scans `docs/archive/brainstorms/` when present, requiring an `archived`, `retired`, or
  `superseded` status header on each file.

So a mis-stated retirement — a live plan archived too early, a brainstorm archived with open
items — fails `npm run check-plans` / `npm test` before it can land, not in a review months later.
