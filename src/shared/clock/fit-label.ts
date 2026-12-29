/**
 * Wrap a floating label's text into a card of bounded width.
 *
 * A label exists because a title did not fit its arc. When the label does not fit either, the
 * answer is to wrap it — not to let the card grow, which is what produced #21: a 43-character
 * title needed 561 of the viewBox's 600 units, and the only position satisfying that lay across
 * the numerals and the hands.
 */
import {
  type FitTextResult,
  type TextWidthMeasurer,
  WIDTH_EPSILON,
  normaliseText,
  packLines,
  textWidth
} from './pack-lines';

/** Line spacing, as a multiple of font size. */
export const LINE_HEIGHT_RATIO = 1.4;

/** Secondary scale for card duration typography relative to the card's title font size (#144). */
export const DURATION_FONT_RATIO = 0.7;

/**
 * Floor for card duration font size — `roundCoord(PANEL_CARD_FONT_SIZE * DURATION_FONT_RATIO)`
 * (`21.2576 × 0.7 = 14.88032 → 14.8803`). Keeps floating-label durations (`17.52u` body) at
 * `14.8803u` (`~0.85×`) instead of shrinking to `12.26u`, while agenda durations (`21.2576u` body)
 * sit at `0.7×`. Literal so esbuild tree-shakes it cleanly out of `Code.gs`.
 */
export const DURATION_MIN_FONT_SIZE = 14.8803;

/** Font size for a card's duration text at body `fontSize` (#144), never exceeding `fontSize`. */
export function durationFontSize(fontSize: number): number {
  if (!(fontSize > 0)) return 0;
  const scaled = Math.round(fontSize * DURATION_FONT_RATIO * 10_000) / 10_000;
  return Math.min(fontSize, Math.max(DURATION_MIN_FONT_SIZE, scaled));
}

export interface CardTextRun {
  readonly text: string;
  /** Font size override for this run; defaults to the line's fontSize. */
  readonly fontSize?: number;
  /** Font weight override (e.g. `600` for 12-hour superscript `A`/`P`). */
  readonly fontWeight?: number;
  /** Lift this run as a 12-hour superscript without shifting subsequent runs off the baseline. */
  readonly superscript?: boolean;
}

export interface CardLine {
  readonly runs: readonly CardTextRun[];
  /** Base font size for this line, driving its vertical slot height and default run size. */
  readonly fontSize: number;
}

export interface LabelLayout extends FitTextResult {
  /** Per-line font sizes matching `lines` in order (#144). */
  lineFontSizes: number[];
  /** Card width: the widest line, not the budget — a short label keeps a small card. */
  width: number;
  /** Card height, summing each line's own vertical slot height. */
  height: number;
}

/**
 * Card height for `lineCount` lines. When `trailingFontSize` is provided and `lineCount >= 2`,
 * the final line uses `trailingFontSize` rather than `fontSize` (#144).
 */
export function labelCardHeight(
  lineCount: number,
  fontSize: number,
  paddingY: number,
  trailingFontSize?: number
): number {
  const count = Math.max(1, lineCount);
  if (trailingFontSize !== undefined && count >= 2) {
    return ((count - 1) * fontSize + trailingFontSize) * LINE_HEIGHT_RATIO + paddingY * 2;
  }
  return count * fontSize * LINE_HEIGHT_RATIO + paddingY * 2;
}

/** Card height for an explicit list of per-line font sizes, flooring an empty card at one line. */
export function cardHeightForLineSizes(
  lineFontSizes: readonly number[],
  fallbackFontSize: number,
  paddingY: number
): number {
  if (lineFontSizes.length === 0) {
    return fallbackFontSize * LINE_HEIGHT_RATIO + paddingY * 2;
  }
  let textHeight = 0;
  for (const size of lineFontSizes) {
    textHeight += size * LINE_HEIGHT_RATIO;
  }
  return textHeight + paddingY * 2;
}

