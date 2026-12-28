# Plan: unified flush-left swatch and dark-mode vivid colour cards

**Status:** in progress — tracked in #176
**Issue:** #176
**Docs:** #161 (dark-mode card colour fidelity), #118 (prior inset swatch), #180 (future light-mode combined-list variant), ADR 0009 in `docs/DESIGN.md`

## Decisions locked (Decision #3 + Decision #5 vivid-outline refinement)

1. **Unified flush-left swatch geometry (`src/shared/clock/card-swatch.ts`):**
   - Swatch sits flush against the card's top, bottom and left edges (`x = card.x`, `y = card.y`,
     `height = card.height`, `width = SWATCH_WIDTH = 6`), rounded on top-left and bottom-left
     corners matching `RECT_CORNER_RADIUS = 3`, square on the right edge (rendered as an SVG
     `<path>` in `event-card.ts`).
   - Gap from swatch to text is `SWATCH_GAP = 6`; trailing right padding stays `RECT_PADDING_X = 6`.
   - Total horizontal overhead is `6 + 6 + 6 = 18u` (saving `6u` over the prior `24u` inset layout).
     Because `fitLabelToWidth` already charges `2 × padding.x = 12u`, `SWATCH_RESERVE = 6`
     (`SWATCH_WIDTH + SWATCH_GAP - 6`) automatically gives `floating-label.ts` and `panel-layout.ts`
     a `cardWidth - 18u` text budget and a `textWidth + 18u` card width.
   - Text is left-aligned (`text-anchor="start"`) at `textX = x + SWATCH_WIDTH + SWATCH_GAP`.

2. **Dark-mode single-event card surface (`src/client/render/event-card.ts`, default `variant = "single"`):**
   - Shares a single source of truth with arcs by exporting `arcOutlineColor(color)` (`#27`
     `adjustForContrast(color, BAND_BACKGROUND, 4.5)`) and `ARC_FILL_OPACITY = 0.85` from
     `src/client/render/event-arc.ts`.
   - Base rect (`fill: BAND_BACKGROUND` `#0c0e12`) + field rect (`fill: arcFillColor(color)`,
     `fill-opacity: 0.85`) match painted arcs identically on both the dial and the agenda panel (#161).
   - Flush-left swatch `<path>` and full-opacity border (`stroke-opacity: 1`) both use
     `arcOutlineColor(color)` (`>= 4.5:1` against `#0c0e12`, Decision #5 refinement) so dark/drained
     cards retain vivid hue identity.
   - Subtle 1-sided vertical inner seam (`<line>` along `x + SWATCH_WIDTH`, `stroke: BAND_BACKGROUND`,
     `stroke-opacity: 0.35`, `stroke-width: 1`) keeps light colours (⚪, 🟡) crisp without boxing
     the swatch.
   - Text colour uses `readableTextColor(compositeOver(BAND_BACKGROUND, arcFillColor(color), ARC_FILL_OPACITY) ?? arcFillColor(color))`,
     clearing WCAG AA (`>= 4.60:1` across all 21 palette/Google/fallback colours; `>= 4.71:1` across
     all 9 colour-dot palette colours).

3. **Light-mode `"list"` variant (`variant = "list"`, optional for #180):**
   - Reuses the same flush-left swatch path, 1-sided inner seam, 18u horizontal overhead, and
     left-aligned text on the light chip surface (`var(--card-foreground)` base, `0.2` wash,
     `arcFillColor(color)` flush swatch, `0.4` border, `var(--card)` text).
