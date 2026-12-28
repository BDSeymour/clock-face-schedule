# Plan: migrate `.claude/` to `.agents/` and formalize the `delivery-cycle` skill

**Status:** done — shipped in #242
**Issue:** none — owner-requested formalization of the proven semi-autonomous delivery cycle and migration from `.claude/` to `.agents/`
**Docs:** `AGENTS.md`, `CLAUDE.md`, `.agents/README.md`, `.agents/skills/delivery-cycle/SKILL.md`, `.agents/legacy/README.md`

## Goal

Make the proven semi-autonomous workflow (backlog triage -> front-loaded interactive decision
prototyping -> tiered local-GPU `/local-swarm` vs. cloud `/swarm` execution -> serialized
`/pr-review-4lens` -> sequential merges with worktree reclamation) automatically discoverable in
every future agent session under `.agents/`, while consolidating `.claude/` into `.agents/legacy/`
and promoting `AGENTS.md` as the canonical project rules file.

## Changes

1. **Workspace skill (`.agents/skills/delivery-cycle/SKILL.md`) & index (`.agents/README.md`):**
   - Auto-discovered via Antigravity's `.agents/skills/*/SKILL.md` convention with progressive
     disclosure (only `name` + `description` loaded until activated).
   - Codifies all five stages, `local_swarm_status` preflight, headless Chromium verification rules,
     serialized 4-lens review + follow-up issue creation for deferred scope, and the owner merge gate.
2. **Root rules (`AGENTS.md` + `CLAUDE.md` shim):**
   - `git mv CLAUDE.md AGENTS.md` preserves history and enables automatic discovery across Antigravity
     and other `AGENTS.md`-aware tools.
   - `CLAUDE.md` remains a 4-line pointer to `AGENTS.md` so Claude Code sessions and legacy references
     keep working with zero duplication.
3. **Legacy fallback migration (`.claude/` -> `.agents/legacy/`):**
   - `git mv` of `.claude/commands/implement-issue.md`, `.claude/commands/README.md`, and
     `.claude/routine-prompt.md` into `.agents/legacy/`, updating internal worktree/doc paths and
     `.gitignore` (`.agents/worktrees/`) while keeping every marker and guard in
     `scripts/implement-issue-workflow.test.mjs` intact.
4. **Automated guards (`scripts/delivery-cycle-skill.test.mjs` + `scripts/implement-issue-workflow.test.mjs`):**
   - Verifies `.claude/` removal, `AGENTS.md`/`CLAUDE.md` parity, valid YAML frontmatter, all five
     stages and core safety invariants, and pure LF line endings across `.agents/**`.

## Verification

- `npm run check-types`
- `npm run build` (`build/Code.gs` byte delta = `0`)
- `npm run check-plans`
- `npm test` (including `scripts/delivery-cycle-skill.test.mjs` and `scripts/implement-issue-workflow.test.mjs`)
