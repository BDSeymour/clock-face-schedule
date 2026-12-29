# Replace Flat `CHAR_WIDTH_RATIO = 0.6` with Proportional Width Measurement

**Status:** in progress — tracked in #230
**Issue:** #230
**Docs:** ADR 0003 & ADR 0009 in `docs/DESIGN.md`

## Scope

1. **Proportional width measurement in `src/shared/clock/pack-lines.ts` (zero DOM dependency, ADR 0003):**
   - Add `TextWidthMeasurer`, `PackLinesOptions`, `PROPORTIONAL_WIDTH_EM` (calibrated 5-bucket table: narrow `0.33`, normal/tabular digits `0.52`, uppercase `0.68`, wide `m/w/M/W` `0.90`, emoji `1.38`), and `proportionalTextWidth(text, fontSize, fontWeight?)`.
   - Extend `textWidth()` and `packLines()` to accept optional `measureWidth` / `{ fontSize, measureWidth }` while preserving 3-arg character-budget `packLines()` for curved arc titles (`fitTitleToArc`).

2. **Thread proportional measurement through cards, labels, and all-day pills:**
   - Update `fitLabelToWidth` / `fitLabelToClearedWidth` (`src/shared/clock/fit-label.ts`), `planAgendaCards` / `planBottomStripCards` / `planBottomAllDayBand` (`src/shared/clock/panel-layout.ts`), and `planAllDayBand` (`src/shared/clock/all-day.ts`) to pack and measure proportionally (including weight-600 12-hour superscript `A`/`P` runs).

3. **Cached browser Canvas 2D measurer (`src/client/text-measure.ts`):**
   - Measure `CARD_FONT_STACK` at canonical `100px` and scale linearly to `fontSize` (verified within `0.08u` of SVG `getComputedTextLength()` in Chromium), caching per `(weight, text)` with transparent fallback to `proportionalTextWidth` in jsdom/Node.
   - Wire `measureCardTextWidth` as the default measurer in `src/client/render/floating-label.ts` and `src/client/render/agenda-panel.ts`.

## Verification

- `npm run check-types`, `npm run check-plans`, `npm run build` (`0` B delta on `build/Code.gs`), `npm test`.
- Headless Chromium inspection on `build/preview.html` (16:9 `1920x1080` and 16:10 `1920x1200`, pinned at `?now=03:00&freeze=1` & `?now=04:15&freeze=1`) verifying zero clipped text (including wide uppercase & emoji stress cases) and eliminated premature wraps.
