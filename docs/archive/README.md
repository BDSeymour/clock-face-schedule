# Docs archive

Standing retirement destination for plans and brainstorms that have finished their active role.
Moving settled docs here keeps `docs/plans/` and `docs/brainstorms/` scannable while preserving
in-tree history without git-log archaeology.

## Retiring plans (`docs/plans/` → `docs/archive/plans/`)

Move plans with `git mv` (never delete-and-recreate) in a **promotion or hygiene PR — never in the
original shipping PR itself** (#111: a PR cannot describe its own merge):

- **Decisions promoted:** Once a merged plan's durable decisions land in `docs/DESIGN.md` /
  `AGENTS.md` / `docs/REJECTED.md`, `git mv` it to `docs/archive/plans/` in that promotion PR,
  keeping its terminal `**Status:**` (`done — shipped in #NN` or `superseded by ...`), `**Issue:**`,
  and `**Docs:**`.
- **Nothing worth promoting:** Once verified in a follow-up hygiene pass, `git mv` the merged plan
  to `docs/archive/plans/` with its terminal headers intact.

## Retiring brainstorms (`docs/brainstorms/` → `docs/archive/brainstorms/`)

Brainstorms hold mixed-state items and retire in two steps:

1. **Retire items in place:** Mark each resolved item with strikethrough and bold outcome:

   ```markdown
   ~~**Item**~~ — **shipped in #NN / rejected / promoted to ADR NNNN**
   ```

2. **Archive once fully resolved and promoted:** Once every open item has an outcome **and** any
   durable rules or rejections are promoted into `docs/DESIGN.md` / `AGENTS.md` / `docs/REJECTED.md`,
   `git mv` the file to `docs/archive/brainstorms/` with a `**Status:** archived — ...` (or
   `retired` / `superseded`) header. A brainstorm with any open item stays in `docs/brainstorms/`.

## Offline guard

`npm run check-plans` (and `scripts/plan-status.test.mjs`) guards both active and archived docs
offline: `docs/archive/plans/` accepts only `done` or `superseded` plans with valid headers, and
`docs/archive/brainstorms/` requires an `archived`, `retired`, or `superseded` status header.
