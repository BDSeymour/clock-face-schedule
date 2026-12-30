# CJK Line-Breaking and Fullwidth Glyph Width Measurement

**Status:** done — shipped in #299
**Issue:** #281
**Docs:** AGENTS.md, docs/DESIGN.md (ADR 0003), #230, #269

## Goal

Fix Mandarin/CJK text wrapping and width estimation across curved arc titles, curved arc durations,
floating labels, and agenda cards, and route accented uppercase Latin letters (`Á`, `É`, `Í`,
`Ó`, `Ú`, `Ü`, `Ñ`, etc.) to `PROPORTIONAL_WIDTH_EM.uppercase`, while keeping `build/Code.gs`
byte-identical (ADR 0003).

## Design

1. **`src/shared/clock/emoji.ts`**
   - Add pure numeric code-point classifier `isCjkOrFullwidthCodePoint` / `isCjkOrFullwidth` covering:
     - CJK Symbols and Punctuation (`U+3000–U+303F`)
     - CJK Unified Ideographs Extension A (`U+3400–U+4DBF`)
     - CJK Unified Ideographs (`U+4E00–U+9FFF`)
     - CJK Compatibility Ideographs (`U+F900–U+FAFF`)
     - Fullwidth Forms (`U+FF01–U+FF60`, `U+FFE0–U+FFE6`), excluding halfwidth Katakana/Hangul/punctuation
   - Export `CJK_WIDTH_UNITS = 1.6666666666666667` (IEEE-754 literal for `1 / 0.6` so esbuild elides
     it from `build/Code.gs`) and shared `WIDTH_EPSILON = 1e-6` (re-exported by `pack-lines.ts`).
   - Update `toGlyphs` so CJK/fullwidth glyphs carry `width: CJK_WIDTH_UNITS`, automatically updating
     `visualWidth` and `sliceToWidth` (used by `fitTitleToArc` and `fitDurationLine`).
   - Use shared `WIDTH_EPSILON` in `sliceToWidth` when accumulating fractional widths.

2. **`src/shared/clock/pack-lines.ts`**
   - Add `cjk: 1.0` to `PROPORTIONAL_WIDTH_EM` (6 buckets total), verified against Chromium
     `system-ui` where all tested CJK ideographs, CJK punctuation, and fullwidth forms measure
     `1.0000 em` at weights 400, 500, and 600.
   - Route uppercase Latin diacritics (`U+00C0–U+024F` and `U+1E00–U+1EFF` where
     `ch === ch.toUpperCase() && ch !== ch.toLowerCase()`) to `PROPORTIONAL_WIDTH_EM.uppercase`
     (`0.68 em`) without matching CJK ideographs.
   - Replace space-only word splitting with `tokenizeForPacking` / `splitCjkWord`:
     - Pure non-CJK words keep their exact existing whole-word non-hyphenating behavior.
     - Words containing CJK/fullwidth characters break between CJK glyphs and at CJK/Latin
       transitions while keeping contiguous Latin runs intact.
     - Emoji glyphs emit individually inside CJK runs so `mergeEmojiRuns` applies
       `MAX_UNBROKEN_EMOJI = 3` uniformly.
     - Closing/clinging punctuation (`）`, `》`, `”`, `」`, `』`, `，`, `。`, `、`, `：`, `；`, `！`, `？`)
       attaches to the preceding token; opening punctuation (`（`, `《`, `“`, `「`, `『`) attaches to
       the following token.
     - Preserve `spaceBefore` per token so wrapped CJK segments join without spurious ASCII spaces.

3. **`src/shared/clock/arc-title-layout.ts`**
   - When `computeArcTitleLayout` wraps a title onto 2 lines, re-pack at the tighter inner displaced
     radius (`titleRadius - preferred * TITLE_LINE_OFFSET_RATIO`, never the stroke-capped font) so
     neither line overruns its actual rendered arc length while keeping overflow routing independent
     of `edgeStrokeWidth`. Caught via headless Chromium rendering of `🎂 音乐美术《春天》` at 37.5°,
     which previously measured +5.38u past the inner line (`162.61u` vs `157.23u`) and now packs as
     `["🎂 音乐美术", "《春天》"]` with `-37.14u` and `-33.05u` slack.

4. **Verification**
   - Unit tests in `emoji.test.ts`, `pack-lines.test.ts`, `fit-title.test.ts`,
     `arc-title-layout.test.ts`, and `panel-layout.test.ts`.
   - `npm run check-types`, `npm run build` (verify `build/Code.gs` byte delta == 0),
     `npm run check-plans`, and `npm test`.
   - Headless Chromium visual check of a Mandarin + Spanish accented stress schedule rendered via
     temporary injection against `build/preview.html`.

5. **Included Decision Artifacts**
   - Commits Stage 1 decision prototypes `decision-7-pin-lock.html` through
     `decision-11-edit-in-gcal.html` under `docs/plans/artifacts/` (UTF-8, LF).