/**
 * Lay out `text` inside a card no wider than `maxWidth`, over at most `maxLines` lines.
 *
 * `padding` is the card's inset on one side; it is subtracted from the text budget and added
 * back to the returned width, so callers pass the same number they draw with.
 *
 * `trailingLine` is a short line placed after the wrapped text and counted in the card's width and
 * height — #35's duration. It is never wrapped or ellipsized, because a duration cut in half is
 * worse than absent; if it exceeds the budget it is dropped instead, since widening the card past
 * `maxWidth` is exactly the defect #21 fixed. `maxLines` bounds the wrapped text only, so a caller
 * adding a trailing line must budget for one more line when it derives `maxWidth`.
 */
export function fitLabelToWidth(
  text: string,
  maxWidth: number,
  fontSize: number,
  maxLines: number,
  padding: { x: number; y: number },
  trailingLine?: string,
  trailingFontSize?: number,
  measureWidth?: TextWidthMeasurer
): LabelLayout {
  const textAreaWidth = Math.max(0, maxWidth - padding.x * 2);
  const fit = packLines(normaliseText(text), textAreaWidth, maxLines, {
    fontSize,
    measureWidth
  });

  const effectiveTrailingSize = trailingFontSize ?? fontSize;
  const trailingWidth =
    trailingLine !== undefined
      ? textWidth(trailingLine, effectiveTrailingSize, measureWidth)
      : 0;
  const trailing =
    trailingLine !== undefined && trailingWidth <= textAreaWidth + WIDTH_EPSILON
      ? trailingLine
      : undefined;
  const lines = trailing === undefined ? fit.lines : [...fit.lines, trailing];
  const lineFontSizes = fit.lines.map(() => fontSize);
  if (trailing !== undefined) lineFontSizes.push(effectiveTrailingSize);

  const titleWidth = fit.lines.reduce(
    (widest, line) => Math.max(widest, textWidth(line, fontSize, measureWidth)),
    0
  );

  return {
    ...fit,
    lines,
    lineFontSizes,
    width: Math.max(titleWidth, trailing === undefined ? 0 : trailingWidth) + padding.x * 2,
    height: cardHeightForLineSizes(lineFontSizes, fontSize, padding.y)
  };
}

export interface ClearedLabelLayout extends LabelLayout {
  /**
   * Lines the width was cleared against — never fewer than the card draws, and the fewest that any
   * height in range can be cleared against without the card outgrowing it.
   *
   * Returned rather than kept private because it is the property #183 buys: a card cleared against
   * more lines than it draws was charged for room it does not use, and a spec that can only see the
   * finished card cannot tell that from a card the frame legitimately squeezed.
   */
  clearedLines: number;
}

/** Lines a layout occupies, floored the way `labelCardHeight` floors it. */
function drawnLines(layout: LabelLayout): number {
  return Math.max(1, layout.lines.length);
}

/**
 * Lay out `text` against a width that depends on how tall the card turns out to be (#183).
 *
 * `widthForLines` is the caller's own width limit for a card of that many lines — for a floating
 * label, the nearer of the frame allowance and the face clearance at that height. Passing it as a
 * function rather than a number is what resolves the circularity `faceClearanceLimit`'s docstring
 * describes: width depends on the height cleared against, the height on the line count, and the
 * line count on the width.
 *
 * Sizing against the *tallest* the card may become is the safe way out of that loop and is what
 * shipped, but it charges a card that merely offers a duration line for a line it may never draw:
 * 356 of 496 cards over a 192-state sweep, 313 of them by two lines.
 *
 * A height is **admissible** when the card laid out at its width draws no more lines than the height
 * allows — that is the whole of the safety condition, since `labelCardHeight` is monotone. This
 * takes the smallest admissible height, which is the widest card, by trying each one: the starting
 * bound is admissible by construction, so there is always an answer, and there are only `maxLines`
 * of them to try.
 *
 * **Searching rather than iterating to a fixed point is the point, and this is the second attempt.**
 * The first walked from the bound straight to the line count the card turned out to draw, on the
 * reasoning that a wider budget can only wrap to fewer lines. That is false in this repo, and
 * `pack-lines.ts` is where: a word too long for the budget is ellipsized onto a line of its own
 * rather than hyphenated, so a *narrower* budget can produce *fewer* lines. `Extracurricular
 * Activities` with a duration, at 2 o'clock on a 600-unit dial, draws two lines at the four-line
 * width of 151.2 (the long word cut) and three at the three-line width of 184.7 (both words whole).
 * The jump therefore landed on two, found two inadmissible, and gave up — shipping the cut title
 * with two lines of its own clearance unspent, which is the defect #183 exists to remove. Three is
 * admissible and only a linear scan finds it.
 *
 * So no monotonicity of *line count in width* is assumed anywhere here — that is the direction
 * `pack-lines` breaks, and the whole safety argument below is independent of it. The separate claim
 * that the smallest admissible height is also the widest card does rest on `widthForLines` being
 * non-increasing in its argument, which is a property of the caller's limit rather than of this
 * scan: a taller card must be narrower to clear the face. Only the choice among admissible
 * candidates leans on it, never admissibility itself, so a caller that broke it would get a
 * needlessly narrow card and never an unsafe one. What holds regardless:
 *
 * - **It terminates**: the scan is `maxLines` steps of a counted loop, whatever `widthForLines` does.
 * - **The result is admissible.** Only an admissible candidate is ever adopted, and the starting
 *   bound is one, so the card is never sized against a height it exceeds.
 * - **No smaller admissible height exists.** Every one below the answer was tried and rejected —
 *   which is what a spec can assert, and the fixed-point equality is not, because a card whose only
 *   admissible height is the starting bound legitimately draws fewer lines than it cleared.
 */
