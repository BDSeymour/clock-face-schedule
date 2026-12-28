# Plan: cross-SVG agenda leaders, corridor guard, and zero orphan suppressions

**Status:** done — shipped in #245
**Issue:** #172
**Docs:** `docs/plans/2026-08-22-panel-named-label-suppression.md`, `docs/plans/2026-12-28-dynamic-agenda-side.md`, `docs/plans/2026-12-28-slivers-and-horizontal-connectors.md`, & ADR 0003 / ADR 0009 in `docs/DESIGN.md`

## Scope (Decision #4 Wave 2 — `#172` + `#217` + `#180` gating sweep)

1. **Pure leader geometry & fixed-point corridor guard (`src/shared/clock/agenda-leaders.ts`):**
   - `segmentIntersectsRect(a, b, rect, margin?)`: exact ES2019-safe Liang-Barsky / slab segment-vs-AABB test.
   - `clearsTangentWindow(anchor, target, center)`: checks `(P - B) · n̂ >= 0`, where `B` is the arc's outer anchor on `anchorRadius`, `P` is the agenda card's clock-facing midpoint in `#dial` viewBox coordinates, and `n̂ = (B - C) / |B - C|`. Symmetric across `'right'` and `'left'` agenda sides.
   - `planAgendaLeaders`: deterministic fixed-point partition starting with all tangent-clearing panel-backed candidates tentatively discharged, laying out remaining floating labels (`sideCardAngles` + `planOptionalLines` + `displaceVertically`), simultaneously demoting every candidate whose leader `B -> P` intersects any remaining floating label's final rect, and repeating to convergence (`<= N` steps, 0 order dependence, 0 orphan suppressions).
   - Retired legacy `labelsDischargedByPanel` silent collision-drop in `analog-clock.ts` so every overflowing arc receives either a clean agenda leader line or its own floating label + `#117` connector (`#217`), moving `panelNamedKey` into `src/shared/clock/agenda-side.ts`.
2. **Agenda card anchor exposure (`src/client/render/agenda-panel.ts`):**
   - `AgendaPanelHandle.cardAnchors()` returns a defensive copy of `Map<string, AgendaCardAnchor>` (`{ x, y, width, height }`) derived directly from `planAgendaCards`.
3. **Pixel-exact cross-SVG endpoints (`src/client/render/analog-clock.ts` + `src/client/main.ts`):**
   - Render `<line data-testid="agenda-leader-${id}">` inside `<g data-testid="agenda-leaders-layer">` before `floating-labels-layer` and `clock-face`, styled identically to `#117` connectors (`connectorColor(color)`, `stroke-opacity="0.6"`, `stroke-width=cardStrokeWidth(labelFontSize)`).
   - `measurePanelEdgeX` maps `#panel`'s clock-facing edge into `#dial` viewBox coordinates using the live rendered `dialBox` and `panelBox` (handling both `#status`-hidden and `#status`-visible states and both `right` and `left` sides), falling back cleanly to `size + grantedMargin` / `-grantedMargin` in unmeasured jsdom tests and `null` when `#panel` is hidden.
   - `analogClock.setAgendaLayout(side, panelEdgeX)` and anchor-map key tracking in `setTime` ensure immediate re-renders on resize, side flip, scale swap, event update, or panel column shift with zero `ResizeObserver` flapping.

## Measured `#180` Merge-Fallback Gating Sweep (24 half-hour pins)

Measured on `build/preview.html` in headless Chromium over 24 half-hour pins (`00:00`–`11:30`, `#status` hidden, `TWELVE_HOUR_FIXTURE` with `recurringSampleEvents`, `#138` + `#146` + `#172` + dynamic L/R agenda):

| Board & mode | Pins (R / L) | Leaders drawn | % of agenda-named overflows | Tangent-rejected | Corridor-blocked fallbacks | Orphan suppressions | Card overlaps | Band covers | Peak side occupancy | Max endpoint delta (px) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1920×1080 `auto` | 19 / 5 | **23** | **45.1%** (23 / 51) | 23 | 5 | **0** | **0** | **0** | **4** | 0.0077 |
| 1920×1080 fixed `right` | 24 / 0 | 13 | 25.5% (13 / 51) | 33 | 5 | 0 | 0 | 0 | 4 | 0.0077 |
| 1920×1200 `auto` | 17 / 7 | **17** | **50.0%** (17 / 34) | 16 | 1 | **0** | **0** | **0** | **4** | 0.0164 |
| 1920×1200 fixed `right` | 24 / 0 | 5 | 14.7% (5 / 34) | 28 | 1 | 0 | 0 | 0 | 4 | 0.0164 |

Every one of the 96 rendered states (plus `#status`-visible, `?agendaSide=left`, `?agendaSide=right`, `?panel=0`, and `1024×768` narrow spot checks) measured **0 leader/floating-label intersections**, **0 face violations (`dist >= anchorRadius - 1u`)**, **0 orphan suppressions**, **0 card-on-card overlaps**, **0 band covers**, and **0 `ResizeObserver` flaps**. Because card overlaps remain **0** and peak side-sector occupancy caps at **4** (against 7–10 side-sector slots), `#180` merge-fallback clustering is not triggered on the shipped fixture.
