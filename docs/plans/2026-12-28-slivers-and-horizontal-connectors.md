# Plan: short sliver label promotion (#146) and horizontal-connector targeting

**Status:** in progress — tracked in #146
**Issue:** #146
**Docs:** `docs/plans/2026-12-27-promote-side-placement.md`, `docs/brainstorms/2026-08-21-label-placement-fork.md`, ADR 0009 in `docs/DESIGN.md`

## Scope (Decision #4 Wave 1 — PR A)

1. **`#146` Anonymous Arc Slivers — Option B (Own-Full-Duration Promotion):**
   - `analogClock` previously gated floating-label promotion on `layout.fit.didOverflow && arcSpan >= EMOJI_MIN_SPAN_DEGREES`, leaving truly short events (`durationMinutes * (360 / scale.periodMinutes) < EMOJI_MIN_SPAN_DEGREES`, such as `📚 Reading` on 12h or `🟠 Bell` on 1h) with no label on the arc and no floating card.
   - Promote overflowing arcs when `arcSpan >= EMOJI_MIN_SPAN_DEGREES || event.durationMinutes * (360 / scale.periodMinutes) < EMOJI_MIN_SPAN_DEGREES`.
   - Longer events clipped to a narrow sliver at the rolling window's edge still stay unpromoted, avoiding boundary flicker.

2. **Horizontal-Connector Targeting for Side Floating Labels (refines `#138`):**
   - Extend `SideCardRequest` with optional `anchorRadius?: number` and `sectorTarget(angle, anchorRadius?, locusRadius?)` in `src/shared/clock/side-placement.ts` without modifying `src/shared/clock/index.ts`.
   - When `anchorRadius` and `locusRadius > 0` are provided, aim each side card's ideal bearing at `cos(cardAngle) = clamp((anchorRadius / locusRadius) * cos(anchorAngle), -1, 1)` (`acos` on the right semicircle `[0°, 180°)`, `360° - acos` on the left `[180°, 360°)`), then clamp to `[45°, 135°]` / `[225°, 315°]`.
   - Pass `anchorRadius: params.anchorRadius` from `analogClock` into both the `floatingLabelGeometry` pre-measurement and `sideCardAngles` so connectors run horizontally outward (`card.y === anchor.y`) without crossing neighbouring arcs and upper/lower cards stay comfortably inside the vertical viewBox.
