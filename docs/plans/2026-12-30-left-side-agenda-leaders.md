# Left-Side Agenda Leader Suppression (#267)

**Status:** in progress — implementing #267
**Issue:** #267
**Docs:** docs/DESIGN.md, docs/REJECTED.md, docs/plans/artifacts/decision-6-left-agenda-leaders.html

## Scope

Wave 4A implements locked Decision #6 (**O3 + F1**) for left-side agenda panels:

1. **Option O3 — Top-to-Bottom Always + Left Floating Labels Only (`src/client/render/analog-clock.ts`):**
   - Keep standard top-to-bottom chronological card order on both sides (`panel-layout.ts` and `agenda-panel.ts` unchanged).
   - Return `null` from `effectivePanelEdgeX()` when `currentAgendaSide === "left"`, so `planAgendaLeaders` emits zero cross-panel `agenda-leader-*` elements on the left and keeps overflowing left-semicircle arcs on floating labels (matched by colour + emoji).
   - Right-side (`"right"`) leaders and layout remain unchanged.
2. **Option F1 — Keep `"auto"` Default:**
   - Leave `PREFERENCES.agendaSide` default at `"auto"` unchanged.
3. **Tests (`src/client/render/analog-clock.test.ts`, `src/client/boot-coordinator.test.ts`):**
   - Assert zero `agenda-leader-*` elements and floating-label rendering for `agendaSide: "left"` (both plain and gutter-inset anchors).
   - Assert `setAgendaLayout("left", ...)` clears right-side leaders and restores floating labels, and `setAgendaLayout("right", ...)` restores right-side leaders cleanly.
   - Verify the 24-pin `#180` gating sweep enforces zero left-side leaders alongside zero overlaps, zero band covers, and zero orphans.
   - Pin `?agendaSide=right` in `boot-coordinator.test.ts`'s right-side leader handoff test (where `e1..e9` sit in the left semicircle so `"auto"` places the panel on the left).
4. **Decision Artifacts & Rejection Record:**
   - Commit the six session decision HTML artifacts verbatim under `docs/plans/artifacts/`.
   - Record the measured rejection of `O1` and `O2` in `docs/REJECTED.md` §14.
