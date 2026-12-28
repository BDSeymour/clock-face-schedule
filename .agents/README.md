# Workspace Agent Customizations (`.agents/`)

Project-scoped agent skills and workflow references for `clock-face-schedule`.
Repository rules, quality gates, and visual verification habits live in
[`AGENTS.md`](../AGENTS.md) at the repo root.

| Path | Role |
| --- | --- |
| [`skills/delivery-cycle/SKILL.md`](./skills/delivery-cycle/SKILL.md) | **Primary workflow (auto-discovered):** Semi-autonomous delivery cycle — backlog triage, front-loaded interactive decision prototyping, tiered local-GPU (`/local-swarm`) vs. cloud (`/swarm`) execution, serialized `/pr-review-4lens`, and sequential merges with worktree reclamation. |
| [`legacy/`](./legacy/README.md) | **Archived unattended fallback:** The prior Claude Code single-agent `/implement-issue` runbook and hourly Routine prompt mirror, preserved with its claim-protocol test guard in `scripts/implement-issue-workflow.test.mjs`. |

## Worktrees

Any ad-hoc local worktrees created under `.agents/worktrees/` are gitignored.
