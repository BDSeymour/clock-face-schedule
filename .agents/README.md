# Workspace Agent Customizations (`.agents/`)

Project-scoped agent skills and workflow references for `clock-face-schedule`.
Repository rules, quality gates, and visual verification habits live in
[`AGENTS.md`](../AGENTS.md) at the repo root.

| Path | Role |
| --- | --- |
| [`skills/delivery-cycle/SKILL.md`](./skills/delivery-cycle/SKILL.md) | **Primary workflow (auto-discovered):** Five-stage semi-autonomous delivery cycle replacing the legacy hourly routine. |
| [`legacy/`](./legacy/README.md) | **Archived unattended fallback:** Prior Claude Code single-agent `/implement-issue` runbook and Routine prompt mirror (`scripts/implement-issue-workflow.test.mjs`). |

## Worktrees

Local worktrees under `.agents/worktrees/` (and transitional `.claude/worktrees/`)
are gitignored.
