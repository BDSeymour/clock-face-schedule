# Panel-facing floating label gutter and elapsed-card scoping (#294, #295)

**Status:** in progress — tracked in #294, #295
**Issue:** #294, #295
**Docs:** ADR 0008, ADR 0009, #138, #172, #267, #268

## Scope

1. **#294 — Panel-facing horizontal gutter (`PANEL_LABEL_GUTTER_UNITS = 14`):**
   - Add optional per-side `leftLabelAllowance` / `rightLabelAllowance` fields to `ClockBox` in `src/shared/clock/clamp-label.ts`, leaving `labelAllowance` unchanged when no side panel is active (`bottom` mode or hidden panel).
   - Both `clampLabelPosition` and `labelWidthLimit` read the same per-side horizontal allowances so sizing to `labelWidthLimit` remains a strict no-op for the horizontal clamp.
   - In `src/client/render/analog-clock.ts`, `gutterPanelEdgeX()` resolves the clock-facing panel edge for **both** `'right'` and `'left'` side panels (unlike `effectivePanelEdgeX()`, which suppresses left-side leaders per #267) and insets only the panel-facing side by `PANEL_LABEL_GUTTER_UNITS + cardStrokeWidth(labelFontSize) / 2` (`14 + 0.7 = 14.7 u` on the 600-unit dial; `14 u = 19.45 px` at `1920×1080`, `21.62 px` at `1920×1200`).
   - Cap the gutter edge against the notice-free panel edge (`size + grantedMargin` on right, `-grantedMargin` on left) so a visible `#status` row shrinking `#dial` height cannot inflate raw `panelEdgeX` and widen cards (#138 Q1.4).
   - Solve `bandClearingLocus` per side (`sideLoci`) against each side's exact effective margin so both sides keep `0` band covers while recovering `+10.6 u` of card text budget at 3 o'clock on `1920×1200` (`narrow`) compared to a single shared outer locus (`rPanel = 422.92` vs `rOuter = 428.25`).

2. **#295 — Elapsed floating cards governed by `agendaMode`:**
   - Add `showElapsedFloatingLabels?: boolean` (default `true` for standalone callers/tests) to `AnalogClockParams` and `setShowElapsedFloatingLabels(show: boolean)` to `AnalogClockHandle`.
   - When `false` (`Upcoming` / `agendaMode === "scrolling"`), elapsed events (`elapsed.has(event.id)`) do not enter `overflowing` (emitting neither floating cards nor agenda leaders), while keeping their elapsed arcs, on-arc titles or deep-cluster emojis, and Event Details Card hit targets.
   - Wire `boot-coordinator.ts` to pass `showElapsedFloatingLabels: currentAgendaMode === "day"` at construction and call `clock.setShowElapsedFloatingLabels(next === "day")` inside `changeAgendaMode(next)`.
   - Update the `Upcoming | Full day` switch `aria-label` in `src/client/teacher-bar.ts` to `"Schedule scope"` while keeping visible labels unchanged.
   - Note on #295 verification at `?now=04:15&freeze=1`: post-#268's full-height top-anchored `#panel` places `Staff Debrief and Planning` (`4:00–4:30 AM`, bearing `127.5°`, `y = 477.8 u`) at the top of the panel (`y ≈ 70 u`), whose ray fails `clearsTangentWindow` (`dot = -8465.6 < 0`, `minDistToCenter = 291.5 < 292`). Keeping `clearsTangentWindow` intact preserves 0 grazing leaders and leaves `Staff Debrief` cleanly rendered as a floating card; in default `auto` mode, hiding the 8 elapsed right-side cards also flips `#panel` cleanly to the left.

## Verification Plan

- Unit tests in `src/shared/clock/clamp-label.test.ts`, `src/client/render/analog-clock.test.ts`, `src/client/boot-coordinator.test.ts`, and `src/client/teacher-bar.test.ts`.
- Gates: `npm run check-types`, `npm run build`, `npm run check-plans`, `npm test`.
- Headless Chromium render verification on `build/preview.html?now=04:15&freeze=1` (`#status` hidden) at `1920×1080` (`Upcoming` and `Full day`, `right` and `left` agenda sides) and `1920×1200` (`narrow`).
