# Plan: Smaller Arc Durations (`0.7×`) and Line-2 Inline Sharing

**Status:** in progress — implementing #269
**Issue:** #269 (supersedes #145)
**Docs:** docs/DESIGN.md (ADR 0013)

## Summary

Implement Owner Decision #2 (2026-12-29) for curved arc duration typography:

1. **Secondary scale (`0.7×`):** Add `arcDurationFontSize(titleFontSize)` (`roundCoord(titleFontSize * DURATION_FONT_RATIO)` — `14.8803u` / `20.68 px` on a `1920×1080` smart board lone arc, matching agenda and floating cards) and `stackedDurationOffsets()` for tight-centred asymmetric 1-line stacking (`+11.56u` balanced edge clearance, preserving the `0.1 × titleFontSize` ink gap).
2. **Line-2 inline sharing:** Add `fitInlineDuration()` (lone-arc `bandThickness` floor, 2-line radial clearance check, and Option W2 `PROPORTIONAL_WIDTH_EM` × `1.05` curved-fanning budget at the inner line radius). Render `" · <duration>"` as a `0.7×` `<tspan>` with `font-weight="400"` and shared alphabetic `dy = +0.35 × (titleFontSize - durFontSize)` across all title layers (including draining arcs), never adding a 3rd curved path.
3. **Verification:** Full quality gate (`build`, `check-types`, `check-plans`, `test`) plus Chromium visual inspection of `build/preview.html` pins (`12h` and `1h` scales).
