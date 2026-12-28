---
name: delivery-cycle
description: >-
  Run this repository's semi-autonomous feature and maintenance delivery cycle:
  backlog triage, front-loaded interactive decision prototyping, tiered local-GPU
  (/local-swarm) vs. cloud (/swarm) execution, serialized 4-lens PR review
  (/pr-review-4lens), and sequential merges with worktree reclamation. Use when
  starting a delivery wave, formalizing backlog decisions, or continuing the
  repo's iterative build-review-merge loop.
---

# Clock-Face Schedule Delivery Cycle

This workspace skill codifies the semi-autonomous development loop that replaces
the legacy unattended hourly routine (archived in `.agents/legacy/`). Read
[`AGENTS.md`](../../../AGENTS.md) first for quality gates, measurement habits,
and rendering discipline.

## Stage 0 — Sync & Backlog Triage

1. Sync `main` (`git fetch --prune origin`, fast-forward `main` to `origin/main`).
2. Pull open GitHub issues and PRs (`gh issue list`, `gh pr list`) via script or
   bounded read-only workers.
3. Classify every candidate into:
   - **Ready (owner-locked):** Acceptance criteria and visual decisions are settled
     in the issue body or owner comments.
   - **Decision-bound:** Visual, layout, or architectural trade-offs remain open.
   - **Blocked / Deferred:** Explicitly gated on another issue, hardware pilot, or
     prior deferral note.

## Stage 1 — Interactive Decision Unblocking (Human Gate)

Never guess on visual legibility, colour, typography, or layout trade-offs.

1. Walk through decision-bound items **one decision at a time**.
2. Build a standalone interactive HTML comparison artifact showing the real
   geometry, contrast ratios (naming the exact background ground), and 1×
   legibility trade-offs side by side, plus quantified pushbacks.
3. If the owner modifies options, render a focused confirmation artifact before
   locking the ruling.
4. Record every locked ruling as a dated comment on each affected GitHub issue
   (and close superseded/won't-do issues only with explicit owner approval) before
   opening feature branches.

## Stage 2 — Tiered Parallel Execution

Route each ready batch to the cheapest execution tier that preserves correctness:

### Local GPU Tier (`/local-swarm`, 0 paid cloud tokens)
- **Mandatory preflight:** Only on hosts where `local-swarm` MCP is available.
  Call `local_swarm_status` and proceed **only** if `gpu.available == true`,
  `server.reachable == true`, `server.idle_slots > 0`, and `ram.ram_free_gb >= 2.5`.
  Cap each wave to at most `idle_slots` workers (never double-book).
- **Best fit:** Bounded documentation, rule, and repo-hygiene updates; factual
  inventories; scoped disjoint edits (`<= 5` files on 35B-A3B MoE, `1–3` on
  9B–14B dense); and compact PR reviews where the filtered diff fits safely
  within `<= 60%` of `server.n_ctx_slot` (prefer `tool_mode="none"` +
  `shared_context` for KV prefix reuse).
- Always inspect returned `git_diff` and run repo checks on the host before
  landing. Keep security audits, final triage judgment, vision inspection, and
  GitHub mutations on cloud.

### Cloud `/swarm` Tier (multi-file features & UI waves)
- Spawn disjoint `share`-workspace implementers (one PR per branch off
  `origin/main`) plus an independent read-only `inherit` verifier and `monitor`.
- For every UI/layout change, require headless Chromium verification against
  `build/preview.html` across pinned times (`?now=...&freeze=1`), target aspect
  ratios (`1920×1080` and `1920×1200`), `#status` hidden and visible, and DOM
  bounding-box checks (`0` band covers, `0` overlaps, `0` clipped text), plus
  human/coordinator visual inspection of the full-window screenshots.
- Enforce repo invariants before opening a non-draft PR:
  - `npm run check-types` (ES2019), `npm run build` (check `build/Code.gs` byte
    delta for accidental server bundle bloat), `npm run check-plans`, `npm test`
    (on Windows, run from an uppercase drive path `C:\...`).
  - Pure LF line endings (no CR/CRLF) and kebab-case SVG attributes.
  - Plan doc in `docs/plans/YYYY-MM-DD-<slug>.md` with all three checked headers
    (`**Status:**`, `**Issue:**`, `**Docs:**`).

## Stage 3 — Serialized 4-Lens PR Review (`/pr-review-4lens`)

Process open PRs **one at a time**:

1. **Four independent read-only lenses** (never the PR author):
   - `rev-spec` (`SPEC-*`): spec/ADR/plan/issue adherence and undocumented drift.
   - `rev-logic` (`LOGIC-*`): control flow, edge cases, test fidelity, live CI.
   - `rev-concise` (`CONCISE-*`): anti-context-bloat, duplicate helpers/comments.
   - `rev-security` (`SEC-*`): XSS/SVG/CSS injection, fail-closed parsing, sandbox
     and `Code.gs` isolation, license/dependency hygiene (always on cloud).
   - Use Local Hybrid mode (`local-swarm`) when the stripped `-U2` diff fits
     within `<= 60%` of `n_ctx_slot`; otherwise run all four lenses on cloud.
2. **Neutral triage judge (`verifier`):** Wait for all four lenses, then classify
   every finding into **APPLY** (deduplicated) or **NOT TAKEN** (crisp rationale).
   Flag any unresolved owner product/scope decision before merging.
3. **Revise, verify, push & comment:**
   - Apply all **APPLY** edits, update shipping plan headers to
     `**Status:** done — shipped in #<PR>`, and re-run the full quality gate
     (plus Chromium spot-check if rendering changed).
   - File a follow-up GitHub issue for any deferred scope so nothing is silently
     dropped when the PR closes linked issues.
   - Push to the PR branch and post one structured PR comment listing **Changes
     Applied** (IDs, summary, LOC delta, SHA, test results) and **Suggestions Not
     Taken** (IDs + rationale / follow-up issue links).

## Stage 4 — Sequential Merge, Reclaim & Loop

1. **Owner merge gate:** Never merge without explicit owner authorization (either
   a direct merge instruction or explicit per-wave standing authorization to merge
   after `/pr-review-4lens` passes with no open owner decisions). If triage flags
   an unresolved owner decision, stop and ask.
2. **Merge strictly in series** (one PR at a time under strict status checks):
   - Confirm CI checks are green on the latest `headRefOid`.
   - Merge (`gh pr merge <N> --merge`), fast-forward local `main`, and update the
     next PR branch from `main` before checking its CI.
3. **Reclaim & clean up:**
   - Kill finished `/swarm` implementer, reviewer, and verifier workers once their
     PRs merge (keep `monitor` alive during active multi-wave sessions).
   - Prune worktrees (`git worktree prune`) and delete merged local branches.
4. **Repeat from Stage 0** for the next prioritized wave.