export function fitLabelToClearedWidth(
  text: string,
  fontSize: number,
  maxLines: number,
  padding: { x: number; y: number },
  widthForLines: (lineCount: number) => number,
  trailingLine?: string,
  trailingFontSize?: number,
  measureWidth?: TextWidthMeasurer
): ClearedLabelLayout {
  const lay = (lineCount: number): LabelLayout =>
    fitLabelToWidth(
      text,
      widthForLines(lineCount),
      fontSize,
      maxLines,
      padding,
      trailingLine,
      trailingFontSize,
      measureWidth
    );

  const clearedHeight = (lineCount: number): number =>
    labelCardHeight(
      lineCount,
      fontSize,
      padding.y,
      trailingLine !== undefined && lineCount >= 2 ? trailingFontSize : undefined
    );

  // `maxLines` bounds the wrapped text; a trailing line sits below it and is one more line the card
  // may grow by, so the starting height counts it — and is admissible for that reason.
  let cleared = trailingLine === undefined ? maxLines : maxLines + 1;
  let layout = lay(cleared);

  // Descending, so the last one adopted is the smallest admissible height and therefore the widest
  // card. Compare against `clearedHeight` as well as line count so a card that dropped its smaller
  // trailing line and wrapped into taller body lines never outgrows the height it was cleared for.
  for (let lineCount = cleared - 1; lineCount >= 1; lineCount -= 1) {
    const candidate = lay(lineCount);
    if (
      drawnLines(candidate) <= lineCount &&
      candidate.height <= clearedHeight(lineCount) + 1e-9
    ) {
      cleared = lineCount;
      layout = candidate;
    }
  }

  return { ...layout, clearedLines: cleared };
}

/**
 * Baseline offsets for `lineCount` lines centred on a card, in render order.
 *
 * Each line is drawn as its own `<text>` with `dominant-baseline: central`, matching how the arc
 * renders its two curved lines, so there is no `tspan` baseline arithmetic to get wrong.
 */
export function labelLineOffsets(lineCount: number, fontSize: number): number[] {
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  return Array.from(
    { length: lineCount },
    (_unused, index) => (index - (lineCount - 1) / 2) * lineHeight
  );
}

/**
 * Baseline offsets for lines with per-line font sizes centred on a card, in render order (#144).
 *
 * Each line owns a vertical slot of `size × LINE_HEIGHT_RATIO` and sits at the midpoint of its
 * slot, centred as a block around `0` so top and bottom insets stay equal to `paddingY`.
 */
export function labelLineOffsetsForSizes(lineFontSizes: readonly number[]): number[] {
  let totalHeight = 0;
  for (const size of lineFontSizes) {
    totalHeight += size * LINE_HEIGHT_RATIO;
  }

  const offsets: number[] = [];
  let cursor = -totalHeight / 2;
  for (const size of lineFontSizes) {
    const lineHeight = size * LINE_HEIGHT_RATIO;
    offsets.push(cursor + lineHeight / 2);
    cursor += lineHeight;
  }
  return offsets;
}
